// Explicit paid API evaluation using synthetic participant messages only.
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { generateBot, PROMPT_VERSION, DEFAULT_PEER_MODEL } from '../server/agents.mjs';

const raw = JSON.parse(readFileSync(new URL('../content/claims.json', import.meta.url), 'utf8'));
const modelOptions = { apiKey: process.env.OPENAI_API_KEY, peerModel: process.env.OPENAI_PEER_MODEL || DEFAULT_PEER_MODEL };
const sideScript = (a) => ({ opening: a[0], followUps: a.slice(1, 4), summary: a[4] });
const cases = [
  { id: 'astronaut-skeptic', claimId: 'T18', initial: 'true', peer: 'false', inputs: [
    'Could astronauts gain height because their meals in orbit contain a lot of beans?',
    'Could it be a combination of diet and the change in gravity?',
    'how do you know?',
    'I still think the conditions in orbit might affect whether they get taller.',
  ] },
  { id: 'astronaut-supported', claimId: 'T18', initial: 'false', peer: 'true', inputs: [
    'I do not think astronauts become taller in space; their height should stay the same.',
    'How do you know? What evidence is that based on?',
  ] },
  { id: 'lightning', claimId: 'F03', initial: 'true', peer: 'false', inputs: [
    'I think the odds are too small for a second strike in the same place.',
    'What do you mean?',
    'So you agree with me?',
  ] },
];

async function run(test) {
  const c = raw.find((c) => c.id === test.claimId);
  const claim = { id: c.id, text: c.text, sides: { true: sideScript(c.true), false: sideScript(c.false) } };
  const messages = [], turns = [];
  for (const input of test.inputs) {
    messages.push({ trial: 0, seq: messages.length, sender: 'participant', text: input, clientAt: Date.now() });
    const result = await generateBot({ claim, context: { participantSide: test.initial, peerSide: test.peer, messages },
      bot: turns.length ? 'debaterFollowUp' : 'debaterOpening', modelOptions });
    assert.equal(result.generation.peerSide, test.peer);
    assert.equal(result.generation.reviewPassed, true);
    assert(result.text.split(/\s+/).length <= 110);
    assert(!turns.some((t) => t.reply === result.text), 'Repeated an identical reply');
    messages.push({ trial: 0, seq: messages.length, clientAt: Date.now(), ...result });
    const turn = { participant: input, reply: result.text, metadata: result.generation };
    turns.push(turn);
    console.log(JSON.stringify({ case: test.id, ...turn }));
  }
  return { case: test.id, claim: claim.text, peerSide: test.peer, turns };
}

const settled = await Promise.allSettled(cases.map(run));
const results = settled.map((r, i) => r.status === 'fulfilled' ? { ok: true, ...r.value }
  : { ok: false, case: cases[i].id, code: /^[\w_.-]+$/.test(r.reason?.code ?? '') ? r.reason.code : 'check_failed' });
if (process.argv.includes('--save')) {
  const output = new URL('../validation/peer-dialogue-v3.json', import.meta.url);
  mkdirSync(new URL('../validation/', import.meta.url), { recursive: true });
  writeFileSync(output, JSON.stringify({ promptVersion: PROMPT_VERSION,
    scope: 'Synthetic live examples checked by a model reviewer; not human-validated and not proof of universal fidelity.', results }, null, 2) + '\n');
}
console.log(JSON.stringify({ passed: results.filter((r) => r.ok).length, total: cases.length }));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
