import type { Firestore } from 'firebase/firestore';

export function prepareRecruitment(db: Firestore, capacity?: number): Promise<{
  version: string;
  claimIds: string[];
  capacity: number;
}>;
