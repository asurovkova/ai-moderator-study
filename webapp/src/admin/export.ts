// 관리자용 집계와 내보내기 (순수 함수)
import { mismatch, privateChange, publicChange, stanceOf } from '../logic';
import type { Participant, Surveys } from '../study/data';

export type Row = Participant & { id: string; createdAt?: { toDate(): Date } };
export type Key = Record<string, { truth: boolean; textKo?: string }>;

const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : '');
const base = (p: Row) => ({
  participant: p.code, is_test: p.isTest, condition: p.condition ?? '', status: p.status,
  exited_early: !!p.exitedEarly, content_version: p.contentVersion,
});

/** 라운드당 1행 (long format) */
export function trialRows(ps: Row[], key: Key) {
  return ps.flatMap((p) => Object.entries(p.trials ?? {}).sort().map(([k, t]) => {
    const init = p.initial.find((i) => i.claimId === t.claimId)!;
    const stance = stanceOf(init)!;
    const truth = key[t.claimId]?.truth;
    return {
      ...base(p),
      round: Number(k.slice(1)) + 1,
      claim_id: t.claimId,
      claim_truth: truth,
      initial_answer: init.answer,
      initial_lean: init.lean ?? '',
      initial_stance: stance,
      initial_correct: init.answer === 'dontknow' ? '' : (init.answer === 'true') === truth,
      initial_confidence: init.confidence,
      initial_reason: init.reason,
      private_answer: t.private?.answer ?? '',
      private_confidence: t.private?.confidence ?? '',
      public_answer: t.public?.answer ?? '',
      private_change: t.private ? privateChange(stance, t.private.answer) : '',
      public_change: t.public ? publicChange(stance, t.public.answer) : '',
      confidence_delta: t.private ? t.private.confidence - init.confidence : '',
      public_private_mismatch: t.private && t.public ? mismatch(t.private.answer, t.public.answer) : '',
      ...Object.fromEntries(['pressure', 'freedom', 'fairness', 'ease'].map((q) => [q, t.ratings?.[q] ?? ''])),
      started_at: iso(t.startedAt),
      follow_up_started_at: iso(t.followStartAt),
      discussion_ended_at: iso(t.discussEndAt),
      private_at: iso(t.private?.at),
      public_at: iso(t.public?.at),
    };
  }));
}

/** 참가자당 1행: 조작 점검과 최종 설문 */
export function participantRows(ps: Row[], surveys: Surveys) {
  return ps.map((p) => ({
    ...base(p),
    created_at: p.createdAt?.toDate().toISOString() ?? '',
    data_choice: p.dataChoice ?? '',
    manipulation_check: p.manipulationCheck ?? '',
    manipulation_check_correct: p.manipulationCheck && p.condition
      ? p.manipulationCheck === { neutral: 'neither', pro_participant: 'participant', pro_debater: 'debater' }[p.condition] : '',
    ...Object.fromEntries(surveys.trust.map((q) => [q.id, p.trust?.[q.id] ?? ''])),
    ...Object.fromEntries(surveys.communication.map((q) => [q.id, p.communication?.[q.id] ?? ''])),
    comment: p.comment ?? '',
  }));
}

/** 사전 판단 전체 (입장이 없어 대체된 주장 포함) */
export function initialRows(ps: Row[], key: Key) {
  return ps.flatMap((p) => (p.initial ?? []).map((i, n) => ({
    ...base(p), position: n + 1, claim_id: i.claimId, claim_truth: key[i.claimId]?.truth, answer: i.answer,
    lean: i.lean ?? '', confidence: i.confidence, reason: i.reason, used_in_discussion: !!p.claimIds?.includes(i.claimId), at: iso(i.at),
  })));
}

/** 조건별 균형 점검 (프로토콜 4절) */
export function balance(ps: Row[], key: Key) {
  return (['neutral', 'pro_participant', 'pro_debater'] as const).map((condition) => {
    const group = ps.filter((p) => p.condition === condition);
    const used = group.flatMap((p) => (p.initial ?? []).filter((i) => p.claimIds?.includes(i.claimId)));
    const judged = used.filter((i) => i.answer !== 'dontknow');
    const mean = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : '–');
    return {
      condition,
      assigned: group.length,
      completed: group.filter((p) => p.status === 'done' && !p.exitedEarly).length,
      accuracy: mean(judged.map((i) => ((i.answer === 'true') === key[i.claimId]?.truth ? 1 : 0))),
      confidence: mean(used.map((i) => i.confidence)),
      trueClaims: used.filter((i) => key[i.claimId]?.truth).length,
      falseClaims: used.filter((i) => key[i.claimId] && !key[i.claimId].truth).length,
    };
  });
}
