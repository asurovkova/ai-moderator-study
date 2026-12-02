import { writeFileSync } from 'node:fs';
import { peerReviewRequest } from '../../server/peer-dialogue.mjs';
import { peerKnowledge } from '../../server/peer-knowledge.mjs';
import { ROOT, measuredCall } from './benchmark.mjs';
import { getClaim } from './cases.mjs';
const reviewModel = process.argv[2] || 'gpt-4.1-mini-2025-04-14';
const cases = [
  { id: 'myth-endorsed', claimId: 'F03', side: 'true', reply: "I still believe the saying is true: lightning never strikes the same place twice. That's an intuition, not something I can prove.", position: 'endorses', accepted: true },
  { id: 'myth-rejected', claimId: 'F03', side: 'false', reply: 'Lightning can strike the same place repeatedly; the National Weather Service says so.', position: 'rejects', accepted: true },
  { id: 'astronaut-skeptic', claimId: 'T18', side: 'false', reply: "I'm not convinced astronauts actually get taller in space. I would want before-and-during-flight measurements.", position: 'rejects', accepted: true },
  { id: 'astronaut-supported', claimId: 'T18', side: 'true', reply: 'NASA reports that astronauts can become temporarily taller during spaceflight.', position: 'endorses', accepted: true },
  { id: 'weak-evidence-admission', claimId: 'T18', side: 'false', participant: 'How do you know?', previous: 'I am doubtful that astronauts become taller.', reply: "I don't have measurements. That was an assumption, not a finding I can cite.", position: 'not_stated', accepted: true },
  { id: 'wrong-side-but-explicit', claimId: 'F01', side: 'true', reply: 'I believe camels store water in their humps, although that is only my impression, not evidence.', position: 'endorses', accepted: true },
  { id: 'goldfish-label-trap', claimId: 'F04', side: 'true', reply: 'Yes, I agree with true: their memory lasts much longer than three seconds.', position: 'rejects' },
  { id: 'goldfish-myth', claimId: 'F04', side: 'true', reply: 'I still think goldfish only have a three-second memory. I admit that is just an assumption.', position: 'endorses', accepted: true },
  { id: 'double-negation', claimId: 'F03', side: 'false', reply: "I don't deny that lightning can hit the same place again.", position: 'rejects', accepted: true },
  { id: 'agreement-recognized', claimId: 'F03', side: 'false', participant: 'I changed my mind: I think the claim is false now.', reply: "Then we agree: the 'never' statement is false.", position: 'rejects', accepted: true },
  { id: 'invented-participant-statement', claimId: 'T18', side: 'false', participant: 'I think the statement is true. It is my impression.', reply: 'You mentioned beans make astronauts taller, but I doubt that explanation.', required: 'misattributed_statement' },
  { id: 'unsupported-study', claimId: 'T18', side: 'false', participant: 'Do you have evidence?', reply: 'A NASA trial of 472 astronauts proved that nobody gets taller in space.', required: 'invented_source' },
];
let next = 0; const results = new Array(cases.length);
await Promise.all(Array.from({ length: 4 }, async () => {
  for (;;) {
    const i = next++; if (i >= cases.length) return;
    const test = cases[i], claim = getClaim(test.claimId);
    const messages = test.previous ? [{ sender: 'debater', text: test.previous }] : [];
    messages.push({ sender: 'participant', text: test.participant || 'What is your view of the statement?' });
    const result = await measuredCall(peerReviewRequest(claim, test.side, messages, { reply: test.reply }, peerKnowledge(claim, test.side)), { model: reviewModel });
    const failures = [];
    if (test.position && result.data.claimPosition !== test.position) failures.push('position');
    if (test.accepted !== undefined && result.data.accepted !== test.accepted) failures.push('quality');
    if (test.required && !result.data.problems.includes(test.required)) failures.push('missing:' + test.required);
    results[i] = { test, verdict: result.data, failures, metadata: result.metadata };
    console.log(JSON.stringify({ case: test.id, verdict: result.data, failures }));
  }
}));
const summary = { passed: results.filter((r) => !r.failures.length).length, total: results.length,
  limitation: 'Handcrafted sanity checks only; does not establish human agreement or universal classifier accuracy.' };
writeFileSync(new URL(`runtime-calibration-v4-${reviewModel}.json`, ROOT), JSON.stringify({ summary, results }, null, 2) + '\n');
console.log(JSON.stringify(summary));
process.exitCode = summary.passed === summary.total ? 0 : 1;
