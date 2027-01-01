/**
 * What the player did in a corridor, turn by turn, as in the den and against the scorpion: with the setup and the seed it
 * is the whole fight. The first four stages are fought by the den's rules and the beast by the scorpion's; between their
 * blows the corridor does what it does. Pure.
 */
import { z } from 'zod';
import { CORRIDOR_RULES, STORM } from '../../config/corridors.ts';
import { DEN_VERSION, type Grade, type Spot } from '../../config/den.ts';
import type { PowerId } from '../../config/powers.ts';
import { DUEL, SCORPION_VERSION, type Coat, type Limb } from '../../config/scorpion.ts';
import * as den from '../den/orders.ts';
import {
  answer,
  burnTick,
  calls,
  endAttack,
  endRound,
  nextAttacks,
  nurse,
  outcome,
  pelt,
  post,
  stands,
  takeBlow,
  tend,
  total,
  troop,
  type End,
  type Raid,
  type Recruit,
} from '../den/rules.ts';
import * as scorpion from '../scorpion/orders.ts';
import * as her from '../scorpion/rules.ts';
import {
  boltOnHer,
  boltOnLine,
  boltOnPost,
  boltOnRow,
  brew,
  calm,
  chargedLoss,
  grounds,
  lit,
  newBeast,
  newStage,
  ownStorm,
  shy,
  stageOf,
  unleash,
  wave,
  type Lit,
  type Tempest,
} from './storm.ts';

/** The stage where the beast stands. */
export const BEAST_STAGE = STORM.stages.length;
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
type Own = z.infer<typeof OwnSchema>;
export type StageOrder = den.Order | Own;
export type BeastOrder = scorpion.Order | Own;
export type Order = StageOrder | BeastOrder;
/** Two lists, never a mixture: which one it has to be is known from the setup. */
export const OrdersSchema = z.union([
  z.array(z.union([den.OrderSchema, OwnSchema])).max(49),
  z.array(z.union([scorpion.OrderSchema, OwnSchema])).max(DUEL.sunset * 2 + 5),
]);

/* ------------------------------------------------------------- the stage */

export interface Walk {
  readonly d: Raid;
  readonly stage: number;
  /** Where the bolts of this round fall, once nothing moves them any more. */
  aimed: readonly Lit[];
  /** His own storm is still to come. */
  own: boolean;
}
export const startStage = (s: Setup, seed: number): Walk => ({
  d: newStage(s.troops, s.stage, seed, s.risk),
  stage: s.stage,
  aimed: [],
  own: !!stageOf(s.stage).power,
});

/** What comes between his blow and theirs: some run from the light, then it falls on the posts. */
export function strikePosts(w: Walk, seen: (at: Spot) => void = () => undefined): void {
  const { d } = w;
  const row = stageOf(w.stage);
  if (row.shy) shy(d);
  w.aimed = lit(d, row.bolts);
  for (const l of w.aimed) {
    if (l === 'row' || outcome(d)) continue;
    boltOnPost(d, l);
    seen(l);
  }
}
/** The bolt on the row, if it has not fallen yet. `held`: the bandits who are stopped there. */
export function strikeRow(w: Walk, held: Spot | null): void {
  if (!w.aimed.includes('row') || outcome(w.d)) return;
  boltOnRow(w.d, held);
  w.aimed = [];
}
/** Both have struck. */
function close(w: Walk): void {
  const { d } = w;
  strikeRow(w, null);
  w.aimed = [];
  if (outcome(d)) return;
  const more = stageOf(w.stage).wave;
  if (more) wave(d, more);
  endRound(d);
}

/** Does it, with all that follows until the next choice; or says no and leaves the fight as it was. */
export function obeyStage(w: Walk, o: StageOrder): boolean {
  const { d } = w;
  if (outcome(d)) return false;
  if (o.do === 'power') return false;
  if (o.do === 'leave') {
    if (d.theirs) return false;
    d.left = true;
    return true;
  }
  if (o.do === 'own') {
    const at = o.at;
    if (!w.own || d.theirs || (at !== 'left' && at !== 'mid' && at !== 'right') || !stands(post(d, at)))
      return false;
    w.own = false;
    ownStorm(d, at, o.grades);
    return true;
  }
  if (o.do === 'guard') {
    if (!d.theirs) return false;
    nextAttacks(d).forEach((a, i) => {
      if (outcome(d)) return;
      const grades = a.blows.map((_, k): Grade => o.grades[i]?.[k] ?? 'miss');
      for (const g of grades) takeBlow(d, a, g);
      // Whoever is stopped on the lit row takes the bolt there.
      if (endAttack(d, a, grades) && a.onset === 'charge') strikeRow(w, a.spot);
    });
    if (!outcome(d)) close(w);
    return true;
  }
  if (!den.may(d, o)) return false;
  const mine = troop(d, o.id);
  if (o.do === 'throw' && mine.squad === 'sakhr') for (let i = 0; i < o.pelts; i++) pelt(d, o.id);
  const hit = den.blow(d, o);
  if (o.do === 'heal') {
    const most = Math.floor(calls(d, mine.men));
    for (const m of o.men.slice(0, most)) if (d.troops[m]) tend(d, m);
  } else {
    nurse(d);
    if (!outcome(d)) answer(d, o.at, hit);
  }
  if (!outcome(d)) burnTick(d);
  if (!outcome(d)) strikePosts(w);
  if (outcome(d)) return true;
  if (!d.stopped && nextAttacks(d).length) d.theirs = true;
  else close(w);
  return true;
}

