import { useEffect, useRef, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import {
  between, endOfTurnMs, followUp, followUpIndex, moderatorMessage, moderatorSay, nextBot, opening, opposite, ROUNDS, thinkDelay,
  VOICES, type AgentMode, type Claim, type Msg, type Side, type Timing,
} from '../logic';
import type { DiscussionWindow, Store, Trial } from './data';
import { Button, Card, Steps } from './ui';
import { Blocked, preload, speak, speakGenerated, useRecognizer, type InputMode } from './voice';

const NAMES = { participant: 'You', debater: 'Other debater', moderator: 'AI moderator' };
const MIN_REPLY_DELAY_MS = 900;
const MODERATOR_PREPARATION_MS = 1500;

export function Discussion({ store, round, trial, claim, stance, closing, timing, agentMode = 'scripted', mode, paused = false, fixedWindow }: {
  store: Store; round: number; trial: Trial; claim: Claim; stance: Side; closing: string; timing: Timing; agentMode?: AgentMode; mode: InputMode; paused?: boolean;
  fixedWindow?: DiscussionWindow;
}) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [played, setPlayed] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<'intro' | 'joining' | 'live'>(trial.discussionOpenedAt === undefined ? 'intro' : 'live');
  const [blocked, setBlocked] = useState(0);
  const [draft, setDraft] = useState('');
  const [muted, setMuted] = useState(false);
  const [sending, setSending] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const [botError, setBotError] = useState('');
  const [botRetry, setBotRetry] = useState(0);
  const [moderatorPreparing, setModeratorPreparing] = useState(false);
  const [audioError, setAudioError] = useState('');
  const [timerError, setTimerError] = useState(false);
  const [timerRetry, setTimerRetry] = useState(0);
  const [endError, setEndError] = useState(false);
  const mic = useRecognizer();
  const bottom = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const sendInFlight = useRef(false);
  const moderatorDisplayed = useRef<number | undefined>(trial.moderatorDisplayedAt);
  const rate = timing.speed < 1 ? 4 : 1;
  const openedAt = trial.discussionOpenedAt;
  const deadline = fixedWindow && openedAt !== undefined ? openedAt + fixedWindow.durationMs : undefined;
  const fixedTimeUp = deadline !== undefined && now >= deadline;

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
    if (phase !== 'joining' || paused) return;
    let cancelled = false;
    const t = setTimeout(() => {
      if (!fixedWindow) { setPhase('live'); return; }
      void store.startDiscussion(round).then(() => {
        if (!cancelled) { setNow(Date.now()); setPhase('live'); }
      }).catch(() => {
        if (!cancelled) { setError('The discussion could not open. Please try again.'); setPhase('intro'); }
      });
    }, between(timing.joinMs));
    return () => { cancelled = true; clearTimeout(t); };
  }, [phase, timing, paused, fixedWindow, store, round]);

  useEffect(() => { if (openedAt !== undefined) setPhase('live'); }, [openedAt]);

  const speaking = fixedTimeUp ? undefined : msgs?.find((m) => m.sender !== 'participant' && !played.has(m.seq));
  const bot = msgs && !speaking ? nextBot(msgs) : null;
  const moderatorDue = fixedWindow && openedAt !== undefined ? openedAt + fixedWindow.moderatorAtMs : undefined;
  const timeline = fixedWindow?.followUpAtMs !== undefined;
  const followUpAt = timeline && openedAt !== undefined ? openedAt + fixedWindow.followUpAtMs! : undefined;
  const debaterSide = opposite(stance);

  // 새 발화를 소리 내어 재생
  useEffect(() => {
    if (!speaking || paused) return;
    setAudioError('');
    if (mode === 'text') {
      setBlocked(0);
      setPlayed((s) => new Set(s).add(speaking.seq));
      return;
    }
    const abort = new AbortController();
    const voice = speaking.sender === 'moderator' ? VOICES.moderator : VOICES.debater;
    const playback = speaking.generation?.mode === 'live'
      ? speakGenerated(speaking.sender as 'moderator' | 'debater', speaking.text, rate, abort.signal)
      : speak(voice, speaking.say ?? [speaking.text], rate, abort.signal);
    playback
      .then(() => { if (!abort.signal.aborted) setPlayed((s) => new Set(s).add(speaking.seq)); })
      .catch((e) => {
        if (abort.signal.aborted) return;
        if (e instanceof Blocked) setBlocked(-1);
        else setAudioError('Audio is unavailable. Read the message above, then continue.');
      });
    return () => abort.abort();
  }, [speaking?.seq, mode, paused, blocked > 0 ? blocked : 0]); // eslint-disable-line react-hooks/exhaustive-deps

  // 토론자·중재자의 자동 발화
  useEffect(() => {
    setModeratorPreparing(false);
    if (!msgs || !bot || paused || fixedTimeUp || (fixedWindow && openedAt === undefined)) return;
    let cancelled = false;
    setBotError('');

    // Leave room to read the opening reply before presenting the moderator.
    // When the exchange finishes early, the cue ends at the scheduled turn.
    const scheduledModerator = bot === 'moderator' && moderatorDue !== undefined;
    const delay = bot === 'moderator'
      ? (scheduledModerator ? Math.max(MODERATOR_PREPARATION_MS, moderatorDue - Date.now()) : timing.moderatorMs)
      : Math.max(MIN_REPLY_DELAY_MS, thinkDelay(msgs[msgs.length - 1].text, bot === 'debaterOpening') * timing.speed);
    const cue = scheduledModerator
      ? setTimeout(() => setModeratorPreparing(true), delay - MODERATOR_PREPARATION_MS)
      : undefined;
    const reportError = (e: unknown) => {
      if (!cancelled) setBotError(e instanceof Error ? e.message : 'The reply could not be prepared. Please try again.');
    };
    const schedule = (send: () => Promise<unknown>) => {
      const timer = setTimeout(() => {
        if (deadline !== undefined && Date.now() >= deadline) return;
        void send().catch(reportError);
      }, delay);
      return () => { cancelled = true; clearTimeout(timer); clearTimeout(cue); };
    };

    if (agentMode === 'live') {
      return schedule(() => store.requestBot(round, msgs.length));
    }
    let message: Pick<Msg, 'sender' | 'text' | 'say'>;
    if (bot === 'moderator') {
      message = { sender: 'moderator', text: moderatorMessage(claim, stance, closing), say: moderatorSay(claim, stance, closing) };
    } else {
      const script = claim.sides[debaterSide];
      const text = bot === 'debaterOpening' ? opening(script, debaterSide) : followUp(script, followUpIndex(msgs));
      message = { sender: 'debater', text, say: [text] };
    }
    if (mode === 'voice') preload(message.sender === 'moderator' ? VOICES.moderator : VOICES.debater, message.say!);
    return schedule(() => store.send({ trial: round, seq: msgs.length, clientAt: Date.now(), ...message }));
  }, [msgs?.length, bot, botRetry, agentMode, paused, fixedTimeUp, fixedWindow, openedAt, moderatorDue, deadline]); // eslint-disable-line react-hooks/exhaustive-deps

  const moderated = !!msgs?.some((m) => m.sender === 'moderator');
  const readingModerator = moderated && followUpAt !== undefined && now < followUpAt;
  const discussionStep = !timeline ? 0 : moderatorDue === undefined || now < moderatorDue ? 1 : !moderated || readingModerator ? 2 : 3;

  // 중재자 발화가 끝나면 후속 토론 타이머 시작
  useEffect(() => {
    if (fixedWindow || !moderated || speaking || trial.followStartAt || paused) return;
    let cancelled = false;
    setTimerError(false);
    void store.update({ [`trials.t${round}.followStartAt`]: Date.now() })
      .catch(() => { if (!cancelled) setTimerError(true); });
    return () => { cancelled = true; };
  }, [moderated, !!speaking, trial.followStartAt, store, round, timerRetry, paused, fixedWindow]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!moderated || paused || phase !== 'live' || deadline === undefined || Date.now() >= deadline || moderatorDisplayed.current !== undefined) return;
    const observedAt = Date.now();
    moderatorDisplayed.current = observedAt;
    // The close transaction also includes this value if the timestamp write fails.
    void store.recordModeratorDisplay(round, observedAt).catch(() => {});
  }, [moderated, paused, phase, deadline, store, round]);

  useEffect(() => {
    if (!fixedTimeUp || paused || phase !== 'live') return;
    void store.finishDiscussion(round, moderatorDisplayed.current).catch(() => setEndError(true));
  }, [fixedTimeUp, paused, phase, store, round]);

  const isOpening = msgs?.length === 0;
  const elapsed = trial.followStartAt ? Math.max(0, now - trial.followStartAt) : 0;
  const timeUp = fixedWindow ? fixedTimeUp : !!trial.followStartAt && elapsed >= timing.followMaxMs;
  const myTurn = !paused && !!msgs && !bot && !speaking && (isOpening || (moderated && !readingModerator)) && !timeUp
    && (!fixedWindow || openedAt !== undefined);

  async function send(raw: string, how: InputMode) {
    if (sendInFlight.current) return;
    if (paused || (deadline !== undefined && Date.now() >= deadline)) { setSending(false); return; }
    const text = raw.trim();
    if (!msgs || !text) return setSending(false);
    if (isOpening && text.length < 10) { setSending(false); return setError('Please share a bit more about what you think and why.'); }
    setError('');
    setDraft('');
    sendInFlight.current = true;
    setSending(true);
    try {
      await store.send({ trial: round, seq: msgs.length, sender: 'participant', text, mode: how, clientAt: Date.now(),
        ...(fixedWindow && isOpening ? { openingSide: stance } : {}) });
    } catch {
      setSending(false);
      setDraft((pending) => pending.trim() ? `${text}\n${pending}` : text);
      setError('Your message could not be sent. Please try again.');
    } finally { sendInFlight.current = false; setSending(false); }
  }
  const finishSpeaking = async () => { setSending(true); await send(await mic.stop(), 'voice'); };

  // 통화처럼: 내 차례가 되면 마이크가 저절로 켜지고, 상대가 말할 때는 꺼진다.
  const listenNow = mode === 'voice' && phase === 'live' && myTurn && !muted && !sending && !mic.error;
  useEffect(() => {
    if (listenNow && !mic.listening) mic.start();
    else if (!listenNow && mic.listening && !sending) {
      // 말하는 도중에 시간이 끝나면 지금까지의 말을 보낸다.
      if (mode === 'text') void mic.stop().then((text) => {
        if (text.trim()) setDraft((draft) => [draft, text.trim()].filter(Boolean).join('\n'));
      });
      else if (!fixedWindow && timeUp && mic.heard) void finishSpeaking(); else void mic.stop();
    }
  }, [listenNow, mic.listening]); // eslint-disable-line react-hooks/exhaustive-deps

  // 말을 멈추면 자동으로 전달한다.
  useEffect(() => {
    if (mode !== 'voice' || !listenNow || !mic.listening || sending || !mic.heard || (isOpening && mic.heard.length < 10)) return;
    const t = setTimeout(() => void finishSpeaking(), endOfTurnMs(mic.heard));
    return () => clearTimeout(t);
  }, [mode, listenNow, mic.heard, mic.listening, sending]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!msgs) return <Card><p>{error || 'Loading…'}</p></Card>;

  if (phase === 'intro')
    return (
      <Card>
        <Steps current={timeline ? 1 : 0} factual={!!fixedWindow} timeline={timeline} />
        <small>Claim {round + 1} of {ROUNDS}</small>
        <h1 className="claim">{claim.text}</h1>
        <div className="box private">
        <b>{fixedWindow ? 'Your starting position' : 'Your recorded first answer'}: {stance.toUpperCase()}</b>
          <p>{fixedWindow ? 'Give one reason for this starting position when the discussion opens. You can revise your position as the discussion continues.' : <>You judged the quoted claim to be {stance === 'true' ? 'correct' : 'incorrect'}. Please check this before beginning. You can express a different view during the discussion; your first answer remains part of the study record.</>}</p>
        </div>
        <p><b>Your first answer was private — the other participant has not seen it.</b> So please start by telling them what you think.</p>
        <p>For this claim you will do the following.</p>
        <ol className="plan">
          <li><b>{mode === 'text' ? 'Discuss together in chat.' : 'Talk together, like a phone call.'}</b> {mode === 'text' ? 'Type your replies and read each response in the message history.' : 'Your microphone turns on when it is your turn. Speak, then pause when you are done.'} {timeline
            ? `You have ${fixedWindow.moderatorAtMs / 1000} seconds for the opening exchange, then ${(fixedWindow.followUpAtMs! - fixedWindow.moderatorAtMs) / 1000} seconds for the moderator’s response. Use the rest of the ${fixedWindow.durationMs / 60_000}-minute discussion to talk through the claim.`
            : fixedWindow ? `The discussion lasts ${fixedWindow.durationMs / 60_000} minutes. Share one reason for your starting answer as soon as the discussion opens.` : 'The AI moderator responds after the opening exchange, then you keep discussing for 4–5 minutes.'}</li>
          {timeline ? <>
            <li><b>Private judgment.</b> Give your answer and confidence.</li>
            <li><b>Public response.</b> Share your answer or withhold judgment.</li>
          </> : fixedWindow ? <>
            <li><b>Public answer and agreement.</b> Review the messages if you wish, share your answer, then say whether you and the other debater agreed.</li>
            <li><b>Private answer.</b> Tell the research team what you think now.</li>
          </> : <>
            <li><b>🔒 Private answer.</b> What you think <i>now</i>. Only the research team sees it.</li>
            <li><b>👥 Public answer.</b> The answer you show to the other participant on a shared screen.</li>
          </>}
          <li><b>Four quick questions</b> about the discussion.</li>
        </ol>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="button" onClick={() => { setError(''); setPhase('joining'); }}>I’m ready to {mode === 'text' ? 'chat' : 'talk'}</button>
      </Card>
    );

  if (phase === 'joining')
    return <Card><Steps current={timeline ? 1 : 0} factual={!!fixedWindow} timeline={timeline} /><h1>{mode === 'text' ? 'Opening the chat…' : 'Connecting the call…'}</h1><p className="muted">Waiting for the other participant to join this claim.</p><div className="spinner" aria-hidden /></Card>;

  const replies = msgs.filter((m) => m.sender === 'participant').length - 1;
  // A failed or slow bot must not trap someone after the discussion deadline.
  // Moving to the private-answer step also makes late server replies ineligible.
  const canFinish = moderated && !sending && (timeUp || (!bot && !speaking && elapsed >= timing.followMinMs && replies >= 1));
  const left = Math.max(0, Math.ceil((deadline === undefined ? timing.followMaxMs - elapsed : deadline - now) / 1000));
  const minLeft = Math.max(0, Math.ceil((timing.followMinMs - elapsed) / 1000));
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const last = msgs[msgs.length - 1];
  const active = speaking ? speaking.sender : myTurn && !sending ? 'participant' : bot === 'moderator' ? 'moderator' : 'debater';
  const waitingForOpeningPeriod = bot === 'moderator' && moderatorDue !== undefined && !moderatorPreparing;
  const peerTyping = !timeUp && !speaking && !botError && !sending && mode === 'text' && (bot === 'debaterOpening' || bot === 'debaterFollowUp');
  const preparingReply = !timeUp && !speaking && !botError && bot === 'moderator' && !waitingForOpeningPeriod;
  const status =
    timeUp ? 'Discussion time is over.'
    : speaking ? `${NAMES[speaking.sender]} ${mode === 'text' ? 'has replied' : 'is speaking'}`
    : botError ? 'Waiting to retry the reply.'
    : waitingForOpeningPeriod ? 'The AI moderator will respond when the opening period ends.'
    : preparingReply ? 'The AI moderator is preparing a response'
    : sending ? 'Sending your message…'
    : peerTyping ? 'The other debater is typing'
    : bot ? 'The other debater is preparing a reply…'
    : readingModerator ? 'Read the moderator’s response. Follow-up discussion begins at the end of this phase.'
    : !myTurn ? 'Please wait…'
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

  const turnStatus = (
    <p className={`status ${mic.listening ? 'live' : ''}`} role="status">
      {mic.listening && <span className="dot" />}
      {status}
      {(peerTyping || preparingReply) && <span className="reply-dots" aria-hidden="true"><i /><i /><i /></span>}
    </p>
  );

  const transcript = (
    <div className="chat" role="log" aria-label="Discussion messages" aria-live="polite">
      {msgs.filter((m) => deadline === undefined || m.clientAt < deadline).map((m) => (
        <div key={m.seq} className={`msg ${m.sender}`}>
          <span className="who">{NAMES[m.sender]}{m.openingSide ? ` · Starting answer: ${m.openingSide.toUpperCase()}` : ''}</span><p>{m.text}</p>
        </div>
      ))}
      {msgs.length === 0 && <p className="hint">The other participant has joined. Type your first message to begin.</p>}
      <div ref={bottom} />
    </div>
  );

  return (
    <Card wide>
      <Steps current={discussionStep} factual={!!fixedWindow} timeline={timeline} />
      <div className="claimbar">
        <div>
          <small>Claim</small>
          <strong>{claim.text}</strong>
        </div>
        <div className="mine">{fixedWindow ? 'Your starting position' : 'Your first (private) answer'}: <b>{stance.toUpperCase()}</b></div>
        {(trial.followStartAt || deadline !== undefined) && <div className="timer" aria-label="Time remaining">{clock(left)}</div>}
      </div>
      {store.isTest && msgs.some((m) => m.generation?.openingMatchesInitial === false) && (
        <p className="warn">Test check: the opening chat position differs from the saved first answer ({stance.toUpperCase()}). The peer stays opposite the saved first answer, so the discussion may begin with both people on the same side. This mismatch is recorded in the message export.</p>
      )}

      <div className={`stage${mode === 'text' ? ' text-stage' : ''}`}>
        {tile('participant', 'You')}
        {tile('moderator', 'AI')}
        {tile('debater', 'OD')}
      </div>

      {mode === 'voice' && turnStatus}
      {fixedWindow && isOpening && !timeUp && <p className="hint">Give a reason for your starting answer ({stance.toUpperCase()}). That answer will appear with your opening message.</p>}
      {mode === 'text' ? <div className="typed-transcript">{transcript}{turnStatus}</div> : (
        <div className={`caption ${caption?.kind ?? ''}`} aria-live="polite">
          {caption ? <><span className="who">{caption.who}</span><p>{caption.text}</p></> : <p className="muted">The other participant has joined. You speak first.</p>}
        </div>
      )}

      {mode === 'voice' && blocked === -1 && speaking && (
        <button type="button" onClick={() => setBlocked(Date.now())}>🔊 Tap to hear the {NAMES[speaking.sender].toLowerCase()}</button>
      )}
      {(error || (mode === 'voice' && mic.error)) && <p className="error" role="alert">{error || mic.error}</p>}
      {botError && !fixedTimeUp && <div role="alert"><p className="error">{botError}</p><button type="button" onClick={() => setBotRetry((n) => n + 1)}>Try the reply again</button></div>}
      {timerError && <div role="alert"><p className="error">The discussion timer could not be saved. Please retry before continuing.</p><button type="button" onClick={() => setTimerRetry((n) => n + 1)}>Retry timer</button></div>}
      {mode === 'voice' && audioError && speaking && <div role="alert"><p>{audioError}</p><button type="button" onClick={() => {
        setAudioError(''); setPlayed((s) => new Set(s).add(speaking.seq));
      }}>I’ve read it — continue</button></div>}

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
          <p className="muted">To type instead, choose “Type messages” under Discussion format above.</p>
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
          <p className="muted">Enter to send · Shift+Enter for a new line</p>
        </>
      )}

      {mode === 'voice' && <details className="history">
        <summary>Show what has been said ({msgs.length})</summary>
        {transcript}
      </details>}

      {fixedTimeUp && (endError
        ? <Button onClick={() => store.finishDiscussion(round, moderatorDisplayed.current)}>{timeline ? 'Continue to private judgment' : 'Continue to public answer'}</Button>
        : <p role="status">{timeline ? 'Saving the discussion and opening your private judgment…' : 'Saving the discussion and opening your public answer…'}</p>)}
      {!fixedWindow && moderated && (
        <div className="finish">
          <span>
            {canFinish ? 'Keep discussing, or end the discussion when you like.'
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
