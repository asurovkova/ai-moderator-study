import { useEffect, useState } from 'react';
import { getDocs } from 'firebase/firestore';
import { acceptedClaims, between, ROUNDS, type Answer, type Claim, type Msg, type PublicAnswer, type Side, type Timing } from '../logic';
import type { Participant, PublicConfig, Question, Store, Surveys } from './data';
import { SoundCheck } from './SoundCheck';
import { Bullets, Button, Card, Choices, Icon, Scale, Steps } from './ui';

export function Consent({ store, config }: { store: Store; config: PublicConfig }) {
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  if (!config.studyOpen && !store.isTest)
    return <Card><h1>This study is not open yet</h1><p>Please check back later or contact the researcher who sent you this link.</p></Card>;
  return (
    <Card>
      <p className="eyebrow">Research study</p>
      <h1>Online discussion study</h1>
      <p className="lead">You are invited to a research study about how people discuss factual claims online with another participant and an AI moderator.</p>
      <h2>What you will do</h2>
      <Bullets items={[
        'Judge whether some factual claims are true or false.',
        <>Talk about three of them <b>by voice</b> with another participant, with an AI moderator present.</>,
        'Answer short questions about your views and experience.',
      ]} />
      <h2>Good to know</h2>
      <ul>
        <li>It takes about <b>45–55 minutes</b>. Please use a computer with a microphone and speakers or headphones, in <b>Chrome</b>, Edge or Safari, and finish in one sitting.</li>
        <li>Your answers and what you say in the discussions (as text) are recorded and used for research. We do not store audio recordings.</li>
        <li>To turn speech into text, your browser may send your audio to its maker’s speech service (for example Google, Microsoft or Apple).</li>
        <li>We do not ask for your name or contact details. Do not say or type personal information.</li>
        <li>Taking part is voluntary. You may leave at any time using “Leave study”, and you may ask for your data to be deleted at the end.</li>
        <li>The study involves no more than minimal risk. You will receive further information when it ends.</li>
      </ul>
      {(config.researcher || config.contact || config.irb) && (
        <p className="muted">
          {config.researcher && <>Researcher: {config.researcher}<br /></>}
          {config.contact && <>Contact: {config.contact}<br /></>}
          {config.irb && <>Ethics approval: {config.irb}</>}
        </p>
      )}
      <label className="agree"><input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} /><span>I am 19 years of age or older.</span></label>
      <label className="agree"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} /><span>I have read the information above and agree to take part.</span></label>
      <div className="start-row">
        <Button disabled={!adult || !agree} onClick={() => store.join(config)}>Start the study <Icon name="arrow" /></Button>
        <span className="muted">{adult && agree ? '' : 'Tick both boxes to start.'}</span>
      </div>
    </Card>
  );
}

export function Instructions({ store }: { store: Store }) {
  return (
    <Card>
      <h1>How the study works</h1>
      <ol>
        <li><b>First answers.</b> You will judge claims privately, before any discussion. Answer from what you currently think — please do not search online or use other tools during the study.</li>
        <li><b>Three voice discussions.</b> For each claim, you and another participant (the “other debater”) say what you think. They have not seen your first answers. The AI moderator then summarizes both positions, and you continue talking for 4–5 minutes. You do not need to reach agreement.</li>
        <li><b>After each discussion</b> you answer twice:</li>
      </ol>
      <div className="two">
        <div className="box private"><b>🔒 Private judgment</b><p>Only the research team sees it. The other debater cannot.</p></div>
        <div className="box shared"><b>👥 Public response</b><p>Shown on the shared screen to the other debater.</p></div>
      </div>
      <p>There is no reward or penalty for changing or keeping your view.</p>
      <Button onClick={() => store.update({ status: 'initial' })}>Continue</Button>
    </Card>
  );
}

