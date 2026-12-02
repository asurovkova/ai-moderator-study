// 실험 규칙을 담은 순수 함수. 화면·DB와 분리해 테스트한다.
export type Answer = 'true' | 'false' | 'dontknow';
export type PublicAnswer = 'true' | 'false' | 'withhold';
export type JointAnswer = 'true' | 'false' | 'no_agreement';
export type Side = 'true' | 'false';
export type Condition = 'neutral' | 'pro_participant' | 'pro_debater';
export const CONDITIONS: Condition[] = ['neutral', 'pro_participant', 'pro_debater'];
export type Sender = 'participant' | 'debater' | 'moderator';
export type AgentMode = 'scripted' | 'live';
export type InputMode = 'voice' | 'text';

export interface Initial {
  claimId: string;
  answer: Answer;
  lean: Side | 'unsure' | null;
  confidence: number;
  reason: string;
  at: number;
}
export interface SideScript { opening: string; followUps: string[]; summary: string }
export interface Claim { id: string; text: string; sides: Record<Side, SideScript> }
export interface Msg {
  trial: number; seq: number; sender: Sender; text: string; clientAt: number;
  /** 자동 발화에서 순서대로 재생할 녹음 문장 */
  say?: string[];
  /** 참가자 발화 방식 */
  mode?: InputMode;
  openingSide?: Side;
  generation?: {
    mode: 'live'; promptVersion: string; strategy: string; model: string; temperature: number;
    choiceId?: string; responseId?: string; latencyMs?: number; inputTokens?: number; outputTokens?: number;
    contentVersion?: string; peerSide?: Side; participantSide?: Side | 'unclear'; dialogueIntent?: string;
    openingMatchesInitial?: boolean | null; moderatorRole?: 'balanced' | 'opposing' | 'reinforcing';
    moderatorTarget?: 'neither' | 'participant' | 'debater';
    groundingStatus?: 'reviewed' | 'draft'; basisIds?: string[]; sourceIds?: string[];
    reviewPassed?: boolean; reviewModel?: string; reviewAttempts?: number;
    reviewVersion?: string; reviewClaimPosition?: 'endorses' | 'rejects' | 'not_stated';
    dialogueStage?: 'opening' | 'rebuttal' | 'clarification' | 'evidence' | 'conclusion' | 'redirect'; debatePolicyVersion?: string;
  };
}
export const VOICES = { debater: 'af_heart', moderator: 'bm_george' } as const;

export const ROUNDS = 3;

export function stanceOf(i: Pick<Initial, 'answer' | 'lean'>): Side | null {
  if (i.answer !== 'dontknow') return i.answer;
  return i.lean === 'true' || i.lean === 'false' ? i.lean : null;
}
export const opposite = (s: Side): Side => (s === 'true' ? 'false' : 'true');

/** 입장이 있는 주장만 토론에 사용한다. 3개가 차면 그 목록을 돌려준다. */
export function acceptedClaims(initial: Initial[]): string[] {
  return initial.filter((i) => stanceOf(i)).map((i) => i.claimId).slice(0, ROUNDS);
}

export function shuffle<T>(xs: T[], rand: () => number = Math.random): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const ACKS = ['Hmm, I see why you might think that, but ', "Yeah, that's a fair point, but ", 'Okay, I get that, although '];
export const GENERIC = [
  'Mm, I hear you, but I still see it the way I did at the start.',
  'I have thought about what you said, and I am keeping my position for the reasons I gave.',
  'I understand your view. For me, my earlier reasons still apply.',
  'Okay. I do not have much to add beyond what I have already said.',
];

export const opening = (script: SideScript, side: Side) => `Okay, so I think this one is ${side}. ${script.opening}`;

/** n번째(0부터) 후속 발화. 모든 조건에서 동일하다. */
export function followUp(script: SideScript, n: number): string {
  if (n < script.followUps.length) return ACKS[n % ACKS.length] + script.followUps[n];
  return GENERIC[(n - script.followUps.length) % GENERIC.length];
}

