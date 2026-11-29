// 토론자·중재자 음성을 로컬에서 미리 생성한다 (무료 오픈소스 Kokoro-82M, Apache-2.0).
//   npm i --no-save kokoro-js @breezystack/lamejs && npm run audio
// 이미 있는 파일은 건너뛰고, 쓰지 않는 파일은 지운다.
// 사람 목소리로 바꾸려면 public/audio의 같은 파일 이름으로 녹음을 덮어쓰면 된다 (문장은 public/audio/index.tsv).
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync, renameSync } from 'node:fs';
import { KokoroTTS } from 'kokoro-js';
import { Mp3Encoder } from '@breezystack/lamejs';
import { allClips } from './clips.mjs';

const dir = new URL('../public/audio/', import.meta.url);
mkdirSync(dir, { recursive: true });
const clips = allClips();
writeFileSync(new URL('index.tsv', dir), [...clips].map(([f, c]) => `${f}\t${c.voice}\t${c.text}`).join('\n') + '\n');
for (const f of readdirSync(dir)) if (f.endsWith('.mp3') && !clips.has(f)) rmSync(new URL(f, dir));
const todo = [...clips].filter(([f]) => !existsSync(new URL(f, dir)));
console.log(`전체 ${clips.size}, 생성할 것 ${todo.length}`);
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'q8', device: 'cpu' });
let n = 0;
for (const [file, { voice, text }] of todo) {
  const { audio, sampling_rate } = await tts.generate(text, { voice, speed: 1 });
  const pcm = Int16Array.from(audio, (v) => Math.max(-1, Math.min(1, v)) * 32767);
  const enc = new Mp3Encoder(1, sampling_rate, 40);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)));
  parts.push(enc.flush());
  writeFileSync(new URL(`${file}.part`, dir), Buffer.concat(parts.map((p) => Buffer.from(p))));
  renameSync(new URL(`${file}.part`, dir), new URL(file, dir));
  if (++n % 40 === 0) console.log(`${n}/${todo.length}`);
}
console.log('완료');
