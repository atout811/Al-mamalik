/**
 * Players made of numbers for the corridors. They try every move in their head; the blind ones do it without what the
 * corridor does. What they do is written down as orders, like a player's.
 */
import { DUEL } from '../../config/scorpion.ts';
import * as denBots from '../den/bots.ts';
import * as den from '../den/orders.ts';
import { nextAttacks, outcome, post, standing, total, troop, type Muster, type Raid } from '../den/rules.ts';
import * as herBots from '../scorpion/bots.ts';
import * as scorpion from '../scorpion/orders.ts';
import * as her from '../scorpion/rules.ts';
import {
  mayBeast,
  mayStage,
  obeyBeast,
  obeyStage,
  startBeast,
  startStage,
  type Bout,
  type Walk,
} from './engine.ts';
import { BEAST_STAGE, resultOf, VERSION, type Order, type Result, type Setup } from './orders.ts';
import { wayOf } from './ways.ts';
import type { PowerId } from '../../config/powers.ts';

export type Mind = 'watches' | 'blind' | 'random' | 'middle' | 'misreads';
/** `misreads` watches too, and takes the signs for something else this often, where there are any. */
const WRONG = 0.3;
type Rng = her.Rng;

/** Tries each move a few times with other dice, and takes the best. */
function choose<A>(all: readonly A[], mind: Mind, look: (a: A, seed: number) => number, rng: Rng): A {
  if (mind === 'random') return all[Math.floor(rng() * all.length)] as A;
  const seeds = [0, 1, 2, 3, 4].map(() => Math.floor(rng() * 1e9));
  return all
    .map((a) => [seeds.reduce((n, seed) => n + look(a, seed), 0), a] as const)
    .sort((a, b) => b[0] - a[0])[0]?.[1] as A;
}

/* ------------------------------------------------------------- the stage */

const orderOf = (d: Raid, act: denBots.Act, hand: denBots.Hand, rng: Rng): den.Order => {
  const [id, at] = act;
  const s = troop(d, id).squad;
  return s === 'balsam'
    ? denBots.heals(d, id, hand, rng)
    : s === 'sakhr' || s === 'shoela'
      ? denBots.throws(d, act, hand, rng)
      : { do: 'hit', id, at, grades: Array.from({ length: den.beatsOf(s) }, () => hand.hit(rng)) };
};
const shields = (d: Raid, hand: denBots.Hand, rng: Rng): den.Order => ({
  do: 'guard',
  grades: nextAttacks(d).map((a) => denBots.guarded(d, a, hand, rng)),
});
/** How things stand, in the eyes of the player: how long it still takes, and who is left to do it. */
const stand = (d: Raid): number => {
  const end = outcome(d);
  const mid = post(d, 'mid');
  const others = standing(d).reduce((n, p) => n + (p === mid ? 0 : p.men), 0);
  const turns = mid.life / (55 * Math.max(0.3, 1.3 - (0.05 * mid.men) / d.crew));
  const own = 60 / d.army;
  const men = own * (2 * total(d) + 0.8 * d.wounded);
  if (d.cull !== undefined)
    return (end === 'won' ? 400 : end ? -300 : 0) + 4 * (d.felled - (d.cull * d.turn) / d.sunset) + 1.5 * men;
  const ride = d.flee === null ? 0 : -14 * Math.max(0, turns + 1 - d.flee) - 6;
  return (end === 'won' ? 400 : end ? -300 : 0) - 40 * turns + ride - (1.5 * others) / d.crew + men;
};

export function leadStage(setup: Setup, seed: number, hand: denBots.Hand, mind: Mind, rng: Rng) {
  const way = wayOf(setup.power);
  const { habits } = way;
  const w = startStage(way, setup, seed);
  const { d } = w;
  const orders: Order[] = [];
  const give = (o: Order) => {
    if (!obeyStage(way, w, o as den.Order)) throw new Error(`refused: ${JSON.stringify(o)}`);
    orders.push(o);
  };
  while (!outcome(d)) {
    if (d.theirs) {
      give(shields(d, hand, rng));
      continue;
    }
    const at = w.own && d.turn > 0 && mind !== 'random' ? habits.calls(w) : null;
    if (at) {
      give({ do: 'own', at, grades: [hand.hit(rng), hand.hit(rng), hand.hit(rng)] });
      continue;
    }
    // With dice of its own: only whether it may be done is asked.
    const every = denBots
      .acts(d)
      .filter((a) => !way.stage.may || mayStage(way, w, orderOf(d, a, hand, her.seeded(1)) as never));
    if (!every.length) {
      give({ do: 'leave' });
      continue;
    }
    const mid = every.filter((a) => a[1] === 'mid');
    const sees = mind === 'watches' || mind === 'misreads';
    const wrong = mind === 'misreads' && !!habits.misread && rng() < WRONG;
    const seen: Walk = wrong ? { ...w, x: habits.misread?.(w, rng) ?? w.x } : w;
    const act = choose(
      mind === 'middle' && mid.length ? mid : every,
      mind,
      (a, s) => {
        const copy: Walk = structuredClone(seen);
        // The raid carries its own dice: another roll for a look ahead.
        (copy.d as { seed: number }).seed = s;
        const r = her.seeded(s);
        const does = (o: den.Order) => void (sees ? obeyStage(way, copy, o) : den.obey(copy.d, o));
        does(orderOf(copy.d, a, hand, r));
        if (copy.d.theirs && !outcome(copy.d)) does(shields(copy.d, hand, r));
        return stand(copy.d) + (sees ? (habits.eye?.(copy) ?? 0) : 0);
      },
      rng,
    );
    give(orderOf(d, act, hand, rng));
  }
  return { orders, result: resultOf({ power: setup.power, walk: w, bout: null }) };
}

