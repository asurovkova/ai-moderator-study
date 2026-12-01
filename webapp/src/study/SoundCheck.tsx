import { useEffect, useRef, useState } from 'react';
import { endOfTurnMs, VOICES } from '../logic';
import { Bullets, Button, Card, Icon } from './ui';
import { canRecognize, saveMode, speak, useMicLevel, useRecognizer } from './voice';

const SOUND_CHECK = 'Hi. If you can hear this clearly, your sound is working.';

export function SoundCheck({ onReady }: { onReady: () => void }) {
  const [played, setPlayed] = useState(false);
  const [passed, setPassed] = useState('');
  const [agree, setAgree] = useState(false);
  const mic = useRecognizer();
  const meter = useMicLevel();
  const supported = canRecognize();
  const finishing = useRef(false);

  const stop = async () => {
    if (finishing.current) return;
    finishing.current = true;
    meter.stop();
    const said = await mic.stop();
    if (said) setPassed(said);
  };
  const test = () => { finishing.current = false; setPassed(''); setSilent(false); mic.start(); void meter.start(); };

  // 10초 동안 아무 말도 인식되지 않으면 끝내고 안내한다. 끝없이 기다리지 않는다.
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    if (!mic.listening || mic.heard) return;
    const t = setTimeout(() => { setSilent(true); void stop(); }, 10_000);
    return () => clearTimeout(t);
  }, [mic.listening, mic.heard]); // eslint-disable-line react-hooks/exhaustive-deps

  // 말을 멈추면 저절로 확인을 끝낸다. 토론에서와 같은 방식이다.
  useEffect(() => {
    if (!mic.listening || !mic.heard) return;
    const t = setTimeout(() => void stop(), endOfTurnMs(mic.heard));
    return () => clearTimeout(t);
  }, [mic.heard, mic.listening]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mic.error) meter.stop(); }, [mic.error]); // eslint-disable-line react-hooks/exhaustive-deps

  // 마이크 점검은 권장이지만 통과하지 못해도 막지 않는다. 토론 화면에서 타이핑으로 바꿀 수 있다.
  const missing = !played ? 'Play the test sound to start.' : !agree ? 'Please tick the box to start.' : '';
  const start = () => { void stop(); saveMode(supported && !mic.error ? 'voice' : 'text'); onReady(); };

  return (
    <Card>
      <p className="eyebrow">Before the discussion</p>
      <h1>Voice discussion</h1>
      <Bullets items={[
        'You will talk out loud with another participant, like a phone call.',
        'Your microphone turns on by itself when it is your turn. Pause when you are done.',
        'Find a quiet spot, use headphones if you can, and allow microphone access.',
      ]} />

      <div className="check-card">
        <span className={`round-icon ${played ? 'ok' : ''}`}><Icon name={played ? 'check' : 'speaker'} /></span>
        <div className="grow">
          <b>Check your sound</b>
          <p>{played ? 'Did not hear it? Turn up the volume and play it again.' : 'You will hear a short sentence.'}</p>
        </div>
        <Button secondary onClick={async () => { await speak(VOICES.moderator, [SOUND_CHECK], 1, new AbortController().signal); setPlayed(true); }}>
          <Icon name="speaker" /> Play test sound
        </Button>
      </div>

      {supported ? (
        <div className="check-card">
          <span className={`round-icon ${passed ? 'ok' : mic.listening ? 'live' : ''}`}><Icon name={passed ? 'check' : 'mic'} /></span>
          <div className="grow">
            <b>{passed ? 'Your microphone works' : 'Check your microphone'}</b>
            <div className="meter" role="meter" aria-label="Input level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={meter.level}><i style={{ width: `${meter.level}%` }} /></div>
            <div className="meter-label"><span>Input level</span><span>{meter.level}%</span></div>
            <p className="heard">
              {passed ? `We heard: “${passed}”` : mic.listening ? (mic.heard || 'Say: “I am ready to start the discussion.”') : ''}
            </p>
          </div>
          <button type="button" className="secondary" onClick={mic.listening ? () => void stop() : test}><Icon name="mic" /> {mic.listening ? 'Stop' : 'Test microphone'}</button>
        </div>
      ) : (
        <p className="warn">This browser cannot recognize speech. Please open this page in <b>Chrome</b>, Edge or Safari, or continue by typing.</p>
      )}
      {mic.error && <p className="error" role="alert">{mic.error}</p>}
      {silent && !passed && !mic.error && <p className="warn" role="alert">We could not recognize any speech. Use <b>Chrome</b>, allow the microphone, and speak in English. You can still start and type instead.</p>}

      <label className="agree">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
        <span>I agree to have this conversation transcribed.<small>What you say is saved as text for this study. Audio is not stored.</small></span>
      </label>

      <div className="start-row">
        <button type="button" className="primary" disabled={!!missing} onClick={start}>Start conversation <Icon name="arrow" /></button>
        <span className="muted">{missing || (supported && !passed ? 'Microphone not confirmed. You can switch to typing during the discussion.' : '')}</span>
      </div>
      <button type="button" className="link" disabled={!played || !agree} onClick={() => { void stop(); saveMode('text'); onReady(); }}>I cannot use a microphone — I will type</button>
    </Card>
  );
}
