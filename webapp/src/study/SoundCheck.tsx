import { useState } from 'react';
import { VOICES } from '../logic';
import { Button, Card } from './ui';
import { canRecognize, saveMode, speak, useRecognizer } from './voice';

const SOUND_CHECK = 'Hi. If you can hear this clearly, your sound is working.';

export function SoundCheck({ onReady }: { onReady: () => void }) {
  const [played, setPlayed] = useState(false);
  const [said, setSaid] = useState('');
  const mic = useRecognizer();
  const supported = canRecognize();
  const ready = (mode: 'voice' | 'text') => { saveMode(mode); onReady(); };

  return (
    <Card>
      <h1>Check your sound and microphone</h1>
      <p>You will <b>talk out loud</b> with the other participant. Please sit somewhere quiet and use headphones if you can.</p>

      <h2>1. Sound</h2>
      <Button secondary onClick={async () => { await speak(VOICES.moderator, [SOUND_CHECK], 1, new AbortController().signal); setPlayed(true); }}>
        🔊 Play test sound
      </Button>
      {played && <p className="muted">If you did not hear anything, turn up the volume and play it again.</p>}

      <h2>2. Microphone</h2>
      {supported ? (
        <>
          <p>Press the button, say <i>“I am ready to start the discussion”</i>, then press it again.</p>
          <button type="button" className={`mic ${mic.listening ? 'live' : ''}`} onClick={async () => { if (mic.listening) setSaid(await mic.stop()); else { setSaid(''); mic.start(); } }}>
            {mic.listening ? '■ Stop' : '🎤 Test microphone'}
          </button>
          {(mic.heard || said) && <p className="heard">We heard: “{mic.listening ? mic.heard : said}”</p>}
          {mic.error && <p className="error" role="alert">{mic.error}</p>}
        </>
      ) : (
        <p className="warn">This browser cannot recognize speech. Please open this page in <b>Chrome</b>, Edge or Safari, or continue by typing.</p>
      )}

      <div className="row">
        {supported && <Button disabled={!played || !said || mic.listening} onClick={() => ready('voice')}>Everything works — continue</Button>}
        <Button secondary disabled={!played} onClick={() => ready('text')}>I cannot use a microphone — I will type</Button>
      </div>
    </Card>
  );
}
