// 녹음 재생과 브라우저 음성 인식
import { useEffect, useRef, useState } from 'react';

const player = new Audio();

async function clipUrl(voice: string, text: string) {
  const hash = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${voice}|${text}`));
  const hex = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  return `/audio/${hex.slice(0, 16)}.mp3`;
}

export class Blocked extends Error {}

/** 문장들을 차례로 재생한다. 녹음이 없거나 깨졌으면 읽는 시간만큼 기다린다. */
export async function speak(voice: string, lines: string[], rate: number, signal: AbortSignal) {
  for (const line of lines) {
    const url = await clipUrl(voice, line);
    if (signal.aborted) return;
    await new Promise<void>((resolve, reject) => {
      let done = false;
      const finish = (error?: Error) => {
        if (done) return;
        done = true;
        player.onended = player.onerror = null;
        signal.removeEventListener('abort', abort);
        if (error) reject(error); else resolve();
      };
      const abort = () => { player.pause(); finish(); };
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

export type InputMode = 'voice' | 'text';
export const savedMode = (): InputMode => (canRecognize() && localStorage.getItem('inputMode') !== 'text' ? 'voice' : 'text');
export const saveMode = (m: InputMode) => localStorage.setItem('inputMode', m);

const ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone access is blocked. Allow it in the address bar, or type instead.',
  'service-not-allowed': 'Speech recognition is not available in this browser. Please type instead.',
  'audio-capture': 'No microphone was found. Check your device, or type instead.',
  network: 'Speech recognition lost its connection. Try again, or type instead.',
  'language-not-supported': 'Speech recognition is not available. Please type instead.',
};

export function useRecognizer() {
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState('');
  const rec = useRef<any>(null);
  const wanted = useRef(false);
  const text = useRef('');

  useEffect(() => () => { wanted.current = false; rec.current?.abort(); }, []);

  function start() {
    const R = Recognition();
    if (!R) return setError(ERRORS['service-not-allowed']);
    const r = new R();
    rec.current = r;
    wanted.current = true;
    text.current = '';
    let committed = '';
    setHeard('');
    setError('');
    r.lang = 'en-US';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e: any) => {
      let session = '';
      for (let i = 0; i < e.results.length; i++) session += e.results[i][0].transcript + ' ';
      text.current = (committed + session).replace(/\s+/g, ' ').trim();
      setHeard(text.current);
    };
    r.onerror = (e: any) => {
      if (!ERRORS[e.error]) return; // 'no-speech' 등은 다시 듣기
      wanted.current = false;
      setError(ERRORS[e.error]);
    };
    // 잠깐 조용하면 브라우저가 인식을 끝내므로, 말하는 중이면 이어서 다시 시작한다.
    r.onend = () => {
      if (!wanted.current) return setListening(false);
      committed = text.current ? text.current + ' ' : '';
      try { r.start(); } catch { setListening(false); }
    };
    try { r.start(); setListening(true); } catch { setError(ERRORS['service-not-allowed']); }
  }

  /** 인식을 끝내고 마지막 결과까지 받은 문장을 돌려준다. */
  function stop(): Promise<string> {
    wanted.current = false;
    const r = rec.current;
    return new Promise((resolve) => {
      const finish = () => { setListening(false); resolve(text.current.slice(0, 1000)); };
      if (!r) return finish();
      const timer = setTimeout(finish, 1500);
      r.onend = () => { clearTimeout(timer); finish(); };
      r.stop();
    });
  }

  return { listening, heard, error, start, stop };
}
