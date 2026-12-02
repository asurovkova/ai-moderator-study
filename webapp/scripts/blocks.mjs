import { randomInt } from 'node:crypto';

export const CONDITIONS = ['neutral', 'pro_participant', 'pro_debater'];

/** 블록 크기 3과 6을 섞은 블록 무작위 배정 목록 */
export function blockList(n, rand = (max) => randomInt(max)) {
  const out = [];
  while (out.length < n) {
    const reps = 1 + rand(2);
    const block = Array.from({ length: reps }, () => CONDITIONS).flat();
    for (let i = block.length - 1; i > 0; i--) {
      const j = rand(i + 1);
      [block[i], block[j]] = [block[j], block[i]];
    }
    out.push(...block);
  }
  return out;
}

export const recruitmentBlockSize = CONDITIONS.length * 3;

export function recruitmentBlock(firstNumber, primary, reserve, rand = randomInt) {
  const assignments = CONDITIONS.flatMap((condition) =>
    primary.map((_, row) => ({
      condition,
      plannedClaimIds: [...primary.slice(row), ...primary.slice(0, row)],
    })));
  for (let index = assignments.length - 1; index > 0; index -= 1) {
    const next = rand(index + 1);
    [assignments[index], assignments[next]] = [assignments[next], assignments[index]];
  }
  return assignments.map((assignment, index) => ({
    participantNumber: firstNumber + index,
    ...assignment,
    order: [...assignment.plannedClaimIds, ...reserve],
  }));
}
