import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { CONDITIONS, DEMO_TIMING, FAST_TIMING, REAL_TIMING, ROUNDS, stanceOf, type Claim, type Condition, type InputMode } from '../logic';
import { AGENT_MODE, createStore, discussionTiming, type Participant, type PublicConfig, type Surveys } from './data';
import { Discussion } from './Discussion';
import * as S from './screens';
import { Button, Card } from './ui';
import { DiscussionModeChoice } from './DiscussionModeChoice';
import { savedMode, saveMode } from './voice';
import protocol from '../../content/factual-protocol.json';
import literatureSurveys from '../../content/literature-surveys.json';

const params = new URLSearchParams(location.search);
const isTest = params.get('test') === '1';
const forced = CONDITIONS.find((c) => c === params.get('cond')) ?? null;
const timing = !isTest || params.get('timing') === 'real' ? REAL_TIMING : params.get('fast') === '1' ? FAST_TIMING : DEMO_TIMING;
// 앞 단계를 건너뛰고 토론 화면부터 보기 (테스트 모드에서만)
const demo = isTest && params.get('demo') === '1';
const literatureTrust = literatureSurveys.trust.map((item) => ({ ...item, low: 'Not at all', high: 'Extremely' }));

export default function Study() {
  const store = useMemo(() => createStore(isTest, forced, isTest && !forced && !demo && AGENT_MODE === 'live'), []);
  const [base, setBase] = useState<{ config: PublicConfig; surveys: Surveys } | null>(null);
  const [p, setP] = useState<Participant | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [mode, setMode] = useState<InputMode>(savedMode);
  const [savingMode, setSavingMode] = useState(false);
  const [modeError, setModeError] = useState('');

  useEffect(() => {
    if (p?.discussionMode) { setMode(p.discussionMode); saveMode(p.discussionMode); }
  }, [p?.discussionMode]);

  async function changeMode(next: InputMode) {
    if (next === mode || savingMode) return;
    const previous = mode;
    setMode(next); saveMode(next); setModeError('');
    if (!p) return;
    setSavingMode(true);
    try { await store.setDiscussionMode(next, p.status === 'rounds' ? p.round : undefined); }
    catch {
      setMode(previous); saveMode(previous);
      setModeError('Your discussion format could not be saved. Please try again.');
    } finally { setSavingMode(false); }
  }

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    (async () => {
      await store.signIn();
      const [config, surveys] = await Promise.all([store.publicConfig(), store.surveys()]);
      if (cancelled) return;
      if (demo) await store.demo(config, savedMode());
      if (cancelled) return;
      setBase({ config, surveys });
      // 서버가 저장을 확인한 상태만 화면에 반영한다. 그래야 다음 화면의 읽기 권한이 보장된다.
      stop = onSnapshot(store.me(), { includeMetadataChanges: true }, (s) => {
        if (!s.metadata.hasPendingWrites) setP((s.data() as Participant) ?? null);
      }, () => setError(true));
    })().catch((e) => { console.error(e); setError(true); });
    return () => { cancelled = true; stop(); };
  }, [store]);

  async function restart(skip: boolean) {
    await store.signOut();
    const url = new URL(location.href);
    if (skip) url.searchParams.set('demo', '1'); else url.searchParams.delete('demo');
    location.replace(url);
  }

  const screen = p ? `${p.status}-${p.round}-${p.trials?.[`t${p.round}`]?.step}-${p.initial?.length}` : 'consent';
  useEffect(() => { window.scrollTo(0, 0); setLeaving(false); }, [screen]);

  const timeline = p?.protocolVersion === protocol.version;
  const usesLiteratureSurveys = p?.surveyVersion === literatureSurveys.version;
  const discussionWindow = p ? discussionTiming(p) : undefined;
  const total = p && (p.status === 'rounds' || (timeline && p.status === 'initial')) ? `Discussion ${p.round + 1} of ${ROUNDS}` : '';

  let body;
  if (error) body = <Card><h1>Something went wrong</h1><p>Please check your connection and reload the page.</p></Card>;
  else if (!base || p === undefined) body = <Card><p>Loading…</p></Card>;
  else if (p === null) body = <S.Consent store={store} config={base.config} mode={mode} onModeChange={(m) => void changeMode(m)} />;
  else if (p.status === 'enrollment') body = <S.Enrollment store={store} participant={p} config={base.config} prefilledNumber={params.get('participant') ?? ''} />;
  else if (p.status === 'instructions') body = <S.Instructions store={store} mode={mode} discussionMinutes={discussionWindow && discussionWindow.durationMs / 60_000} timeline={timeline} roundSurveys={!!p.conditionOrder} />;
  else if (p.status === 'initial') body = <S.InitialJudgment store={store} p={p} />;
  else if (p.status === 'assign') body = <S.Matching store={store} timing={timing} mode={mode} onModeChange={(m) => void changeMode(m)} />;
  else if (p.status === 'rounds') body = <Round key={p.round} store={store} p={p} surveys={base.surveys} mode={mode} paused={leaving} />;
  else if (p.status === 'check') body = <S.ManipulationCheck onSubmit={(v) => store.update({ manipulationCheck: v, status: 'trust' })} />;
  else if (p.status === 'trust') body = <S.SurveyPage key="trust" title="Your trust in the AI moderator"
    instructions={usesLiteratureSurveys ? 'Think about the AI moderator across all three discussions. Rate how well each statement describes your experience.' : undefined}
    items={usesLiteratureSurveys ? literatureTrust : base.surveys.trust} onSubmit={(v) => store.update({ trust: v, status: 'communication' })} />;
  else if (p.status === 'communication') body = <S.SurveyPage key="comm" title="Quality of communication"
    instructions={usesLiteratureSurveys ? 'Think about your exchanges with the other debater across all three discussions.' : undefined}
    items={usesLiteratureSurveys ? literatureSurveys.communication : base.surveys.communication} onSubmit={(v) => store.update({ communication: v, status: 'comment' })} />;
  else if (p.status === 'comment') body = <S.Comment store={store} />;
  else if (p.status === 'debrief') body = <S.Debrief store={store} p={p} config={base.config} />;
  else body = <S.Done store={store} p={p} />;

  const canLeave = p && !['debrief', 'done', 'withdrawn'].includes(p.status);

  return (
    <>
      {isTest && (
        <div className="testbar">
          TEST MODE{p?.conditionOrder ? ` · ${p.conditionOrder[p.round]}` : ''}{(p?.condition ?? forced) ? ` · ${p?.condition ?? forced}` : ''}{(discussionWindow ? p?.timingMode === 'fast' : timing !== REAL_TIMING) ? ' · short timers' : ''} · {(p?.agentMode ?? (p ? 'scripted' : AGENT_MODE)) === 'live' ? 'live controlled agents' : 'scripted agents'}
          <button type="button" className="link" onClick={() => void restart(false)}>Restart test</button>
          <button type="button" className="link" onClick={() => void restart(true)}>Skip to discussion</button>
        </div>
      )}
      <header>
        <span>Discussion Study</span>
        <span>{total}</span>
        {canLeave ? <button type="button" className="link" onClick={() => setLeaving(true)}>Leave study</button> : <span />}
      </header>
      <main>
        {canLeave && !leaving && p?.status !== 'enrollment' && <div className="study-format">
          <DiscussionModeChoice mode={mode} onChange={(m) => void changeMode(m)} disabled={savingMode} />
          {modeError && <p className="error" role="alert">{modeError}</p>}
        </div>}
        {leaving && (
          <Card>
            <h2>Leave the study?</h2>
            <p>You cannot come back to this point. You will see important information and can choose whether to delete your data.</p>
            <div className="row">
              <Button onClick={() => store.update({ status: 'debrief', exitedEarly: true })}>Yes, leave</Button>
              <button type="button" className="secondary" onClick={() => setLeaving(false)}>Keep going</button>
            </div>
          </Card>
        )}
        <div hidden={leaving}>{body}</div>
      </main>
    </>
  );
}

