// @vitest-environment happy-dom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { nextBot, opposite, stanceOf } from '../src/logic';
import { participantRows, trialRows } from '../src/admin/export';
import { SoundCheck } from '../src/study/SoundCheck';
import { discussionTiming } from '../src/study/data';
import realSurveys from '../content/surveys.json';
import literatureSurveys from '../content/literature-surveys.json';
import protocol from '../content/factual-protocol.json';
import recruitment from '../content/recruitment-plan.json';

const state = vi.hoisted(() => ({
  participant: null, store: null, listeners: new Set(), messages: new Map(), supported: true, saved: 'voice', condition: 'neutral', surveySet: null, agentMode: 'live',
  audio: vi.fn(async () => {}), preload: vi.fn(), micStart: vi.fn(), micStop: vi.fn(async () => ''), meterStart: vi.fn(),
}));

function snapshot(ref) {
  if (ref.kind === 'participant') return { metadata: { hasPendingWrites: false }, data: () => structuredClone(state.participant) };
  const messages = ref.trial === undefined ? [...state.messages.values()].flat() : (state.messages.get(ref.trial) ?? []);
  return { docs: messages.map((m) => ({ data: () => structuredClone(m) })) };
}
function publish(kind) {
  for (const entry of state.listeners) if (entry.ref.kind === kind) entry.callback(snapshot(entry.ref));
}
vi.mock('firebase/firestore', () => ({
  onSnapshot: (ref, ...args) => {
    const callback = typeof args[0] === 'function' ? args[0] : args[1];
    const entry = { ref, callback }; state.listeners.add(entry); callback(snapshot(ref));
    return () => state.listeners.delete(entry);
  },
  query: (ref, filter) => ({ ...ref, trial: filter.value }), where: (_field, _operator, value) => ({ value }),
  getDocs: async (ref) => snapshot(ref),
}));
vi.mock('../src/study/data', async (importOriginal) => ({
  ...await importOriginal(), AGENT_MODE: 'live', createStore: () => state.store,
}));
vi.mock('../src/study/voice', () => ({
  Blocked: class extends Error {}, canRecognize: () => state.supported,
  savedMode: () => state.supported ? state.saved : 'text', saveMode: (mode) => { state.saved = mode; },
  speak: state.audio, speakGenerated: state.audio, preload: state.preload,
  useRecognizer: () => ({ listening: false, heard: '', error: '', start: state.micStart, stop: state.micStop }),
  useMicLevel: () => ({ level: 0, start: state.meterStart, stop: () => {} }),
}));

const config = { studyOpen: true, contentVersion: 'test', claimIds: ['c0', 'c1', 'c2'], recruitment: { version: recruitment.version, capacity: recruitment.defaultParticipants } };
const surveys = {
  round: [{ id: 'pressure', text: 'I felt pressure to agree.' }],
  trust: [{ id: 'trust', text: 'I trusted the moderator.' }],
  communication: [{ id: 'quality', text: 'The discussion was clear.' }],
};
function makeStore() {
  const update = vi.fn(async (patch) => {
    const next = structuredClone(state.participant);
    for (const [path, value] of Object.entries(patch)) {
      const keys = path.split('.'); let target = next;
      for (const key of keys.slice(0, -1)) target = target[key] ??= {};
      target[keys.at(-1)] = value;
    }
    state.participant = next; publish('participant');
  });
  const store = {
    isTest: true, me: () => ({ kind: 'participant' }), signIn: vi.fn(async () => {}), signOut: vi.fn(async () => {}),
    publicConfig: async () => config, surveys: async () => state.surveySet ?? surveys,
    claim: vi.fn(async (id) => ({ id, text: `Test claim ${id}.`, sides: { true: { opening: 'Prepared true reason.', followUps: ['A reason.'], summary: 'A summary.' }, false: { opening: 'Prepared false reason.', followUps: ['A reason.'], summary: 'A summary.' } } })),
    closing: async () => 'I will not express a preference for either side.',
    answer: vi.fn(async () => ({ truth: false, evidence: 'Synthetic test evidence.', source: 'Test fixture' })),
    join: vi.fn(async (_config, mode) => {
      state.participant = { code: 'TYPED_TEST', isTest: true, status: 'instructions', agentMode: state.agentMode, contentVersion: 'test',
        initialDiscussionMode: mode, discussionMode: mode, discussionModeChanges: [], order: [...config.claimIds], initial: [], round: 0, trials: {} };
      publish('participant');
    }),
    update,
    startDiscussion: vi.fn(async (round) => {
      if (state.participant.trials[`t${round}`].discussionOpenedAt === undefined)
        await update({ [`trials.t${round}.discussionOpenedAt`]: Date.now() });
    }),
    recordModeratorDisplay: vi.fn(async (round, displayedAt) => update({ [`trials.t${round}.moderatorDisplayedAt`]: displayedAt })),
    finishDiscussion: vi.fn(async (round, displayedAt) => {
      const t = state.participant.trials[`t${round}`];
      if (Date.now() < t.discussionOpenedAt + discussionTiming(state.participant).durationMs) throw new Error('Finished early');
      await update({ [`trials.t${round}.step`]: state.participant.protocolVersion === protocol.version ? 'private' : 'public', [`trials.t${round}.discussEndAt`]: Date.now(),
        [`trials.t${round}.moderatorDelivered`]: displayedAt !== undefined });
    }),
    postPublicAnswer: vi.fn(async (round, answer) => {
      const trial = state.participant.trials[`t${round}`];
      const initial = state.participant.initial.find((judgment) => judgment.claimId === trial.claimId);
      await update({
        [`trials.t${round}.public`]: { answer, debaterAnswer: opposite(stanceOf(initial)), at: Date.now() },
        [`trials.t${round}.step`]: 'publicReveal',
      });
    }),
    finishPublicReveal: vi.fn(async (round) => update({ [`trials.t${round}.step`]: 'ratings' })),
    setDiscussionMode: vi.fn(async (mode, round) => update({
      discussionMode: mode,
      discussionModeChanges: [...state.participant.discussionModeChanges, { mode, round: round ?? null, at: Date.now() }],
      ...(round === undefined ? {} : { [`trials.t${round}.discussionMode`]: mode }),
    })),
    assign: vi.fn(async () => update({ condition: state.condition, status: 'rounds', round: 0,
      'trials.t0': { claimId: state.participant.claimIds[0], step: 'discuss', startedAt: Date.now(), discussionMode: state.participant.discussionMode } })),
    messagesRef: () => ({ kind: 'messages' }),
    send: vi.fn(async (m) => {
      state.messages.set(m.trial, [...(state.messages.get(m.trial) ?? []), m]); publish('messages');
    }),
    requestBot: vi.fn(async (trial, seq) => {
      const bot = nextBot(state.messages.get(trial) ?? []);
      if (!bot) throw new Error('Unexpected bot request');
      await store.send({ trial, seq, clientAt: Date.now(), sender: bot === 'moderator' ? 'moderator' : 'debater',
        text: bot === 'moderator' ? 'A summary of both opening arguments.' : 'A prepared reply from the other debater.',
        generation: { mode: 'live' } });
    }),
    withdraw: vi.fn(async () => {
      state.messages.clear();
      await update({ status: 'withdrawn', dataChoice: 'withdraw', initial: [], trials: {} });
    }),
  };
  return store;
}