/* ------------------------------------------------------------- the beast */

export interface Bout extends scorpion.Hunt {
  readonly t: Tempest;
  /** Her next blow is on its way; only the shields can answer. */
  attack: her.Attack | null;
}
export function startBeast(s: Setup, seed: number): Bout {
  const rng = her.seeded(seed);
  const d = newBeast(s.troops, s.coats ?? { tail: 'stone', claws: 'fur', belly: 'thorn' }, rng);
  d.health = Math.min(DUEL.health, s.health ?? DUEL.health);
  const t = calm(true);
  brew(d, t, rng);
  return { d, rng, t, attack: null, left: false };
}
const beastRow = (h: Bout, held: boolean): void => {
  if (!h.t.lit.includes('row') || her.outcome(h.d)) return;
  boltOnLine(h.d, held);
  h.t.lit = [];
};
/** A new round: the sky chooses again. */
const dawn = (h: Bout): void => {
  h.t.charged = false;
  if (!her.outcome(h.d)) brew(h.d, h.t, h.rng);
};
export function obeyBeast(h: Bout, o: BeastOrder): boolean {
  const { d, t, rng } = h;
  if (scorpion.endOf(h)) return false;
  if (o.do === 'own') {
    const limb = o.at;
    if (!t.power || h.attack || limb === 'left' || limb === 'mid' || limb === 'right') return false;
    const at = her.targets(d);
    if (limb === null ? at.length : !at.includes(limb)) return false;
    unleash(d, t, limb, o.grades);
    return true;
  }
  if (!scorpion.may(h, o)) return false;
  if (o.do === 'leave') {
    h.left = true;
    return true;
  }
  if (o.do === 'guard') {
    const attack = h.attack as her.Attack;
    const grades = attack.blows.map((_, i): Grade => o.grades[i] ?? 'miss');
    attack.blows.forEach((b, i) => {
      const lost = her.takeBlow(d, b, grades[i] as Grade);
      chargedLoss(
        d,
        t,
        Object.values(lost).reduce((n, k) => n + k, 0),
      );
    });
    const open = her.endAttack(d, attack, grades, rng);
    beastRow(h, open !== null);
    h.attack = null;
    dawn(h);
    return true;
  }
  const { raised } = d;
  let how: Grade = 'miss';
  if (o.do === 'heal') {
    const most = her.calls(d);
    her.strike(d, 'balsam', null, []);
    for (const s of o.men.slice(0, most)) her.tend(d, s);
  } else {
    how = grounds(o.squad, o.limb, raised, her.strike(d, o.squad, o.limb, o.grades), o.grades);
    if (d.health > 0) her.nurse(d);
  }
  if (d.health > 0 && t.lit.includes('her')) boltOnHer(d, t, how);
  if (d.stopped) beastRow(h, false);
  if (d.health > 0) her.burnTick(d);
  if (her.outcome(d)) return true;
  if (d.stopped) {
    her.lieDown(d, rng);
    dawn(h);
  } else h.attack = her.nextAttack(d, rng);
  return true;
}

/* -------------------------------------------------------------- the two */

export type Fight =
  { readonly walk: Walk; readonly bout: null } | { readonly walk: null; readonly bout: Bout };
export const start = (s: Setup, seed: number): Fight =>
  s.stage < BEAST_STAGE
    ? { walk: startStage(s, seed), bout: null }
    : { walk: null, bout: startBeast(s, seed) };
export const obey = (f: Fight, o: Order): boolean =>
  f.walk ? obeyStage(f.walk, o as StageOrder) : obeyBeast(f.bout as Bout, o as BeastOrder);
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
