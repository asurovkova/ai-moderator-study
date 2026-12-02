// 관리자 계정으로 콘텐츠와 배정 목록을 Firestore에 올린다.
//   node scripts/seed.mjs                콘텐츠 갱신 (배정 목록은 없을 때만 생성)
//   node scripts/seed.mjs --reset-slots  배정 목록을 새로 만든다 (파일럿 → 본 실험 전환용)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, getDoc, writeBatch, runTransaction, setDoc } from 'firebase/firestore';
import { blockList, recruitmentBlock, recruitmentBlockSize } from './blocks.mjs';

const path = (p) => new URL(`../${p}`, import.meta.url);
const read = (p) => readFileSync(path(p), 'utf8');
const config = JSON.parse(read('firebase-config.json'));
const reviewed = JSON.parse(read('content/reviewed-claims.json'));
const reviewOnly = process.argv.includes('--reviewed-answer-keys');
const prepareRecruitment = process.argv.includes('--prepare-recruitment');
const recruitment = JSON.parse(read('content/recruitment-plan.json'));
const requested = process.argv.find((arg) => arg.startsWith('--participants='));
const capacity = requested ? Number(requested.slice('--participants='.length)) : recruitment.defaultParticipants;
if (prepareRecruitment && (!Number.isSafeInteger(capacity) || capacity < recruitmentBlockSize || capacity % recruitmentBlockSize !== 0))
  throw new Error(`Set --participants to a positive multiple of ${recruitmentBlockSize}.`);
if (prepareRecruitment && reviewOnly) throw new Error('Run recruitment preparation and answer-key updates separately.');
const email = `researcher@${config.projectId}.web.app`;
const app = initializeApp(config);
const auth = getAuth(app);

// 1) 관리자 계정
let password;
if (existsSync(path('ADMIN_LOGIN.txt'))) {
  password = read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1];
  await signInWithEmailAndPassword(auth, email, password);
} else {
  if (reviewOnly || prepareRecruitment) throw new Error('The existing researcher login is required.');
  password = randomBytes(12).toString('base64url');
  await createUserWithEmailAndPassword(auth, email, password);
  writeFileSync(path('ADMIN_LOGIN.txt'), `url: https://${config.projectId}.web.app/admin\npassword: ${password}\n`, { mode: 0o600 });
}
if (reviewOnly) {
  const db = getFirestore(app);
  const originals = await Promise.all(Object.keys(reviewed).map(async (id) => ({
    id,
    claim: (await getDoc(doc(db, 'claims', id))).data(),
    previous: (await getDoc(doc(db, 'answerKey', id))).data(),
  })));
  if (originals.some(({ id, claim, previous }) => claim?.text !== reviewed[id].text || previous?.truth !== reviewed[id].truth))
    throw new Error('Reviewed wording or truth differs from the hosted study. Review the content before publishing.');
  const batch = writeBatch(db);
  for (const [id, { truth, evidence, source, sourceUrl }] of Object.entries(reviewed))
    batch.set(doc(db, 'answerKey', id), { truth, evidence, source, sourceUrl }, { merge: true });
  await batch.commit();
  console.log(`Updated ${originals.length} reviewed debrief answers.`);
  process.exit(0);
}
if (prepareRecruitment) {
  const db = getFirestore(app);
  const publicRef = doc(db, 'config', 'public');
  const reserve = Object.keys(reviewed).filter((id) => !recruitment.claimIds.includes(id));
  if (recruitment.claimIds.length !== 3 || new Set(recruitment.claimIds).size !== 3
    || recruitment.claimIds.some((id) => !reviewed[id])) throw new Error('Choose three distinct reviewed claims.');
  let prepared = 0;
  while (prepared < capacity) {
    prepared = await runTransaction(db, async (tx) => {
      const pub = (await tx.get(publicRef)).data();
      if (!Array.isArray(pub?.claimIds) || [...recruitment.claimIds, ...reserve].some((id) => !pub.claimIds.includes(id)))
        throw new Error('Seed the reviewed claim content before preparing recruitment.');
      const current = pub.recruitment;
      if (current && (current.version !== recruitment.version || JSON.stringify(current.claimIds) !== JSON.stringify(recruitment.claimIds)))
        throw new Error('A different recruitment schedule is already published.');
      const existing = current?.capacity ?? 0;
      if (existing >= capacity) return existing;
      for (const assignment of recruitmentBlock(existing + 1, recruitment.claimIds, reserve)) {
        tx.set(doc(db, 'recruitmentAssignments', String(assignment.participantNumber)), { ...assignment, version: recruitment.version });
      }
      tx.update(publicRef, { recruitment: { version: recruitment.version, claimIds: recruitment.claimIds, capacity: existing + recruitmentBlockSize } });
      return existing + recruitmentBlockSize;
    });
  }
  console.log(`Prepared ${prepared} participant numbers in completed assignment blocks.`);
  process.exit(0);
}
writeFileSync(path('firestore.rules'), read('firestore.rules.template').replace('__ADMIN_UID__', auth.currentUser.uid));
if (process.argv.includes('--account-only')) { console.log('admin account ready, rules generated'); process.exit(0); }

// 2) 콘텐츠
const db = getFirestore(app);
const claims = JSON.parse(read('content/claims.json'));
const surveys = JSON.parse(read('content/surveys.json'));
const version = createHash('sha256').update(read('content/claims.json') + read('content/surveys.json') + read('content/moderator.json')
  + read('content/reviewed-claims.json') + read('content/factual-protocol.json') + read('src/logic.ts')).digest('hex').slice(0, 8);

let batch = writeBatch(db);
for (const c of claims) {
  const side = ([opening, f1, f2, f3, summary]) => ({ opening, followUps: [f1, f2, f3], summary });
  batch.set(doc(db, 'claims', c.id), { id: c.id, text: c.text, sides: { true: side(c.true), false: side(c.false) } });
  const check = reviewed[c.id];
  batch.set(doc(db, 'answerKey', c.id), { truth: c.truth, evidence: check?.evidence ?? c.evidence,
    source: check?.source ?? c.source, ...(check ? { sourceUrl: check.sourceUrl } : {}), textKo: c.textKo ?? '' });
}
const closings = JSON.parse(read('content/moderator.json'));
for (const [k, closing] of Object.entries(closings)) batch.set(doc(db, 'moderator', k), { closing });
batch.set(doc(db, 'config', 'surveys'), surveys);
await batch.commit();

const pub = await getDoc(doc(db, 'config', 'public'));
await setDoc(doc(db, 'config', 'public'), {
  ...(pub.exists() ? {} : { studyOpen: false, researcher: '', contact: '', irb: '' }),
  claimIds: claims.map((c) => c.id),
  contentVersion: version,
}, { merge: true });

// 3) 배정 목록
const counter = await getDoc(doc(db, 'config', 'counter'));
if (!counter.exists() || process.argv.includes('--reset-slots')) {
  const list = blockList(600);
  // 기존 참가자와 겹치지 않도록 새 목록은 이어지는 번호에서 시작한다.
  const start = counter.exists() ? counter.data().next + 1000 : 0;
  for (let i = 0; i < list.length; i += 400) {
    batch = writeBatch(db);
    list.slice(i, i + 400).forEach((condition, j) => batch.set(doc(db, 'slots', String(start + i + j)), { condition }));
    await batch.commit();
  }
  await setDoc(doc(db, 'config', 'counter'), { next: start });
  console.log(`배정 목록 생성: ${list.length}개, 시작 번호 ${start}`);
}
console.log(`업로드 완료: 주장 ${claims.length}개, contentVersion ${version}`);
process.exit(0);
