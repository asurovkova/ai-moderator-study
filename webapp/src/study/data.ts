// 참가자 쪽 Firestore 접근
import { signInAnonymously } from 'firebase/auth';
import {
  arrayUnion, collection, deleteDoc, deleteField, doc, getDoc, getDocFromServer, getDocs, runTransaction,
  serverTimestamp, setDoc, updateDoc, type Firestore,
} from 'firebase/firestore';
import { connect } from '../firebase';
import { opposite, ROUNDS, shuffle, stanceOf, type AgentMode, type Claim, type Condition, type Initial, type InputMode, type Msg, type PublicAnswer, type Answer, type JointAnswer, type Side } from '../logic';
import protocol from '../../content/factual-protocol.json';
import literatureSurveys from '../../content/literature-surveys.json';

export const AGENT_MODE: AgentMode = import.meta.env.VITE_AGENT_MODE === 'live' ? 'live' : 'scripted';
const agentBase = (import.meta.env.VITE_AGENT_API_BASE ?? '').replace(/\/$/, '');

export type Status = 'instructions' | 'initial' | 'assign' | 'rounds' | 'check' | 'trust' | 'communication' | 'comment' | 'debrief' | 'done' | 'withdrawn';
export type Step = 'discuss' | 'public' | 'publicReveal' | 'joint' | 'private' | 'ratings';
export interface Trial {
  claimId: string;
  step: Step | 'done';
  startedAt: number;
  discussionMode?: InputMode;
  followStartAt?: number;
  discussionOpenedAt?: number;
  moderatorDisplayedAt?: number;
  moderatorDelivered?: boolean;
  discussEndAt?: number;
  private?: { answer: Answer; confidence: number; at: number };
  public?: { answer: PublicAnswer; debaterAnswer?: Side; at: number };
  joint?: { answer: JointAnswer; at: number };
  ratings?: Record<string, number>;
}
export interface Participant {
  isTest: boolean;
  code: string;
  status: Status;
  contentVersion: string;
  surveyVersion?: string;
  agentMode?: AgentMode;
  protocolVersion?: string;
  timingMode?: 'fast' | 'real';
  initialDiscussionMode?: InputMode;
  discussionMode?: InputMode;
  discussionModeChanges?: { mode: InputMode; at: number; round: number | null }[];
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

export type DiscussionWindow = { moderatorAtMs: number; durationMs: number; followUpAtMs?: number };

export function discussionTiming(p: Pick<Participant, 'protocolVersion' | 'isTest' | 'timingMode'>): DiscussionWindow | undefined {
  const mode = p.isTest && p.timingMode === 'fast' ? 'fast' : 'real';
  if (p.protocolVersion === protocol.version) return protocol[mode];
  if (p.protocolVersion === protocol.previousVersion) return protocol.previous[mode];
  return undefined;
}

export const eligibleClaimIds = (config: PublicConfig) => AGENT_MODE === 'live'
  ? config.claimIds.filter((id) => protocol.reviewedClaimIds.includes(id)) : config.claimIds;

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
    answer: (id: string) => read<{ truth: boolean; evidence: string; source: string; sourceUrl?: string }>(db, 'answerKey', id),
    closing: async (c: Condition) => (await read<{ closing: string }>(db, 'moderator', c)).closing,

    async join(config: PublicConfig, mode: InputMode) {
      const claims = eligibleClaimIds(config);
      if (claims.length < 3) throw new Error('Not enough study claims are available.');
      const p = {
        isTest,
        code: Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join(''),
        status: 'instructions' as Status,
        contentVersion: config.contentVersion,
        surveyVersion: literatureSurveys.version,
        agentMode: AGENT_MODE,
        ...(AGENT_MODE === 'live' ? {
          protocolVersion: protocol.version,
          timingMode: isTest && new URLSearchParams(location.search).get('timing') !== 'real' ? 'fast' : 'real',
        } : {}),
        initialDiscussionMode: mode,
        discussionMode: mode,
        discussionModeChanges: [],
        order: shuffle(claims),
        initial: [],
        round: 0,
        trials: {},
      };
      await setDoc(me(), { ...p, createdAt: serverTimestamp(), consentedAt: serverTimestamp() });
    },

    /** 테스트 전용: 동의·사전 판단·점검을 건너뛰고 첫 토론으로 간다. */
    async demo(config: PublicConfig, mode: InputMode) {
      if (!isTest) return;
      const existing = await getDocFromServer(me());
      if (existing.exists()) {
        // 다른 조건의 링크를 열었으면 새 테스트로 시작한다.
        if (!forced || existing.data().condition === forced) return;
        await auth.signOut();
        await signInAnonymously(auth);
      }
      await this.join(config, mode);
      const p = (await getDocFromServer(me())).data() as Participant;
      const claimIds = p.order.slice(0, p.protocolVersion === protocol.version ? 1 : ROUNDS);
      const initial: Initial[] = claimIds.map((claimId) => ({ claimId, answer: Math.random() < 0.5 ? 'true' : 'false', lean: null, confidence: 4, reason: '(demo)', at: Date.now() }));
      await this.update({ initial, claimIds, status: 'assign' });
      await this.assign();
    },

    update: (patch: Record<string, unknown>) => updateDoc(me(), { ...patch, updatedAt: serverTimestamp() }),

