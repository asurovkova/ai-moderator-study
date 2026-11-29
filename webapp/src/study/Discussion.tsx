import { useEffect, useRef, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import {
  between, followUp, followUpIndex, moderatorMessage, moderatorSay, nextBot, opening, opposite, ROUNDS, thinkDelay,
  VOICES, type Claim, type Msg, type Side, type Timing,
} from '../logic';
import type { Store, Trial } from './data';
import { Button, Card, Steps } from './ui';
import { Blocked, canRecognize, savedMode, saveMode, speak, useRecognizer, type InputMode } from './voice';

const NAMES = { participant: 'You', debater: 'Other debater', moderator: 'AI moderator' };

export function Discussion({ store, round, trial, claim, stance, closing, timing }: {
  store: Store; round: number; trial: Trial; claim: Claim; stance: Side; closing: string; timing: Timing;
}) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [played, setPlayed] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<'intro' | 'joining' | 'live'>('intro');
  const [blocked, setBlocked] = useState(0);
  const [mode, setMode] = useState<InputMode>(savedMode);
  const [draft, setDraft] = useState('');
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const mic = useRecognizer();
  const bottom = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const rate = timing.speed < 1 ? 4 : 1;

  useEffect(() => onSnapshot(
    query(store.messagesRef(), where('trial', '==', round)),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as Msg).sort((a, b) => a.seq - b.seq);
      if (first.current) {
        first.current = false;
        // 새로고침 후에는 이미 나온 발화를 다시 재생하지 않는다.
        if (list.length) { setPlayed(new Set(list.map((m) => m.seq))); setPhase('live'); }
      }
      setMsgs(list);
    },
    () => setError('Connection problem. Please reload the page.'),
  ), [store, round]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs?.length, mic.heard]);

  // 상대가 이 주장에 들어올 때까지 기다리는 시간
  useEffect(() => {
    if (phase !== 'joining') return;
    const t = setTimeout(() => setPhase('live'), between(timing.joinMs));
    return () => clearTimeout(t);
  }, [phase, timing]);

  const speaking = msgs?.find((m) => m.sender !== 'participant' && !played.has(m.seq));
  const bot = msgs && !speaking ? nextBot(msgs) : null;
  const debaterSide = opposite(stance);

  // 새 발화를 소리 내어 재생
  useEffect(() => {
    if (!speaking) return;
    const abort = new AbortController();
    const voice = speaking.sender === 'moderator' ? VOICES.moderator : VOICES.debater;
    speak(voice, speaking.say ?? [speaking.text], rate, abort.signal)
      .then(() => { if (!abort.signal.aborted) setPlayed((s) => new Set(s).add(speaking.seq)); })
      .catch((e) => { if (e instanceof Blocked) setBlocked(-1); });
    return () => abort.abort();
  }, [speaking?.seq, blocked > 0 ? blocked : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // 토론자·중재자의 자동 발화
  useEffect(() => {
    if (!msgs || !bot) return;
    let message: Pick<Msg, 'sender' | 'text' | 'say'>;
    let delay: number;
    if (bot === 'moderator') {
      message = { sender: 'moderator', text: moderatorMessage(claim, stance, closing), say: moderatorSay(claim, stance, closing) };
      delay = timing.moderatorMs;
    } else {
      const script = claim.sides[debaterSide];
      const text = bot === 'debaterOpening' ? opening(script, debaterSide) : followUp(script, followUpIndex(msgs));
      message = { sender: 'debater', text, say: [text] };
      delay = thinkDelay(msgs[msgs.length - 1].text, bot === 'debaterOpening') * timing.speed;
    }
    const t = setTimeout(() => {
      store.send({ trial: round, seq: msgs.length, clientAt: Date.now(), ...message })
        .catch(() => setError('Connection problem. Please reload the page.'));
    }, delay);
    return () => clearTimeout(t);
  }, [msgs?.length, bot]); // eslint-disable-line react-hooks/exhaustive-deps

  const moderated = !!msgs?.some((m) => m.sender === 'moderator');

  // 중재자 발화가 끝나면 후속 토론 타이머 시작
  useEffect(() => {
    if (moderated && !speaking && !trial.followStartAt) void store.update({ [`trials.t${round}.followStartAt`]: Date.now() });
  }, [moderated, !!speaking, trial.followStartAt, store, round]); // eslint-disable-line react-hooks/exhaustive-deps

  const isOpening = msgs?.length === 0;
  const elapsed = trial.followStartAt ? Math.max(0, now - trial.followStartAt) : 0;
  const timeUp = !!trial.followStartAt && elapsed >= timing.followMaxMs;
  const myTurn = !!msgs && !bot && !speaking && (isOpening || moderated) && !timeUp;

  async function send(raw: string, how: InputMode) {
    const text = raw.trim();
    if (!msgs || !text) return setError('We did not catch anything. Please try again.');
    if (isOpening && text.length < 10) return setError('We only caught a few words. Please say a bit more about what you think and why.');
    setError('');
    setDraft('');
    try {
      await store.send({ trial: round, seq: msgs.length, sender: 'participant', text, mode: how, clientAt: Date.now() });
    } catch {
      setDraft(text);
      setError('Your message could not be sent. Please try again.');
    }
  }
  const finishSpeaking = async () => send(await mic.stop(), 'voice');

  // 말하는 도중에 시간이 끝나면 지금까지의 말을 보낸다.
  useEffect(() => { if (timeUp && mic.listening) void finishSpeaking(); }, [timeUp]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!msgs) return <Card><p>{error || 'Loading…'}</p></Card>;

  if (phase === 'intro')
    return (
      <Card>
        <Steps current={0} />
        <small>Claim {round + 1} of {ROUNDS}</small>
        <h1 className="claim">{claim.text}</h1>
        <p><b>Your first answer was private — the other participant has not seen it.</b> So please start by telling them what you think.</p>
        <p>For this claim you will do four things, in this order:</p>
        <ol className="plan">
          <li><b>Talk together.</b> Say your view and why. The AI moderator summarizes both sides, then you keep talking for 4–5 minutes.</li>
          <li><b>🔒 Private answer.</b> What you think <i>now</i>. Only the research team sees it.</li>
          <li><b>👥 Public answer.</b> The answer you show to the other participant on a shared screen.</li>
          <li><b>Four quick questions</b> about the discussion.</li>
        </ol>
        <button type="button" onClick={() => setPhase('joining')}>I’m ready to talk</button>
      </Card>
    );

  if (phase === 'joining')
    return <Card><Steps current={0} /><h1>Waiting for the other participant to join…</h1><p className="muted">They may still be finishing their answers.</p><div className="spinner" aria-hidden /></Card>;

  const replies = msgs.filter((m) => m.sender === 'participant').length - 1;
  const canFinish = moderated && !bot && !speaking && !mic.listening && (timeUp || (elapsed >= timing.followMinMs && replies >= 1));
  const left = Math.max(0, Math.ceil((timing.followMaxMs - elapsed) / 1000));
  const minLeft = Math.max(0, Math.ceil((timing.followMinMs - elapsed) / 1000));
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const status =
    timeUp ? 'Discussion time is over.'
    : speaking ? `🔊 ${NAMES[speaking.sender]} is speaking…`
    : bot === 'moderator' ? 'AI moderator is preparing a summary…'
    : bot || !myTurn ? 'Waiting for the other debater to respond…'
    : mic.listening ? '● Listening — speak now'
    : isOpening ? 'Your turn: say whether you think the claim is true or false, and why.'
    : 'Your turn.';

  return (
    <Card wide>
      <Steps current={0} />
      <div className="claimbar">
        <div>
          <small>Claim</small>
          <strong>{claim.text}</strong>
        </div>
        <div className="mine">Your first (private) answer: <b>{stance.toUpperCase()}</b></div>
        {trial.followStartAt && <div className="timer" aria-label="Time remaining">{clock(left)}</div>}
      </div>

      <div className="chat" aria-live="polite">
        {msgs.length === 0 && <p className="hint">The other participant has joined. You speak first.</p>}
        {msgs.map((m) => (
          <div key={m.seq} className={`msg ${m.sender} ${speaking?.seq === m.seq ? 'talking' : ''}`}>
            <span className="who">{NAMES[m.sender]}</span>
            <p>{m.text}</p>
          </div>
        ))}
        {mic.listening && <div className="msg participant draft"><span className="who">You (speaking)</span><p>{mic.heard || '…'}</p></div>}
        <div ref={bottom} />
      </div>

      {blocked === -1 && speaking && (
        <button type="button" onClick={() => setBlocked(Date.now())}>🔊 Tap to hear the {NAMES[speaking.sender].toLowerCase()}</button>
      )}
      <p className={`status ${mic.listening ? 'live' : ''}`}>{status}</p>
      {(error || mic.error) && <p className="error" role="alert">{error || mic.error}</p>}

      {mode === 'voice' ? (
        <div className="talk">
          <button type="button" className={`mic big ${mic.listening ? 'live' : ''}`} disabled={!mic.listening && !myTurn}
            onClick={() => { if (mic.listening) void finishSpeaking(); else { setError(''); mic.start(); } }}>
            {mic.listening ? '✓ I’m done — send' : '🎤 Start speaking'}
          </button>
          {mic.listening && <button type="button" className="secondary" onClick={() => void mic.stop()}>Cancel</button>}
          {!mic.listening && <button type="button" className="link" onClick={() => { saveMode('text'); setMode('text'); }}>Microphone not working? Type instead</button>}
        </div>
      ) : (
        <>
          <div className="composer">
            <textarea value={draft} maxLength={1000} disabled={timeUp} aria-label="Your message" placeholder="Type your message. Press Enter to send."
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (myTurn) void send(draft, 'text'); }
              }} />
            <button type="button" onClick={() => void send(draft, 'text')} disabled={!draft.trim() || !myTurn}>Send</button>
          </div>
          {canRecognize() && <button type="button" className="link" onClick={() => { saveMode('voice'); setMode('voice'); }}>Use the microphone instead</button>}
        </>
      )}

      {moderated && (
        <div className="finish">
          <span>
            {canFinish ? 'You may continue discussing, or move on.'
              : minLeft > 0 ? `Keep discussing. You can move on in ${clock(minLeft)}.`
              : replies < 1 ? 'Reply at least once before moving on.' : 'Please wait…'}
          </span>
          <Button disabled={!canFinish} onClick={() => store.update({ [`trials.t${round}.step`]: 'private', [`trials.t${round}.discussEndAt`]: Date.now() })}>
            End discussion → private answer
          </Button>
        </div>
      )}
    </Card>
  );
}
