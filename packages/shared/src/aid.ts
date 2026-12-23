import { z } from 'zod';
import { AID } from './config/aid.ts';
import { V6_UNITS, type V6Unit } from './config/v6Units.ts';

/** `targetRegionId`: defend that allied region. `armyId`: join that allied army's attack. Exactly one. */
const force = z.strictObject({
  targetRegionId: z.string().uuid().optional(),
  armyId: z.string().uuid().optional(),
  unit: z.enum(V6_UNITS),
  count: z.number().int().min(AID.minTroops).max(AID.maxTroops),
});
const oneTarget = (c: { targetRegionId?: string | undefined; armyId?: string | undefined }) =>
  Boolean(c.targetRegionId) !== Boolean(c.armyId);

export const RequestAidCommand = force.extend({ allyId: z.string().uuid() }).refine(oneTarget);
export type RequestAidCommand = z.infer<typeof RequestAidCommand>;
export const DispatchAidCommand = force.extend({ fromRegionId: z.string().uuid() }).refine(oneTarget);
export type DispatchAidCommand = z.infer<typeof DispatchAidCommand>;

export type AidSide = 'defence' | 'attack';

export interface AidView {
  id: string;
  side: AidSide;
  senderId: string;
  recipientId: string;
  /** The region being defended, or the one under attack. */
  targetRegionId: string;
  /** Told even when the reader has never seen that land. */
  regionName: string;
  /** Attack only: the kingdom under attack. */
  againstId: string | null;
  armyId: string | null;
  unit: V6Unit;
  count: number;
  /** `defending` = present: standing in the region, or marching inside the allied army. */
  status: 'requested' | 'marching' | 'defending' | 'returning';
  path?: string[];
  departsAt?: number;
  arrivesAt: number | null;
  /** Requests only: when it lapses. */
  expiresAt: number | null;
  /** Attack only: when the army fights. */
  battleAt: number | null;
}

/** What a battle records about the allied soldiers in it. */
export interface BattleAlly {
  readonly side: 'attacker' | 'defender';
  readonly name: string;
  readonly unit: string;
  readonly count: number;
  readonly left: number;
}