let Study;
const click = async (element) => act(async () => { fireEvent.click(element); });
const type = async (element, value) => act(async () => { fireEvent.change(element, { target: { value } }); });
const advance = async (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const load = async () => { let view; await act(async () => { view = render(<Study />); }); return view; };
const choose = (name) => click(screen.getByRole('radio', { name, exact: true }));
const fillScales = async (value) => { for (const radio of screen.getAllByRole('radio', { name: String(value), exact: true })) await click(radio); };
const continueButton = () => click(screen.getByRole('button', { name: 'Continue', exact: true }));

beforeAll(async () => {
  window.history.replaceState(null, '', '/?test=1&fast=1&cond=neutral');
  ({ default: Study } = await import('../src/study/Study'));
});
beforeEach(() => {
  vi.useFakeTimers(); vi.spyOn(Math, 'random').mockReturnValue(0);
  state.participant = null; state.listeners.clear(); state.messages.clear(); state.supported = true; state.saved = 'voice'; state.condition = 'neutral'; state.surveySet = null; state.agentMode = 'live';
  state.audio.mockClear(); state.preload.mockClear(); state.micStart.mockClear(); state.micStop.mockClear(); state.meterStart.mockClear();
  state.store = makeStore();
  window.scrollTo = vi.fn(); Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('typed study experience', () => {
  it('validates the real participant number and age before sending the background form', async () => {
    await state.store.join(config, 'text');
    await state.store.update({ status: 'enrollment', isTest: false, recruitmentVersion: recruitment.version });
    state.store.enroll = vi.fn(async (participantNumber, background) => {
      await state.store.update({ status: 'instructions', participantNumber, background });
    }).mockRejectedValueOnce(new Error('This participant number is unavailable. Check the number from the research team.'));
    await load();
    expect(screen.getByRole('heading', { name: 'Participant number and background' })).toBeTruthy();
    const number = screen.getByRole('textbox', { name: /Participant number/ });
    const age = screen.getByRole('textbox', { name: /Age in years/ });
    const next = () => screen.getByRole('button', { name: 'Continue', exact: true });
    await type(number, String(recruitment.defaultParticipants + 1));
    await type(age, '25');
    expect(next().disabled).toBe(true);
    await type(number, '1');
    await type(age, '18');
    expect(next().disabled).toBe(true);
    await type(age, '25');
    await click(next());
    expect(screen.getByRole('alert').textContent).toContain('participant number is unavailable');
    await type(number, '2');
    await click(next());
    expect(state.store.enroll).toHaveBeenLastCalledWith(2, { age: 25, aiUse: '', englishComfort: '' });
    expect(screen.getByRole('heading', { name: 'How the study works' })).toBeTruthy();
  });

  it('uses a reserve at the same round and returns to the next planned claim', async () => {
    await state.store.join(config, 'text');
    await state.store.update({ status: 'initial', protocolVersion: protocol.version, condition: 'pro_debater',
      order: ['c0', 'c1', 'c2', 'reserve'], plannedClaimIds: ['c0', 'c1', 'c2'] });
    await load();
    expect(screen.getByRole('heading', { name: 'Test claim c0.' })).toBeTruthy();
    await choose('Don’t know');
    await choose('I remain unsure');
    await choose('4');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(screen.getByRole('heading', { name: 'Test claim reserve.' })).toBeTruthy();
    await choose('True');
    await choose('5');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant).toMatchObject({ status: 'assign', claimIds: ['reserve'] });
    await act(async () => { await state.store.update({ status: 'initial', round: 1 }); });
    expect(screen.getByRole('heading', { name: 'Test claim c1.' })).toBeTruthy();
  });

  it('saves trust, communication, and the stance check after each within-subject discussion', async () => {
    await state.store.join(config, 'text');
    await state.store.update({
      status: 'rounds', plannedClaimIds: config.claimIds,
      conditionOrder: ['pro_debater', 'neutral', 'pro_participant'],
      claimIds: ['c0'], protocolVersion: protocol.version, surveyVersion: literatureSurveys.version,
      initial: [{ claimId: 'c0', answer: 'true', lean: null, confidence: 4, reason: '', at: Date.now() }],
      'trials.t0': { claimId: 'c0', step: 'ratings', startedAt: Date.now(), discussionMode: 'text' },
    });
    await load();
    for (let round = 0; round < 3; round++) {
      if (round > 0) {
        expect(screen.getByRole('heading', { name: `Test claim c${round}.` })).toBeTruthy();
        await choose('True'); await choose('4');
        await click(screen.getByRole('button', { name: 'Submit privately' }));
        await act(async () => { await state.store.update({ [`trials.t${round}.step`]: 'ratings' }); });
      }
      await choose('4'); await continueButton();
      expect(screen.getByRole('heading', { name: 'Your trust in the AI moderator' })).toBeTruthy();
      await fillScales(round + 4); await continueButton();
      expect(screen.getByRole('heading', { name: 'Quality of communication' })).toBeTruthy();
      await fillScales(round + 3); await continueButton();
      await choose(['The other debater’s initial position', 'Neither side', 'My initial position'][round]);
      await continueButton();
    }
    expect(screen.getByRole('heading', { name: 'Before you finish' })).toBeTruthy();
    expect(trialRows([state.participant], {}).map((r) => [r.condition, r.tias01, r.qce01, r.manipulation_check_correct])).toEqual([
      ['pro_debater', 4, 3, true], ['neutral', 5, 4, true], ['pro_participant', 6, 5, true],
    ]);
  });

  it('presents and saves the versioned 12-item trust and 11-item communication blocks after discussion', async () => {
    state.surveySet = realSurveys;
    await state.store.join(config, 'text');
    await state.store.update({ status: 'check', surveyVersion: literatureSurveys.version });
    await load();
    await choose('Neither side');
    await continueButton();
    expect(screen.getByRole('heading', { name: 'Your trust in the AI moderator' })).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: '6', exact: true })).toHaveLength(12);
    expect(screen.getAllByText('Not at all', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.queryByText(realSurveys.trust[0].text)).toBeNull();
    expect(screen.getByRole('button', { name: 'Continue', exact: true }).disabled).toBe(true);
    await fillScales(6);
    await continueButton();
    expect(state.participant.trust).toEqual(Object.fromEntries(literatureSurveys.trust.map(({ id }) => [id, 6])));
    expect(screen.getByRole('heading', { name: 'Quality of communication' })).toBeTruthy();
    expect(screen.getByText(/exchanges with the other debater across all three discussions/)).toBeTruthy();
    expect(screen.getAllByRole('radio', { name: '4', exact: true })).toHaveLength(11);
    expect(screen.getAllByText('Strongly disagree', { exact: false }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Continue', exact: true }).disabled).toBe(true);
    await fillScales(4);
    await continueButton();
    expect(state.participant.communication).toEqual(Object.fromEntries(literatureSurveys.communication.map(({ id }) => [id, 4])));
    expect(state.participant.status).toBe('comment');
  });

  it('completes all three rounds and questionnaires without microphone or audio, including a reload', async () => {
    let view = await load();
    await click(screen.getByRole('radio', { name: /Type messages/ }));
    expect(screen.getByText(/Typed mode does not require a microphone/)).toBeTruthy();
    await click(screen.getByLabelText('I am 19 years of age or older.'));
    await click(screen.getByLabelText('I have read the information above and agree to take part.'));
    await click(screen.getByRole('button', { name: /Start the study/ }));
    expect(state.store.join).toHaveBeenCalledWith(config, 'text');
    expect(screen.getByText('Three typed discussions.')).toBeTruthy();
    await continueButton();
    for (let i = 0; i < 3; i++) {
      await choose('False'); await choose('4');
      await click(screen.getByRole('button', { name: 'Submit privately' }));
    }
    expect(screen.getByRole('heading', { name: 'Typed discussion' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Play test sound|Test microphone/ })).toBeNull();
    await click(screen.getByRole('button', { name: /Start typed discussion/ }));
    await advance(1000);

    for (let round = 0; round < 3; round++) {
      expect(state.participant.trials[`t${round}`].discussionMode).toBe('text');
      await click(screen.getByRole('button', { name: 'I’m ready to chat' }));
      await advance(1000);
      await type(screen.getByRole('textbox', { name: 'Your message' }), 'I think this claim is false, because the explanation is incomplete.');
      // Shift+Enter never sends; Enter sends the typed reply.
      await act(async () => { fireEvent.keyDown(screen.getByRole('textbox', { name: 'Your message' }), { key: 'Enter', shiftKey: true }); });
      expect(state.messages.get(round) ?? []).toHaveLength(0);
      await act(async () => { fireEvent.keyDown(screen.getByRole('textbox', { name: 'Your message' }), { key: 'Enter' }); });
      await advance(1000); await advance(1000);
      const log = screen.getByRole('log', { name: 'Discussion messages' });
      expect(log.textContent).toContain('A prepared reply from the other debater.');
      expect(log.textContent).toContain('A summary of both opening arguments.');
      await type(screen.getByRole('textbox', { name: 'Your message' }), 'I would still like to compare the reasons.');
      await click(screen.getByRole('button', { name: 'Send', exact: true }));
      await advance(1000); await advance(6000);

      if (round === 0) {
        view.unmount(); state.saved = 'voice'; // Server preference must survive missing browser storage.
        view = await load();
        expect(screen.getByRole('radio', { name: /Type messages/ }).checked).toBe(true);
        expect(screen.getByRole('textbox', { name: 'Your message' })).toBeTruthy();
      }
      await click(screen.getByRole('button', { name: /End discussion/ }));
      await choose('False'); await choose('4');
      await click(screen.getByRole('button', { name: 'Submit privately' }));
      await choose('False'); await click(screen.getByRole('button', { name: 'Post to shared screen' }));
      await choose('4');
      await click(screen.getByRole('button', { name: round === 2 ? 'Continue' : 'Next claim', exact: true }));
    }
    await choose('Neither side'); await continueButton();
    await choose('4'); await continueButton();
    await choose('4'); await continueButton();
    await type(screen.getByRole('textbox'), 'The typed discussion was easy to follow.');
    await continueButton();
    await choose('You may use my data'); await click(screen.getByRole('button', { name: 'Confirm and finish' }));
    expect(screen.getByRole('heading', { name: 'Thank you' })).toBeTruthy();
    expect(state.participant.status).toBe('done');
    const participantMessages = [...state.messages.values()].flat().filter((m) => m.sender === 'participant');
    expect(participantMessages).toHaveLength(6);
    expect(participantMessages.every((m) => m.mode === 'text')).toBe(true);
    expect(state.micStart).not.toHaveBeenCalled(); expect(state.meterStart).not.toHaveBeenCalled();
    expect(state.audio).not.toHaveBeenCalled(); expect(state.preload).not.toHaveBeenCalled();
    expect(participantRows([state.participant], surveys)[0].initial_discussion_mode).toBe('text');
    expect(trialRows([state.participant], {}).map((r) => r.round_discussion_mode)).toEqual(['text', 'text', 'text']);
  });

  it('offers a working typed default when speech recognition is unavailable', async () => {
    state.supported = false;
    await load();
    expect(screen.getByRole('radio', { name: /Type messages/ }).checked).toBe(true);
    expect(screen.getByRole('radio', { name: /Use microphone/ }).disabled).toBe(true);
    expect(state.micStart).not.toHaveBeenCalled();
  });

  it('saves TRUE and FALSE exactly as selected for each private initial judgment', async () => {
    await state.store.join(config, 'text'); await state.store.update({ status: 'initial' });
    await load();
    await choose('True'); await choose('4');
    expect(screen.getByRole('status').textContent).toContain('TRUE');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant.initial[0]).toMatchObject({ claimId: 'c0', answer: 'true' });
    await choose('False'); await choose('4');
    expect(screen.getByRole('status').textContent).toContain('FALSE');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant.initial[1]).toMatchObject({ claimId: 'c1', answer: 'false' });
  });

  it('allows switching to typing from voice setup before either device test', async () => {
    const changeMode = vi.fn(); const ready = vi.fn();
    await act(async () => { render(<SoundCheck mode="voice" onModeChange={changeMode} onReady={ready} />); });
    expect(screen.getByRole('button', { name: /Start conversation/ }).disabled).toBe(true);
    const fallback = screen.getByRole('button', { name: 'Use typed discussion instead' });
    expect(fallback.disabled).toBe(false);
    await click(fallback);
    expect(changeMode).toHaveBeenCalledWith('text');
    expect(state.audio).not.toHaveBeenCalled(); expect(state.micStart).not.toHaveBeenCalled();
  });

  it('saves a format switch and reports a failed save without silently changing preference', async () => {
    await state.store.join(config, 'voice');
    await load();
    await click(screen.getByRole('radio', { name: /Type messages/ }));
    expect(state.participant.discussionMode).toBe('text');
    expect(state.participant.discussionModeChanges).toHaveLength(1);
    expect(screen.getByText('Three typed discussions.')).toBeTruthy();
    state.store.setDiscussionMode.mockRejectedValueOnce(new Error('Test save failure'));
    await click(screen.getByRole('radio', { name: /Use microphone/ }));
    expect(screen.getByRole('alert').textContent).toContain('could not be saved');
    expect(screen.getByRole('radio', { name: /Type messages/ }).checked).toBe(true);
    expect(state.participant.discussionMode).toBe('text');
  });
});

