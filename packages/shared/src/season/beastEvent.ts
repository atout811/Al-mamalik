/**
 * The scorpion event around the fights: one health for the whole room, how it is set, and what the end brings.
 * Pure rules; the server keeps the state.
 */
import { z } from 'zod';
import { BEAST } from '../config/beast.ts';
import { V6X_TYPES } from '../config/battleSimHex.ts';
import type { StockAmounts } from '../config/economy.ts';

const { event } = BEAST;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** The one health all of a room's players bring down together: set when she appears, then fixed. */
export const beastHealth = (activePlayers: number, strength = 1): number =>
  Math.round((Math.max(event.minPlayers, activePlayers) * event.healthPerPlayer * strength) / 1000) * 1000;

export interface BeastOutcome {
  readonly strength: number;
  readonly health: number;
  readonly left: number;
  readonly opensAt: number;
  readonly closesAt: number;
  readonly endedAt: number;
}

/**
 * How strong she comes next time to the same room. Fell early: stronger, by how much of the day was to spare. Survived:
 * weaker, down to what the room did take off her.
 */
export function nextBeastStrength(last: BeastOutcome | null): number {
  if (!last) return 1;
  const { stepMin, stepMax, min, max } = event.learn;
  const step =
    last.left <= 0
      ? (last.closesAt - last.opensAt) / Math.max(1, last.endedAt - last.opensAt)
      : (last.health - last.left) / last.health;
  return Math.round(clamp(last.strength * clamp(step, stepMin, stepMax), min, max) * 100) / 100;
}

/** When a kingdom may attack again; null = now. */
export function nextBeastTry(lastStart: number | null, now: number): number | null {
  if (lastStart === null) return null;
  const at = lastStart + event.everyHours * 3_600_000;
  return at > now ? at : null;
}

/** Half of the lands a kingdom took (rounded down), those furthest from its capital by road first. */
export function beastLandsLost(
  capital: string,
  taken: readonly string[],
  roads: readonly (readonly [string, string])[],
): string[] {
  const next = new Map<string, string[]>();
  for (const [a, b] of roads) {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const far = new Map([[capital, 0]]);
  const queue = [capital];
  for (let at = queue.shift(); at !== undefined; at = queue.shift())
    for (const to of next.get(at) ?? [])
      if (!far.has(to)) {
        far.set(to, (far.get(at) ?? 0) + 1);
        queue.push(to);
      }
  const steps = (id: string) => far.get(id) ?? Infinity;
  return [...taken]
    .sort((a, b) => (steps(a) === steps(b) ? (a < b ? -1 : 1) : steps(b) - steps(a)))
    .slice(0, Math.floor(taken.length / 2));
}

/** What a fighter gets when she falls; null for whoever never hurt her. */
export function beastReward(damage: number, total: number, fighters: number): StockAmounts | null {
  if (damage <= 0 || total <= 0) return null;
  const { min, max } = event.rewardShare;
  const share = clamp((damage * fighters) / total, min, max);
  const part = (n: number) => Math.round(n * share);
  const { food, wood, stone, iron, gold } = event.reward;
  return { food: part(food), wood: part(wood), stone: part(stone), iron: part(iron), gold: part(gold) };
}

/** What a player may know. During the storm nothing else: neither what comes nor when. */
export type BeastEventView =
  | { readonly stage: 'omen'; readonly id: string }
  | {
      readonly stage: 'here' | 'slain' | 'survived';
      readonly id: string;
      readonly closesAt: number;
      /** Players counted when she appeared. */
      readonly players: number;
      readonly health: number;
      readonly left: number;
      /** Kingdoms that fought, most damage first. */
      readonly fighters: readonly { readonly kingdomId: string; readonly damage: number }[];
      /** When I may attack again; null = now. */
      readonly nextAt: number | null;
      /** After the end: what it brought me. */
      readonly mine?: { readonly reward: StockAmounts | null; readonly lost: readonly string[] };
    };

const Unit = z.enum(V6X_TYPES as unknown as [string, ...string[]]);
/** `POST /rooms/:id/beast/start`: the four squads. The try is spent here. */
export const BeastStartCommand = z.strictObject({
  units: z
    .array(Unit)
    .length(BEAST.squads)
    .refine((u) => new Set(u).size === u.length),
});
export type BeastStartCommand = z.infer<typeof BeastStartCommand>;

const Spot = z.strictObject({ x: z.number().min(-1000).max(1000), y: z.number().min(-1000).max(1000) });
const Order = z.union([
  z.strictObject({ kind: z.literal('move'), x: Spot.shape.x, y: Spot.shape.y }),
  z.strictObject({ kind: z.literal('attack'), side: z.enum(['front', 'left', 'right']) }),
  z.strictObject({ kind: z.literal('skill'), at: Spot.optional() }),
]);
/** `POST /rooms/:id/beast/finish`: the orders alone. The server fights it again and counts the damage itself. */
export const BeastFinishCommand = z.strictObject({
  fightId: z.string().uuid(),
  orders: z
    .array(
      z.tuple([
        z.number().int().min(0).max(BEAST.maxTicks),
        z
          .number()
          .int()
          .min(0)
          .max(BEAST.squads - 1),
        Order,
      ]),
    )
    .max(3000)
    .refine((all) => all.every((o, i) => i === 0 || o[0] >= (all[i - 1]?.[0] ?? 0))),
});
export type BeastFinishCommand = z.infer<typeof BeastFinishCommand>;
