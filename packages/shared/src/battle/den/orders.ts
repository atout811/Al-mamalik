/**
 * What the player did in a den, turn by turn: with the setup and the seed it is the whole raid. His hand is told by the
 * phone (how sure each blow was, how long he held a throw); everything that follows from it is worked out here. Pure.
 */
import { z } from 'zod';
import { ASSAULT_RETREAT } from '../../config/assault.ts';
import type { V6Unit } from '../../config/v6Units.ts';
import type { PowerId } from '../../config/powers.ts';
import { DEN_UNIT, DEN_VERSION, type Grade, type Shape, type Squad } from '../../config/den.ts';
import {
  advance,
  AFAR,
  answer,
  burnTick,
  callPower,
  calls,
  canAct,
  endAttack,
  endRound,
  loaded,
  mayCall,
  newRaid,
  newStage,
  nextAttacks,
  nurse,
  outcome,
  pelt,
  post,
  reap,
  stands,
  strike,
  takeBlow,
  tend,
  through,
  thrown,
  total,
  troop,
  type End,
  type Raid,
  type Recruit,
  type Stage,
  type Struck,
  type Troop,
} from './rules.ts';

/** Both sides as they stood when the den was opened. */
export interface Setup {
  readonly shape: Shape;
  readonly size: number;
  readonly troops: readonly Recruit[];
  /** The kingdom's power he took along. */
  readonly power?: PowerId | null | undefined;
  /** Instead of the den: `shape` and `size` say nothing then. */
  readonly stage?: Stage;
}

const id = z.number().int().min(0).max(15);
const at = z.enum(['left', 'mid', 'right']);
const grade = z.enum(['perfect', 'ok', 'miss']);
export const OrderSchema = z.discriminatedUnion('do', [
  /** A blow timed by hand: three beats, or one. */
  z.strictObject({ do: z.literal('hit'), id, at, grades: z.array(grade).min(1).max(3) }),
  /** Held for so many ms, shot at so many times meanwhile, and let go; `part` null: into the sand. */
  z.strictObject({
    do: z.literal('throw'),
    id,
    at,
    part: z.enum(['men', 'base', 'load']).nullable(),
    ms: z.number().int().min(0).max(60_000),
    pelts: z.number().int().min(0).max(40),
  }),
  /** The squads of the fallen his finger reached, one by one. */
  z.strictObject({ do: z.literal('heal'), id, men: z.array(id).max(60) }),
  /** The shields, for every blow of every post that struck. */
  z.strictObject({ do: z.literal('guard'), grades: z.array(z.array(grade).max(3)).max(3) }),
  /** His power, on a post or over his own men. */
  z.strictObject({ do: z.literal('power'), at: at.nullable() }),
  z.strictObject({ do: z.literal('leave') }),
]);
export type Order = z.infer<typeof OrderSchema>;
/** Eighteen turns and as many of theirs, and going home; a little more for nothing lost. */
export const OrdersSchema = z.array(OrderSchema).max(49);

/** Three blows of the ones who hammer at it, one of the others. */
export const beatsOf = (s: Squad): number => (s === 'haddam' || s === 'sanad' ? 3 : 1);
/** Balsam goes only when somebody can be helped, unless nobody else is left. */
export const mayAct = (d: Raid, t: Troop | undefined): t is Troop =>
  !!t && t.men > 0 && (canAct(d, t) || !d.troops.some((o) => canAct(d, o)));

const kindOf = (s: Squad): 'hit' | 'throw' | 'heal' =>
  s === 'balsam' ? 'heal' : AFAR.has(s) && s !== 'watar' ? 'throw' : 'hit';

type Blow = Extract<Order, { id: number }>;
/** Whether this squad can do that now. */
export function may(d: Raid, o: Blow): boolean {
  const t = d.troops[o.id];
  if (outcome(d) || d.theirs || !mayAct(d, t) || kindOf(t.squad) !== o.do) return false;
  if (o.do === 'heal') return true;
  const p = post(d, o.at);
  if (!stands(p)) return false;
  return o.do === 'hit' ? o.grades.length === beatsOf(t.squad) : o.part !== 'load' || loaded(p);
}
/** The blow alone, as the scene shows it before anybody answers. */
export function blow(d: Raid, o: Blow): Struck {
  if (o.do === 'heal') return strike(d, o.id, 'mid', []);
  if (o.do === 'hit') return strike(d, o.id, o.at, o.grades);
  const { aim, grade } = thrown(d, troop(d, o.id).squad, o.part, o.ms);
  return strike(d, o.id, o.at, [grade], aim);
}

/** After his turn: on through the way that is open, or theirs, if anybody still has his hands free. */
function pass(d: Raid): void {
  if (outcome(d)) return;
  if (through(d)) advance(d);
  else if (d.stopped || !nextAttacks(d).length) endRound(d);
  else d.theirs = true;
}

