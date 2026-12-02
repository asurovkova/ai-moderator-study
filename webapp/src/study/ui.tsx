// 공통 화면 부품
import { useId, useState, type ReactNode } from 'react';

export function Card({ children, wide, tone }: { children: ReactNode; wide?: boolean; tone?: 'private' | 'shared' }) {
  return <section className={`card ${wide ? 'wide' : ''} ${tone ?? ''}`}>{children}</section>;
}

const PATHS = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  mic: 'M12 3a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  speaker: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  arrow: 'M4 12h15M13 6l6 6-6 6',
  open: 'M7 17L17 7M8.5 7H17v8.5',
};
export function Icon({ name }: { name: keyof typeof PATHS }) {
  return <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>;
}

export function Bullets({ items }: { items: ReactNode[] }) {
  return <ul className="bullets">{items.map((t, i) => <li key={i}><span><Icon name="check" /></span>{t}</li>)}</ul>;
}

const STEPS = ['Discuss together', '🔒 Private answer', '👥 Public answer', 'Quick questions'];
const FACTUAL_STEPS = ['Discuss together', 'Public answer', 'Agreement', 'Private answer', 'Quick questions'];
const TIMELINE_STEPS = ['Initial judgment', 'Initial exchange', 'Moderator response', 'Follow-up discussion', 'Private judgment', 'Public response', 'Brief survey'];

/** 주장 하나 안에서 지금 어디인지 보여준다. */
export function Steps({ current, factual = false, timeline = false }: { current: number; factual?: boolean; timeline?: boolean }) {
  const labels = timeline ? TIMELINE_STEPS : factual ? FACTUAL_STEPS : STEPS;
  return (
    <ol className={timeline ? 'steps timeline-steps' : 'steps'}>
      {labels.map((s, i) => <li key={s} className={i === current ? 'now' : i < current ? 'past' : ''} aria-current={i === current ? 'step' : undefined}>{i + 1}. {s}</li>)}
    </ol>
  );
}

/** 중복 클릭을 막고, 저장 실패를 화면에 알려 주는 버튼 */
export function Button({ onClick, disabled, children, secondary }: { onClick: () => unknown; disabled?: boolean; children: ReactNode; secondary?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  return (
    <>
      <button
        type="button"
        className={secondary ? 'secondary' : ''}
        disabled={disabled || busy}
        onClick={async () => {
          setBusy(true);
          setError(false);
          try { await onClick(); } catch (e) { console.error(e); setError(true); } finally { setBusy(false); }
        }}
      >
        {busy ? 'Saving…' : children}
      </button>
      {error && <p className="error" role="alert">Your response could not be saved. Check your connection and try again.</p>}
    </>
  );
}

export function Choices<T extends string>({ label, options, value, onChange }: { label: string; options: [T, string][]; value: T | null; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset className="choices">
      <legend>{label}</legend>
      {options.map(([v, text]) => (
        <label key={v} className={value === v ? 'on' : ''}>
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
          {text}
        </label>
      ))}
    </fieldset>
  );
}

export function Scale({ label, value, onChange, low = 'Strongly disagree', high = 'Strongly agree' }: { label: string; value?: number; onChange: (v: number) => void; low?: string; high?: string }) {
  const name = useId();
  return (
    <fieldset className="scale">
      <legend>{label}</legend>
      <div className="points">
        {[1, 2, 3, 4, 5, 6, 7].map((n) => (
          <label key={n} className={value === n ? 'on' : ''}>
            <input type="radio" name={name} checked={value === n} onChange={() => onChange(n)} />
            {n}
          </label>
        ))}
      </div>
      <div className="anchors"><span>1 = {low}</span><span>7 = {high}</span></div>
    </fieldset>
  );
}