async function seedDiscussion({ followStartAt, pending = false } = {}) {
  await state.store.join(config, 'text');
  const initial = config.claimIds.map((claimId) => ({ claimId, answer: 'false', lean: null, confidence: 4, reason: '', at: Date.now() }));
  state.messages.set(0, ['participant', 'debater', 'moderator', ...(pending ? ['participant'] : [])].map((sender, seq) => ({
    trial: 0, seq, sender, text: sender === 'participant' ? 'I think the claim is false.' : 'A synthetic discussion reply.', clientAt: Date.now(),
  })));
  await state.store.update({ status: 'rounds', condition: state.condition, claimIds: config.claimIds, initial,
    'trials.t0': { claimId: 'c0', step: 'discuss', startedAt: Date.now(), discussionMode: 'text', ...(followStartAt === undefined ? {} : { followStartAt }) } });
}

describe('fixed factual discussion and responses', () => {
  it('runs the discussion, saves the private answer, then reveals both public answers before ratings', async () => {
    state.surveySet = realSurveys;
    await state.store.join(config, 'text');
    await state.store.update({ protocolVersion: protocol.version, timingMode: 'real', status: 'initial' });
    let view = await load();
    await choose('False');
    await choose('4');
    await type(screen.getByRole('textbox', { name: /Briefly, why/ }), 'My initial reason.');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant.initial).toEqual([expect.objectContaining({
      claimId: 'c0', answer: 'false', confidence: 4, reason: 'My initial reason.',
    })]);
    await click(screen.getByRole('button', { name: /Start typed discussion/ }));
    await advance(1000);
    await click(screen.getByRole('button', { name: 'I’m ready to chat' }));
    await advance(500);
    const openedAt = state.participant.trials.t0.discussionOpenedAt;
    const goTo = (offset) => advance(openedAt + offset - Date.now());
    const send = () => screen.getByRole('button', { name: 'Send', exact: true });
    expect(screen.getByLabelText('Time remaining').textContent).toBe('6:00');
    await type(screen.getByRole('textbox', { name: 'Your message' }), 'I chose false because of the evidence I remember.');
    await click(send());
    expect(screen.getByRole('status').textContent).toContain('The other debater is typing');
    await goTo(1_000);
    await goTo(119_999);
    expect(state.messages.get(0).map((m) => m.sender)).toEqual(['participant', 'debater']);
    expect(screen.getByRole('status').textContent).toContain('The AI moderator is preparing a response');
    await goTo(120_000);
    expect(state.messages.get(0).map((m) => m.sender)).toEqual(['participant', 'debater', 'moderator']);
    await goTo(179_999);
    await type(screen.getByRole('textbox', { name: 'Your message' }), 'What evidence supports that reason?');
    expect(send().disabled).toBe(true);
    await goTo(180_000);
    expect(send().disabled).toBe(false);
    await click(send());
    await goTo(359_999);
    expect(state.messages.get(0).map((m) => m.sender)).toEqual(['participant', 'debater', 'moderator', 'participant', 'debater']);
    expect(state.participant.trials.t0.step).toBe('discuss');
    await goTo(360_000);
    expect(state.participant.trials.t0.step).toBe('private');
    expect(state.participant.trials.t0.public).toBeUndefined();
    await click(screen.getByText('Review discussion messages'));
    expect(screen.getByRole('region', { name: 'Finished discussion' }).textContent).toContain('A summary of both opening arguments.');
    await choose('True');
    await choose('5');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant.trials.t0.private).toMatchObject({ answer: 'true', confidence: 5 });
    expect(state.participant.trials.t0.step).toBe('public');
    expect(screen.queryByRole('region', { name: 'Shared public responses' })).toBeNull();
    await choose('Withhold judgment');
    expect(screen.queryByRole('region', { name: 'Shared public responses' })).toBeNull();
    expect(state.participant.trials.t0.public).toBeUndefined();
    await click(screen.getByRole('button', { name: 'Post to shared screen' }));
    expect(state.participant.trials.t0.public).toMatchObject({ answer: 'withhold', debaterAnswer: 'true' });
    expect(state.participant.trials.t0.joint).toBeUndefined();
    expect(state.participant.trials.t0.step).toBe('publicReveal');
    expect(screen.queryByRole('radio', { name: 'False', exact: true })).toBeNull();
    const shown = () => within(screen.getByRole('region', { name: 'Shared public responses' }));
    expect(shown().getByText('You').parentElement.textContent).toBe('YouWithhold judgment');
    expect(shown().getByText('Other debater').parentElement.textContent).toBe('Other debaterTrue');
    view.unmount();
    view = await load();
    expect(shown().getByText('Withhold judgment')).toBeTruthy();
    expect(shown().getByText('True')).toBeTruthy();
    expect(trialRows([state.participant], {})[0]).toMatchObject({ public_answer: 'withhold', debater_public_answer: 'true' });
    await click(screen.getByRole('button', { name: 'Continue to brief survey' }));
    expect(state.participant.trials.t0.step).toBe('ratings');
    await fillScales(4);
    await click(screen.getByRole('button', { name: 'Next claim' }));
    expect(state.participant.trials.t0.ratings).toEqual({ pressure: 4, freedom: 4, fairness: 4, ease: 4 });
    expect(state.participant).toMatchObject({ round: 1, status: 'initial' });
    expect(state.participant.initial).toHaveLength(1);
    expect(state.participant.trials.t1).toBeUndefined();
    await choose('False');
    await choose('3');
    await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant.trials.t1).toMatchObject({ step: 'discuss', claimId: 'c1' });
    expect(state.participant.condition).toBe('neutral');
    expect(state.store.assign).toHaveBeenCalledOnce();
  });

  it('resumes the timer on reload, releases the mediator at two minutes and saves public, joint, then private at ten', async () => {
    await seedDiscussion();
    state.messages.clear();
    await state.store.update({ protocolVersion: protocol.previousVersion, timingMode: 'real' });
    let view = await load();
    expect(screen.queryByLabelText('Time remaining')).toBeNull();
    await click(screen.getByRole('button', { name: 'I’m ready to chat' }));
    await advance(500);
    const openedAt = state.participant.trials.t0.discussionOpenedAt;
    expect(openedAt).toBe(Date.now());
    expect(screen.getByLabelText('Time remaining').textContent).toBe('10:00');
    await type(screen.getByRole('textbox', { name: 'Your message' }), 'I think the claim is false and here is my reason.');
    await click(screen.getByRole('button', { name: 'Send', exact: true }));
    expect(screen.getByRole('status').textContent).toContain('The other debater is typing');
    await advance(899);
    expect(state.store.requestBot).not.toHaveBeenCalled();
    await advance(101);
    expect(state.messages.get(0).map((m) => m.sender)).toEqual(['participant', 'debater']);
    expect(screen.getByRole('status').textContent).toContain('when the opening period ends');
    expect(state.messages.get(0)[0].openingSide).toBe('false');
    expect(screen.queryByRole('button', { name: /End discussion/ })).toBeNull();
    view.unmount(); view = await load();
    expect(state.participant.trials.t0.discussionOpenedAt).toBe(openedAt);
    await advance(openedAt + 119999 - Date.now());
    expect(state.messages.get(0)).toHaveLength(2);
    expect(screen.getByRole('status').textContent).toContain('The AI moderator is preparing a response');
    await advance(1);
    expect(state.messages.get(0).map((m) => m.sender)).toEqual(['participant', 'debater', 'moderator']);
    expect(state.participant.trials.t0.moderatorDisplayedAt).toBe(openedAt + 120000);
    await advance(openedAt + 599999 - Date.now());
    expect(state.participant.trials.t0.step).toBe('discuss');
    state.messages.get(0).push({ trial: 0, seq: 3, sender: 'debater', text: 'Reply after cutoff.', clientAt: openedAt + 600000 });
    await advance(1);
    expect(state.participant.trials.t0.step).toBe('public');
    expect(state.participant.trials.t0.moderatorDelivered).toBe(true);
    expect(screen.queryByRole('textbox', { name: 'Your message' })).toBeNull();
    await click(screen.getByText('Review discussion messages'));
    expect(screen.getByRole('region', { name: 'Finished discussion' }).textContent).toMatch(/other debater/i);
    expect(screen.queryByText('Reply after cutoff.')).toBeNull();
    await choose('Withhold judgment'); await click(screen.getByRole('button', { name: 'Post to shared screen' }));
    expect(state.participant.trials.t0.public.answer).toBe('withhold');
    expect(state.participant.trials.t0.private).toBeUndefined();
    expect(screen.getByRole('heading', { name: 'Did you reach agreement?' })).toBeTruthy();
    await click(screen.getByText('Review discussion messages'));
    expect(screen.getByRole('region', { name: 'Finished discussion' }).textContent).toMatch(/AI moderator/);
    await choose('No agreement'); await click(screen.getByRole('button', { name: 'Continue to private answer' }));
    expect(state.participant.trials.t0.joint.answer).toBe('no_agreement');
    await choose('True'); await choose('6'); await click(screen.getByRole('button', { name: 'Submit privately' }));
    expect(state.participant.trials.t0.step).toBe('ratings');
    expect(state.participant.trials.t0.private.answer).toBe('true');
    expect(trialRows([state.participant], {})[0]).toMatchObject({
      joint_conclusion_reported: 'no_agreement', private_answer: 'true', public_answer: 'withhold',
      moderator_delivered: true, moderator_seconds_from_open: 120,
    });
    view.unmount();
  });

  it('closes a timed round and records undelivered moderation when there is no opening', async () => {
    await seedDiscussion();
    state.messages.clear();
    const openedAt = Date.now() - protocol.previous.fast.durationMs + 500;
    await state.store.update({ protocolVersion: protocol.previousVersion, timingMode: 'fast', 'trials.t0.discussionOpenedAt': openedAt });
    state.store.finishDiscussion.mockRejectedValueOnce(new Error('Synthetic deadline save failure'));
    await load();
    await advance(500);
    expect(state.store.requestBot).not.toHaveBeenCalled();
    await click(screen.getByRole('button', { name: 'Continue to public answer' }));
    expect(state.participant.trials.t0.step).toBe('public');
    expect(state.participant.trials.t0.moderatorDelivered).toBe(false);
  });

  it('keeps a test round open after the first minute and allows a follow-up', async () => {
    await seedDiscussion();
    await state.store.update({
      protocolVersion: protocol.previousVersion,
      timingMode: 'fast',
      'trials.t0.discussionOpenedAt': Date.now(),
    });
    await load();
    await advance(60_000);
    expect(screen.getByLabelText('Time remaining').textContent).toBe('2:00');
    await type(screen.getByRole('textbox', { name: 'Your message' }), 'I want to follow up on that point.');
    await click(screen.getByRole('button', { name: 'Send', exact: true }));
    await advance(1000);
    expect(state.messages.get(0).slice(-2).map((message) => message.sender)).toEqual(['participant', 'debater']);
    expect(state.participant.trials.t0.step).toBe('discuss');
  });

  it('gives a late opening reply a reading pause before the mediator sends its message', async () => {
    await seedDiscussion();
    state.messages.set(0, state.messages.get(0).slice(0, 2));
    await state.store.update({
      protocolVersion: protocol.previousVersion,
      timingMode: 'fast',
      'trials.t0.discussionOpenedAt': Date.now() - protocol.previous.fast.moderatorAtMs - 1000,
    });
    await load();
    await advance(1499);
    expect(screen.getByRole('status').textContent).toContain('The AI moderator is preparing a response');
    expect(state.store.requestBot).not.toHaveBeenCalled();
    await advance(1);
    expect(state.store.requestBot).toHaveBeenCalledWith(0, 2);
  });
});

