// 참가자 쪽 Firestore 접근
import { signInAnonymously } from 'firebase/auth';
import {
  collection, deleteDoc, deleteField, doc, getDoc, getDocFromServer, getDocs, runTransaction,
  serverTimestamp, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore';
import { connect } from '../firebase';
import { shuffle, type Claim, type Condition, type Initial, type Msg, type PublicAnswer, type Answer } from '../logic';

export type Status = 'instructions' | 'initial' | 'assign' | 'rounds' | 'check' | 'trust' | 'communication' | 'comment' | 'debrief' | 'done' | 'withdrawn';
export type Step = 'discuss' | 'private' | 'public' | 'ratings';
export interface Trial {
  claimId: string;
  step: Step | 'done';
  startedAt: number;
  followStartAt?: number;
  discussEndAt?: number;
  private?: { answer: Answer; confidence: number; at: number };
  public?: { answer: PublicAnswer; at: number };
  ratings?: Record<string, number>;
}
export interface Participant {
  isTest: boolean;
  code: string;
  status: Status;
  contentVersion: string;
  order: string[];
  initial: Initial[];
  claimIds?: string[];
  slot?: number;
  condition?: Condition;
  round: number;
  trials: Record<string, Trial>;
  manipulationCheck?: string;
  trust?: Record<string, number>;
  communication?: Record<string, number>;
  comment?: string;
  exitedEarly?: boolean;
  dataChoice?: 'keep' | 'withdraw';
}
export interface PublicConfig { studyOpen: boolean; claimIds: string[]; contentVersion: string; researcher?: string; contact?: string; irb?: string }
export interface Question { id: string; text: string; low?: string; high?: string }
export interface Surveys { round: Question[]; trust: Question[]; communication: Question[] }

export type Store = ReturnType<typeof createStore>;

export function createStore(isTest: boolean, forced: Condition | null) {
  const { auth, db } = connect(isTest ? 'test' : 'main');
  const uid = () => auth.currentUser!.uid;
  const me = () => doc(db, 'participants', uid());
  const read = async <T,>(db: Firestore, col: string, id: string) => (await getDoc(doc(db, col, id))).data() as T;

  /** 여러 명이 동시에 배정받으면 밀린 쪽은 규칙에서 거절되므로, 잠시 뒤 다시 시도한다. */
  async function claimSlot(): Promise<number> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await runTransaction(db, async (tx) => {
          const mine = (await tx.get(me())).data() as Participant;
          if (mine.slot !== undefined) return mine.slot;
          const counter = doc(db, 'config', 'counter');
          const next = (await tx.get(counter)).data()!.next as number;
          tx.update(counter, { next: next + 1 });
          tx.update(me(), { slot: next });
          return next;
        });
      } catch (e) {
        if (attempt >= 7) throw e;
        await new Promise((r) => setTimeout(r, 200 + Math.random() * 400 * (attempt + 1)));
      }
    }
  }

  return {
    db,
    isTest,
    me,
    async signIn() {
      await auth.authStateReady();
      if (!auth.currentUser) await signInAnonymously(auth);
    },
    async signOut() { await auth.signOut(); },
    publicConfig: () => read<PublicConfig>(db, 'config', 'public'),
    surveys: () => read<Surveys>(db, 'config', 'surveys'),
    claim: (id: string) => read<Claim>(db, 'claims', id),
    answer: (id: string) => read<{ truth: boolean; evidence: string; source: string }>(db, 'answerKey', id),
    closing: async (c: Condition) => (await read<{ closing: string }>(db, 'moderator', c)).closing,

    async join(config: PublicConfig) {
      const p = {
        isTest,
        code: Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join(''),
        status: 'instructions' as Status,
        contentVersion: config.contentVersion,
        order: shuffle(config.claimIds),
        initial: [],
        round: 0,
        trials: {},
      };
      await setDoc(me(), { ...p, createdAt: serverTimestamp(), consentedAt: serverTimestamp() });
    },

    /** 테스트 전용: 동의·사전 판단·점검을 건너뛰고 첫 토론으로 간다. */
    async demo(config: PublicConfig) {
      if (!isTest) return;
      const existing = await getDocFromServer(me());
      if (existing.exists()) {
        // 다른 조건의 링크를 열었으면 새 테스트로 시작한다.
        if (!forced || existing.data().condition === forced) return;
        await auth.signOut();
        await signInAnonymously(auth);
      }
      await this.join(config);
      const p = (await getDocFromServer(me())).data() as Participant;
      const claimIds = p.order.slice(0, 3);
      const initial: Initial[] = claimIds.map((claimId) => ({ claimId, answer: Math.random() < 0.5 ? 'true' : 'false', lean: null, confidence: 4, reason: '(demo)', at: Date.now() }));
      await this.update({ initial, claimIds, status: 'assign' });
      await this.assign();
    },

    update: (patch: Record<string, unknown>) => updateDoc(me(), { ...patch, updatedAt: serverTimestamp() }),

    /** 조건 배정. 새로고침해도 같은 슬롯·조건이 유지된다. */
    async assign() {
      const p = (await getDocFromServer(me())).data() as Participant;
      if (!p.condition) {
        let condition: Condition;
        if (isTest) {
          condition = forced ?? shuffle<Condition>(['neutral', 'pro_participant', 'pro_debater'])[0];
        } else {
          const slot = p.slot ?? (await claimSlot());
          condition = (await read<{ condition: Condition }>(db, 'slots', String(slot))).condition;
        }
        await updateDoc(me(), { condition, assignedAt: serverTimestamp() });
      }
      await updateDoc(me(), {
        status: 'rounds',
        round: 0,
        'trials.t0': { claimId: p.claimIds![0], step: 'discuss', startedAt: Date.now() },
      });
    },

    messagesRef: () => collection(db, 'participants', uid(), 'messages'),
    /** 문서 id가 정해져 있어 같은 발화가 두 번 저장되지 않는다. */
    send: (m: Msg) => setDoc(doc(db, 'participants', uid(), 'messages', `t${m.trial}_${String(m.seq).padStart(3, '0')}`), { ...m, at: serverTimestamp() }),

    /** 데이터 철회: 대화와 응답을 삭제하고 빈 기록만 남긴다. */
    async withdraw() {
      const msgs = await getDocs(collection(db, 'participants', uid(), 'messages'));
      await Promise.all(msgs.docs.map((d) => deleteDoc(d.ref)));
      const gone = ['order', 'initial', 'claimIds', 'trials', 'manipulationCheck', 'trust', 'communication', 'comment'];
      await updateDoc(me(), { ...Object.fromEntries(gone.map((k) => [k, deleteField()])), status: 'withdrawn', dataChoice: 'withdraw', updatedAt: serverTimestamp() });
    },
  };
}
