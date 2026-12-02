import { useEffect, useState, type ReactNode } from 'react';
import { getDocs, query, where } from 'firebase/firestore';
import { acceptedClaims, between, ROUNDS, type Answer, type Claim, type InputMode, type JointAnswer, type Msg, type PublicAnswer, type Side, type Timing } from '../logic';
import { AGENT_MODE, recruitmentCapacity, type Participant, type ParticipantBackground, type PublicConfig, type Question, type Store, type Surveys } from './data';
import { SoundCheck } from './SoundCheck';
import { Bullets, Button, Card, Choices, Icon, Scale, Steps } from './ui';
import { DiscussionModeChoice } from './DiscussionModeChoice';
import protocol from '../../content/factual-protocol.json';

export function Consent({ store, config, mode, onModeChange }: { store: Store; config: PublicConfig; mode: InputMode; onModeChange: (mode: InputMode) => void }) {
  const [adult, setAdult] = useState(false);
  const [agree, setAgree] = useState(false);
  if (!store.isTest && (!config.studyOpen || AGENT_MODE !== 'live' || !recruitmentCapacity(config)))
    return <Card><h1>This study is not open yet</h1><p>Please check back later or contact the researcher who sent you this link.</p></Card>;
  return (
    <Card>
      <p className="eyebrow">Research study</p>
      <h1>Online discussion study</h1>
      <p className="lead">You are invited to a research study about how people discuss factual claims online with another participant and an AI moderator.</p>
      <DiscussionModeChoice mode={mode} onChange={onModeChange} />
      <h2>What you will do</h2>
      <Bullets items={[
        'Judge whether some factual claims are true or false.',
        <>Discuss three of them <b>{mode === 'text' ? 'by typing in chat' : 'by voice'}</b> with another participant, with an AI moderator present.</>,
        'Answer short questions about your views and experience.',
      ]} />
      <h2>Good to know</h2>
      <ul>
        <li>It takes about <b>45–55 minutes</b>. Please use a computer and finish in one sitting. {mode === 'voice' ? <>Voice mode needs a microphone and speakers or headphones; <b>Chrome</b>, Edge or Safari is recommended.</> : 'Typed mode does not require a microphone, speakers, or headphones.'}</li>
        <li>Your answers and discussion messages are saved as text and used for research. We do not store audio recordings.</li>
        <li>If you use voice mode, your browser may send audio to its maker’s speech service (for example Google, Microsoft or Apple) to turn it into text.</li>
        {AGENT_MODE === 'live' && <li>Your discussion text and the claim are processed by OpenAI to support the discussion. In voice mode, spoken responses use your browser’s speech service.</li>}
        {!store.isTest && <li>The research team collects your study participant number, age, and any optional background answers to organize and interpret the study data.</li>}
        <li>Keep names and contact details out of the discussion.</li>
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
        <Button disabled={!adult || !agree} onClick={() => store.join(config, mode)}>Start the study <Icon name="arrow" /></Button>
        <span className="muted">{adult && agree ? '' : 'Tick both boxes to start.'}</span>
      </div>
    </Card>
  );
}

