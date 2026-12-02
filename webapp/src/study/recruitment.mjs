import { doc, runTransaction } from 'firebase/firestore';
import protocol from '../../content/factual-protocol.json' with { type: 'json' };
import plan from '../../content/recruitment-plan.json' with { type: 'json' };

export const CONDITIONS = ['neutral', 'pro_participant', 'pro_debater'];

export const recruitmentBlockSize = 18;

function shuffleRows(rows, rand) {
  for (let index = rows.length - 1; index > 0; index -= 1) {
    const next = rand(index + 1);
    [rows[index], rows[next]] = [rows[next], rows[index]];
  }
  return rows;
}

export function recruitmentBlock(firstNumber, primary, reserve, rand = (max) => Math.floor(Math.random() * max), partial = false) {
  const orders = CONDITIONS.flatMap((first) => {
    const [second, third] = CONDITIONS.filter((condition) => condition !== first);
    return [[first, second, third], [first, third, second]];
  });
  // Cross each stance order with three rotations of the claim-to-stance pairing.
  const assignments = orders.flatMap((conditionOrder) =>
    primary.map((_, offset) => ({
      conditionOrder,
      plannedClaimIds: conditionOrder.map((condition) => primary[(CONDITIONS.indexOf(condition) + offset) % primary.length]),
    })));
  // Deferring these four rows leaves 14 with position and pairing counts that differ by at most one.
  const deferred = new Set([0, 3, 7, 17]);
  const ordered = partial
    ? [...shuffleRows(assignments.filter((_, i) => !deferred.has(i)), rand),
       ...shuffleRows(assignments.filter((_, i) => deferred.has(i)), rand)]
    : shuffleRows(assignments, rand);
  return ordered.map((assignment, index) => ({
    participantNumber: firstNumber + index,
    ...assignment,
    order: [...assignment.plannedClaimIds, ...reserve],
  }));
}

function supportedCapacity(capacity) {
  return capacity === plan.expandedParticipants
    || (Number.isSafeInteger(capacity) && capacity >= recruitmentBlockSize && capacity % recruitmentBlockSize === 0);
}

export async function prepareRecruitment(db, capacity = plan.defaultParticipants) {
  if (!supportedCapacity(capacity))
    throw new Error(`Use ${plan.expandedParticipants} participant numbers or a positive multiple of ${recruitmentBlockSize}.`);
  const { claimIds, version } = plan;
  if (claimIds.length !== 3 || new Set(claimIds).size !== 3 || claimIds.some((id) => !protocol.reviewedClaimIds.includes(id)))
    throw new Error('Choose three distinct reviewed claims.');
  const reserve = protocol.reviewedClaimIds.filter((id) => !claimIds.includes(id));
  const publicRef = doc(db, 'config', 'public');

  let schedule;
  do {
    schedule = await runTransaction(db, async (tx) => {
      const publicConfig = (await tx.get(publicRef)).data();
      if (!Array.isArray(publicConfig?.claimIds) || protocol.reviewedClaimIds.some((id) => !publicConfig.claimIds.includes(id)))
        throw new Error('Seed the reviewed claim content before preparing participant numbers.');
      const current = publicConfig.recruitment;
      if (current && (current.version !== version || JSON.stringify(current.claimIds) !== JSON.stringify(claimIds)
        || !supportedCapacity(current.capacity)))
        throw new Error('The saved recruitment schedule differs from this plan.');
      const existing = current?.capacity ?? 0;
      if (existing >= capacity) return current;
      if (publicConfig.studyOpen) throw new Error('Close recruitment before preparing participant numbers.');
      const blockStart = Math.floor(existing / recruitmentBlockSize) * recruitmentBlockSize;
      const blockEnd = blockStart + recruitmentBlockSize;
      const nextCapacity = Math.min(capacity, blockEnd);
      if (existing === blockStart) {
        const rows = recruitmentBlock(existing + 1, claimIds, reserve, undefined, nextCapacity < blockEnd);
        const refs = rows.map(({ participantNumber }) => doc(db, 'recruitmentAssignments', String(participantNumber)));
        const previous = await Promise.all(refs.map((ref) => tx.get(ref)));
        if (previous.some((slot) => slot.exists())) throw new Error('Some participant numbers in this block already exist.');
        // Save the complete final block so extending to 54 can unlock the last four without reassigning anyone.
        rows.forEach((row, index) => tx.set(refs[index], { ...row, version }));
      }
      const recruitment = { version, claimIds, capacity: nextCapacity };
      tx.update(publicRef, { recruitment });
      return recruitment;
    });
  } while (schedule.capacity < capacity);

  return schedule;
}
