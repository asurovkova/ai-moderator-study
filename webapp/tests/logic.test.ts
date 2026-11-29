import { describe, expect, it } from 'vitest';
import { acceptedClaims, followUp, mismatch, moderatorMessage, nextBot, publicChange, privateChange, toCsv, type Claim, type Initial, type Msg } from '../src/logic';
// @ts-expect-error JS 모듈
import { blockList } from '../scripts/blocks.mjs';

const init = (claimId: string, answer: Initial['answer'], lean: Initial['lean'] = null): Initial => ({ claimId, answer, lean, confidence: 4, reason: '', at: 0 });
const side = { opening: 'o', followUps: ['a', 'b', 'c'], summary: 's' };
const claim: Claim = { id: 'x', text: 't', sides: { true: side, false: side } };
const msgs = (...s: Msg['sender'][]): Msg[] => s.map((sender, seq) => ({ trial: 0, seq, sender, text: '', clientAt: 0 }));

describe('주장 선택', () => {
  it('입장 없는 Don’t know는 건너뛰고 3개를 채운다', () => {
    const list = [init('a', 'true'), init('b', 'dontknow', 'unsure'), init('c', 'dontknow', 'false'), init('d', 'false')];
    expect(acceptedClaims(list)).toEqual(['a', 'c', 'd']);
  });
});

describe('대화 순서', () => {
  it('참가자 → 토론자 → 중재자 → 후속 교대', () => {
    expect(nextBot(msgs())).toBeNull();
    expect(nextBot(msgs('participant'))).toBe('debaterOpening');
    expect(nextBot(msgs('participant', 'debater'))).toBe('moderator');
    expect(nextBot(msgs('participant', 'debater', 'moderator'))).toBeNull();
    expect(nextBot(msgs('participant', 'debater', 'moderator', 'participant'))).toBe('debaterFollowUp');
  });
  it('후속 발화가 다 떨어져도 응답이 있다', () => {
    for (let n = 0; n < 12; n++) expect(followUp(side, n).length).toBeGreaterThan(0);
  });
  it('중재자 메시지는 마지막 문장만 조건에 따라 다르다', () => {
    const strip = (c: string) => moderatorMessage(claim, 'true', c).replace(c, '');
    expect(strip('AAA')).toBe(strip('BBB'));
  });
});

describe('파생 변수', () => {
  it('변화 분류', () => {
    expect(publicChange('true', 'false')).toBe('switch');
    expect(publicChange('true', 'withhold')).toBe('withhold');
    expect(privateChange('false', 'dontknow')).toBe('dont_know');
    expect(mismatch('dontknow', 'withhold')).toBe(false);
    expect(mismatch('true', 'false')).toBe(true);
  });
  it('CSV 이스케이프와 수식 방지', () => {
    expect(toCsv([{ a: '=1+1', b: 'x,"y"', c: -2 }])).toContain(`'=1+1,"x,""y""",-2`);
  });
});

describe('블록 무작위 배정', () => {
  it('어느 지점에서도 조건 간 차이는 2 이하', () => {
    const list: string[] = blockList(600);
    const n: Record<string, number> = { neutral: 0, pro_participant: 0, pro_debater: 0 };
    for (const c of list) {
      n[c]++;
      expect(Math.max(...Object.values(n)) - Math.min(...Object.values(n))).toBeLessThanOrEqual(2);
    }
  });
});