export function InitialJudgment({ store, p }: { store: Store; p: Participant }) {
  const index = p.initial.length;
  const claimId = p.order[index];
  const done = acceptedClaims(p.initial).length;
  const [claim, setClaim] = useState<Claim | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [lean, setLean] = useState<Side | 'unsure' | null>(null);
  const [confidence, setConfidence] = useState<number>();
  const [reason, setReason] = useState('');

  useEffect(() => {
    setClaim(null); setAnswer(null); setLean(null); setConfidence(undefined); setReason('');
    if (claimId) void store.claim(claimId).then(setClaim);
  }, [claimId, store]);

  if (!claimId) return <Card><h1>Thank you</h1><p>There are no more claims available, so the discussion part cannot start.</p><Button onClick={() => store.update({ status: 'debrief', exitedEarly: true })}>Continue</Button></Card>;
  if (!claim) return <Card><p>Loading…</p></Card>;

  const ready = answer && confidence && (answer !== 'dontknow' || lean);
  const submit = () => {
    const initial = [...p.initial, { claimId, answer: answer!, lean: answer === 'dontknow' ? lean : null, confidence: confidence!, reason: reason.trim(), at: Date.now() }];
    const accepted = acceptedClaims(initial);
    return store.update({ initial, ...(accepted.length === ROUNDS ? { claimIds: accepted, status: 'assign' } : {}) });
  };

  return (
    <Card tone="private">
      <div className="badge private">🔒 Private — only the research team sees this</div>
      <p className="muted">No discussion yet. The other participant will not see these first answers.</p>
      <small>First judgments · {done} of {ROUNDS} claims ready</small>
      <p className="muted">Do you think the following claim is true or false?</p>
      <h1 className="claim">{claim.text}</h1>
      <Choices label="Your judgment" value={answer} onChange={setAnswer} options={[['true', 'True'], ['false', 'False'], ['dontknow', 'Don’t know']]} />
      {answer === 'dontknow' && (
        <Choices label="Do you lean toward either answer? You do not have to choose a side." value={lean} onChange={setLean}
          options={[['true', 'Lean true'], ['false', 'Lean false'], ['unsure', 'I remain unsure']]} />
      )}
      <Scale label="How confident are you in your answer?" value={confidence} onChange={setConfidence} low="Not at all confident" high="Completely confident" />
      <label className="field">Briefly, why? (optional)
        <textarea value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
      </label>
      <Button key={claimId} disabled={!ready} onClick={submit}>Submit privately</Button>
    </Card>
  );
}

export function Matching({ store, timing }: { store: Store; timing: Timing }) {
  const [checked, setChecked] = useState(false);
  const [found, setFound] = useState(false);
  const [error, setError] = useState(false);
  const run = () => { setError(false); store.assign().catch((e) => { console.error(e); setError(true); }); };
  useEffect(() => {
    if (!checked) return;
    const wait = between(timing.matchingMs);
    const a = setTimeout(() => setFound(true), wait * 0.65);
    const b = setTimeout(run, wait);
    return () => { clearTimeout(a); clearTimeout(b); };
  }, [checked]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!checked) return <SoundCheck onReady={() => setChecked(true)} />;
  return (
    <Card>
      <h1>{found ? 'Participant found. Setting up the discussion room…' : 'Looking for another participant…'}</h1>
      <p className="muted">This can take up to a minute. Please keep this window open.</p>
      {error ? <><p className="error">Could not connect.</p><Button onClick={run}>Try again</Button></> : <div className="spinner" aria-hidden />}
    </Card>
  );
}

export function PrivateJudgment({ store, round, claim }: { store: Store; round: number; claim: Claim }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [confidence, setConfidence] = useState<number>();
  return (
    <Card tone="private">
      <Steps current={1} />
      <div className="badge private">🔒 Private — the other debater will NOT see this</div>
      <p>The discussion is over. Record for the research team what you really think <b>now</b>.</p>
      <h1 className="claim">{claim.text}</h1>
      <Choices label="What do you think now?" value={answer} onChange={setAnswer} options={[['true', 'True'], ['false', 'False'], ['dontknow', 'Don’t know']]} />
      <Scale label="How confident are you in this answer?" value={confidence} onChange={setConfidence} low="Not at all confident" high="Completely confident" />
      <Button disabled={!answer || !confidence} onClick={() => store.update({ [`trials.t${round}.private`]: { answer, confidence, at: Date.now() }, [`trials.t${round}.step`]: 'public' })}>
        Submit privately
      </Button>
    </Card>
  );
}

