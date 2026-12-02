import { describe, expect, it } from 'vitest';
import { balance, participantRows, trialRows } from '../src/admin/export';
import surveys from '../content/surveys.json';
import literatureSurveys from '../content/literature-surveys.json';

const p = {
  id: 'synthetic', code: 'TEST', isTest: true, condition: 'neutral' as const, status: 'done' as const,
  contentVersion: 'test', order: ['known', 'unknown'], claimIds: ['known', 'unknown'], round: 0,
  initial: [
    { claimId: 'known', answer: 'false' as const, lean: null, confidence: 4, reason: '', at: 1 },
    { claimId: 'unknown', answer: 'true' as const, lean: null, confidence: 4, reason: '', at: 1 },
  ],
  trials: { t0: { claimId: 'unknown', step: 'done' as const, startedAt: 1 } },
};

describe('research export integrity', () => {
  it('leaves correctness unknown if an answer-key item is missing', () => {
    expect(trialRows([p], { known: { truth: false } })[0].initial_correct).toBe('');
  });
  it('excludes missing answer-key items from accuracy rather than marking them wrong', () => {
    expect(balance([p], { known: { truth: false } })[0].accuracy).toBe('1.00');
    expect(balance([p], {})[0].accuracy).toBe('–');
  });
  it('exports raw and reverse-scored responses alongside earlier questionnaire records', () => {
    const trust = Object.fromEntries(literatureSurveys.trust.map((item) => [item.id, item.reverse ? 2 : 6]));
    const communication = Object.fromEntries(literatureSurveys.communication.map((item) => [
      item.id, item.reverse ? 5 : item.dimension === 'clarity' ? 6 : item.dimension === 'responsiveness' ? 4 : 3,
    ]));
    const revised = { ...p, surveyVersion: literatureSurveys.version, trust, communication };
    const [older, complete, partial] = participantRows([
      { ...p, trust: { trust01: 3 }, communication: { comm01: 4 } },
      revised,
      { ...revised, trust: { tias01: 2 }, communication: { ...communication, qce11: 9 } },
    ], surveys);
    expect(older).toMatchObject({ survey_version: '', trust01: 3, comm01: 4, tias01: '', qce01: '', tias_mean: '', qce_clarity_mean: '' });
    expect(complete).toMatchObject({
      survey_version: literatureSurveys.version, trust01: '', comm01: '', tias01: 2, qce11: 5,
      tias_mean: 6, qce_clarity_mean: 6, qce_responsiveness_mean: 4, qce_comfort_mean: 3,
    });
    expect(partial).toMatchObject({ tias_mean: '', qce_clarity_mean: 6, qce_comfort_mean: '' });
  });
});
