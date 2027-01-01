/** The camps as a season's rule (ECO-03): what stands on the map, what a fight pays, and how tries come back. Pure. */
import { z } from 'zod';
import { CAMP_GOALS, CAMPS, type CampGoal, type CampKind } from '../config/camps.ts';
import { DEN, DEN_UNIT, type Squad } from '../config/den.ts';
import { STOCK_RESOURCES, type StockCost, type StockResource } from '../config/economy.ts';
import { OrdersSchema, replay, type Order, type Setup } from '../battle/den/orders.ts';
import { crew, newStage, outcome, type Muster, type Raid, type Stage } from '../battle/den/rules.ts';
import type { Skills } from '../config/skills.ts';
import type { UnitLevels } from '../training/unitLevels.ts';

/** One pool of tries for every side quest: what was there at `at`, and the rest comes back with time. */
export interface Tries {
  readonly amount: number;
  readonly at: number;
}
/** `everyMs`: two hours of the season's own clock. */
export function triesNow(t: Tries, now: number, everyMs: number): Tries {
  const { most } = CAMPS.tries;
  if (t.amount >= most) return { amount: t.amount, at: now };
  const back = Math.max(0, Math.floor((now - t.at) / everyMs));
  const amount = Math.min(most, t.amount + back);
  return { amount, at: amount >= most ? now : t.at + back * everyMs };
}
export interface TriesView {
  readonly amount: number;
  readonly most: number;
  /** When one more is there; null: full. */
  readonly nextAt: number | null;
}
export function triesView(t: Tries, now: number, everyMs: number): TriesView {
  const { amount, at } = triesNow(t, now, everyMs);
  const { most } = CAMPS.tries;
  return { amount, most, nextAt: amount >= most ? null : at + everyMs };
}

/** One prize, for every kingdom the same: it grows by the hour. */
export function prizeAt(startsAt: number, endsAt: number, now: number): number {
  const { from, to } = CAMPS.prize;
  const hour = 3_600_000;
  const all = Math.max(1, Math.floor((endsAt - startsAt) / hour) - 1);
  const k = Math.max(0, Math.min(1, Math.floor((now - startsAt) / hour) / all));
  return Math.round((from + (to - from) * k) / 10) * 10;
}

const number = (text: string): number => {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  return Math.imul(h, 2246822519) >>> 0;
};

/** A camp on the map of one kingdom. */
export interface CampOffer {
  readonly slot: number;
  readonly kind: CampKind;
  readonly goal: CampGoal;
  /** Null: every resource. */
  readonly resource: StockResource | null;
  readonly tries: number;
  readonly pays: StockCost;
  /** The strong one was won today: it is back then. */
  readonly backAt: number | null;
}
/** So much in all, in equal parts. */
export const inAll = (total: number): Record<StockResource, number> =>
  Object.fromEntries(STOCK_RESOURCES.map((r) => [r, Math.round(total / STOCK_RESOURCES.length)])) as Record<
    StockResource,
    number
  >;
/** What the beast pays an average fighter, in the same coin as the camps. */
export const beastPrizeAt = (startsAt: number, endsAt: number, now: number): Record<StockResource, number> =>
  inAll(CAMPS.prize.beast * prizeAt(startsAt, endsAt, now));

/**
 * What stands there now. `won`: how many camps this kingdom has won at each slot, which moves the slot to its next camp,
 * so a camp that was lost waits as it was. `scarcest`: what the first slot pays.
 */
export function campsFor(k: {
  readonly kingdomId: string;
  readonly won: readonly number[];
  readonly scarcest: StockResource;
  readonly prize: number;
  /** When the strong camp is there again; null: it stands. */
  readonly strongBackAt: number | null;
}): CampOffer[] {
  const taken: StockResource[] = [k.scarcest];
  return CAMPS.slots.map((kind, slot) => {
    const { tries, pays } = CAMPS.kinds[kind];
    const round = k.won[slot] ?? 0;
    // Four goals in a row are never the same twice, and two slots begin with different ones.
    const goal = CAMP_GOALS[(number(k.kingdomId) + round + slot) % CAMP_GOALS.length] as CampGoal;
    let resource: StockResource | null = null;
    if (kind !== 'strong') {
      const free = STOCK_RESOURCES.filter((r) => !taken.includes(r));
      resource =
        slot === 0
          ? k.scarcest
          : (free[number(`${k.kingdomId}:${slot}:${round}`) % free.length] as StockResource);
      taken.push(resource);
    }
    const total = k.prize * pays;
    return {
      slot,
      kind,
      goal,
      resource,
      tries,
      pays: resource ? { [resource]: Math.round(total) } : inAll(total),
      backAt: kind === 'strong' ? k.strongBackAt : null,
    };
  });
}

