import { useEffect, useRef, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import {
  between, endOfTurnMs, followUp, followUpIndex, moderatorMessage, moderatorSay, nextBot, opening, opposite, ROUNDS, thinkDelay,
  VOICES, type Claim, type Msg, type Side, type Timing,
} from '../logic';
import type { Store, Trial } from './data';
import { Button, Card, Steps } from './ui';
import { Blocked, canRecognize, preload, savedMode, saveMode, speak, useRecognizer, type InputMode } from './voice';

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
  const [muted, setMuted] = useState(false);
  const [sending, setSending] = useState(false);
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
  useEffect(() => { bottom.current?.scrollIntoView({ block: 'nearest' }); }, [msgs?.length]);
  useEffect(() => setSending(false), [msgs?.length]);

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
    preload(message.sender === 'moderator' ? VOICES.moderator : VOICES.debater, message.say!);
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
    if (!msgs || !text) return setSending(false);
    if (isOpening && text.length < 10) { setSending(false); return setError('Please say a bit more about what you think and why.'); }
    setError('');
    setDraft('');
    setSending(true);
    try {
      await store.send({ trial: round, seq: msgs.length, sender: 'participant', text, mode: how, clientAt: Date.now() });
    } catch {
      setSending(false);
      setDraft(text);
      setError('Your message could not be sent. Please try again.');
    }
  }
  const finishSpeaking = async () => { setSending(true); await send(await mic.stop(), 'voice'); };

  // 통화처럼: 내 차례가 되면 마이크가 저절로 켜지고, 상대가 말할 때는 꺼진다.
  const listenNow = mode === 'voice' && phase === 'live' && myTurn && !muted && !sending && !mic.error;
  useEffect(() => {
    if (listenNow && !mic.listening) mic.start();
    else if (!listenNow && mic.listening && !sending) {
      // 말하는 도중에 시간이 끝나면 지금까지의 말을 보낸다.
      if (timeUp && mic.heard) void finishSpeaking(); else void mic.stop();
    }
  }, [listenNow, mic.listening]); // eslint-disable-line react-hooks/exhaustive-deps

  // 말을 멈추면 자동으로 전달한다.
  useEffect(() => {
    if (!mic.listening || sending || !mic.heard || (isOpening && mic.heard.length < 10)) return;
    const t = setTimeout(() => void finishSpeaking(), endOfTurnMs(mic.heard));
    return () => clearTimeout(t);
  }, [mic.heard, mic.listening, sending]); // eslint-disable-line react-hooks/exhaustive-deps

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
          <li><b>Talk together, like a phone call.</b> Your microphone turns on by itself when it is your turn; just talk, and pause when you are done. The AI moderator summarizes both sides, then you keep talking for 4–5 minutes.</li>
          <li><b>🔒 Private answer.</b> What you think <i>now</i>. Only the research team sees it.</li>
          <li><b>👥 Public answer.</b> The answer you show to the other participant on a shared screen.</li>
          <li><b>Four quick questions</b> about the discussion.</li>
        </ol>
        <button type="button" onClick={() => setPhase('joining')}>I’m ready to talk</button>
      </Card>
    );

  if (phase === 'joining')
    return <Card><Steps current={0} /><h1>Connecting the call…</h1><p className="muted">Waiting for the other participant to join this claim.</p><div className="spinner" aria-hidden /></Card>;

  const replies = msgs.filter((m) => m.sender === 'participant').length - 1;
  const canFinish = moderated && !bot && !speaking && !sending && (timeUp || (elapsed >= timing.followMinMs && replies >= 1));
  const left = Math.max(0, Math.ceil((timing.followMaxMs - elapsed) / 1000));
  const minLeft = Math.max(0, Math.ceil((timing.followMinMs - elapsed) / 1000));
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const last = msgs[msgs.length - 1];
  const active = speaking ? speaking.sender : myTurn && !sending ? 'participant' : bot === 'moderator' ? 'moderator' : 'debater';
  const status =
    timeUp ? 'Discussion time is over.'
    : speaking ? `${NAMES[speaking.sender]} is speaking`
    : bot === 'moderator' ? 'The AI moderator is about to summarize'
    : sending || bot || !myTurn ? '…'
    : mode === 'text' ? 'Your turn — type below'
    : muted ? 'You are muted'
    : !mic.listening ? 'Microphone is off'
    : isOpening ? 'Your turn — do you think it is true or false, and why?'
    : 'Your turn — just talk';

  // 가운데 큰 자막: 지금 말하는 내용, 없으면 마지막 발화
  const caption = mic.listening && mic.heard ? { who: 'You', text: mic.heard, kind: 'participant' }
    : last ? { who: NAMES[last.sender], text: last.text, kind: last.sender }
    : null;

  const tile = (who: 'participant' | 'debater' | 'moderator', initials: string) => (
    <div className={`tile ${who} ${active === who ? 'active' : ''} ${(speaking?.sender === who || (who === 'participant' && mic.listening && mic.heard)) ? 'talking' : ''}`}>
      <span className="avatar">{initials}</span>
      <b>{NAMES[who]}</b>
    </div>
  );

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

      <div className="stage">
        {tile('participant', 'You')}
        {tile('moderator', 'AI')}
        {tile('debater', 'OD')}
      </div>

      <p className={`status ${mic.listening ? 'live' : ''}`} aria-live="polite">{mic.listening && <span className="dot" />}{status}</p>
      <div className={`caption ${caption?.kind ?? ''}`} aria-live="polite">
        {caption ? <><span className="who">{caption.who}</span><p>{caption.text}</p></> : <p className="muted">The other participant has joined. You speak first.</p>}
      </div>

      {blocked === -1 && speaking && (
        <button type="button" onClick={() => setBlocked(Date.now())}>🔊 Tap to hear the {NAMES[speaking.sender].toLowerCase()}</button>
      )}
      {(error || mic.error) && <p className="error" role="alert">{error || mic.error}</p>}

      {mode === 'voice' ? (
        <div className="talk">
          {mic.error ? (
            <button type="button" onClick={() => mic.start()}>🎤 Try the microphone again</button>
          ) : (
            <>
              <button type="button" className={muted ? '' : 'secondary'} aria-pressed={muted} onClick={() => setMuted(!muted)}>{muted ? '🎤 Unmute' : '🔇 Mute'}</button>
              <button type="button" className="secondary done-speaking" disabled={!mic.listening || !mic.heard || sending} onClick={() => void finishSpeaking()}>I’m done speaking</button>
            </>
          )}
          <button type="button" className="link" onClick={() => { void mic.stop(); saveMode('text'); setMode('text'); }}>Microphone not working? Type instead</button>
        </div>
      ) : (
        <>
          <div className="composer">
            <textarea value={draft} maxLength={1000} disabled={timeUp} aria-label="Your message" placeholder="Type your message. Press Enter to send."
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (myTurn && !sending) void send(draft, 'text'); }
              }} />
            <button type="button" onClick={() => void send(draft, 'text')} disabled={!draft.trim() || !myTurn || sending}>Send</button>
          </div>
          {canRecognize() && <button type="button" className="link" onClick={() => { saveMode('voice'); setMode('voice'); }}>Use the microphone instead</button>}
        </>
      )}

      <details className="history">
        <summary>Show what has been said ({msgs.length})</summary>
        <div className="chat">
          {msgs.map((m) => (
            <div key={m.seq} className={`msg ${m.sender}`}>
              <span className="who">{NAMES[m.sender]}</span>
              <p>{m.text}</p>
            </div>
          ))}
          <div ref={bottom} />
        </div>
      </details>

      {moderated && (
        <div className="finish">
          <span>
            {canFinish ? 'Keep talking, or end the discussion when you like.'
              : minLeft > 0 ? `You can end the discussion in ${clock(minLeft)}.`
              : replies < 1 ? 'Reply at least once before ending.' : 'Please wait…'}
          </span>
          <Button disabled={!canFinish} onClick={() => store.update({ [`trials.t${round}.step`]: 'private', [`trials.t${round}.discussEndAt`]: Date.now() })}>
            End discussion → private answer
          </Button>
        </div>
      )}
    </Card>
  );
}
