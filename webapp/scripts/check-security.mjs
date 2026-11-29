// 배포된 보안 규칙 점검: node scripts/check-security.mjs
// 테스트 참가자 1명을 만들어 부정 접근이 거절되는지 확인한다.
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInAnonymously } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, updateDoc, getDocs, collection, serverTimestamp, terminate } from 'firebase/firestore';

const config = JSON.parse(readFileSync(new URL('../firebase-config.json', import.meta.url)));
const app = initializeApp(config);
const db = getFirestore(app);
const { user } = await signInAnonymously(getAuth(app));
const me = doc(db, 'participants', user.uid);
let failed = 0;
async function expect(allowed, name, fn) {
  let ok = true;
  try { await fn(); } catch (e) { if (e.code !== 'permission-denied') throw e; ok = false; }
  if (ok !== allowed) failed++;
  console.log(`${ok === allowed ? 'PASS' : 'FAIL'}  ${name} → ${ok ? '허용' : '거절'}`);
}
const open = (await getDoc(doc(db, 'config', 'public'))).data().studyOpen;
const base = { status: 'instructions', code: 'CHECK', initial: [], trials: {}, round: 0, createdAt: serverTimestamp() };

await expect(false, '동의 전 주장 읽기', () => getDoc(doc(db, 'claims', 'F01')));
if (!open) await expect(false, '모집 닫힘 상태에서 본 참가', () => setDoc(me, { ...base, isTest: false }));
await expect(false, '조건을 미리 정해 참가', () => setDoc(me, { ...base, isTest: true, condition: 'neutral' }));
await expect(true, '테스트 참가', () => setDoc(me, { ...base, isTest: true }));
await expect(true, '동의 후 주장 읽기', () => getDoc(doc(db, 'claims', 'F01')));
await expect(false, '디브리핑 전 정답 읽기', () => getDoc(doc(db, 'answerKey', 'F01')));
await expect(false, '배정 전 중재자 문장 읽기', () => getDoc(doc(db, 'moderator', 'neutral')));
await expect(false, '주장 전체 목록', () => getDocs(collection(db, 'claims')));
await expect(false, '다른 참가자 목록', () => getDocs(collection(db, 'participants')));
await expect(false, '다른 참가자 문서', () => getDoc(doc(db, 'participants', 'someone-else')));
await expect(false, '배정 슬롯 훔쳐보기', () => getDoc(doc(db, 'slots', '0')));
await expect(false, '본 데이터로 위장', () => updateDoc(me, { isTest: false }));
await expect(false, '모집 상태 변경', () => setDoc(doc(db, 'config', 'public'), { studyOpen: true }, { merge: true }));
await expect(false, '콘텐츠 수정', () => setDoc(doc(db, 'claims', 'F01'), { text: 'x' }));
await expect(false, '배정 순번 조작', () => setDoc(doc(db, 'config', 'counter'), { next: 0 }));
await expect(true, '조건 설정(테스트)', () => updateDoc(me, { condition: 'neutral' }));
await expect(false, '조건 바꾸기', () => updateDoc(me, { condition: 'pro_debater' }));
await expect(false, '다른 조건 문장 읽기', () => getDoc(doc(db, 'moderator', 'pro_debater')));
await expect(true, '디브리핑 이동', () => updateDoc(me, { status: 'debrief' }));
await expect(true, '디브리핑 후 정답 읽기', () => getDoc(doc(db, 'answerKey', 'F01')));
await expect(false, '정답을 본 뒤 응답 단계로 복귀', () => updateDoc(me, { status: 'rounds' }));

await terminate(db);
console.log(failed ? `실패 ${failed}건` : '모두 통과');
process.exit(failed ? 1 : 0);