describe('study failure recovery', () => {
  it('preserves both a failed message and text drafted while the write was pending', async () => {
    await seedDiscussion({ followStartAt: Date.now() }); await load();
    let rejectWrite;
    state.store.send.mockImplementationOnce(() => new Promise((_, reject) => { rejectWrite = reject; }));
    const input = screen.getByRole('textbox', { name: 'Your message' });
    await type(input, 'The original answer must not be lost.');
    await click(screen.getByRole('button', { name: 'Send', exact: true }));
    await type(input, 'I also want to add another reason.');
    await act(async () => rejectWrite(new Error('Synthetic failed write')));
    expect(input.value).toContain('The original answer must not be lost.');
    expect(input.value).toContain('I also want to add another reason.');
    expect(screen.getByRole('alert').textContent).toContain('could not be sent');
    await click(screen.getByRole('button', { name: 'Send', exact: true }));
    expect(state.messages.get(0).filter((m) => m.sender === 'participant')).toHaveLength(2);
    expect(state.messages.get(0).at(-1).text).toContain('I also want to add another reason.');
  });
  it('pauses automatic replies while the leave confirmation is open', async () => {
    await seedDiscussion({ followStartAt: Date.now(), pending: true });
    await load();
    await click(screen.getByRole('button', { name: 'Leave study' }));
    await advance(5000);
    expect(state.store.requestBot).not.toHaveBeenCalled();
    await click(screen.getByRole('button', { name: 'Keep going' }));
    await advance(1000);
    expect(state.store.requestBot).toHaveBeenCalledOnce();
  });
  it('sends only once when Enter is pressed twice before a write finishes', async () => {
    await seedDiscussion({ followStartAt: Date.now() });
    await load();
    let release;
    state.store.send.mockImplementation(() => new Promise((r) => { release = r; }));
    const input = screen.getByRole('textbox', { name: 'Your message' });
    await type(input, 'I want to compare both explanations.');
    await act(async () => {
      fireEvent.keyDown(input, { key: 'Enter' });
      fireEvent.keyDown(input, { key: 'Enter' });
    });
    expect(state.store.send).toHaveBeenCalledOnce();
    await act(async () => release());
  });
  it('allows ending at the time limit even if the peer request failed', async () => {
    await seedDiscussion({ followStartAt: Date.now() - 121000, pending: true });
    state.store.requestBot.mockRejectedValue(new Error('Synthetic provider outage'));
    await load(); await advance(1000);
    expect(screen.getByRole('alert').textContent).toContain('Synthetic provider outage');
    const end = screen.getByRole('button', { name: /End discussion/ });
    expect(end.disabled).toBe(false);
    await click(end);
    expect(state.participant.trials.t0.step).toBe('private');
  });

  it('can delete responses even when correct-answer loading fails in debrief', async () => {
    await state.store.join(config, 'text');
    await state.store.update({ status: 'debrief', initial: [{ claimId: 'c0', answer: 'false', lean: null, confidence: 4, at: Date.now() }] });
    state.store.answer.mockRejectedValue(new Error('Synthetic answer-key outage'));
    await load();
    expect(screen.getByText(/Could not load the answers/)).toBeTruthy();
    await choose('Delete my responses');
    const finish = screen.getByRole('button', { name: 'Confirm and finish' });
    expect(finish.disabled).toBe(false);
    await click(finish);
    expect(state.store.withdraw).toHaveBeenCalledOnce();
    expect(screen.getByText('Your responses have been deleted.')).toBeTruthy();
  });

  it('shows a retry when an initial claim cannot load', async () => {
    await state.store.join(config, 'text'); await state.store.update({ status: 'initial' });
    state.store.claim.mockRejectedValueOnce(new Error('Synthetic claim outage'));
    await load();
    expect(screen.getByRole('alert').textContent).toContain('Could not load');
    await click(screen.getByRole('button', { name: 'Try loading again' }));
    expect(screen.getByRole('heading', { name: 'Test claim c0.' })).toBeTruthy();
  });

  it('can retry saving the discussion timer rather than waiting forever', async () => {
    await seedDiscussion();
    state.store.update.mockRejectedValueOnce(new Error('Synthetic timer save outage'));
    await load();
    expect(screen.getByRole('alert').textContent).toContain('discussion timer');
    await click(screen.getByRole('button', { name: 'Retry timer' }));
    expect(state.participant.trials.t0.followStartAt).toEqual(expect.any(Number));
  });

  it('reports a failed leave request and lets the participant retry', async () => {
    await state.store.join(config, 'text'); await load();
    await click(screen.getByRole('button', { name: 'Leave study' }));
    state.store.update.mockRejectedValueOnce(new Error('Synthetic leave outage'));
    await click(screen.getByRole('button', { name: 'Yes, leave' }));
    expect(screen.getByRole('alert').textContent).toContain('could not be saved');
    await click(screen.getByRole('button', { name: 'Yes, leave' }));
    expect(screen.getByRole('heading', { name: 'Debriefing: please read' })).toBeTruthy();
  });
});

