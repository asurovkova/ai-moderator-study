// 관리 도구
//   node scripts/admin.mjs status     참가자·배정 현황
//   node scripts/admin.mjs open|close 모집 열기/닫기
//   node scripts/admin.mjs wipe --yes 모든 참가자 데이터 삭제 + 배정 순번 초기화 (파일럿 후, 먼저 CSV를 내려받을 것)
import { readFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore, doc, getDoc, setDoc, getDocs, deleteDoc, collection } from 'firebase/firestore';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const config = JSON.parse(read('firebase-config.json'));
const app = initializeApp(config);
await signInWithEmailAndPassword(getAuth(app), `researcher@${config.projectId}.web.app`, read('ADMIN_LOGIN.txt').match(/password: (\S+)/)[1]);
const db = getFirestore(app);
const cmd = process.argv[2];
const people = await getDocs(collection(db, 'participants'));

if (cmd === 'open' || cmd === 'close') await setDoc(doc(db, 'config', 'public'), { studyOpen: cmd === 'open' }, { merge: true });
if (cmd === 'wipe') {
  if (!process.argv.includes('--yes')) { console.log(`참가자 ${people.size}명의 데이터가 삭제됩니다. 실행하려면 --yes`); process.exit(1); }
  for (const p of people.docs) {
    for (const m of (await getDocs(collection(p.ref, 'messages'))).docs) await deleteDoc(m.ref);
    await deleteDoc(p.ref);
  }
  await setDoc(doc(db, 'config', 'counter'), { next: 0 });
}
const now = await getDocs(collection(db, 'participants'));
console.log({
  studyOpen: (await getDoc(doc(db, 'config', 'public'))).data().studyOpen,
  nextSlot: (await getDoc(doc(db, 'config', 'counter'))).data().next,
  participants: now.size,
  main: now.docs.map((d) => d.data()).filter((p) => !p.isTest).map((p) => `${p.slot ?? '-'}:${p.condition ?? '-'}:${p.status}`),
});
process.exit(0);
