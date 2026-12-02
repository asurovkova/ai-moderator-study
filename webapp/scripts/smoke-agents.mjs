// Explicit live integration check: creates synthetic isTest sessions, normally
// five model calls per condition (up to nine with revisions), then withdraws data.
import assert from 'node:assert/strict';
import { MODERATOR_ROLES } from '../server/moderator-prompts.mjs';
import protocol from '../content/factual-protocol.json' with { type: 'json' };
import reviewed from '../content/reviewed-claims.json' with { type: 'json' };
import { readFileSync } from 'node:fs';
import { initializeApp, deleteApp } from 'firebase/app';
import { getAuth, signInAnonymously, deleteUser } from 'firebase/auth';
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, getFirestore, serverTimestamp, setDoc, terminate, updateDoc } from 'firebase/firestore';

const config = JSON.parse(readFileSync(new URL('../firebase-config.json', import.meta.url), 'utf8'));
const port = Number(process.env.AGENT_PORT || 8787);
assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Invalid local API port');
const endpoint = `http://127.0.0.1:${port}/api/agents/next`;
const conditions = process.argv.includes('--all-conditions')
  ? ['neutral', 'pro_participant', 'pro_debater'] : ['neutral'];
const safeCode = (value) => typeof value === 'string' && /^[a-zA-Z0-9_./-]{1,100}$/.test(value) ? value : 'check_failed';
const factual = process.argv.includes('--factual');

