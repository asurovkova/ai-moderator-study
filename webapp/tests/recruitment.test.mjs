import { describe, expect, it } from 'vitest';
import { CONDITIONS, plannedRecruitmentBlock, recruitmentBlock, recruitmentBlockSize } from '../src/study/recruitment.mjs';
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

  it('reproduces a keyed schedule while balancing position and claim-to-stance pairing across 50 numbers', async () => {
    const target = plan.expandedParticipants;
    const key = '0'.repeat(32);
    const blocks = await Promise.all(Array.from({ length: Math.ceil(target / recruitmentBlockSize) }, (_, i) =>
      plannedRecruitmentBlock(i * recruitmentBlockSize + 1, key)));
    expect(await plannedRecruitmentBlock(1, key)).toEqual(blocks[0]);
    expect(await plannedRecruitmentBlock(1, 'a'.repeat(32))).not.toEqual(blocks[0]);
    const rows = blocks.flat().slice(0, target);
    expect(rows.map(({ participantNumber }) => participantNumber)).toEqual(
      Array.from({ length: 50 }, (_, index) => index + 1),
    );

    for (let position = 0; position < 3; position += 1) {
      for (const condition of CONDITIONS) {
        expect([16, 17]).toContain(rows.filter((row) => row.conditionOrder[position] === condition).length);
      }
      for (const claim of plan.claimIds) {
        expect([16, 17]).toContain(rows.filter((row) => row.plannedClaimIds[position] === claim).length);
      }
    }

    for (const condition of CONDITIONS) {
      for (const claim of plan.claimIds) {
        expect([16, 17]).toContain(rows.filter((row) => row.plannedClaimIds[row.conditionOrder.indexOf(condition)] === claim).length);
      }
    }

    const stanceOrders = new Set(rows.map(({ conditionOrder }) => conditionOrder.join(',')));
    expect(stanceOrders.size).toBe(6);
    for (const order of stanceOrders) {
      expect([8, 9]).toContain(rows.filter((row) => row.conditionOrder.join(',') === order).length);
    }
  });
});