/** Does it, with all that follows until the next choice; or says no and leaves the raid as it was. */
export function obey(d: Raid, o: Order): boolean {
  if (outcome(d)) return false;
  if (o.do === 'leave') {
    if (d.theirs) return false;
    d.left = true;
    return true;
  }
  if (o.do === 'power') {
    if (!mayCall(d, o.at)) return false;
    callPower(d, o.at);
    if (!outcome(d) && through(d)) advance(d);
    return true;
  }
  if (o.do === 'guard') {
    if (!d.theirs) return false;
    nextAttacks(d).forEach((a, i) => {
      if (outcome(d)) return;
      const grades = a.blows.map((_, k): Grade => o.grades[i]?.[k] ?? 'miss');
      for (const g of grades) takeBlow(d, a, g);
      endAttack(d, a, grades);
    });
    endRound(d);
    return true;
  }
  if (!may(d, o)) return false;
  const mine = troop(d, o.id);
  if (o.do === 'throw' && mine.squad === 'sakhr') for (let i = 0; i < o.pelts; i++) pelt(d, o.id);
  const hit = blow(d, o);
  if (o.do === 'heal') {
    const most = Math.floor(calls(d, mine.men));
    for (const m of o.men.slice(0, most)) if (d.troops[m]) tend(d, m);
  } else {
    nurse(d);
    if (!outcome(d) && !through(d)) answer(d, o.at, hit);
  }
  if (!outcome(d) && !through(d)) burnTick(d);
  if (!outcome(d)) reap(d);
  pass(d);
  return true;
}

export const start = (setup: Setup, seed: number): Raid =>
  setup.stage
    ? newStage(setup.troops, setup.stage, seed)
    : newRaid(setup.troops, setup.shape, seed, setup.size, setup.power ?? null);
export function replay(setup: Setup, seed: number, orders: readonly Order[]): Raid {
  const d = start(setup, seed);
  for (const o of orders) obey(d, o);
  return d;
}

/** By what they say: the database gives the same order back with its words in another order. */
const told = (o: Order): string =>
  o.do === 'hit'
    ? JSON.stringify([o.do, o.id, o.at, o.grades])
    : o.do === 'throw'
      ? JSON.stringify([o.do, o.id, o.at, o.part, o.ms, o.pelts])
      : o.do === 'heal'
        ? JSON.stringify([o.do, o.id, o.men])
        : o.do === 'guard'
          ? JSON.stringify([o.do, o.grades])
          : o.do === 'power'
            ? JSON.stringify([o.do, o.at])
            : o.do;
/** `now` goes on from `before`: nobody takes back what he already did. */
export const goesOn = (before: readonly Order[], now: readonly Order[]): boolean =>
  before.length <= now.length && before.every((o, i) => told(o) === told(now[i] as Order));

/** What it came to. Whoever stopped half way went home. */
export interface Outcome {
  readonly end: End;
  /** The land is his: the den fell, or its chief rode away from it. */
  readonly won: boolean;
  /** His own who did not come back, by soldier, with those who fell on the way home. */
  readonly lost: Readonly<Partial<Record<V6Unit, number>>>;
  /** How many of the allied squad are left; null: there was none. */
  readonly ally: number | null;
  readonly left: number;
  readonly felled: number;
  readonly turns: number;
}
/**
 * Who falls on the way home from a den that was not taken, by troop: a share of all who still stand, however it ended. The
 * same price as in the other battles over land. An ally's men are spared: the choice was not his.
 */
export function strays(d: Raid): ReadonlyMap<number, number> {
  const end = outcome(d);
  const mine = d.troops.filter((t) => !t.ally && t.men > 0);
  if (end === 'won' || end === 'fled' || !mine.length) return new Map();
  const all = mine.reduce((n, t) => n + t.men, 0);
  const price = Math.ceil(all * ASSAULT_RETREAT);
  const shares = mine.map((t) => ({ id: t.id, exact: (t.men * price) / all }));
  let rest = price - shares.reduce((n, s) => n + Math.floor(s.exact), 0);
  return new Map(
    shares
      .sort((a, b) => (b.exact % 1) - (a.exact % 1) || a.id - b.id)
      .map((s) => [s.id, Math.floor(s.exact) + (rest-- > 0 ? 1 : 0)]),
  );
}
/** How many men the raid costs on the way home. */
export const price = (d: Raid): number => [...strays(d).values()].reduce((n, m) => n + m, 0);

export function outcomeOf(d: Raid): Outcome {
  const end = outcome(d) ?? 'left';
  const fell = strays(d);
  const lost: Partial<Record<V6Unit, number>> = {};
  for (const t of d.troops) {
    const unit = DEN_UNIT[t.squad];
    const gone = t.full - t.men + (fell.get(t.id) ?? 0);
    if (!t.ally && gone > 0) lost[unit] = (lost[unit] ?? 0) + gone;
  }
  return {
    end,
    won: end === 'won' || end === 'fled',
    lost,
    ally: d.troops.find((t) => t.ally)?.men ?? null,
    left: total(d) - price(d),
    felled: d.felled,
    turns: d.turn,
  };
}

/** A raid as it is kept. */
export interface DenLog {
  readonly sim_version: number;
  readonly den: true;
  readonly setup: Setup;
  readonly seed: number;
  readonly orders: readonly Order[];
  /** In the words of the other battles first: the news and the season's story read those. */
  readonly summary: Omit<Outcome, 'lost'> & {
    readonly winner: 'attacker' | 'defender';
    readonly attacker: { readonly lost: Readonly<Record<string, number>> };
    readonly defender: { readonly lost: Readonly<Record<string, number>> };
  };
}
export const isDenLog = (l: unknown): l is DenLog =>
  !!l && typeof l === 'object' && (l as { den?: unknown }).den === true;
export function logOf(setup: Setup, seed: number, orders: readonly Order[], d: Raid): DenLog {
  const { lost, ...summary } = outcomeOf(d);
  return {
    sim_version: DEN_VERSION,
    den: true,
    setup,
    seed,
    orders,
    summary: {
      ...summary,
      winner: summary.won ? 'attacker' : 'defender',
      attacker: { lost },
      defender: { lost: { bandit: d.felled } },
    },
  };
}
