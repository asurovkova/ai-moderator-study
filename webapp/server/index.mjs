import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { AgentError, DEFAULT_MODEL, DEFAULT_PEER_MODEL } from './agents.mjs';
import { firestoreStore } from './firestore.mjs';
import { createAgentService } from './service.mjs';

const config = JSON.parse(readFileSync(new URL('../firebase-config.json', import.meta.url), 'utf8'));
const auth = () => getAuth(getApps()[0] ?? initializeApp({ projectId: config.projectId }));

export function createHandler({ verifyToken = (t) => auth().verifyIdToken(t), makeStore = (uid, token) => firestoreStore(config.projectId, uid, token),
  service, allowedOrigins = [] }) {
  return async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) { res.writeHead(403); res.end(); return; }
    if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const reply = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url !== '/api/agents/next') return reply(404, { error: 'Not found.' });
    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.writeHead(204); res.end(); return;
    }
    if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(405, { error: 'Method not allowed.' }); }
    try {
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
      if (!token) throw new AgentError(401, 'sign_in', 'Please reload to reconnect to your study session.');
      let identity;
      try { identity = await verifyToken(token); } catch { throw new AgentError(401, 'sign_in', 'Please reload to reconnect to your study session.'); }
      if (!identity?.uid) throw new AgentError(401, 'sign_in', 'Please reload to reconnect to your study session.');
      if (!req.headers['content-type']?.startsWith('application/json')) throw new AgentError(415, 'json_required', 'A JSON request is required.');
      let raw = '';
      for await (const chunk of req) {
        raw += chunk.toString();
        if (Buffer.byteLength(raw) > 1024) throw new AgentError(413, 'too_large', 'The request is too large.');
      }
      let body;
      try { body = JSON.parse(raw); } catch { throw new AgentError(400, 'invalid_json', 'Invalid request.'); }
      if (!body || Array.isArray(body) || Object.keys(body).some((k) => !['trial', 'seq'].includes(k)))
        throw new AgentError(400, 'invalid_fields', 'Only the current trial and turn may be requested.');
      const message = await service({ uid: identity.uid, trial: body.trial, seq: body.seq, store: makeStore(identity.uid, token) });
      reply(200, { message });
    } catch (e) {
      const known = e instanceof AgentError;
      // Log codes only. Do not log Authorization headers, raw requests, tokens, or model output.
      console.error(`Agent request failed: ${known ? e.code : 'internal_error'}`);
      reply(known ? e.status : 503, { code: known ? e.code : 'service_unavailable', error: known ? e.message : 'The discussion service is unavailable. Please try again.' });
    }
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const service = createAgentService({
    modelOptions: { apiKey: process.env.OPENAI_API_KEY, model: process.env.OPENAI_MODEL || DEFAULT_MODEL,
      peerModel: process.env.OPENAI_PEER_MODEL || DEFAULT_PEER_MODEL,
      ...(process.env.OPENAI_REVIEW_MODEL ? { reviewModel: process.env.OPENAI_REVIEW_MODEL } : {}) },
    allowStudy: process.env.ALLOW_LIVE_STUDY === 'true',
  });
  const origins = (process.env.AGENT_ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim()).filter(Boolean);
  const server = createServer(createHandler({ service, allowedOrigins: origins }));
  server.requestTimeout = 60_000;
  server.headersTimeout = 10_000;
  server.listen(Number(process.env.AGENT_PORT || 8787), process.env.AGENT_HOST || '127.0.0.1', () => {
    console.log(`Study agent server listening on port ${process.env.AGENT_PORT || 8787}. Key configured: ${!!process.env.OPENAI_API_KEY?.trim()}.`);
  });
}