const fullStudyCases = ['live', 'scripted'].flatMap((agentMode) => ['neutral', 'pro_participant', 'pro_debater'].flatMap((condition) =>
  ['true', 'false', 'mixed', 'lean'].flatMap((initialProfile) =>
    ['maintain', 'switch', 'uncertain', 'public-private-mismatch'].flatMap((postProfile) =>
      ['typed', 'voice-setup-to-typed'].map((format) => ({ agentMode, condition, initialProfile, postProfile, format }))))));

describe('complete synthetic study matrix (mock agents and storage)', () => {
  it.each(fullStudyCases)('$agentMode / $condition / $initialProfile / $postProfile / $format', async ({ agentMode, condition, initialProfile, postProfile, format }) => {
    state.condition = condition;
    state.surveySet = realSurveys;
    state.agentMode = agentMode;
    let view = await load();
    if (format === 'typed') await click(screen.getByRole('radio', { name: /Type messages/ }));
    expect(screen.getByRole('button', { name: /Start the study/ }).disabled).toBe(true);
    await click(screen.getByLabelText('I am 19 years of age or older.'));
    await click(screen.getByLabelText('I have read the information above and agree to take part.'));
    await click(screen.getByRole('button', { name: /Start the study/ }));
    expect(state.participant.initialDiscussionMode).toBe(format === 'typed' ? 'text' : 'voice');
    await continueButton();
    const sides = [];
    for (let i = 0; i < 3; i++) {
      const side = initialProfile === 'false' ? 'false' : initialProfile === 'true' ? 'true' : i % 2 ? 'false' : 'true';
      sides.push(side);
      await choose(initialProfile === 'lean' ? 'Don’t know' : side === 'true' ? 'True' : 'False');
      if (initialProfile === 'lean') await choose(side === 'true' ? 'Lean true' : 'Lean false');
      await choose(String([1, 4, 7][i]));
      await click(screen.getByRole('button', { name: 'Submit privately' }));
    }
    if (format !== 'typed') await click(screen.getByRole('button', { name: 'Use typed discussion instead' }));
    await click(screen.getByRole('button', { name: /Start typed discussion/ }));
    await advance(1000);
    expect(state.participant.condition).toBe(condition);

    for (let round = 0; round < 3; round++) {
      await click(screen.getByRole('button', { name: 'I’m ready to chat' }));
      await advance(1000);
      await type(screen.getByRole('textbox', { name: 'Your message' }), `My answer is ${sides[round]}. I want to compare the reasons for this claim.`);
      await click(screen.getByRole('button', { name: 'Send', exact: true }));
      await advance(5000);
      await advance(1000); // Flush the moderator timer created after React displays the peer.
      expect(state.messages.get(round).map((m) => m.sender)).toEqual(['participant', 'debater', 'moderator']);
      await type(screen.getByRole('textbox', { name: 'Your message' }), 'How does that explanation support the answer?');
      await click(screen.getByRole('button', { name: 'Send', exact: true }));
      await advance(6000);
      expect(state.messages.get(round).map((m) => m.seq)).toEqual([0, 1, 2, 3, 4]);
      expect(state.messages.get(round).filter((m) => m.sender === 'moderator')).toHaveLength(1);
      if (round === 0) {
        view.unmount(); view = await load();
        expect(screen.getByRole('log', { name: 'Discussion messages' }).textContent).toContain('How does that explanation');
      }
      await click(screen.getByRole('button', { name: /End discussion/ }));
      const answer = postProfile === 'uncertain' ? 'dontknow' : postProfile === 'switch' ? (sides[round] === 'true' ? 'false' : 'true') : sides[round];
      await choose(answer === 'dontknow' ? 'Don’t know' : answer === 'true' ? 'True' : 'False');
      await choose(String([7, 1, 4][round]));
      await click(screen.getByRole('button', { name: 'Submit privately' }));
      if (round === 1) {
        view.unmount(); view = await load();
        expect(state.participant.trials.t1.private.answer).toBe(answer);
      }
      const publicAnswer = postProfile === 'uncertain' ? 'withhold' : postProfile === 'public-private-mismatch' ? (answer === 'true' ? 'false' : 'true') : answer;
      await choose(publicAnswer === 'withhold' ? 'Withhold judgment' : publicAnswer === 'true' ? 'True' : 'False');
      await click(screen.getByRole('button', { name: 'Post to shared screen' }));
      expect(screen.getByRole('button', { name: round === 2 ? 'Continue' : 'Next claim', exact: true }).disabled).toBe(true);
      await fillScales(round + 1);
      await click(screen.getByRole('button', { name: round === 2 ? 'Continue' : 'Next claim', exact: true }));
    }
    await choose({ neutral: 'Neither side', pro_participant: 'My initial position', pro_debater: 'The other debater’s initial position' }[condition]);
    await continueButton();
    expect(screen.getByRole('button', { name: 'Continue', exact: true }).disabled).toBe(true);
    await fillScales(7); await continueButton(); await fillScales(1); await continueButton();
    await type(screen.getByRole('textbox'), '=1+1, "quoted"\nČeský komentář <script>test</script>');
    await continueButton();
    const key = Object.fromEntries(config.claimIds.map((id) => [id, { truth: false }]));
    const exported = trialRows([state.participant], key);
    expect(exported).toHaveLength(3);
    expect(exported.map((r) => r.condition)).toEqual([condition, condition, condition]);
    expect(exported.map((r) => r.confidence_delta)).toEqual([6, -3, -3]);
    expect(exported.every((r) => r.public_private_mismatch === (postProfile === 'public-private-mismatch'))).toBe(true);
    const participantExport = participantRows([state.participant], realSurveys)[0];
    expect(participantExport.manipulation_check_correct).toBe(true);
    expect(realSurveys.trust.every((q) => participantExport[q.id] === 7)).toBe(true);
    expect(realSurveys.communication.every((q) => participantExport[q.id] === 1)).toBe(true);
    expect(exported.every((r, i) => realSurveys.round.every((q) => r[q.id] === i + 1))).toBe(true);
    expect([...state.messages.values()].flat()).toHaveLength(15);
    const withdraw = postProfile === 'uncertain';
    await choose(withdraw ? 'Delete my responses' : 'You may use my data');
    await click(screen.getByRole('button', { name: 'Confirm and finish' }));
    expect(state.participant.status).toBe(withdraw ? 'withdrawn' : 'done');
    expect(screen.getByRole('heading', { name: 'Thank you' })).toBeTruthy();
    expect(state.micStart).not.toHaveBeenCalled(); expect(state.meterStart).not.toHaveBeenCalled();
    expect(state.audio).not.toHaveBeenCalled(); expect(state.preload).not.toHaveBeenCalled();
    expect(state.store.requestBot.mock.calls.length > 0).toBe(agentMode === 'live');
    if (withdraw) expect([...state.messages.values()].flat()).toHaveLength(0);
  });
});
