// 녹음 재생과 브라우저 음성 인식
import { useEffect, useRef, useState } from 'react';
import type { InputMode } from '../logic';
export type { InputMode } from '../logic';

const player = new Audio();

async function clipUrl(voice: string, text: string) {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${voice}|${text}`));
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  return `/audio/${hex.slice(0, 16)}.mp3`;
}

export class Blocked extends Error {}

/** Generated summaries have no prerecorded MP3. Use the same browser voices in every condition. */
export async function speakGenerated(role: 'debater' | 'moderator', text: string, rate: number, signal: AbortSignal) {
  if (signal.aborted) return;
  if (!('speechSynthesis' in window)) throw new Error('Speech synthesis unavailable');
  const synth = window.speechSynthesis;
  await new Promise<void>((resolve, reject) => {
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices().filter((v) => /^en[-_]/i.test(v.lang)).sort((a, b) => a.name.localeCompare(b.name));
    utterance.voice = voices[role === 'moderator' && voices.length > 1 ? 1 : 0] ?? null;
    utterance.lang = 'en-US';
    utterance.rate = Math.min(rate, 2);
    let done = false;
    const finish = (error?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(watchdog);
      signal.removeEventListener('abort', abort);
      utterance.onend = utterance.onerror = null;
      if (error) reject(error); else resolve();
    };
    const abort = () => { synth.cancel(); finish(); };
    const watchdog = setTimeout(() => { synth.cancel(); finish(new Error('Speech playback timed out')); }, 90_000);
    utterance.onend = () => finish();
    utterance.onerror = (e) => finish(e.error === 'not-allowed' ? new Blocked() : new Error('Speech playback failed'));
    signal.addEventListener('abort', abort);
    synth.speak(utterance);
  });
}

/** 문장 사이가 끊기지 않도록 녹음을 미리 받아 둔다. */
export function preload(voice: string, lines: string[]) {
  for (const line of lines) // 본문까지 다 읽어야 한다. 읽지 않으면 같은 파일의 재생 요청이 캐시 대기에 걸릴 수 있다.
  void clipUrl(voice, line).then((url) => fetch(url)).then((r) => r.arrayBuffer()).catch(() => {});
}

/** 문장들을 차례로 재생한다. 녹음이 없거나 깨졌으면 읽는 시간만큼 기다린다. */
export async function speak(voice: string, lines: string[], rate: number, signal: AbortSignal) {
  preload(voice, lines);
  for (const line of lines) {
    const url = await clipUrl(voice, line);
    if (signal.aborted) return;
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        clearTimeout(watchdog);
        player.onended = player.onerror = null;
        signal.removeEventListener('abort', abort);
        if (error) reject(error); else resolve();
      };
      const abort = () => { player.pause(); finish(); };
      // 재생이 어떤 이유로든 끝나지 않아도 대화가 멈추지 않게 한다. 녹음은 10초 안팎이다.
      const watchdog = setTimeout(() => finish(), 15_000 / Math.min(rate, 2));
      const fallback = () => setTimeout(() => finish(), line.length * 60 * (rate > 1 ? 1 / rate : 1));
      signal.addEventListener('abort', abort);
      player.onended = () => finish();
      player.onerror = () => { player.onerror = null; fallback(); };
      player.src = url;
      player.playbackRate = rate;
      player.play().catch((e: DOMException) => {
        if (e.name === 'NotAllowedError') finish(new Blocked());
        else if (e.name !== 'AbortError' && player.onerror) player.onerror(new Event('error'));
      });
    });
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const Recognition = () => (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
export const canRecognize = () => !!Recognition();

export const savedMode = (): InputMode => {
  if (!canRecognize()) return 'text';
  try { return localStorage.getItem('inputMode') === 'text' ? 'text' : 'voice'; }
  catch { return 'voice'; }
};
export const saveMode = (m: InputMode) => {
  // The active React state and participant record still retain this preference
  // when a browser blocks local storage.
  try { localStorage.setItem('inputMode', m); } catch { /* optional local cache */ }
};

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the address bar, or type instead.',
  'service-not-allowed': 'Speech recognition is not available in this browser. Please type instead.',
  'audio-capture': 'No microphone was found. Check your device, or type instead.',
  network: 'Speech recognition lost its connection. Try again, or type instead.',
  'language-not-supported': 'Speech recognition is not available. Please type instead.',
};

/** 마이크 입력 크기(0–100). 점검 화면의 막대에만 쓰며 소리는 저장하지 않는다. */
export function useMicLevel() {
  const [level, setLevel] = useState(0);
  const cleanup = useRef<() => void>(() => {});
  const run = useRef(0);
  const stop = () => { run.current++; cleanup.current(); cleanup.current = () => {}; setLevel(0); };
  useEffect(() => stop, []);
  async function start() {
    stop();
    const mine = run.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const close = () => stream.getTracks().forEach((t) => t.stop());
      if (run.current !== mine) return close();
      cleanup.current = close;
      const context = new AudioContext();
      cleanup.current = () => { close(); void context.close(); };
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const timer = setInterval(() => {
        analyser.getByteTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / data.length);
        setLevel(Math.min(100, Math.round(rms * 400)));
      }, 100);
      cleanup.current = () => { clearInterval(timer); close(); void context.close(); };
    } catch {
      if (run.current === mine) { cleanup.current(); cleanup.current = () => {}; }
      // Permission errors are reported by speech recognition.
    }
  }
  return { level, start, stop };
}

export function useRecognizer() {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<any>(null);
  const wanted = useRef(false);
  const transcript = useRef({ text: '' });

  useEffect(() => () => { wanted.current = false; rec.current?.abort(); }, []);

  function start() {
    const R = Recognition();
    if (!R) return setError(ERRORS['service-not-allowed']);
    wanted.current = false;
    rec.current?.abort();
    const r = new R();
    rec.current = r;
    wanted.current = true;
    const recording = { text: '' };
    transcript.current = recording;
    let committed = '';
    setHeard('');
    setError('');
    r.lang = 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e: any) => {
      if (rec.current !== r) return;
      let session = '';
      for (let i = 0; i < e.results.length; i++) session += e.results[i][0].transcript + ' ';
      recording.text = (committed + session).replace(/\s+/g, ' ').trim();
      setHeard(recording.text);
    };
    r.onerror = (e: any) => {
      if (rec.current !== r) return;
      if (!ERRORS[e.error]) return; // 'no-speech' 등은 다시 듣기
      wanted.current = false;
      setError(ERRORS[e.error]);
    };
    // 잠깐 조용하면 브라우저가 인식을 끝내므로, 말하는 중이면 이어서 다시 시작한다.
    r.onend = () => {
      if (rec.current !== r) return;
      if (!wanted.current) return setListening(false);
      committed = recording.text ? recording.text + ' ' : '';
      try { r.start(); } catch { setListening(false); }
    };
    try { r.start(); setListening(true); } catch { wanted.current = false; setListening(false); setError(ERRORS['service-not-allowed']); }
  }

  /** 인식을 끝내고 마지막 결과까지 받은 문장을 돌려준다. */
  function stop(): Promise<string> {
    wanted.current = false;
    const r = rec.current;
    const recording = transcript.current;
    return new Promise((resolve) => {
      const said = () => recording.text.slice(0, 1000);
      // 그사이 새 인식이 시작됐다면 그 상태는 건드리지 않는다.
      const finish = () => { if (rec.current === r) setListening(false); resolve(said()); };
      if (!r) return finish();
      const timer = setTimeout(finish, 1500);
      r.onend = () => { clearTimeout(timer); finish(); };
      try { r.stop(); } catch { clearTimeout(timer); finish(); }
    });
  }

  return { listening, heard, error, start, stop };
}
