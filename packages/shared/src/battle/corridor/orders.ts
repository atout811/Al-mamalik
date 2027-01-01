/**
 * What the player did in a corridor, turn by turn, as in the den and against the scorpion: with the setup and the seed it
 * is the whole fight. The first four stages are fought by the den's rules and the beast by the scorpion's; between their
 * blows the corridor does what it does. Pure.
 */
import { z } from 'zod';
import { CORRIDOR_RULES } from '../../config/corridors.ts';
import { DEN_VERSION } from '../../config/den.ts';
import { CORRIDOR, type PowerId } from '../../config/powers.ts';
import { DUEL, SCORPION_VERSION, type Coat, type Limb } from '../../config/scorpion.ts';
import * as den from '../den/orders.ts';
import { outcome, total, type End, type Recruit } from '../den/rules.ts';
import * as scorpion from '../scorpion/orders.ts';
import * as her from '../scorpion/rules.ts';
import { obeyBeast, obeyStage, startBeast, startStage, type Bout, type Walk } from './engine.ts';
import { wayOf } from './ways.ts';

/** The stage where the beast stands. */
export const BEAST_STAGE = CORRIDOR.stages - 1;
/** Every set of rules a fight here goes by. */
export const VERSION = `${CORRIDOR_RULES}.${DEN_VERSION}.${SCORPION_VERSION}`;

/** Both sides as they stood when the fight was opened. */
export interface Setup {
  readonly version: string;
  readonly power: PowerId;
  /** From 0; the last is the beast. */
  readonly stage: number;
  readonly troops: readonly Recruit[];
  /** What the door he came by does to their blows. */
  readonly risk?: number;
  /** The beast alone: what she wears, and what is left of her. */
  readonly coats?: Readonly<Record<Limb, Coat>>;
  readonly health?: number;
}

const grade = z.enum(['perfect', 'ok', 'miss']);
/** The corridor's own power, called down by hand in three beats: on a post, or on a limb of hers. */
const OwnSchema = z.strictObject({
  do: z.literal('own'),
  at: z.enum(['left', 'mid', 'right', 'tail', 'claws', 'belly']).nullable(),
  grades: z.array(grade).length(3),
});
export type Own = z.infer<typeof OwnSchema>;
export type StageOrder = den.Order | Own;
export type BeastOrder = scorpion.Order | Own;
export type Order = StageOrder | BeastOrder;
/** Two lists, never a mixture: which one it has to be is known from the setup. */
export const OrdersSchema = z.union([
  z.array(z.union([den.OrderSchema, OwnSchema])).max(49),
  z.array(z.union([scorpion.OrderSchema, OwnSchema])).max(DUEL.sunset * 2 + 5),
]);

/* -------------------------------------------------------------- the two */

export type Fight = { readonly power: PowerId } & (
  { readonly walk: Walk; readonly bout: null } | { readonly walk: null; readonly bout: Bout }
);
export function start(s: Setup, seed: number): Fight {
  const { power } = s;
  const way = wayOf(power);
  return s.stage < BEAST_STAGE
    ? { power, walk: startStage(way, s, seed), bout: null }
    : { power, walk: null, bout: startBeast(way, s, seed) };
}
export const obey = (f: Fight, o: Order): boolean =>
  f.walk
    ? obeyStage(wayOf(f.power), f.walk, o as StageOrder)
    : obeyBeast(wayOf(f.power), f.bout as Bout, o as BeastOrder);
/** Stops at the first order that could not have been given. */
export function replay(s: Setup, seed: number, orders: readonly Order[]): Fight {
  const f = start(s, seed);
  for (const o of orders) if (!obey(f, o)) break;
  return f;
}

/** By what they say: the database gives the same order back with its words in another order. */
const told = (o: Order): string =>
  JSON.stringify(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
/** `now` goes on from `before`: nobody takes back what he already did. */
export const goesOn = (before: readonly Order[], now: readonly Order[]): boolean =>
  before.length <= now.length && before.every((o, i) => told(o) === told(now[i] as Order));

export interface Result {
  readonly end: End;
  readonly won: boolean;
  /** Of the hundred, how many still stood. */
  readonly men: number;
  readonly turns: number;
  /** What is left of the beast; null on the way to her. */
  readonly beastLeft: number | null;
}
/** What it came to. Whoever stopped half way went home. */
export function resultOf(f: Fight): Result {
  if (f.walk) {
    const { d } = f.walk;
    const end = outcome(d) ?? 'left';
    return { end, won: end === 'won', men: total(d), turns: d.turn, beastLeft: null };
  }
  const h = f.bout as Bout;
  const end = scorpion.endOf(h) ?? 'left';
  return {
    end,
    won: end === 'won',
    men: her.total(h.d),
    turns: h.d.turn,
    beastLeft: Math.max(0, h.d.health),
  };
}
