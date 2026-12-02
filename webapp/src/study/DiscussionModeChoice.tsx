import { useId } from 'react';
import type { InputMode } from '../logic';
import { canRecognize } from './voice';

export function DiscussionModeChoice({ mode, onChange, disabled = false }: {
  mode: InputMode; onChange: (mode: InputMode) => void; disabled?: boolean;
}) {
  const name = useId();
  return (
    <fieldset className="discussion-mode" disabled={disabled}>
      <legend>Discussion format</legend>
      <div className="mode-options">
        <label className={mode === 'text' ? 'selected' : ''}>
          <input type="radio" name={name} value="text" checked={mode === 'text'} onChange={() => onChange('text')} />
          <span><b>Type messages</b><small>Read and reply in chat. No microphone or sound needed.</small></span>
        </label>
        <label className={mode === 'voice' ? 'selected' : ''}>
          <input type="radio" name={name} value="voice" checked={mode === 'voice'} disabled={!canRecognize()} onChange={() => onChange('voice')} />
          <span><b>Use microphone</b><small>{canRecognize() ? 'Speak your replies and listen to the discussion.' : 'Speech recognition is unavailable in this browser.'}</small></span>
        </label>
      </div>
      <p className="muted">Your choice applies to all three discussions. You can change it during the study.</p>
    </fieldset>
  );
}
