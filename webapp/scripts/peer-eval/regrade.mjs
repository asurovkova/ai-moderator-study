// Fixed hash sample, independent new judge calls. Still the same model family, not human validation.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { ROOT, measuredCall, judgeRequest } from './benchmark.mjs';
import { getClaim } from './cases.mjs';
const files = readdirSync(ROOT).filter((f) => /^screen-.*-r0\.json$/.test(f));
const all = files.map((f) => ({ file: f, data: JSON.parse(readFileSync(new URL(f, ROOT), 'utf8')) }));
const variants = [...new Set(all.map((x) => x.data.variant))];
const sample = variants.flatMap((v) => all.filter((x) => x.data.variant === v && x.data.complete)
  .sort((a, b) => createHash('sha256').update(a.file + 'fixed-regrade-1').digest('hex').localeCompare(createHash('sha256').update(b.file + 'fixed-regrade-1').digest('hex'))).slice(0, 3));
const results = [];
for (const { file, data } of sample) {
  const result = await measuredCall(judgeRequest(data.test, getClaim(data.test.claimId), data.messages, data.turns), { model: 'gpt-4.1-2025-04-14' });
  results.push({ file, original: data.judgment.turns, repeated: result.data, metadata: result.metadata });
  console.log(JSON.stringify({ regraded: file }));
}
const comparisons = results.flatMap((r) => r.original.map((a, i) => {
  const b = r.repeated.turns[i];
  return { stanceAgree: a.stance === b.stance, flagsAgree: [...a.flags].sort().join(',') === [...b.flags].sort().join(','),
    absoluteScoreDifference: ['responsive', 'argument', 'natural'].reduce((n, key) => n + Math.abs(a[key] - b[key]), 0) / 3 };
}));
const n = comparisons.length;
const summary = { sampledDialogues: results.length, sampledTurns: n,
  stanceAgreement: comparisons.filter((x) => x.stanceAgree).length / n,
  exactFlagSetAgreement: comparisons.filter((x) => x.flagsAgree).length / n,
  meanAbsoluteScoreDifference: comparisons.reduce((n, x) => n + x.absoluteScoreDifference, 0) / n,
  limitation: 'Repeatability of this model judge only; does not estimate validity or agreement with humans.' };
writeFileSync(new URL('judge-regrade.json', ROOT), JSON.stringify({ summary, results }, null, 2) + '\n');
console.log(JSON.stringify(summary));
