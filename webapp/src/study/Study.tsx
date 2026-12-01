import { useEffect, useMemo, useState } from 'react';
import { onSnapshot } from 'firebase/firestore';
import { CONDITIONS, DEMO_TIMING, FAST_TIMING, REAL_TIMING, ROUNDS, stanceOf, type Claim, type Condition } from '../logic';
import { createStore, type Participant, type PublicConfig, type Surveys } from './data';
import { Discussion } from './Discussion';
import * as S from './screens';
import { Card } from './ui';

const params = new URLSearchParams(location.search);
const isTest = params.get('test') === '1';
const forced = CONDITIONS.find((c) => c === params.get('cond')) ?? null;
const timing = !isTest || params.get('timing') === 'real' ? REAL_TIMING : params.get('fast') === '1' ? FAST_TIMING : DEMO_TIMING;
// 앞 단계를 건너뛰고 토론 화면부터 보기 (테스트 모드에서만)
const demo = isTest && params.get('demo') === '1';

export default function Study() {
  const store = useMemo(() => createStore(isTest, forced), []);
  const [base, setBase] = useState<{ config: PublicConfig; surveys: Surveys } | null>(null);
  const [p, setP] = useState<Participant | null | undefined>(undefined);
  const [error, setError] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    (async () => {
      await store.signIn();
      const [config, surveys] = await Promise.all([store.publicConfig(), store.surveys()]);
      if (cancelled) return;
      if (demo) await store.demo(config);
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

  const total = p?.status === 'rounds' ? `Discussion ${p.round + 1} of ${ROUNDS}` : '';

  let body;
  if (error) body = <Card><h1>Something went wrong</h1><p>Please check your connection and reload the page.</p></Card>;
  else if (!base || p === undefined) body = <Card><p>Loading…</p></Card>;
  else if (p === null) body = <S.Consent store={store} config={base.config} />;
  else if (p.status === 'instructions') body = <S.Instructions store={store} />;
  else if (p.status === 'initial') body = <S.InitialJudgment store={store} p={p} />;
  else if (p.status === 'assign') body = <S.Matching store={store} timing={timing} />;
  else if (p.status === 'rounds') body = <Round key={p.round} store={store} p={p} surveys={base.surveys} />;
  else if (p.status === 'check') body = <S.ManipulationCheck store={store} />;
  else if (p.status === 'trust') body = <S.SurveyPage key="trust" title="Your trust in the AI moderator" items={base.surveys.trust} onSubmit={(v) => store.update({ trust: v, status: 'communication' })} />;
  else if (p.status === 'communication') body = <S.SurveyPage key="comm" title="Quality of communication" items={base.surveys.communication} onSubmit={(v) => store.update({ communication: v, status: 'comment' })} />;
  else if (p.status === 'comment') body = <S.Comment store={store} />;
  else if (p.status === 'debrief') body = <S.Debrief store={store} p={p} config={base.config} />;
  else body = <S.Done store={store} p={p} />;

  const canLeave = p && !['debrief', 'done', 'withdrawn'].includes(p.status);

  return (
    <>
      {isTest && (
        <div className="testbar">
          TEST MODE{forced ? ` · ${forced}` : ''}{timing === REAL_TIMING ? '' : ' · short waits'}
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
        {leaving && (
          <Card>
            <h2>Leave the study?</h2>
            <p>You cannot come back to this point. You will see important information and can choose whether to delete your data.</p>
            <div className="row">
              <button type="button" onClick={() => void store.update({ status: 'debrief', exitedEarly: true })}>Yes, leave</button>
              <button type="button" className="secondary" onClick={() => setLeaving(false)}>Keep going</button>
            </div>
          </Card>
        )}
        <div hidden={leaving}>{body}</div>
      </main>
    </>
  );
}

function Round({ store, p, surveys }: { store: ReturnType<typeof createStore>; p: Participant; surveys: Surveys }) {
  const trial = p.trials[`t${p.round}`];
  const [data, setData] = useState<{ claim: Claim; closing: string } | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    Promise.all([store.claim(trial.claimId), store.closing(p.condition as Condition)])
      .then(([claim, closing]) => setData({ claim, closing }))
      .catch(() => setError(true));
  }, [store, trial.claimId, p.condition]);

  if (error) return <Card><p className="error">Could not load the discussion. Please reload the page.</p></Card>;
  if (!data) return <Card><p>Loading…</p></Card>;
  const stance = stanceOf(p.initial.find((i) => i.claimId === trial.claimId)!)!;

  if (trial.step === 'discuss') return <Discussion store={store} round={p.round} trial={trial} claim={data.claim} stance={stance} closing={data.closing} timing={timing} />;
  if (trial.step === 'private') return <S.PrivateJudgment store={store} round={p.round} claim={data.claim} />;
  if (trial.step === 'public') return <S.PublicResponse store={store} round={p.round} claim={data.claim} />;
  return <S.RoundRatings store={store} p={p} round={p.round} surveys={surveys} />;
}