/* ------------------------------------------------------------- the beast */

const facing = (d: her.Duel): number => {
  const end = her.outcome(d);
  const own = 1 / (d.free?.scale ?? 1);
  return (
    (end === 'won' ? 500 : end === 'lost' ? -400 : 0) -
    d.health -
    25 * her.LIMBS.reduce((n, l) => n + d.parts[l].layers, 0) +
    own * (9 * her.total(d) + 3 * d.wounded) +
    (d.open ? 35 : 0)
  );
};
/** Her dice cannot be copied: a look ahead throws its own. */
const copyOf = (h: Bout, seed: number): Bout => ({
  d: structuredClone(h.d),
  x: structuredClone(h.x),
  own: h.own,
  rng: her.seeded(seed),
  attack: null,
  left: false,
});
export function leadBeast(setup: Setup, seed: number, hand: herBots.Hand, mind: Mind, rng: Rng) {
  const way = wayOf(setup.power);
  const h = startBeast(way, setup, seed);
  const { d } = h;
  const orders: Order[] = [];
  const give = (o: Order) => {
    if (!obeyBeast(way, h, o as scorpion.Order)) throw new Error(`refused: ${JSON.stringify(o)}`);
    orders.push(o);
  };
  while (!scorpion.endOf(h)) {
    if (h.attack) {
      give(herBots.shields(d, h.attack, hand, rng));
      continue;
    }
    // Kept for the moment she rages, or for the last turns.
    if (h.own && (her.raging(d) || d.turn > DUEL.sunset / 2)) {
      const at = her.targets(d);
      const limb = d.raised && at.includes(d.raised) ? d.raised : (at[0] ?? null);
      give({ do: 'own', at: limb, grades: [hand.hit(rng), hand.hit(rng), hand.hit(rng)] });
      continue;
    }
    const every = herBots
      .acts(d)
      .filter((a) => !way.beast.may || mayBeast(way, h, herBots.blow(d, hand, a, her.seeded(1))));
    if (!every.length) {
      give({ do: 'leave' });
      continue;
    }
    const sees = mind === 'watches' || mind === 'misreads';
    const act = choose(
      every,
      mind,
      (a, s) => {
        const copy = copyOf(h, s);
        const r = her.seeded(s + 1);
        const does = (o: scorpion.Order) => void (sees ? obeyBeast(way, copy, o) : scorpion.obey(copy, o));
        does(herBots.blow(copy.d, hand, a, r));
        if (copy.attack) does(herBots.shields(copy.d, copy.attack, hand, r));
        return facing(copy.d) + (sees ? (way.habits.eyeHer?.(copy) ?? 0) : 0);
      },
      rng,
    );
    give(herBots.blow(d, hand, act, rng));
  }
  return { orders, result: resultOf({ power: setup.power, walk: null, bout: h }) };
}

/* -------------------------------------------------------------- the two */

export interface Player {
  readonly den: denBots.Hand;
  readonly her: herBots.Hand;
}
export const PLAYERS = {
  good: { den: denBots.HANDS.good, her: herBots.HANDS.good },
  average: { den: denBots.HANDS.average, her: herBots.HANDS.average },
  weak: { den: denBots.HANDS.weak, her: herBots.HANDS.weak },
  sleeper: { den: denBots.HANDS.sleeper, her: herBots.HANDS.sleeper },
} satisfies Record<string, Player>;

export const lead = (
  setup: Setup,
  seed: number,
  player: Player,
  mind: Mind,
  rng: Rng,
): { orders: Order[]; result: Result } =>
  setup.stage < BEAST_STAGE
    ? leadStage(setup, seed, player.den, mind, rng)
    : leadBeast(setup, seed, player.her, mind, rng);

/** A fight of a stage by itself. */
export const fight = (
  troops: Muster,
  stage: number,
  player: Player,
  mind: Mind,
  seed: number,
  more: Partial<Setup> = {},
): Result =>
  lead(
    { version: VERSION, power: 'storm', stage, troops, ...more },
    seed,
    player,
    mind,
    her.seeded(seed + 7919),
  ).result;
/** As many tries at the beast as it takes: what she lost stays lost. */
export function triesFor(
  troops: Muster,
  season: number,
  player: Player,
  mind: Mind,
  seed: number,
  power: PowerId = 'storm',
): number {
  let health: number = DUEL.health;
  for (let n = 1; n <= 8; n++) {
    const r = fight(troops, BEAST_STAGE, player, mind, seed * 31 + n, {
      power,
      coats: her.coatsOf(season),
      health,
    });
    if (r.won) return n;
    health = r.beastLeft ?? health;
  }
  return 9;
}
