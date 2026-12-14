import { z } from 'zod';
import { ALL_SIM_UNITS } from './config/battleSim.ts';
import { AID } from './config/aid.ts';

const force = z.strictObject({
  targetRegionId: z.string().uuid(),
  unit: z.enum(ALL_SIM_UNITS),
  count: z.number().int().positive().max(AID.maxTroops),
});
export const RequestAidCommand = force.extend({ allyId: z.string().uuid() });
export type RequestAidCommand = z.infer<typeof RequestAidCommand>;
export const DispatchAidCommand = force.extend({
  fromRegionId: z.string().uuid(),
  slot: z.number().int().min(0).lt(AID.slots),
  expectedClashAt: z.number().int().positive().optional(),
});
export type DispatchAidCommand = z.infer<typeof DispatchAidCommand>;

export interface AidView extends z.infer<typeof force> {
  id: string;
  senderId: string;
  recipientId: string;
  status: 'requested' | 'marching' | 'defending' | 'returning';
  path?: string[];
  departsAt?: number;
  arrivesAt: number | null;
  clashAt: number;
}

export interface AidPreview {
  path: string[];
  arrivesAt: number;
  clashAt: number;
  returnsAt: number;
}
