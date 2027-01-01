/**
 * A monster's visit around the fights: one health for the whole room, how it is set, and what the end brings.
 * Pure rules; the server keeps the state.
 */
import { z } from 'zod';
import { BEAST, type BeastKind } from '../config/beast.ts';
import { FOE } from '../battle/rukh/orders.ts';
import { ArmySchema, OrdersSchema, SCORPION, type Foe } from '../battle/scorpion/orders.ts';
import { coatsOf } from '../battle/scorpion/rules.ts';
import type { StockAmounts } from '../config/economy.ts';
import type { Coat, Limb } from '../config/scorpion.ts';
import { GAME_TIME_ZONE } from '../config/season.ts';
import { addLocalDays, fromLocal, toLocal } from '../time/zoned.ts';

const HOUR = 3_600_000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** `seasons.config.beasts`: set when the season starts, never changed after. Such a season gets her visits on its own. */
export const seasonHasBeasts = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'beasts' in config && config.beasts === true;

/** The rules a visitor is fought by: what the phone shows and the server works out again. */
export const BEAST_FOES: Readonly<Record<BeastKind, Foe>> = { scorpion: SCORPION, rukh: FOE };

/** The one health all of a room's players bring down together: set when she appears, then fixed. */
export const beastHealth = (kind: BeastKind, activePlayers: number, strength = 1): number =>
  Math.round((Math.max(BEAST.minPlayers, activePlayers) * BEAST.healthPerPlayer[kind] * strength) / 100) *
  100;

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
 * weaker, down to a little less than what the room did take off her.
 */
export function nextBeastStrength(last: BeastOutcome | null): number {
  if (!last) return 1;
  const { stepMin, stepMax, eased, min, max } = BEAST.learn;
  const step =
    last.left <= 0
      ? (last.closesAt - last.opensAt) / Math.max(1, last.endedAt - last.opensAt)
      : ((last.health - last.left) / last.health) * eased;
  return Math.round(clamp(last.strength * clamp(step, stepMin, stepMax), min, max) * 100) / 100;
}

/** Who comes when to a season that starts now: only to those that go by real days, and only if gone before the end. */
export function planBeasts(startsAt: number, endsAt: number): { opensAt: number; kind: BeastKind }[] {
  const start = toLocal(startsAt, GAME_TIME_ZONE);
  return BEAST.visits
    .map(({ day, kind }) => ({
      opensAt: fromLocal({ ...addLocalDays(start, day - 1), hour: BEAST.opensAt, minute: 0 }, GAME_TIME_ZONE),
      kind,
    }))
    .filter(
      ({ opensAt }) =>
        opensAt - BEAST.omenHours * HOUR > startsAt &&
        opensAt + BEAST.hours * HOUR + BEAST.graceMinutes * 60_000 < endsAt,
    );
}

/** One try when she appears and one more every hour, `stored` at the most. `nextAt`: when another comes; null: full. */
export function beastTries(
  opensAt: number,
  starts: readonly number[],
  now: number,
): { readonly tries: number; readonly nextAt: number | null } {
  const every = BEAST.everyHours * HOUR;
  let tries = 1;
  let from = opensAt;
  const until = (t: number) => {
    const more = Math.min(BEAST.stored - tries, Math.floor((t - from) / every));
    if (more <= 0) return;
    tries += more;
    from += more * every;
  };
  for (const at of [...starts].sort((a, b) => a - b)) {
    until(at);
    if (tries >= BEAST.stored) from = at;
    tries -= 1;
  }
  until(now);
  return { tries: Math.max(0, tries), nextAt: tries >= BEAST.stored ? null : from + every };
}

/**
 * Which coats she wears: the same for everybody and for the whole season, so that friends can tell each other. The rukh
 * never wears what the scorpion did.
 */
export function beastCoats(seasonId: string, kind: BeastKind): Record<Limb, Coat> {
  let n = 0;
  for (const c of seasonId) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return coatsOf(kind === 'rukh' ? n + 2 : n);
}

/** Share of his taken lands a kingdom loses if she stays: the less, the nearer he came to his part of her health. */
export function beastLossShare(damage: number, health: number, players: number): number {
  const { most, least } = BEAST.loss;
  const part = health / Math.max(1, players);
  return most - (most - least) * clamp(damage / part, 0, 1);
}

/** That share of the lands a kingdom took (rounded down), those furthest from its capital by road first. */
export function beastLandsLost(
  capital: string,
  taken: readonly string[],
  roads: readonly (readonly [string, string])[],
  share: number = BEAST.loss.most,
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
    .slice(0, Math.floor(taken.length * share + 1e-9));
}

/** What a fighter gets when she falls; null for whoever never hurt her. */
export function beastReward(
  damage: number,
  total: number,
  fighters: number,
  /** What an average fighter gets. */
  average: Readonly<Record<keyof typeof BEAST.reward, number>> = BEAST.reward,
): StockAmounts | null {
  if (damage <= 0 || total <= 0) return null;
  const { min, max } = BEAST.rewardShare;
  const share = clamp((damage * fighters) / total, min, max);
  const part = (n: number) => Math.round(n * share);
  const { food, wood, stone, iron, gold } = average;
  return { food: part(food), wood: part(wood), stone: part(stone), iron: part(iron), gold: part(gold) };
}

/** What a player may know. During the storm nothing else: neither what comes nor when. */
export type BeastEventView =
  | { readonly stage: 'omen'; readonly id: string }
  | {
      readonly stage: 'here' | 'slain' | 'survived';
      readonly id: string;
      readonly kind: BeastKind;
      readonly closesAt: number;
      /** Players counted when she appeared. */
      readonly players: number;
      readonly health: number;
      readonly left: number;
      /** Kingdoms that fought, most damage first. */
      readonly fighters: readonly { readonly kingdomId: string; readonly damage: number }[];
      /** How often I may attack now, and when one more try comes; null: no more can wait. */
      readonly tries: number;
      readonly nextAt: number | null;
      /** What she wears this season. */
      readonly coats: Readonly<Record<Limb, Coat>>;
      /** After the end: what it brought me. */
      readonly mine?: { readonly reward: StockAmounts | null; readonly lost: readonly string[] };
    };

/** `POST /rooms/:id/beast/start`: the hundred who go. The try is spent here. */
export const BeastStartCommand = z.strictObject({ army: ArmySchema });
export type BeastStartCommand = z.infer<typeof BeastStartCommand>;
/** What the phone needs to play it. */
export interface BeastOpening {
  readonly fightId: string;
  readonly seed: number;
  /** What is left of her now; one fight takes a part of it at the most. */
  readonly health: number;
}

/** `POST /rooms/:id/beast/finish`: the orders alone. The server fights it again and counts the damage itself. */
export const BeastFinishCommand = z.strictObject({ fightId: z.string().uuid(), orders: OrdersSchema });
export type BeastFinishCommand = z.infer<typeof BeastFinishCommand>;
