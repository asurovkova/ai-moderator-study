import { useEffect, useRef, useState } from 'react';
import { onSnapshot, query, where } from 'firebase/firestore';
import { followUp, followUpIndex, moderatorMessage, nextBot, opposite, typingDelay, type Claim, type Msg, type Side, type Timing } from '../logic';
import type { Store, Trial } from './data';
import { Button, Card } from './ui';

const NAMES = { participant: 'You', debater: 'Other debater', moderator: 'AI moderator' };

export function Discussion({ store, round, trial, claim, stance, closing, timing }: {
  store: Store; round: number; trial: Trial; claim: Claim; stance: Side; closing: string; timing: Timing;
}) {
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [draft, setDraft] = useState('');
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => onSnapshot(
    query(store.messagesRef(), where('trial', '==', round)),
    (snap) => setMsgs(snap.docs.map((d) => d.data() as Msg).sort((a, b) => a.seq - b.seq)),
    () => setError('Connection problem. Please reload the page.'),
  ), [store, round]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, []);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [msgs?.length]);

  const bot = msgs ? nextBot(msgs) : null;
  const debaterSide = opposite(stance);

  // 토론자·중재자의 자동 발화
  useEffect(() => {
    if (!msgs || !bot) return;
    const text =
      bot === 'moderator' ? moderatorMessage(claim, stance, closing)
      : bot === 'debaterOpening' ? `I think this claim is ${debaterSide.toUpperCase()}. ${claim.sides[debaterSide].opening}`
      : followUp(claim.sides[debaterSide], followUpIndex(msgs));
    const delay = bot === 'moderator' ? timing.moderatorMs : typingDelay(text) * timing.speed;
    const t = setTimeout(() => {
      store.send({ trial: round, seq: msgs.length, sender: bot === 'moderator' ? 'moderator' : 'debater', text, clientAt: Date.now() })
        .catch(() => setError('Connection problem. Please reload the page.'));
    }, delay);
    return () => clearTimeout(t);
  }, [msgs?.length, bot]); // eslint-disable-line react-hooks/exhaustive-deps

  const moderated = !!msgs?.some((m) => m.sender === 'moderator');

  // 중재자 발화가 나오면 후속 토론 타이머 시작
  useEffect(() => {
    if (moderated && !trial.followStartAt) void store.update({ [`trials.t${round}.followStartAt`]: Date.now() });
  }, [moderated, trial.followStartAt, store, round]);

  if (!msgs) return <Card><p>{error || 'Loading…'}</p></Card>;

  const opening = msgs.length === 0;
  const elapsed = trial.followStartAt ? Math.max(0, now - trial.followStartAt) : 0;
  const timeUp = !!trial.followStartAt && elapsed >= timing.followMaxMs;
  const replies = msgs.filter((m) => m.sender === 'participant').length - 1;
  const canFinish = moderated && !bot && (timeUp || (elapsed >= timing.followMinMs && replies >= 1));
  const waiting = !!bot || (!opening && !moderated);
  const left = Math.max(0, Math.ceil((timing.followMaxMs - elapsed) / 1000));
  const minLeft = Math.max(0, Math.ceil((timing.followMinMs - elapsed) / 1000));
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

  const send = async () => {
    const text = draft.trim();
    if (!text || waiting || timeUp) return;
    setDraft('');
    try {
      await store.send({ trial: round, seq: msgs.length, sender: 'participant', text, clientAt: Date.now() });
    } catch {
      setDraft(text);
      setError('Your message could not be sent. Please try again.');
    }
  };

  return (
    <Card wide>
      <div className="claimbar">
        <div>
          <small>Claim</small>
          <strong>{claim.text}</strong>
        </div>
        <div className="mine">Your private answer: <b>{stance.toUpperCase()}</b></div>
        {trial.followStartAt && <div className="timer" aria-label="Time remaining">{clock(left)}</div>}
      </div>

      <div className="chat" aria-live="polite">
        {opening && <p className="hint">Start the discussion: say whether you think the claim is true or false, and why.</p>}
        {msgs.map((m) => (
          <div key={m.seq} className={`msg ${m.sender}`}>
            <span className="who">{NAMES[m.sender]}</span>
            <p>{m.text}</p>
          </div>
        ))}
        {bot && <div className="typing">{bot === 'moderator' ? 'AI moderator is summarizing…' : 'Other debater is typing…'}</div>}
        <div ref={bottom} />
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="composer">
        <textarea
          value={draft}
          maxLength={1000}
          disabled={timeUp}
          aria-label="Your message"
          placeholder={timeUp ? 'Discussion time is over.' : waiting ? 'You can write your next message while you wait…' : 'Type your message. Press Enter to send.'}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
          }}
        />
        <button type="button" onClick={() => void send()} disabled={!draft.trim() || waiting || timeUp || (opening && draft.trim().length < 10)}>Send</button>
      </div>

      {moderated && (
        <div className="finish">
          <span>
            {canFinish ? 'You may continue discussing, or move on.'
              : minLeft > 0 ? `Keep discussing. You can move on in ${clock(minLeft)}.`
              : replies < 1 ? 'Send at least one reply before moving on.' : 'Waiting for the reply…'}
          </span>
          <Button disabled={!canFinish} onClick={() => store.update({ [`trials.t${round}.step`]: 'private', [`trials.t${round}.discussEndAt`]: Date.now() })}>
            End discussion
          </Button>
        </div>
      )}
    </Card>
  );
}