function Round({ store, p, surveys, mode, paused }: { store: ReturnType<typeof createStore>; p: Participant; surveys: Surveys; mode: InputMode; paused: boolean }) {
  const trial = p.trials[`t${p.round}`];
  const timeline = p.protocolVersion === protocol.version;
  const window = discussionTiming(p);
  const condition = p.conditionOrder?.[p.round] ?? p.condition;
  const trialPath = `trials.t${p.round}`;
  const factual = window !== undefined;
  const [data, setData] = useState<{ claim: Claim; closing: string } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    Promise.all([store.claim(trial.claimId), factual ? '' : store.closing(condition as Condition)])
      .then(([claim, closing]) => setData({ claim, closing }))
      .catch(() => setError(true));
  }, [store, trial.claimId, condition, factual]);

  if (error) return <Card><p className="error">Could not load the discussion. Please reload the page.</p></Card>;
  if (!data) return <Card><p>Loading…</p></Card>;
  const stance = stanceOf(p.initial.find((i) => i.claimId === trial.claimId)!)!;

  if (trial.step === 'discuss') return <Discussion store={store} round={p.round} trial={trial} claim={data.claim} stance={stance} closing={data.closing} timing={timing} agentMode={p.agentMode ?? 'scripted'} mode={mode} paused={paused} fixedWindow={window} />;
  const cutoff = window && trial.discussionOpenedAt !== undefined ? trial.discussionOpenedAt + window.durationMs : Infinity;
  const transcript = factual ? <S.TranscriptReview store={store} round={p.round} cutoff={Math.min(cutoff, trial.discussEndAt ?? Infinity)} /> : undefined;
  if (trial.step === 'public') return <S.PublicResponse store={store} round={p.round} claim={data.claim} factual={factual} timeline={timeline} transcript={transcript} />;
  if (trial.step === 'publicReveal') {
    if (!trial.public?.debaterAnswer) return <Card><p className="error">The public responses could not be loaded. Please reload the page.</p></Card>;
    return <S.PublicResponsesReveal store={store} round={p.round} claim={data.claim} answer={trial.public.answer} debaterAnswer={trial.public.debaterAnswer} transcript={transcript} />;
  }
  if (trial.step === 'joint') return <S.JointConclusion store={store} round={p.round} claim={data.claim} transcript={transcript} />;
  if (trial.step === 'private') return <S.PrivateJudgment store={store} round={p.round} claim={data.claim} factual={factual} timeline={timeline} transcript={timeline ? transcript : undefined} />;
  if (trial.step === 'roundTrust') return <S.SurveyPage key="round-trust" title="Your trust in the AI moderator"
    instructions="Think about the AI moderator in the discussion you just finished."
    items={literatureTrust} onSubmit={(trust) => store.update({ [`${trialPath}.trust`]: trust, [`${trialPath}.step`]: 'roundCommunication' })} />;
  if (trial.step === 'roundCommunication') return <S.SurveyPage key="round-communication" title="Quality of communication"
    instructions="Think about your exchanges with the other debater in the discussion you just finished."
    items={literatureSurveys.communication} onSubmit={(communication) =>
      store.update({ [`${trialPath}.communication`]: communication, [`${trialPath}.step`]: 'roundCheck' })} />;
  if (trial.step === 'roundCheck') return <S.ManipulationCheck inRound onSubmit={(manipulationCheck) => store.update({
    [`${trialPath}.manipulationCheck`]: manipulationCheck, [`${trialPath}.step`]: 'done',
    ...(p.round + 1 === ROUNDS ? { status: 'comment' } : { round: p.round + 1, status: 'initial' }),
  })} />;
  return <S.RoundRatings store={store} p={p} round={p.round} surveys={surveys} factual={factual} timeline={timeline} />;
}
