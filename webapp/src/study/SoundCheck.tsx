import { useEffect, useRef, useState } from 'react';
import { endOfTurnMs, VOICES, type InputMode } from '../logic';
import { Bullets, Button, Card, Icon } from './ui';
import { canRecognize, speak, useMicLevel, useRecognizer } from './voice';

const SOUND_CHECK = 'Hi. If you can hear this clearly, your sound is working.';

export function SoundCheck({ onReady, mode, onModeChange }: { onReady: () => void; mode: InputMode; onModeChange: (mode: InputMode) => void }) {
  const [played, setPlayed] = useState(false);
  const [passed, setPassed] = useState('');
  const [agree, setAgree] = useState(false);
  const [silent, setSilent] = useState(false);
  const mic = useRecognizer();
  const meter = useMicLevel();
  const supported = canRecognize();
  const finishing = useRef(false);
  const audio = useRef<AbortController | null>(null);

  const stop = async () => {
    if (finishing.current) return;
    finishing.current = true;
    meter.stop();
    const said = await mic.stop();
    if (said) setPassed(said);
  };
  const test = () => { finishing.current = false; setPassed(''); setSilent(false); mic.start(); void meter.start(); };

  // 10초 동안 아무 말도 인식되지 않으면 끝내고 안내한다. 끝없이 기다리지 않는다.
  useEffect(() => {
    if (mode !== 'voice' || !mic.listening || mic.heard) return;
    const t = setTimeout(() => { setSilent(true); void stop(); }, 10_000);
    return () => clearTimeout(t);
  }, [mode, mic.listening, mic.heard]); // eslint-disable-line react-hooks/exhaustive-deps

  // 말을 멈추면 저절로 확인을 끝낸다. 토론에서와 같은 방식이다.
  useEffect(() => {
    if (mode !== 'voice' || !mic.listening || !mic.heard) return;
    const t = setTimeout(() => void stop(), endOfTurnMs(mic.heard));
    return () => clearTimeout(t);
  }, [mode, mic.heard, mic.listening]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (mic.error) meter.stop(); }, [mic.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (mode === 'text') { audio.current?.abort(); meter.stop(); void mic.stop(); }
    return () => { audio.current?.abort(); };
  }, [mode]); // eslint-disable-line react-hooks/exhaustive-deps

  if (mode === 'text') return (
    <Card>
      <p className="eyebrow">Before the discussion</p>
      <h1>Typed discussion</h1>
      <Bullets items={[
        'Type your replies and read the other participant’s and AI moderator’s messages in the chat.',
        'Press Enter to send a message, or Shift+Enter for a new line.',
        'No microphone, sound check, or audio playback is required. Your discussion messages are saved as text.',
      ]} />
      <Button onClick={onReady}>Start typed discussion <Icon name="arrow" /></Button>
    </Card>
  );

  const missing = !supported ? 'Choose typed discussion to continue in this browser.' : !played ? 'Play the test sound to start.' : !agree ? 'Please tick the box to start.' : '';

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
        <Button secondary onClick={async () => {
          audio.current?.abort();
          const controller = new AbortController(); audio.current = controller;
          await speak(VOICES.moderator, [SOUND_CHECK], 1, controller.signal);
          if (!controller.signal.aborted) setPlayed(true);
        }}>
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
        <button type="button" className="primary" disabled={!!missing} onClick={() => { void stop(); onReady(); }}>Start conversation <Icon name="arrow" /></button>
        <span className="muted">{missing || (supported && !passed ? 'Microphone not confirmed. You can switch to typing during the discussion.' : '')}</span>
      </div>
      <button type="button" className="link" onClick={() => onModeChange('text')}>Use typed discussion instead</button>
    </Card>
  );
}
