import { describe, expect, it } from 'vitest';
import { CONDITIONS, recruitmentBlock, recruitmentBlockSize } from '../scripts/blocks.mjs';
import plan from '../content/recruitment-plan.json';
import protocol from '../content/factual-protocol.json';

describe('numbered recruitment schedule', () => {
  it('balances three claim orders separately within all three moderator conditions', () => {
    const reserve = protocol.reviewedClaimIds.filter((id) => !plan.claimIds.includes(id));
    const rows = Array.from({ length: plan.defaultParticipants / recruitmentBlockSize }, (_, i) =>
      recruitmentBlock(i * recruitmentBlockSize + 1, plan.claimIds, reserve, () => 0)).flat();
    expect(rows.map(({ participantNumber }) => participantNumber)).toEqual(Array.from({ length: 27 }, (_, i) => i + 1));
    for (const condition of CONDITIONS) {
      const group = rows.filter((row) => row.condition === condition);
      expect(group).toHaveLength(9);
      for (let position = 0; position < plan.claimIds.length; position += 1) {
        for (const id of plan.claimIds) expect(group.filter((row) => row.plannedClaimIds[position] === id)).toHaveLength(3);
      }
      expect(new Set(group.map((row) => row.plannedClaimIds.join(','))).size).toBe(3);
    }
    expect(rows.every((row) => new Set(row.order).size === protocol.reviewedClaimIds.length)).toBe(true);
  });
});
