// 주장 데이터 검사: 형식, 참/거짓 개수, 양측 분량 균형
import { existsSync, readFileSync } from 'node:fs';

const claims = JSON.parse(readFileSync(new URL('../content/claims.json', import.meta.url)));
const surveys = JSON.parse(readFileSync(new URL('../content/surveys.json', import.meta.url)));
const literatureSurveys = JSON.parse(readFileSync(new URL('../content/literature-surveys.json', import.meta.url)));
const recruitment = JSON.parse(readFileSync(new URL('../content/recruitment-plan.json', import.meta.url)));
const { recruitmentBlockSize } = await import('../src/study/recruitment.mjs');
const protocol = JSON.parse(readFileSync(new URL('../content/factual-protocol.json', import.meta.url)));
const reviewed = JSON.parse(readFileSync(new URL('../content/reviewed-claims.json', import.meta.url)));
const errors = [];
const ids = new Set();
for (const c of claims) {
  if (ids.has(c.id)) errors.push(`${c.id}: 중복 id`);
  ids.add(c.id);
  if (typeof c.truth !== 'boolean' || !c.text || !c.evidence) errors.push(`${c.id}: 필수 항목 누락`);
  for (const s of ['true', 'false']) if (c[s]?.length !== 5) errors.push(`${c.id}.${s}: [첫 주장, 후속1, 후속2, 후속3, 요약] 5개가 필요`);
  // 첫 주장 + 후속 3개 + 요약의 단어 수 차이
  const words = (s) => (c[s] ?? []).join(' ').split(/\s+/).length;
  const [a, b] = [words('true'), words('false')];
  if (Math.abs(a - b) / Math.max(a, b) > 0.3) errors.push(`${c.id}: 양측 분량 차이 과다 (${a} vs ${b} 단어)`);
}
if (claims.length < 3) errors.push('주장이 3개 미만');
const reviewedIds = protocol.reviewedClaimIds;
if (!recruitment.version || recruitment.claimIds.length !== 3 || new Set(recruitment.claimIds).size !== 3
  || recruitment.claimIds.some((id) => !reviewedIds.includes(id)) || !Number.isInteger(recruitment.defaultParticipants)
  || recruitment.defaultParticipants < recruitmentBlockSize || recruitment.defaultParticipants % recruitmentBlockSize !== 0
  || recruitment.expandedParticipants <= recruitment.defaultParticipants || recruitment.expandedParticipants % recruitmentBlockSize !== 14)
  errors.push('Recruitment requires three distinct reviewed claims and a whole number of assignment blocks.');
if (new Set(reviewedIds).size !== reviewedIds.length || reviewedIds.length < 3
  || Object.keys(reviewed).length !== reviewedIds.length
  || reviewedIds.filter((id) => reviewed[id]?.truth === true).length * 2 !== reviewedIds.length)
  errors.push('Reviewed factual claims need a unique and balanced list of true and false items.');
for (const id of reviewedIds) {
  const entry = reviewed[id];
  const original = claims.find((c) => c.id === id);
  if (!entry || !original || entry.truth !== original.truth || entry.text !== original.text
    || !entry.sourceUrl?.startsWith('https://') || !entry.evidence || !entry.assumption || !entry.scope)
    errors.push(`Reviewed factual claim ${id} lacks a matching study item or complete evidence brief.`);
}
if (surveys.trust.length !== 12) errors.push('신뢰 문항은 12개');
if (surveys.communication.length !== 11) errors.push('의사소통 문항은 11개');
const revisedItems = [...literatureSurveys.trust, ...literatureSurveys.communication];
const surveyIds = [...surveys.trust, ...surveys.communication, ...revisedItems].map((item) => item.id);
if (!literatureSurveys.version || literatureSurveys.trust.length !== 12 || literatureSurveys.communication.length !== 11
  || new Set(surveyIds).size !== surveyIds.length || revisedItems.some((item) => !item.text))
  errors.push('The literature-based surveys need a version and 23 complete items with distinct IDs.');
for (const [dimension, count] of [['clarity', 5], ['responsiveness', 3], ['comfort', 3]]) {
  if (literatureSurveys.communication.filter((item) => item.dimension === dimension).length !== count)
    errors.push(`Unexpected item count for the communication ${dimension} subscale.`);
}
const { allClips, SOUND_CHECK } = await import('./clips.mjs');
const missing = [...allClips().keys()].filter((f) => !existsSync(new URL(`../public/audio/${f}`, import.meta.url)));
if (missing.length) errors.push(`음성 녹음 ${missing.length}개 없음: README의 '음성' 참고`);
if (!readFileSync(new URL('../src/study/SoundCheck.tsx', import.meta.url), 'utf8').includes(SOUND_CHECK)) errors.push('SoundCheck 문장이 녹음 목록과 다름');

if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`content OK: 주장 ${claims.length}개 (참 ${claims.filter((c) => c.truth).length}, 거짓 ${claims.filter((c) => !c.truth).length})`);
console.log(`Reviewed live pool: ${reviewedIds.length} items`);