    startDiscussion(round: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status !== 'rounds' || p.round !== round || t?.step !== 'discuss') throw new Error('This discussion has ended.');
        if (t.discussionOpenedAt === undefined) tx.update(ref, { [`trials.t${round}.discussionOpenedAt`]: Date.now(), updatedAt: serverTimestamp() });
      });
    },

    recordModeratorDisplay(round: number, displayedAt: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status === 'rounds' && p.round === round && t?.step === 'discuss'
          && t.moderatorDisplayedAt === undefined)
          tx.update(ref, { [`trials.t${round}.moderatorDisplayedAt`]: displayedAt, updatedAt: serverTimestamp() });
      });
    },

    finishDiscussion(round: number, moderatorDisplayedAt?: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const t = p.trials[`t${round}`];
        if (p.status !== 'rounds' || p.round !== round || t?.step !== 'discuss') return;
        const duration = discussionTiming(p)?.durationMs;
        if (duration === undefined) throw new Error('This discussion has no fixed deadline.');
        if (t.discussionOpenedAt === undefined || Date.now() < t.discussionOpenedAt + duration) throw new Error('Discussion time has not ended.');
        const displayed = t.moderatorDisplayedAt ?? moderatorDisplayedAt;
        const prefix = `trials.t${round}`;
        tx.update(ref, {
          [`${prefix}.step`]: p.protocolVersion === protocol.version ? 'private' : 'public',
          [`${prefix}.discussEndAt`]: Date.now(),
          [`${prefix}.moderatorDelivered`]: displayed !== undefined,
          ...(displayed === undefined ? {} : { [`${prefix}.moderatorDisplayedAt`]: displayed }),
          updatedAt: serverTimestamp(),
        });
      });
    },

    postPublicAnswer(round: number, answer: PublicAnswer) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        const trial = p.trials?.[`t${round}`];
        if (p.protocolVersion !== protocol.version || p.status !== 'rounds' || p.round !== round || trial?.step !== 'public') return;
        const initial = p.initial.find((judgment) => judgment.claimId === trial.claimId);
        const stance = initial && stanceOf(initial);
        if (!stance) throw new Error('The starting judgment could not be found.');
        tx.update(ref, {
          [`trials.t${round}.public`]: { answer, debaterAnswer: opposite(stance), at: Date.now() },
          [`trials.t${round}.step`]: 'publicReveal',
          updatedAt: serverTimestamp(),
        });
      });
    },

    finishPublicReveal(round: number) {
      const ref = me();
      return runTransaction(db, async (tx) => {
        const p = (await tx.get(ref)).data() as Participant;
        if (p.status !== 'rounds' || p.round !== round || p.trials?.[`t${round}`]?.step !== 'publicReveal') return;
        tx.update(ref, { [`trials.t${round}.step`]: 'ratings', updatedAt: serverTimestamp() });
      });
    },

    setDiscussionMode: (mode: InputMode, round?: number) => updateDoc(me(), {
      discussionMode: mode,
      discussionModeChanges: arrayUnion({ mode, at: Date.now(), round: round ?? null }),
      ...(round === undefined ? {} : { [`trials.t${round}.discussionMode`]: mode }),
      updatedAt: serverTimestamp(),
    }),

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
        'trials.t0': { claimId: p.claimIds![0], step: 'discuss', startedAt: Date.now(), ...(p.discussionMode ? { discussionMode: p.discussionMode } : {}) },
      });
    },

    messagesRef: () => collection(db, 'participants', uid(), 'messages'),
    /** 문서 id가 정해져 있어 같은 발화가 두 번 저장되지 않는다. */
    send: (m: Msg) => setDoc(doc(db, 'participants', uid(), 'messages', `t${m.trial}_${String(m.seq).padStart(3, '0')}`), { ...m, at: serverTimestamp() }),

    /** The server reads the claim, assigned condition, and transcript itself. No key in the browser. */
    async requestBot(trial: number, seq: number): Promise<void> {
      const token = await auth.currentUser!.getIdToken();
      let response: Response;
      try {
        response = await fetch(`${agentBase}/api/agents/next`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ trial, seq }), signal: AbortSignal.timeout(60_000),
        });
      } catch { throw new Error('The discussion service could not be reached. Please try again.'); }
      const body = await response.json().catch(() => null);
      if (!response.ok || !body?.message)
        throw new Error(body?.error || 'The discussion service is unavailable. Please try again.');
      // Firestore's subscription displays the response saved by the server.
    },

    /** 데이터 철회: 대화와 응답을 삭제하고 빈 기록만 남긴다. */
    async withdraw() {
      const msgs = await getDocs(collection(db, 'participants', uid(), 'messages'));
      await Promise.all(msgs.docs.map((d) => deleteDoc(d.ref)));
      const gone = ['order', 'initial', 'claimIds', 'trials', 'manipulationCheck', 'trust', 'communication', 'comment', 'initialDiscussionMode', 'discussionMode', 'discussionModeChanges'];
      await updateDoc(me(), { ...Object.fromEntries(gone.map((k) => [k, deleteField()])), status: 'withdrawn', dataChoice: 'withdraw', updatedAt: serverTimestamp() });
    },
  };
}
