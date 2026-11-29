// 녹음해야 하는 모든 문장 목록과 파일 이름. 화면과 같은 함수(src/logic.ts)로 문장을 만든다.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { followUp, GENERIC, moderatorSay, opening, VOICES } from '../src/logic.ts';

const json = (p) => JSON.parse(readFileSync(new URL(`../content/${p}`, import.meta.url)));
export const clipFile = (voice, text) => `${createHash('sha1').update(`${voice}|${text}`).digest('hex').slice(0, 16)}.mp3`;
export const SOUND_CHECK = 'Hi. If you can hear this clearly, your sound is working.';

export function allClips() {
  const list = new Map();
  const add = (voice, text) => list.set(clipFile(voice, text), { voice, text });
  add(VOICES.moderator, SOUND_CHECK);
  const closings = Object.values(json('moderator.json'));
  for (const c of json('claims.json')) {
    const side = ([o, f1, f2, f3, summary]) => ({ opening: o, followUps: [f1, f2, f3], summary });
    const claim = { id: c.id, text: c.text, sides: { true: side(c.true), false: side(c.false) } };
    for (const s of ['true', 'false']) {
      add(VOICES.debater, opening(claim.sides[s], s));
      for (let n = 0; n < 3; n++) add(VOICES.debater, followUp(claim.sides[s], n));
      for (const closing of closings) for (const t of moderatorSay(claim, s, closing)) add(VOICES.moderator, t);
    }
  }
  for (const g of GENERIC) add(VOICES.debater, g);
  return list;
}