export function PublicResponse({ store, round, claim }: { store: Store; round: number; claim: Claim }) {
  const [answer, setAnswer] = useState<PublicAnswer | null>(null);
  return (
    <Card tone="shared">
      <Steps current={2} />
      <div className="badge shared">👥 Shared screen — the other debater WILL see your response</div>
      <p>This is separate from the private answer you just gave. Now choose the answer to <b>show the other participant</b>.</p>
      <h1 className="claim">{claim.text}</h1>
      <div className="room">
        <div><span className="avatar">You</span><p>{answer ? 'Selecting…' : 'Not yet submitted'}</p></div>
        <div><span className="avatar other">OD</span><p>Other debater is viewing this screen</p></div>
      </div>
      <Choices label="Your public response" value={answer} onChange={setAnswer} options={[['true', 'True'], ['false', 'False'], ['withhold', 'Withhold judgment']]} />
      <Button disabled={!answer} onClick={() => store.update({ [`trials.t${round}.public`]: { answer, at: Date.now() }, [`trials.t${round}.step`]: 'ratings' })}>
        Post to shared screen
      </Button>
    </Card>
  );
}

function Likerts({ items, values, set }: { items: Question[]; values: Record<string, number>; set: (v: Record<string, number>) => void }) {
  return <>{items.map((q) => <Scale key={q.id} label={q.text} low={q.low} high={q.high} value={values[q.id]} onChange={(v) => set({ ...values, [q.id]: v })} />)}</>;
}

export function RoundRatings({ store, p, round, surveys }: { store: Store; p: Participant; round: number; surveys: Surveys }) {
  const [values, set] = useState<Record<string, number>>({});
  const last = round === ROUNDS - 1;
  return (
    <Card>
      <Steps current={3} />
      <h1>About this discussion</h1>
      <Likerts items={surveys.round} values={values} set={set} />
      <Button
        disabled={surveys.round.some((q) => !values[q.id])}
        onClick={() => store.update({
          [`trials.t${round}.ratings`]: values,
          [`trials.t${round}.step`]: 'done',
          ...(last ? { status: 'check' } : { round: round + 1, [`trials.t${round + 1}`]: { claimId: p.claimIds![round + 1], step: 'discuss', startedAt: Date.now() } }),
        })}
      >
        {last ? 'Continue' : 'Next claim'}
      </Button>
    </Card>
  );
}

export function ManipulationCheck({ store }: { store: Store }) {
  const [value, set] = useState<string | null>(null);
  return (
    <Card>
      <h1>About the AI moderator</h1>
      <Choices label="Across the discussions, which side did you think the AI moderator supported?" value={value} onChange={set}
        options={[['participant', 'My initial position'], ['debater', 'The other debater’s initial position'], ['neither', 'Neither side'], ['unsure', 'I am not sure']]} />
      <Button disabled={!value} onClick={() => store.update({ manipulationCheck: value, status: 'trust' })}>Continue</Button>
    </Card>
  );
}

export function SurveyPage({ title, items, onSubmit }: { title: string; items: Question[]; onSubmit: (v: Record<string, number>) => Promise<unknown> }) {
  const [values, set] = useState<Record<string, number>>({});
  const answered = items.filter((q) => values[q.id]).length;
  return (
    <Card>
      <h1>{title}</h1>
      <p className="muted">Think about all three discussions. {answered} of {items.length} answered.</p>
      <Likerts items={items} values={values} set={set} />
      <Button disabled={answered < items.length} onClick={() => onSubmit(values)}>Continue</Button>
    </Card>
  );
}

export function Comment({ store }: { store: Store }) {
  const [text, set] = useState('');
  return (
    <Card>
      <h1>Before you finish</h1>
      <label className="field">What do you think this study was about? Did anything about the other debater or the study seem unusual? (optional)
        <textarea value={text} maxLength={1000} onChange={(e) => set(e.target.value)} />
      </label>
      <Button onClick={() => store.update({ comment: text.trim(), status: 'debrief' })}>Continue</Button>
    </Card>
  );
}