/** What is emptiest against what the storehouse takes. */
export const scarcestOf = (
  stock: Readonly<Record<StockResource, { readonly amount: number; readonly cap: number }>>,
): StockResource =>
  [...STOCK_RESOURCES].sort(
    (a, b) => stock[a].amount / Math.max(1, stock[a].cap) - stock[b].amount / Math.max(1, stock[b].cap),
  )[0] as StockResource;

export function stageOfCamp(goal: CampGoal, kind: CampKind): Stage {
  const row: Partial<Stage> & Pick<Stage, 'harm' | 'posts'> = CAMPS.stages[goal][kind];
  return {
    ...row,
    sunset: row.sunset ?? row.flee ?? 1,
    crew: row.posts.reduce((n, [, , men]) => n + men, 0) / 35,
    ...(goal === 'shields' ? { shielded: CAMPS.shielded } : {}),
    ...(goal === 'carts' ? { both: true as const } : {}),
  };
}

const SquadSchema = z.enum(['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar']);
/** Any kinds in any numbers, one squad of each, a hundred together. */
export const CampArmySchema = z
  .array(z.strictObject({ squad: SquadSchema, men: z.number().int().min(DEN.squads.least).max(CAMPS.army) }))
  .min(1)
  .max(SquadSchema.options.length)
  .refine((a) => new Set(a.map((t) => t.squad)).size === a.length)
  .refine((a) => a.reduce((n, t) => n + t.men, 0) === CAMPS.army);
export const OpenCampCommand = z.strictObject({
  slot: z
    .number()
    .int()
    .min(0)
    .max(CAMPS.slots.length - 1),
  /** What he saw: a camp that has changed since is not opened in its place. */
  goal: z.enum(CAMP_GOALS),
  army: CampArmySchema,
});
export const CampOrdersCommand = z.strictObject({ fightId: z.string().uuid(), orders: OrdersSchema });

export type OpenCampCommand = z.infer<typeof OpenCampCommand>;
export type CampOrdersCommand = z.infer<typeof CampOrdersCommand>;

export const campSetup = (
  goal: CampGoal,
  kind: CampKind,
  army: readonly { readonly squad: Squad; readonly men: number }[],
  levels: UnitLevels,
  skills: Skills = {},
): Setup => ({
  shape: { road: 'towers', entry: 'gate', yard: 'ring' },
  size: 0,
  troops: army.map((t) => ({
    ...t,
    level: levels[DEN_UNIT[t.squad]] ?? 1,
    ...(skills[DEN_UNIT[t.squad]] ? { skills: skills[DEN_UNIT[t.squad]] } : {}),
  })),
  stage: stageOfCamp(goal, kind),
});

/** How many of them there were to fell: all who stood there, or as many as the camp asked for. */
const foes = (setup: Setup, seed: number): number =>
  setup.stage?.cull ??
  newStage(setup.troops as Muster, setup.stage as Stage, seed).posts.reduce((n, p) => n + crew(p), 0);

export interface CampResult {
  readonly won: boolean;
  /** Share of them who fell. */
  readonly felled: number;
  /** What the camp pays of its prize. */
  readonly share: number;
}
export function campResult(
  setup: Setup,
  seed: number,
  orders: readonly Order[],
): CampResult & { raid: Raid } {
  const raid = replay(setup, seed, orders);
  // Carts that got away are lost: only a den is his when its chief has fled.
  const won = outcome(raid) === 'won';
  const felled = Math.min(1, raid.felled / Math.max(1, foes(setup, seed)));
  const { pays, from } = CAMPS.lost;
  return { raid, won, felled, share: won ? 1 : felled >= from ? pays : 0 };
}
/** A share of a prize, in whole units. */
export const shareOf = (prize: StockCost, share: number): StockCost =>
  Object.fromEntries(
    STOCK_RESOURCES.map((r) => [r, Math.floor((prize[r] ?? 0) * share)] as const).filter(([, n]) => n > 0),
  );

/** What a kingdom sees of its camps on the map. */
export interface CampsView {
  readonly tries: TriesView & {
    /** Tries still to win before the next chest. */
    readonly untilChest: number;
  };
  readonly camps: readonly CampOffer[];
  /** He went in and has not come out: the way back to that fight. */
  readonly open: { readonly fightId: string; readonly slot: number; readonly closesAt: number } | null;
}
/** What the phone needs to play a camp, and to go on with one. */
export interface CampOpening {
  readonly fightId: string;
  readonly slot: number;
  readonly kind: CampKind;
  readonly goal: CampGoal;
  readonly pays: StockCost;
  readonly setup: Setup;
  readonly seed: number;
  readonly orders: readonly Order[];
  readonly closesAt: number;
}
export interface CampEnd {
  readonly won: boolean;
  /** What went to the storehouse, or to a chest when there was no room. */
  readonly paid: StockCost;
  /** Chests that the tries won so far have filled just now. */
  readonly chests: number;
}
