import { describe, expect, it } from 'vitest';
import { CONDITIONS, recruitmentBlock, recruitmentBlockSize } from '../scripts/blocks.mjs';
import plan from '../content/recruitment-plan.json';
import protocol from '../content/factual-protocol.json';

describe('numbered within-subjects recruitment schedule', () => {
  it('balances stance order, claim pairing, and immediate carryover in every block', () => {
    const reserve = protocol.reviewedClaimIds.filter((id) => !plan.claimIds.includes(id));
    const rows = Array.from({ length: plan.defaultParticipants / recruitmentBlockSize }, (_, i) =>
      recruitmentBlock(i * recruitmentBlockSize + 1, plan.claimIds, reserve, () => 0)).flat();
    expect(rows.map(({ participantNumber }) => participantNumber)).toEqual(
      Array.from({ length: plan.defaultParticipants }, (_, i) => i + 1),
    );
    for (let start = 0; start < rows.length; start += recruitmentBlockSize) {
      const block = rows.slice(start, start + recruitmentBlockSize);
      for (const [field, values] of [['conditionOrder', CONDITIONS], ['plannedClaimIds', plan.claimIds]]) {
        expect(new Set(block.map((r) => r[field].join(','))).size).toBe(6);
        for (const row of block) expect(row[field]).toEqual(expect.arrayContaining(values));
        for (const first of values) {
          for (const next of values.filter((value) => value !== first)) {
            const transitions = block.filter((r) => r[field].some((v, pos) => v === first && r[field][pos + 1] === next));
            expect(transitions).toHaveLength(6);
          }
        }
      }
      for (let position = 0; position < 3; position += 1) {
        for (const condition of CONDITIONS) {
          for (const id of plan.claimIds) {
            expect(block.filter((r) => r.conditionOrder[position] === condition && r.plannedClaimIds[position] === id)).toHaveLength(2);
          }
        }
      }
    }
    expect(rows.every((row) => new Set(row.order).size === protocol.reviewedClaimIds.length)).toBe(true);
  });
});
