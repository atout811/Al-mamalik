/** The assault as a season's rule (owner decisions 2026-12-30 and 31): what is waiting, and what a client may send. */
import { z } from 'zod';
import type { Order } from '../battle/assault/orders.ts';
import { OrdersSchema } from '../battle/assault/orders.ts';
import { fair, type Plan } from '../battle/assault/plan.ts';
import { CELLS } from '../battle/assault/nav.ts';
import type { Setup } from '../battle/assault/rules.ts';
import type { DenView } from './den.ts';
import { ASSAULT_PIECES } from '../config/assault.ts';
import { POWER_IDS } from '../config/powers.ts';

/** `seasons.config.assault`: set when the season starts, never changed after. */
export const seasonHasAssault = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'assault' in config && config.assault === true;

/** An army at a border, as each side sees it. */
export interface AssaultView {
  readonly id: string;
  readonly armyId: string;
  readonly regionId: string;
  readonly role: 'attacker' | 'defender';
  /** The other kingdom; null = bandits. */
  readonly otherKingdomId: string | null;
  /** When the army attacks by itself. */
  readonly dueAt: number;
  /** The attacker's own: he began it and did not finish. */
  readonly open?: true;
  /** Bandits in their den, stormed in turns (seasons with `config.den`). */
  readonly den?: DenView;
}

/** What the phone needs to play it. */
export interface AssaultOpening {
  readonly assaultId: string;
  readonly regionId: string;
  readonly regionName: string;
  readonly defenderName: string | null;
  readonly setup: Setup;
  readonly seed: number;
  /** The server settles it then with what was done, played or not. */
  readonly closesAt: number;
  /** What he already did, if he comes back to it. */
  readonly orders: readonly Order[];
}
export interface AssaultEnd {
  readonly battleId: string | null;
  readonly won: boolean;
}

const Cell = z
  .number()
  .int()
  .min(0)
  .max(CELLS - 1);
export const DefencePlanSchema = z
  .strictObject({
    walls: z.array(Cell).max(ASSAULT_PIECES.walls),
    fort: z.array(Cell).max(ASSAULT_PIECES.fort),
    gate: Cell.nullable(),
    tower: Cell,
    traps: z.array(Cell).max(ASSAULT_PIECES.traps),
    guards: z.strictObject({
      shieldbearer: Cell,
      swordsman: Cell,
      halberdier: Cell,
      cavalry: Cell,
      archer: Cell,
      sapper: Cell,
      hakim: Cell,
    }),
    answer: z.enum(['run', 'half', 'stay']),
    power: z.strictObject({ id: z.enum(POWER_IDS), at: Cell.nullable() }).nullish(),
  })
  .refine((p) => fair(p), 'not a fair plan');

/** `regionId` null: the kingdom's plan. `plan` null: back to the kingdom's plan, or to the one everybody starts with. */
export const DefencePlanCommand = z.strictObject({
  regionId: z.string().uuid().nullable(),
  plan: DefencePlanSchema.nullable(),
});
export type DefencePlanCommand = z.infer<typeof DefencePlanCommand>;
export interface DefencePlansView {
  readonly kingdom: Plan;
  /** Nobody chose it yet: the plan everybody starts with. */
  readonly first: boolean;
  /** Regions with a plan of their own. */
  readonly regions: Readonly<Record<string, Plan>>;
}

/** `power`: the one he takes into this battle, if his kingdom has it. */
export const AssaultStartCommand = z.strictObject({
  assaultId: z.string().uuid(),
  power: z.enum(POWER_IDS).nullish(),
});
export type AssaultStartCommand = z.infer<typeof AssaultStartCommand>;
export const AssaultOrdersCommand = z.strictObject({ assaultId: z.string().uuid(), orders: OrdersSchema });
export type AssaultOrdersCommand = z.infer<typeof AssaultOrdersCommand>;
/** Of an assault or of a den: which of the two is known only by the battle itself. */
export const WaitingOrdersCommand = z.strictObject({
  assaultId: z.string().uuid(),
  orders: z.array(z.unknown()).max(48),
});
export type WaitingOrdersCommand = z.infer<typeof WaitingOrdersCommand>;