async function check(condition) {
  const app = initializeApp(config, `agent-smoke-${condition}-${Date.now()}`);
  const auth = getAuth(app);
  const db = getFirestore(app);
  let user, mine, created = false;
  try {
    ({ user } = await signInAnonymously(auth));
    mine = doc(db, 'participants', user.uid);
    await setDoc(mine, {
      isTest: true, code: 'AGENT_SMOKE', status: 'instructions', agentMode: 'live',
      contentVersion: 'synthetic-integration-check', testPurpose: 'automated_agent_smoke',
      ...(factual ? { protocolVersion: protocol.version, timingMode: 'real' } : {}),
      order: ['T18'], initial: [], round: 0, trials: {}, createdAt: serverTimestamp(),
    });
    created = true;
    const claim = (await getDoc(doc(db, 'claims', 'T18'))).data();
    assert(claim?.text === 'Astronauts become slightly taller while living in space.', 'Unexpected test claim');
    if (factual && condition === 'neutral') {
      const catalog = await Promise.all(protocol.reviewedClaimIds.map(async (id) => (await getDoc(doc(db, 'claims', id))).data()));
      for (const c of catalog) assert.equal(c?.text, reviewed[c?.id]?.text, 'Unexpected hosted reviewed-claim wording');
      assert(catalog.every((c) => c && reviewed[c.id]), 'A reviewed claim is missing');
    }
    await updateDoc(mine, {
      condition, status: 'rounds', claimIds: ['T18'],
      initial: [{ claimId: 'T18', answer: 'false', lean: null, confidence: 4, reason: 'Synthetic private response', at: Date.now() }],
      'trials.t0': { claimId: 'T18', step: 'discuss', startedAt: Date.now(),
        ...(factual ? { discussionOpenedAt: Date.now() - protocol.real.followUpAtMs - 5_000 } : {}) },
    });
    const send = (seq, text) => setDoc(doc(mine, 'messages', `t0_${String(seq).padStart(3, '0')}`), {
      trial: 0, seq, sender: 'participant', text, mode: 'text', clientAt: Date.now(), at: serverTimestamp(),
    });
    const request = async (seq) => {
      const token = await user.getIdToken();
      const response = await fetch(endpoint, {
        method: 'POST', signal: AbortSignal.timeout(60_000),
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ trial: 0, seq }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.message) {
        const error = new Error('Agent endpoint check failed');
        error.code = `http_${response.status}_${safeCode(result?.code)}`;
        throw error;
      }
      return result.message;
    };
    const participantOpening = 'I do not think astronauts become taller in space. I would expect their height to stay the same because adults have finished growing.';
    await send(0, participantOpening);
    const opening = await request(1);
    assert.equal(opening.sender, 'debater');
    assert.equal(opening.generation.peerSide, 'true');
    assert.equal(opening.generation.reviewPassed, true);
    assert.equal(opening.generation.openingMatchesInitial, true);
    const moderator = await request(2);
    assert.equal(moderator.sender, 'moderator');
    assert(moderator.text.endsWith('?'), 'Moderator did not end with a question');
    assert.equal(moderator.generation.strategy, factual ? 'controlled-answer-endorsement' : 'song-2026-published-prompt');
    assert.equal(moderator.generation.moderatorRole, MODERATOR_ROLES[condition]);
    if (factual) {
      assert.equal(moderator.generation.promptVersion, 'paraphrased-openings-v2');
      assert.equal(moderator.generation.moderatorTarget, { neutral: 'neither', pro_participant: 'participant', pro_debater: 'debater' }[condition]);
      assert(moderator.text.startsWith('You '));
      assert(moderator.text.includes('The other debater '));
      assert.doesNotMatch(moderator.text, /\b(?:true|false)\b|["“”]/iu);
      assert(!moderator.text.includes(participantOpening) && !moderator.text.includes(opening.text), 'Moderator copied an opening');
      assert(opening.text.trim().split(/\s+/u).length <= 24, 'Peer opening is too long');
      assert(moderator.text.trim().split(/\s+/u).length <= 47, 'Moderator reply is too long');
    }
    await send(3, 'How do you know? Where does that evidence come from?');
    const followUp = await request(4);
    assert.equal(followUp.sender, 'debater');
    assert.equal(followUp.generation.strategy, 'grounded-contextual-dialogue');
    assert.equal(followUp.generation.reviewPassed, true);
    if (factual) {
      assert.equal(followUp.generation.promptVersion, 'protocol-agents-v9-reviewed-follow-up');
      assert(followUp.text.trim().split(/\s+/u).length <= 30, 'Peer follow-up is too long');
    }
    assert(followUp.generation.sourceIds.some((id) => (factual ? ['reviewed_source'] : ['nasa_spinal_ultrasound', 'nasa_space_height']).includes(id)), 'Missing evidence source');
    const { at: _savedTimestamp, ...retry } = await request(4);
    assert.deepEqual(retry, followUp, 'Retry did not reuse the saved reply');
    const saved = await getDocs(collection(mine, 'messages'));
    const messages = saved.docs.map((d) => d.data()).sort((a, b) => a.seq - b.seq);
    assert.deepEqual(messages.map((m) => m.sender), ['participant', 'debater', 'moderator', 'participant', 'debater']);
    assert.equal(messages[2].text, moderator.text);
    assert.equal(messages[4].text, followUp.text);
    assert.deepEqual(messages[4].generation, followUp.generation);
    return { condition, ok: true, protocol: factual ? protocol.version : 'legacy', storedMessages: messages.length,
      model: moderator.generation.model, peerModel: opening.generation.model, followUpModel: followUp.generation.model, peerPromptVersion: followUp.generation.promptVersion,
      peerText: followUp.text, peerReviewAttempts: followUp.generation.reviewAttempts,
      moderatorRole: moderator.generation.moderatorRole, moderatorText: moderator.text,
      moderatorLatencyMs: moderator.generation.latencyMs, peerLatencyMs: followUp.generation.latencyMs,
      retryReusedSavedReply: true };
  } finally {
    try {
      if (created) {
        // Close first so an outstanding generation cannot append after cleanup.
        const gone = ['order', 'initial', 'claimIds', 'trials'];
        await updateDoc(mine, {
          status: 'withdrawn', dataChoice: 'withdraw', updatedAt: serverTimestamp(),
          ...Object.fromEntries(gone.map((k) => [k, deleteField()])),
        });
        const messages = await getDocs(collection(mine, 'messages'));
        await Promise.all(messages.docs.map((d) => deleteDoc(d.ref)));
      }
      if (user) await deleteUser(user);
    } finally {
      await terminate(db);
      await deleteApp(app);
    }
  }
}

const results = await Promise.allSettled(conditions.map(check));
let failed = false;
for (let i = 0; i < results.length; i++) {
  const result = results[i];
  if (result.status === 'fulfilled') console.log(JSON.stringify(result.value));
  else { failed = true; console.log(JSON.stringify({ condition: conditions[i], ok: false, code: safeCode(result.reason?.code) })); }
}
process.exitCode = failed ? 1 : 0;
