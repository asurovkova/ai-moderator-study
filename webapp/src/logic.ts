// 실험 규칙을 담은 순수 함수. 화면·DB와 분리해 테스트한다.
export type Answer = 'true' | 'false' | 'dontknow';
export type PublicAnswer = 'true' | 'false' | 'withhold';
export type Side = 'true' | 'false';
export type Condition = 'neutral' | 'pro_participant' | 'pro_debater';
export const CONDITIONS: Condition[] = ['neutral', 'pro_participant', 'pro_debater'];
export type Sender = 'participant' | 'debater' | 'moderator';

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
export interface Msg { trial: number; seq: number; sender: Sender; text: string; clientAt: number }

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

const ACKS = ['I see why you might think that, but ', 'That is a fair point, but ', 'I understand, although '];
const GENERIC = [
  'I hear you, but I still see it the way I did at the start.',
  'I have thought about what you said, and I am keeping my position for the reasons I gave.',
  'I understand your view. For me, my earlier reasons still apply.',
  'Okay. I do not have much to add beyond what I have already said.',
];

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
export const typingDelay = (text: string) => Math.min(12000, 2000 + text.length * 35);

export interface Timing { followMinMs: number; followMaxMs: number; moderatorMs: number; speed: number; matchingMs: number }
export const REAL_TIMING: Timing = { followMinMs: 240_000, followMaxMs: 300_000, moderatorMs: 5000, speed: 1, matchingMs: 6000 };
export const FAST_TIMING: Timing = { followMinMs: 5_000, followMaxMs: 120_000, moderatorMs: 500, speed: 0.1, matchingMs: 800 };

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