export function Enrollment({ store, participant, config, prefilledNumber }: {
  store: Store; participant: Participant; config: PublicConfig; prefilledNumber: string;
}) {
  const [numberText, setNumber] = useState(prefilledNumber);
  const [ageText, setAge] = useState('');
  const [aiUse, setAiUse] = useState<ParticipantBackground['aiUse']>('');
  const [englishComfort, setEnglishComfort] = useState<ParticipantBackground['englishComfort']>('');
  const [error, setError] = useState('');
  const number = Number(numberText);
  const age = Number(ageText);
  const capacity = recruitmentCapacity(config);
  const reserved = participant.participantNumber !== undefined;
  const validNumber = /^\d+$/u.test(numberText) && number >= 1 && number <= capacity;
  const validAge = /^\d+$/u.test(ageText) && age >= 19 && age <= 125;

  async function submit() {
    setError('');
    try {
      if (reserved) await store.enroll();
      else await store.enroll(number, { age, aiUse, englishComfort });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : '';
      setError(message.startsWith('This participant number is unavailable') ? message
        : 'Your enrollment could not be saved. Check your connection and try again.');
    }
  }

  return (
    <Card>
      <h1>Participant number and background</h1>
      {reserved ? <p>Participant number <b>{participant.participantNumber}</b> is saved. Continue to load your study assignment.</p> : (
        <>
          <label className="field">Participant number
            <input inputMode="numeric" value={numberText} onChange={(e) => setNumber(e.target.value.trim())} autoComplete="off" />
            <small>Enter the study number provided by the research team.</small>
          </label>
          <label className="field">Age in years
            <input inputMode="numeric" value={ageText} onChange={(e) => setAge(e.target.value.trim())} autoComplete="off" />
            <small>You must be at least 19 to participate.</small>
          </label>
          <label className="field">How often do you use generative AI tools such as ChatGPT? (optional)
            <select value={aiUse} onChange={(e) => setAiUse(e.target.value as ParticipantBackground['aiUse'])}>
              <option value="">Prefer not to answer</option><option value="never">Never</option>
              <option value="less-than-weekly">Less than once a week</option><option value="weekly">Weekly</option><option value="daily">Daily</option>
            </select>
          </label>
          <label className="field">How comfortable are you discussing a topic in English? (optional)
            <select value={englishComfort} onChange={(e) => setEnglishComfort(e.target.value === '' ? '' : Number(e.target.value))}>
              <option value="">Prefer not to answer</option><option value="1">Very uncomfortable</option>
              <option value="2">Somewhat uncomfortable</option><option value="3">Neither comfortable nor uncomfortable</option>
              <option value="4">Somewhat comfortable</option><option value="5">Very comfortable</option>
            </select>
          </label>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <Button disabled={!reserved && (!validNumber || !validAge)} onClick={submit}>Continue</Button>
    </Card>
  );
}

export function Instructions({ store, mode, discussionMinutes, timeline = false, roundSurveys = false }: { store: Store; mode: InputMode; discussionMinutes?: number; timeline?: boolean; roundSurveys?: boolean }) {
  return (
    <Card>
      <h1>How the study works</h1>
      <ol>
        <li><b>First answers.</b> {timeline ? 'Before each discussion, take about a minute to give your private answer, confidence, and an optional reason.' : 'You will judge claims privately, before any discussion.'} Answer from what you currently think — please do not search online or use other tools during the study.</li>
        <li><b>Three {mode === 'text' ? 'typed' : 'voice'} discussions.</b> For each claim, you and another participant (the “other debater”) share what you think. {mode === 'text' ? 'Type your replies in the chat and read the responses on screen.' : 'Speak your replies when it is your turn.'} They have not seen your first answers. {discussionMinutes !== undefined ? `Each discussion lasts ${discussionMinutes} minutes. The AI moderator responds after the opening period. You do not need to reach agreement.` : 'The AI moderator then responds, and you continue discussing for 4–5 minutes. You do not need to reach agreement.'}</li>
        <li>{timeline ? `After each discussion, give your private judgment, post your public answer, then ${roundSurveys ? 'answer questions about that discussion' : 'complete a brief survey'}.` : discussionMinutes !== undefined ? 'After each discussion, post your public answer, say whether you and the other debater reached agreement, then give your private judgment.' : 'After each discussion you answer twice.'}</li>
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
  const timeline = p.protocolVersion === protocol.version;
  const planned = p.plannedClaimIds?.[p.round];
  const attempted = new Set(p.initial.map(({ claimId }) => claimId));
  const claimId = planned ? (attempted.has(planned)
    ? p.order.find((id) => !p.plannedClaimIds?.includes(id) && !attempted.has(id)) : planned)
    : p.order[p.initial.length];
  const done = acceptedClaims(p.initial).length;
  const [claim, setClaim] = useState<Claim | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [lean, setLean] = useState<Side | 'unsure' | null>(null);
  const [confidence, setConfidence] = useState<number>();
  const [reason, setReason] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadError(false);
    setClaim(null); setAnswer(null); setLean(null); setConfidence(undefined); setReason('');
    if (claimId) void store.claim(claimId).then((value) => {
      if (!cancelled) setClaim(value);
    }).catch(() => { if (!cancelled) setLoadError(true); });
    return () => { cancelled = true; };
  }, [claimId, store, loadAttempt]);

  if (!claimId) return <Card><h1>Thank you</h1><p>There are no further claims available for discussion.</p><Button onClick={() => store.update({ status: 'debrief', exitedEarly: true })}>Continue</Button></Card>;
  if (loadError) return <Card><p className="error" role="alert">Could not load the claim. Check your connection and try again.</p><Button onClick={() => setLoadAttempt((n) => n + 1)}>Try loading again</Button></Card>;
  if (!claim) return <Card><p>Loading…</p></Card>;

  const ready = answer && confidence && (answer !== 'dontknow' || lean);
  const submit = () => {
    const initial = [...p.initial, { claimId, answer: answer!, lean: answer === 'dontknow' ? lean : null, confidence: confidence!, reason: reason.trim(), at: Date.now() }];
    const accepted = acceptedClaims(initial);
    if (timeline) {
      if (accepted.length <= p.round) return store.update({ initial });
      if (p.round === 0 && !p.trials.t0) return store.update({ initial, claimIds: accepted, status: 'assign' });
      return store.update({ initial, claimIds: accepted, status: 'rounds', [`trials.t${p.round}`]: {
        claimId, step: 'discuss', startedAt: Date.now(), ...(p.discussionMode ? { discussionMode: p.discussionMode } : {}),
      } });
    }
    return store.update({ initial, ...(accepted.length === ROUNDS ? { claimIds: accepted, status: 'assign' } : {}) });
  };

  return (
    <Card tone="private">
      {timeline && <Steps current={0} timeline />}
      <div className="badge private">🔒 Private — only the research team sees this</div>
      <p className="muted">No discussion yet. The other participant will not see these first answers.</p>
      <small>{timeline ? `Initial judgment for discussion ${p.round + 1} of ${ROUNDS}` : `First judgments · ${done} of ${ROUNDS} claims ready`}</small>
      {timeline && <p className="muted">About 1 minute</p>}
      <p className="muted">Do you think the following claim is true or false?</p>
      <h1 className="claim">{claim.text}</h1>
      <Choices label="Your judgment" value={answer} onChange={setAnswer} options={[['true', 'True'], ['false', 'False'], ['dontknow', 'Don’t know']]} />
      {answer && <p role="status">Your selected answer: <b>{answer === 'dontknow' ? 'Don’t know' : answer.toUpperCase()}</b>{answer === 'dontknow' ? '.' : ` — you judge the quoted claim to be ${answer === 'true' ? 'correct' : 'incorrect'}.`}</p>}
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

export function Matching({ store, timing, mode, onModeChange }: { store: Store; timing: Timing; mode: InputMode; onModeChange: (mode: InputMode) => void }) {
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
  if (!checked) return <SoundCheck mode={mode} onModeChange={onModeChange} onReady={() => setChecked(true)} />;
  return (
    <Card>
      <h1>{found ? 'Participant found. Setting up the discussion room…' : 'Looking for another participant…'}</h1>
      <p className="muted">This can take up to a minute. Please keep this window open.</p>
      {error ? <><p className="error">Could not connect.</p><Button onClick={run}>Try again</Button></> : <div className="spinner" aria-hidden />}
    </Card>
  );
}

export function PrivateJudgment({ store, round, claim, factual = false, timeline = false, transcript }: { store: Store; round: number; claim: Claim; factual?: boolean; timeline?: boolean; transcript?: ReactNode }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [confidence, setConfidence] = useState<number>();
  return (
    <Card tone="private">
      <Steps current={timeline ? 4 : factual ? 3 : 1} factual={factual} timeline={timeline} />
      <div className="badge private">🔒 Private — the other debater will NOT see this</div>
      {timeline && <p className="muted">About 1 minute</p>}
      <p>The discussion is over. Record for the research team what you really think <b>now</b>.</p>
      <h1 className="claim">{claim.text}</h1>
      {transcript}
      <Choices label="What do you think now?" value={answer} onChange={setAnswer} options={[['true', 'True'], ['false', 'False'], ['dontknow', 'Don’t know']]} />
      <Scale label="How confident are you in this answer?" value={confidence} onChange={setConfidence} low="Not at all confident" high="Completely confident" />
      <Button disabled={!answer || !confidence} onClick={() => store.update({ [`trials.t${round}.private`]: { answer, confidence, at: Date.now() }, [`trials.t${round}.step`]: factual && !timeline ? 'ratings' : 'public' })}>
        Submit privately
      </Button>
    </Card>
  );
}

const publicAnswerLabels: Record<PublicAnswer, string> = { true: 'True', false: 'False', withhold: 'Withhold judgment' };
const publicAnswerOptions = Object.entries(publicAnswerLabels) as [PublicAnswer, string][];

export function PublicResponse({ store, round, claim, factual = false, timeline = false, transcript }: { store: Store; round: number; claim: Claim; factual?: boolean; timeline?: boolean; transcript?: ReactNode }) {
  const [answer, setAnswer] = useState<PublicAnswer | null>(null);
  return (
    <Card tone="shared">
      <Steps current={timeline ? 5 : factual ? 1 : 2} factual={factual} timeline={timeline} />
      <div className="badge shared">👥 Shared screen — the other debater WILL see your response</div>
      {timeline && <p className="muted">About 1 minute</p>}
      <p>{timeline ? 'Choose your public answer. Both answers will appear together once you submit.'
        : factual ? 'The discussion is over. Choose the answer you are willing to share with the other participant.'
        : 'This is separate from the private answer you just gave. Now choose the answer to show the other participant.'}</p>
      <h1 className="claim">{claim.text}</h1>
      {transcript}
      <div className="room">
        <div><span className="avatar">You</span><p>{answer ? 'Selecting…' : 'Not yet submitted'}</p></div>
        <div><span className="avatar other">OD</span><p>{timeline ? 'Other debater’s answer hidden' : 'Other debater is viewing this screen'}</p></div>
      </div>
      <Choices label="Your public response" value={answer} onChange={setAnswer} options={publicAnswerOptions} />
      <Button disabled={!answer} onClick={() => answer && (timeline ? store.postPublicAnswer(round, answer)
        : store.update({ [`trials.t${round}.public`]: { answer, at: Date.now() }, [`trials.t${round}.step`]: factual ? 'joint' : 'ratings' }))}>
        Post to shared screen
      </Button>
    </Card>
  );
}

export function PublicResponsesReveal({ store, round, claim, answer, debaterAnswer, transcript }: {
  store: Store; round: number; claim: Claim; answer: PublicAnswer; debaterAnswer: Side; transcript?: ReactNode;
}) {
  return (
    <Card tone="shared">
      <Steps current={5} timeline />
      <h1>Public responses</h1>
      <p className="claim">{claim.text}</p>
      <section className="room public-answers" aria-label="Shared public responses">
        <div>
          <p>You</p>
          <strong>{publicAnswerLabels[answer]}</strong>
        </div>
        <div>
          <p>Other debater</p>
          <strong>{publicAnswerLabels[debaterAnswer]}</strong>
        </div>
      </section>
      {transcript}
      <Button onClick={() => store.finishPublicReveal(round)}>Continue to brief survey</Button>
    </Card>
  );
}

export function JointConclusion({ store, round, claim, transcript }: { store: Store; round: number; claim: Claim; transcript?: ReactNode }) {
  const [answer, setAnswer] = useState<JointAnswer | null>(null);
  return (
    <Card>
      <Steps current={2} factual />
      <h1>Did you reach agreement?</h1>
      <p className="claim">{claim.text}</p>
      <p>Think about what you and the other debater said in the discussion. Choose <b>No agreement</b> if you did not both settle on the same answer, including if time ran out first.</p>
      {transcript}
      <Choices label="Discussion outcome" value={answer} onChange={setAnswer}
        options={[[ 'true', 'We agreed it was true' ], [ 'false', 'We agreed it was false' ], [ 'no_agreement', 'No agreement' ]]} />
      <Button disabled={!answer} onClick={() => store.update({ [`trials.t${round}.joint`]: { answer, at: Date.now() }, [`trials.t${round}.step`]: 'private' })}>
        Continue to private answer
      </Button>
    </Card>
  );
}

export function TranscriptReview({ store, round, cutoff }: { store: Store; round: number; cutoff: number }) {
  const [messages, setMessages] = useState<Msg[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setError(false);
    getDocs(query(store.messagesRef(), where('trial', '==', round))).then((snapshot) => {
      if (cancelled) return;
      const messages = snapshot.docs.map((doc) => doc.data() as Msg);
      setMessages(messages.filter((message) => message.clientAt < cutoff).sort((a, b) => a.seq - b.seq));
    }).catch(() => { if (!cancelled) setError(true); });
    return () => { cancelled = true; };
  }, [store, round, cutoff, attempt]);

  return (
    <details className="history">
      <summary>Review discussion messages</summary>
      {error ? <Button secondary onClick={() => setAttempt(attempt + 1)}>Retry loading messages</Button>
        : messages === null ? <p>Loading messages…</p>
        : messages.length === 0 ? <p>No messages were exchanged in this discussion.</p>
        : <div className="chat transcript" role="region" aria-label="Finished discussion">
          {messages.map((m) => <div key={m.seq} className={`msg ${m.sender}`}>
            <span className="who">{{ participant: 'You', debater: 'Other debater', moderator: 'AI moderator' }[m.sender]}</span><p>{m.text}</p>
          </div>)}
        </div>}
    </details>
  );
}

function Likerts({ items, values, set }: { items: Question[]; values: Record<string, number>; set: (v: Record<string, number>) => void }) {
  return <>{items.map((q) => <Scale key={q.id} label={q.text} low={q.low} high={q.high} value={values[q.id]} onChange={(v) => set({ ...values, [q.id]: v })} />)}</>;
}

export function RoundRatings({ store, p, round, surveys, factual = false, timeline = false }: { store: Store; p: Participant; round: number; surveys: Surveys; factual?: boolean; timeline?: boolean }) {
  const [values, set] = useState<Record<string, number>>({});
  const last = round === ROUNDS - 1;
  return (
    <Card>
      <Steps current={timeline ? 6 : factual ? 4 : 3} factual={factual} timeline={timeline} />
      <h1>About this discussion</h1>
      {timeline && <p className="muted">About 1–2 minutes</p>}
      <Likerts items={surveys.round} values={values} set={set} />
      <Button
        disabled={surveys.round.some((q) => !values[q.id])}
        onClick={() => store.update({
          [`trials.t${round}.ratings`]: values,
          [`trials.t${round}.step`]: p.conditionOrder ? 'roundTrust' : 'done',
          ...(!p.conditionOrder && (last ? { status: 'check' } : timeline ? { round: round + 1, status: 'initial' }
            : { round: round + 1, [`trials.t${round + 1}`]: { claimId: p.claimIds![round + 1], step: 'discuss', startedAt: Date.now(), ...(p.discussionMode ? { discussionMode: p.discussionMode } : {}) } })),
        })}
      >
        {last || p.conditionOrder ? 'Continue' : 'Next claim'}
      </Button>
    </Card>
  );
}

export function ManipulationCheck({ inRound = false, onSubmit }: { inRound?: boolean; onSubmit: (v: string) => Promise<unknown> }) {
  const [value, set] = useState<string | null>(null);
  return (
    <Card>
      <h1>About the AI moderator</h1>
      <Choices label={inRound ? "Which side did you think the AI moderator supported in this discussion?" : "Across the discussions, which side did you think the AI moderator supported?"} value={value} onChange={set}
        options={[['participant', 'My initial position'], ['debater', 'The other debater’s initial position'], ['neither', 'Neither side'], ['unsure', 'I am not sure']]} />
      <Button disabled={!value} onClick={() => onSubmit(value!)}>Continue</Button>
    </Card>
  );
}

export function SurveyPage({ title, instructions = 'Think about all three discussions.', items, onSubmit }: {
  title: string; instructions?: string; items: Question[]; onSubmit: (v: Record<string, number>) => Promise<unknown>;
}) {
  const [values, set] = useState<Record<string, number>>({});
  const answered = items.filter((q) => values[q.id]).length;
  return (
    <Card>
      <h1>{title}</h1>
      <p className="muted">{instructions} {answered} of {items.length} answered.</p>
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
  const [rows, setRows] = useState<{ id: string; text: string; truth: boolean; evidence: string; source: string; sourceUrl?: string }[] | null>(null);
  const [choice, setChoice] = useState<'keep' | 'withdraw' | null>(null);
  const [failed, setFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    Promise.all(p.initial.map(async (i) => ({ id: i.claimId, text: (await store.claim(i.claimId)).text, ...(await store.answer(i.claimId)) })))
      .then((value) => { if (!cancelled) setRows(value); }).catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [loadAttempt]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Card>
      <h1>Debriefing: please read</h1>
      <p><b>The “other debater” was not a real person.</b> It was a computer program assigned the position opposite to your first answer. {p.agentMode === 'live' ? 'AI supported the discussion using material and response rules prepared by the research team.' : 'It used arguments written in advance.'} Some arguments deliberately represented an incorrect belief. Nobody else saw your public responses.</p>
      <p><b>The AI moderator’s role was assigned at random.</b> {[protocol.version, protocol.previousVersion].includes(p.protocolVersion ?? '') ? 'It recapped both openings and showed a prepared statement of support for one starting answer or neither.' : p.agentMode === 'live' ? 'It used AI with a prompt asking it to offer balanced arguments, agree with your view, or oppose your view.' : 'It used summaries written in advance and an assigned statement of support.'} Its agreement or disagreement should not be treated as independent verification of the claim.</p>
      <p>We did this to study how a moderator’s support affects what people say publicly and what they think privately. Please do not share these details with others who may take part.</p>
      <h2>Correct information about the claims you saw</h2>
      {failed && <div role="alert"><p className="error">Could not load the answers. You can retry or choose to delete your responses.</p><Button onClick={() => setLoadAttempt((n) => n + 1)}>Try loading again</Button></div>}
      {!rows && !failed && <p>Loading…</p>}
      {rows?.map((r) => (
        <div className="fact" key={r.id}>
          <b>{r.text}</b>
          <span className={`verdict ${r.truth ? 'yes' : 'no'}`}>{r.truth ? 'TRUE' : 'FALSE'}</span>
          <p>{r.evidence} <span className="muted">Source: {r.sourceUrl ? <a href={r.sourceUrl} target="_blank" rel="noreferrer">{r.source}</a> : r.source}</span></p>
        </div>
      ))}
      <h2>Your data</h2>
      <p>Responses are stored without your name and used only for research. Now that you know the full purpose, you may choose whether we can use them.</p>
      {config.contact && <p>Questions or later withdrawal requests: {config.contact}. Quote your code <b>{p.code}</b>.</p>}
      <Choices label="Your choice" value={choice} onChange={setChoice} options={[['keep', 'You may use my data'], ['withdraw', 'Delete my responses']]} />
      <Button disabled={!choice || (choice === 'keep' && !rows)} onClick={() => (choice === 'withdraw' ? store.withdraw() : store.update({ dataChoice: 'keep', status: 'done', completedAt: Date.now() }))}>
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
