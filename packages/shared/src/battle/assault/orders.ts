/** What the attacker did, as he did it: with the setup and the seed it is the whole battle. Pure. */
import { z } from 'zod';
import { ASSAULT_VERSION } from '../../config/assault.ts';
import { callPower, drop, retreat, skill, start, step, type Battle, type Setup } from './rules.ts';

const at = z.number().int().min(0).max(120_000);
const card = z.number().int().min(0).max(15);
const OrderSchema = z.discriminatedUnion('do', [
  z.object({ do: z.literal('drop'), t: at, card, x: z.number().finite(), y: z.number().finite() }).strict(),
  z.object({ do: z.literal('skill'), t: at, card }).strict(),
  z.object({ do: z.literal('power'), t: at, x: z.number().finite(), y: z.number().finite() }).strict(),
  z.object({ do: z.literal('leave'), t: at }).strict(),
]);
export type Order = z.infer<typeof OrderSchema>;
/** Eight squads, eight skills, a power and going home; a little more for nothing lost. */
export const OrdersSchema = z.array(OrderSchema).max(24);

/** Does it, or says no and leaves the battle as it was. Only what was done belongs in the list. */
export function obey(b: Battle, o: Order): boolean {
  if (o.do === 'drop') return drop(b, o.card, o);
  if (o.do === 'skill') return skill(b, o.card);
  if (o.do === 'power') return callPower(b, o);
  if (b.won !== null) return false;
  retreat(b);
  return true;
}

/** Takes the battle on to `until`, or to its end, doing each order at its time. */
export function play(b: Battle, orders: readonly Order[], until = Infinity): Battle {
  const left = orders.filter((o) => o.t >= b.t);
  while (b.won === null && b.t < until) {
    while (left[0] && left[0].t <= b.t) obey(b, left.shift() as Order);
    if (b.won === null) step(b);
  }
  return b;
}
export const replay = (setup: Setup, seed: number, orders: readonly Order[]): Battle =>
  play(start(setup, seed), orders);

/** The battle as it stood when its last order was given. */
export function resume(setup: Setup, seed: number, orders: readonly Order[]): Battle {
  const last = orders.at(-1);
  const b = play(start(setup, seed), orders.slice(0, -1), last?.t ?? 0);
  if (last) obey(b, last);
  return b;
}

/** By what they say: the database gives the same order back with its words in another order. */
const same = (a: Order, b: Order | undefined): boolean =>
  !!b &&
  a.do === b.do &&
  a.t === b.t &&
  ('card' in a ? a.card : null) === ('card' in b ? b.card : null) &&
  ('x' in a ? a.x : null) === ('x' in b ? b.x : null) &&
  ('y' in a ? a.y : null) === ('y' in b ? b.y : null);
/** `now` goes on from `before`: nobody takes back what he already did. */
export const goesOn = (before: readonly Order[], now: readonly Order[]): boolean =>
  before.length <= now.length && before.every((o, i) => same(o, now[i]));

/** A battle as it is kept: small, and played again from the start by whoever watches it. */
export interface AssaultLog {
  readonly sim_version: number;
  readonly assault: true;
  readonly setup: Setup;
  readonly seed: number;
  readonly orders: readonly Order[];
  readonly summary: {
    readonly winner: 'attacker' | 'defender';
    readonly attacker: { readonly lost: Readonly<Record<string, number>> };
    readonly defender: { readonly lost: Readonly<Record<string, number>> };
    readonly ms: number;
  };
}
export const isAssaultLog = (l: unknown): l is AssaultLog =>
  !!l && typeof l === 'object' && (l as { assault?: unknown }).assault === true;
/** The rules changed since: the result stands, but playing it again would tell another story. */
export const canReplay = (l: AssaultLog): boolean => l.sim_version === ASSAULT_VERSION;
