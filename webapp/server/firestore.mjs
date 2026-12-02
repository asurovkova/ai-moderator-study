// Uses the participant's ID token, so existing Firestore security rules still apply.
import { AgentError } from './agents.mjs';

export function decodeValue(v) {
  if ('nullValue' in v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values ?? []).map(decodeValue);
  if ('mapValue' in v) return decodeFields(v.mapValue.fields ?? {});
  throw new AgentError(502, 'invalid_record', 'The discussion record could not be read.');
}
export const decodeFields = (fields) => Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, decodeValue(v)]));
export function encodeValue(v) {
  if (v === null) return { nullValue: null };
  if (typeof v === 'string') return { stringValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(v) } };
}
export const encodeFields = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, encodeValue(v)]));

export function firestoreStore(projectId, uid, token, fetchImpl = fetch) {
  const base = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents`;
  const owner = `participants/${encodeURIComponent(uid)}`;
  async function request(path, options = {}, allowMissing = false) {
    const r = await fetchImpl(`${base}/${path}`, { ...options, signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } });
    if (allowMissing && r.status === 404) return null;
    if (r.status === 409) throw new AgentError(409, 'already_saved', 'This response was already saved.');
    if (!r.ok) throw new AgentError(r.status === 403 ? 403 : 502, 'record_unavailable', 'The discussion record is unavailable. Please reload.');
    return r.json();
  }
  async function get(path) {
    const d = await request(path, {}, true);
    return d ? decodeFields(d.fields ?? {}) : null;
  }
  const messageId = (trial, seq) => `t${trial}_${String(seq).padStart(3, '0')}`;
  return {
    participant: () => get(owner),
    config: () => get('config/public'),
    claim: (id) => get(`claims/${encodeURIComponent(id)}`),
    closing: async (condition) => (await get(`moderator/${encodeURIComponent(condition)}`))?.closing,
    message: (trial, seq) => get(`${owner}/messages/${messageId(trial, seq)}`),
    async messages(trial) {
      const rows = await request(`${owner}:runQuery`, { method: 'POST', body: JSON.stringify({ structuredQuery: {
        from: [{ collectionId: 'messages' }], where: { fieldFilter: { field: { fieldPath: 'trial' }, op: 'EQUAL', value: { integerValue: String(trial) } } }, limit: 121,
      } }) });
      return rows.filter((r) => r.document).map((r) => decodeFields(r.document.fields ?? {}));
    },
    async save(message) {
      const fields = encodeFields(message);
      fields.at = { timestampValue: new Date().toISOString() };
      try {
        await request(`${owner}/messages?documentId=${messageId(message.trial, message.seq)}`, { method: 'POST', body: JSON.stringify({ fields }) });
        return message;
      } catch (e) {
        if (e.code !== 'already_saved') throw e;
        const existing = await get(`${owner}/messages/${messageId(message.trial, message.seq)}`);
        if (!existing) throw e;
        return existing;
      }
    },
  };
}
