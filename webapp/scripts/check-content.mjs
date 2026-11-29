// 주장 데이터 검사: 형식, 참/거짓 개수, 양측 분량 균형
import { readFileSync } from 'node:fs';

const claims = JSON.parse(readFileSync(new URL('../content/claims.json', import.meta.url)));
const surveys = JSON.parse(readFileSync(new URL('../content/surveys.json', import.meta.url)));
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
if (surveys.trust.length !== 12) errors.push('신뢰 문항은 12개');
if (surveys.communication.length !== 11) errors.push('의사소통 문항은 11개');
if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
console.log(`content OK: 주장 ${claims.length}개 (참 ${claims.filter((c) => c.truth).length}, 거짓 ${claims.filter((c) => !c.truth).length})`);
