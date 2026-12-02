// 관리자용 집계와 내보내기 (순수 함수)
import { CONDITIONS, mismatch, privateChange, publicChange, stanceOf } from '../logic';
import type { Participant, Surveys } from '../study/data';
import literatureSurveys from '../../content/literature-surveys.json';

export type Row = Participant & { id: string; createdAt?: { toDate(): Date } };
export type Key = Record<string, { truth: boolean; textKo?: string }>;

export const conditionAtRound = (p: Row, round: number) => p.conditionOrder?.[round] ?? p.condition ?? '';
const expectedSide = { neutral: 'neither', pro_participant: 'participant', pro_debater: 'debater' } as const;
const communicationSubscales = (['clarity', 'responsiveness', 'comfort'] as const).map((dimension) => ({
  column: `qce_${dimension}_mean`, items: literatureSurveys.communication.filter((item) => item.dimension === dimension),
}));

const iso = (ms?: number) => (ms ? new Date(ms).toISOString() : '');
const base = (p: Row) => ({
  participant: p.code, is_test: p.isTest, condition: p.condition ?? '', status: p.status,
  participant_number: p.participantNumber ?? '', recruitment_version: p.recruitmentVersion ?? '',
  exited_early: !!p.exitedEarly, content_version: p.contentVersion, agent_mode: p.agentMode ?? 'scripted',
  protocol_version: p.protocolVersion ?? '', timing_mode: p.timingMode ?? '',
  initial_discussion_mode: p.initialDiscussionMode ?? '', discussion_mode: p.discussionMode ?? '',
});

/** 라운드당 1행 (long format) */
export function trialRows(ps: Row[], key: Key) {
  return ps.flatMap((p) => Object.entries(p.trials ?? {}).sort().map(([k, t]) => {
    const round = Number(k.slice(1));
    const init = p.initial.find((i) => i.claimId === t.claimId)!;
    const stance = stanceOf(init)!;
    const truth = key[t.claimId]?.truth;
    const condition = conditionAtRound(p, round);
    const literature = p.surveyVersion === literatureSurveys.version;
    return {
      ...base(p),
      condition,
      round: round + 1,
      round_discussion_mode: t.discussionMode ?? '',
      claim_id: t.claimId,
      planned_claim_id: p.plannedClaimIds?.[round] ?? '',
      used_reserve_claim: p.plannedClaimIds?.[round] ? t.claimId !== p.plannedClaimIds[round] : '',
      claim_truth: truth,
      initial_answer: init.answer,
      initial_lean: init.lean ?? '',
      initial_stance: stance,
      initial_correct: init.answer === 'dontknow' || truth === undefined ? '' : (init.answer === 'true') === truth,
      initial_confidence: init.confidence,
      initial_reason: init.reason,
      private_answer: t.private?.answer ?? '',
      private_confidence: t.private?.confidence ?? '',
      public_answer: t.public?.answer ?? '',
      debater_public_answer: t.public?.debaterAnswer ?? '',
      joint_conclusion_reported: t.joint?.answer ?? '',
      moderator_delivered: t.moderatorDelivered ?? '',
      moderator_seconds_from_open: t.moderatorDisplayedAt !== undefined && t.discussionOpenedAt !== undefined
        ? (t.moderatorDisplayedAt - t.discussionOpenedAt) / 1000 : '',
      private_change: t.private ? privateChange(stance, t.private.answer) : '',
      public_change: t.public ? publicChange(stance, t.public.answer) : '',
      confidence_delta: t.private ? t.private.confidence - init.confidence : '',
      public_private_mismatch: t.private && t.public ? mismatch(t.private.answer, t.public.answer) : '',
      ...Object.fromEntries(['pressure', 'freedom', 'fairness', 'ease'].map((q) => [q, t.ratings?.[q] ?? ''])),
      manipulation_check: t.manipulationCheck ?? '',
      manipulation_check_correct: t.manipulationCheck && condition ? t.manipulationCheck === expectedSide[condition] : '',
      survey_version: p.conditionOrder ? p.surveyVersion ?? '' : '',
      ...Object.fromEntries(literatureSurveys.trust.map(({ id }) => [id, t.trust?.[id] ?? ''])),
      ...Object.fromEntries(literatureSurveys.communication.map(({ id }) => [id, t.communication?.[id] ?? ''])),
      tias_mean: literature ? surveyMean(literatureSurveys.trust, t.trust) : '',
      ...Object.fromEntries(communicationSubscales.map(({ column, items }) => [
        column, literature ? surveyMean(items, t.communication) : '',
      ])),
      started_at: iso(t.startedAt),
      discussion_opened_at: iso(t.discussionOpenedAt),
      moderator_displayed_at: iso(t.moderatorDisplayedAt),
      follow_up_started_at: iso(t.followStartAt),
      discussion_ended_at: iso(t.discussEndAt),
      private_at: iso(t.private?.at),
      public_at: iso(t.public?.at),
      joint_reported_at: iso(t.joint?.at),
    };
  }));
}

