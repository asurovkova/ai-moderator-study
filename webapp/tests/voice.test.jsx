// @vitest-environment happy-dom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { savedMode, saveMode, speakGenerated, useMicLevel, useRecognizer, Blocked } from '../src/study/voice';

const recognizers = [];
class Recognition {
  constructor() { recognizers.push(this); this.start = vi.fn(); this.stop = vi.fn(); this.abort = vi.fn(); }
  result(text) { this.onresult?.({ results: [[{ transcript: text }]] }); }
}
beforeEach(() => { vi.useFakeTimers(); recognizers.length = 0; vi.stubGlobal('SpeechRecognition', Recognition); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('browser speech and storage failure recovery', () => {
  it('does not crash when preference storage is blocked', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    expect(() => savedMode()).not.toThrow();
    expect(() => saveMode('text')).not.toThrow();
  });

  it('finishes recognition even if the browser stop call throws', async () => {
    const { result } = renderHook(useRecognizer);
    await act(async () => result.current.start());
    await act(async () => recognizers[0].result('A complete spoken reply.'));
    recognizers[0].stop.mockImplementation(() => { throw new DOMException('Already stopped', 'InvalidStateError'); });
    let said;
    await act(async () => { said = await result.current.stop(); });
    expect(said).toBe('A complete spoken reply.');
    expect(result.current.listening).toBe(false);
  });

  it('never returns a new recording as the result of an older stop', async () => {
    const { result } = renderHook(useRecognizer);
    await act(async () => result.current.start());
    const old = recognizers[0];
    await act(async () => old.result('The old turn.'));
    let stopping;
    await act(async () => { stopping = result.current.stop(); result.current.start(); });
    await act(async () => recognizers[1].result('The new turn.'));
    let said;
    await act(async () => { old.onend(); said = await stopping; });
    expect(said).toBe('The old turn.');
    expect(result.current.heard).toBe('The new turn.');
    expect(result.current.listening).toBe(true);
  });

  it('ignores an error from a superseded recognition instance', async () => {
    const { result } = renderHook(useRecognizer);
    await act(async () => result.current.start());
    const old = recognizers[0];
    await act(async () => result.current.start());
    await act(async () => old.onerror({ error: 'network' }));
    expect(result.current.error).toBe('');
    expect(result.current.listening).toBe(true);
  });

  it('releases the microphone stream if audio meter initialization fails', async () => {
    const stop = vi.fn();
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop }] })) } });
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('Audio device unavailable'); } });
    const { result } = renderHook(useMicLevel);
    await act(async () => result.current.start());
    expect(stop).toHaveBeenCalledOnce();
  });

  it('retains the transcript across browser recognition restarts', async () => {
    const { result } = renderHook(useRecognizer);
    await act(async () => result.current.start());
    await act(async () => { recognizers[0].result('First part'); recognizers[0].onend(); });
    await act(async () => recognizers[0].result('second part'));
    expect(result.current.heard).toBe('First part second part');
    expect(recognizers[0].start).toHaveBeenCalledTimes(2);
  });

  it('reports blocked generated speech and cancels playback when aborted', async () => {
    const synth = { getVoices: () => [], speak: vi.fn((u) => u.onerror({ error: 'not-allowed' })), cancel: vi.fn() };
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(text) { this.text = text; } });
    await expect(speakGenerated('moderator', 'A reply.', 1, new AbortController().signal)).rejects.toBeInstanceOf(Blocked);
    synth.speak.mockImplementation(() => {});
    const controller = new AbortController();
    const playing = speakGenerated('debater', 'Another reply.', 1, controller.signal);
    controller.abort(); await playing;
    expect(synth.cancel).toHaveBeenCalledOnce();
  });
});