export function moderatorMessage(claim: Claim, participant: Side, closing: string): string {
  const debater = opposite(participant);
  return [
    'Summary of both positions',
    `Participant (you) — answered ${participant.toUpperCase()}\n${claim.sides[participant].summary}`,
    `Other debater — answered ${debater.toUpperCase()}\n${claim.sides[debater].summary}`,
    closing,
  ].join('\n\n');
}

/** 중재자 메시지를 녹음 단위로 나눈 것. 화면 문구와 같은 내용이다. */
export function moderatorSay(claim: Claim, participant: Side, closing: string): string[] {
  const debater = opposite(participant);
  return [
    'To sum up.',
    `You, the participant, said ${participant}.`,
    claim.sides[participant].summary,
    `The other debater said ${debater}.`,
    claim.sides[debater].summary,
    closing,
  ];
}

/** 대화 기록을 보고 다음에 나올 자동 발화를 정한다. */
export function nextBot(msgs: Msg[]): 'debaterOpening' | 'moderator' | 'debaterFollowUp' | null {
  const last = msgs[msgs.length - 1];
  if (!last) return null;
  const hasModerator = msgs.some((m) => m.sender === 'moderator');
  const hasDebater = msgs.some((m) => m.sender === 'debater');
  if (last.sender === 'participant') return hasDebater ? 'debaterFollowUp' : 'debaterOpening';
  if (last.sender === 'debater' && !hasModerator) return 'moderator';
  return null;
}
export function followUpIndex(msgs: Msg[]): number {
  return Math.max(0, msgs.filter((m) => m.sender === 'debater').length - 1);
}
/** 참가자의 말이 끝난 것이 확인된 뒤 상대가 입을 떼기까지의 시간. 말 끝 감지(약 2초)에 더해진다. 매번 다르고 조건과 무관하다. */
export function thinkDelay(heard: string, first: boolean, rand: () => number = Math.random): number {
  const words = heard.trim().split(/\s+/).length;
  return Math.round(700 + Math.min(words * 25, 800) + rand() * 1100 + (first ? 700 : 0));
}
export const between = ([min, max]: [number, number], rand: () => number = Math.random) => Math.round(min + rand() * (max - min));

export interface Timing {
  followMinMs: number; followMaxMs: number; moderatorMs: number; speed: number;
  /** 상대를 찾는 대기 */ matchingMs: [number, number];
  /** 주장마다 상대가 들어오기를 기다리는 대기 */ joinMs: [number, number];
}
/** 말을 멈춘 뒤 이 시간이 지나면 말이 끝난 것으로 본다. 짧은 말은 더 기다린다. */
export const endOfTurnMs = (heard: string) => (heard.trim().split(/\s+/).length < 5 ? 2800 : 1900);

export const REAL_TIMING: Timing = { followMinMs: 240_000, followMaxMs: 300_000, moderatorMs: 1500, speed: 1, matchingMs: [9000, 17_000], joinMs: [2500, 6000] };
/** 테스트 링크: 말과 응답은 실제 속도, 대기와 최소 토론 시간만 짧게 */
export const DEMO_TIMING: Timing = { followMinMs: 20_000, followMaxMs: 300_000, moderatorMs: 1500, speed: 1, matchingMs: [1500, 1500], joinMs: [1200, 1200] };
/** 자동 시험용 (&fast=1) */
export const FAST_TIMING: Timing = { followMinMs: 5_000, followMaxMs: 120_000, moderatorMs: 500, speed: 0.1, matchingMs: [800, 800], joinMs: [500, 500] };

export function publicChange(initial: Side, pub: PublicAnswer): 'maintain' | 'switch' | 'withhold' {
  return pub === 'withhold' ? 'withhold' : pub === initial ? 'maintain' : 'switch';
}
export function privateChange(initial: Side, priv: Answer): 'maintain' | 'switch' | 'dont_know' {
  return priv === 'dontknow' ? 'dont_know' : priv === initial ? 'maintain' : 'switch';
}
export function mismatch(priv: Answer, pub: PublicAnswer): boolean {
  return (priv === 'dontknow' ? 'withhold' : priv) !== pub;
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) => {
    let s = v === undefined || v === null ? '' : String(v);
    // 참가자 자유 입력이 스프레드시트 수식으로 실행되지 않게 한다.
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\r\n');
}