function surveyMean(items: { id: string; reverse?: boolean }[], answers?: Record<string, number>): number | '' {
  let total = 0;
  for (const { id, reverse } of items) {
    const value = answers?.[id];
    if (value === undefined || !Number.isInteger(value) || value < 1 || value > 7) return '';
    total += reverse ? 8 - value : value;
  }
  return total / items.length;
}

/** 참가자당 1행: 조작 점검과 최종 설문 */
export function participantRows(ps: Row[], surveys: Surveys) {
  const trustItems = [...surveys.trust, ...literatureSurveys.trust];
  const communicationItems = [...surveys.communication, ...literatureSurveys.communication];
  return ps.map((p) => ({
    ...base(p),
    age: p.background?.age ?? '',
    ai_use_frequency: p.background?.aiUse ?? '',
    english_discussion_comfort: p.background?.englishComfort ?? '',
    planned_moderator_order: p.conditionOrder ? JSON.stringify(p.conditionOrder) : '',
    planned_claim_order: p.plannedClaimIds ? JSON.stringify(p.plannedClaimIds) : '',
    created_at: p.createdAt?.toDate().toISOString() ?? '',
    data_choice: p.dataChoice ?? '',
    discussion_mode_changes: JSON.stringify(p.discussionModeChanges ?? []),
    manipulation_check: p.manipulationCheck ?? '',
    manipulation_check_correct: p.manipulationCheck && p.condition
      ? p.manipulationCheck === expectedSide[p.condition] : '',
    survey_version: p.surveyVersion ?? '',
    ...Object.fromEntries(trustItems.map((q) => [q.id, p.trust?.[q.id] ?? ''])),
    ...Object.fromEntries(communicationItems.map((q) => [q.id, p.communication?.[q.id] ?? ''])),
    tias_mean: p.surveyVersion === literatureSurveys.version ? surveyMean(literatureSurveys.trust, p.trust) : '',
    ...Object.fromEntries(communicationSubscales.map(({ column, items }) => [
      column, p.surveyVersion === literatureSurveys.version ? surveyMean(items, p.communication) : '',
    ])),
    comment: p.comment ?? '',
  }));
}

/** 사전 판단 전체 (입장이 없어 대체된 주장 포함) */
export function initialRows(ps: Row[], key: Key) {
  return ps.flatMap((p) => (p.initial ?? []).map((i, n) => ({
    ...base(p), condition: conditionAtRound(p, p.claimIds?.indexOf(i.claimId) ?? -1), position: n + 1, claim_id: i.claimId, claim_truth: key[i.claimId]?.truth, answer: i.answer,
    lean: i.lean ?? '', confidence: i.confidence, reason: i.reason, used_in_discussion: !!p.claimIds?.includes(i.claimId), at: iso(i.at),
  })));
}

/** 조건별 균형 점검 (프로토콜 4절) */
export function balance(ps: Row[], key: Key) {
  return CONDITIONS.map((condition) => {
    const group = ps.filter((p) => p.conditionOrder ? p.conditionOrder.includes(condition) : p.condition === condition);
    const used = group.flatMap((p) => (p.initial ?? []).filter((i) => {
      const round = p.claimIds?.indexOf(i.claimId) ?? -1;
      return round >= 0 && conditionAtRound(p, round) === condition;
    }));
    const judged = used.filter((i) => i.answer !== 'dontknow' && key[i.claimId]?.truth !== undefined);
    const mean = (xs: number[]) => (xs.length ? (xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(2) : '–');
    return {
      condition,
      assigned: group.length,
      completed: group.filter((p) => p.conditionOrder
        ? p.trials?.[`t${p.conditionOrder.indexOf(condition)}`]?.step === 'done'
        : p.status === 'done' && !p.exitedEarly).length,
      accuracy: mean(judged.map((i) => ((i.answer === 'true') === key[i.claimId]?.truth ? 1 : 0))),
      confidence: mean(used.map((i) => i.confidence)),
      trueClaims: used.filter((i) => key[i.claimId]?.truth).length,
      falseClaims: used.filter((i) => key[i.claimId] && !key[i.claimId].truth).length,
    };
  });
}