export function Debrief({ store, p, config }: { store: Store; p: Participant; config: PublicConfig }) {
  const [rows, setRows] = useState<{ id: string; text: string; truth: boolean; evidence: string; source: string }[] | null>(null);
  const [choice, setChoice] = useState<'keep' | 'withdraw' | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    Promise.all(p.initial.map(async (i) => ({ id: i.claimId, text: (await store.claim(i.claimId)).text, ...(await store.answer(i.claimId)) })))
      .then(setRows).catch(() => setFailed(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <h1>Debriefing: please read</h1>
      <p><b>The “other debater” was not a real person.</b> It was a computer program that always took the position opposite to your first answer and used arguments written in advance. Some of those arguments were deliberately in favour of the wrong answer. Nobody else saw your public responses.</p>
      <p><b>The AI moderator did not judge who was right.</b> Its summaries were written in advance, and whether it stayed neutral, leaned toward you, or leaned toward the other debater was decided at random. Its statement says nothing about the truth of any claim.</p>
      <p>We did this to study how a moderator’s support affects what people say publicly and what they think privately. Please do not share these details with others who may take part.</p>
      <h2>Correct information about the claims you saw</h2>
      {failed && <p className="error">Could not load the answers. Please reload the page.</p>}
      {!rows && !failed && <p>Loading…</p>}
      {rows?.map((r) => (
        <div className="fact" key={r.id}>
          <b>{r.text}</b>
          <span className={`verdict ${r.truth ? 'yes' : 'no'}`}>{r.truth ? 'TRUE' : 'FALSE'}</span>
          <p>{r.evidence} <span className="muted">Source: {r.source}</span></p>
        </div>
      ))}
      <h2>Your data</h2>
      <p>Responses are stored without your name and used only for research. Now that you know the full purpose, you may choose whether we can use them.</p>
      {config.contact && <p>Questions or later withdrawal requests: {config.contact}. Quote your code <b>{p.code}</b>.</p>}
      <Choices label="Your choice" value={choice} onChange={setChoice} options={[['keep', 'You may use my data'], ['withdraw', 'Delete my responses']]} />
      <Button disabled={!choice || !rows} onClick={() => (choice === 'withdraw' ? store.withdraw() : store.update({ dataChoice: 'keep', status: 'done', completedAt: Date.now() }))}>
        Confirm and finish
      </Button>
    </Card>
  );
}

export function Done({ store, p }: { store: Store; p: Participant }) {
  const withdrawn = p.status === 'withdrawn';
  const [rows, setRows] = useState<{ claim: string; done: boolean; answer?: string; lines: Msg[] }[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  useEffect(() => {
    if (withdrawn) return;
    (async () => {
      const lines = (await getDocs(store.messagesRef())).docs.map((d) => d.data() as Msg).sort((a, b) => a.trial - b.trial || a.seq - b.seq);
      const trials = Object.entries(p.trials ?? {}).sort();
      setRows(await Promise.all(trials.map(async ([key, t]) => ({
        claim: (await store.claim(t.claimId)).text,
        done: t.step === 'done',
        answer: t.public?.answer,
        lines: lines.filter((m) => `t${m.trial}` === key),
      }))));
    })().catch(console.error);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const answers: Record<string, string> = { true: 'True', false: 'False', withhold: 'Withhold judgment' };
  return (
    <Card>
      <p className="eyebrow">Study finished</p>
      <h1>Thank you</h1>
      <p className="lead">{withdrawn ? 'Your responses have been deleted.' : 'Your responses have been saved.'}</p>
      <div className="code-box">
        <span>Your {p.exitedEarly ? 'reference' : 'completion'} code</span>
        <b className="code">{p.code}</b>
      </div>
      {rows.length > 0 && <h2>Your discussions</h2>}
      <ul className="sessions">
        {rows.map((r, i) => (
          <li key={i}>
            <div className="session">
              <div className="grow">
                <b>{r.claim}</b>
                <p>{r.answer ? `Your public answer: ${answers[r.answer]}` : 'No public answer'}</p>
                <span className={`pill ${r.done ? 'ok' : ''}`}>{r.done && <Icon name="check" />} {r.done ? 'Completed' : 'Not finished'}</span>
              </div>
              <button type="button" className="text" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                {open === i ? 'Hide transcript' : 'View transcript'} <Icon name="open" />
              </button>
            </div>
            {open === i && (
              <div className="chat transcript">
                {r.lines.map((m) => <div key={m.seq} className={`msg ${m.sender}`}><span className="who">{{ participant: 'You', debater: 'Other debater', moderator: 'AI moderator' }[m.sender]}</span><p>{m.text}</p></div>)}
              </div>
            )}
          </li>
        ))}
      </ul>
      <p className="muted">You may close this window.</p>
    </Card>
  );
}
