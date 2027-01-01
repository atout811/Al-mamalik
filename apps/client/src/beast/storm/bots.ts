/** Players made of numbers for the storm's path. They try every move in their head; the blind ones do it without the sky. */
import { den } from '@mamalik/shared';
import {
  answer,
  burnTick,
  endAttack,
  endRound,
  nextAttacks,
  nurse,
  outcome,
  post,
  standing,
  takeBlow,
  tend,
  total,
  troop,
  type Muster,
  type Raid,
  type Spot,
} from '../den/den.ts';
import { acts as limbs, type Act as Blow, type Hand } from '../turns/bots.ts';
import * as duel from '../turns/duel.ts';
import type { Duel, Grade, Rng, Squad } from '../turns/duel.ts';
import {
  boltOnHer,
  boltOnLine,
  boltOnPost,
  boltOnRow,
  brew,
  calm,
  chargedLoss,
  grounds,
  heldAt,
  lit,
  newBeast,
  newStage,
  ownStorm,
  shy,
  stageOf,
  STORM,
  unleash,
  wave,
  type Tempest,
} from './storm.ts';

const three = (s: Squad) => s === 'haddam' || s === 'sanad';
const reach = { perfect: 1, ok: 0.72, miss: 0.45 } as const;

/** One round of the stage, from the player's blow to the end of theirs. `sky`: with what the light does. */
function round(d: Raid, n: number, sky: boolean, act: den.Act, hand: den.Hand, rng: Rng): void {
  const row = stageOf(n);
  const [id, spot] = act;
  const s = troop(d, id).squad;
  const o =
    s === 'balsam'
      ? den.heals(d, id, hand, rng)
      : s === 'sakhr' || s === 'shoela'
        ? den.throws(d, act, hand, rng)
        : ({
            do: 'hit',
            id,
            at: spot,
            grades: Array.from({ length: den.beatsOf(s) }, () => hand.hit(rng)),
          } as const);
  if (o.do === 'throw' && s === 'sakhr') for (let i = 0; i < o.pelts; i++) den.pelt(d, id);
  const hit = den.blow(d, o as Exclude<den.Order, { do: 'guard' | 'power' | 'leave' }>);
  if (o.do === 'heal') for (const m of o.men) tend(d, m);
  else {
    nurse(d);
    if (!outcome(d)) answer(d, spot, hit);
  }
  if (!outcome(d)) burnTick(d);
  if (outcome(d)) return;
  if (row.shy && sky) shy(d);
  const at = sky ? lit(d, row.bolts) : [];
  for (const l of at) if (l !== 'row' && !outcome(d)) boltOnPost(d, l);
  if (outcome(d)) return;
  d.open = null;
  if (!d.stopped)
    for (const a of nextAttacks(d)) {
      if (outcome(d)) break;
      const grades = den.guarded(d, a, hand, rng);
      for (const g of grades) takeBlow(d, a, g);
      endAttack(d, a, grades);
    }
  if (at.includes('row') && !outcome(d)) boltOnRow(d, heldAt(d));
  if (outcome(d)) return;
  if (row.wave) wave(d, row.wave);
  endRound(d);
}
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

export type Mind = 'watches' | 'blind' | 'random' | 'middle';
function choose<T, A>(
  all: readonly A[],
  now: T,
  mind: Mind,
  play: (copy: T, a: A, rng: Rng) => void,
  value: (t: T) => number,
  rng: Rng,
): A {
  if (mind === 'random') return all[Math.floor(rng() * all.length)] as A;
  const seeds = [0, 1, 2, 3, 4].map(() => Math.floor(rng() * 1e9));
  return all
    .map((a) => {
      const v = seeds.reduce((n, seed) => {
        const copy = structuredClone(now);
        play(copy, a, duel.seeded(seed));
        return n + value(copy);
      }, 0);
      return [v, a] as const;
    })
    .sort((a, b) => b[0] - a[0])[0]?.[1] as A;
}

/** Another roll of the dice for a look ahead: the raid carries its own. */
const guess = (d: Raid, rng: Rng): void => {
  (d as { seed: number }).seed = Math.floor(rng() * 1e9);
};
export function stageFight(muster: Muster, n: number, hand: den.Hand, mind: Mind, seed: number) {
  const rng = duel.seeded(seed);
  const d = newStage(muster, n, seed);
  let own = !!stageOf(n).power;
  while (!outcome(d)) {
    // His own storm, on the thickest post when it is about to strike.
    const worst = standing(d)
      .filter((p) => d.raised.includes(p.spot))
      .sort((a, b) => b.men - a.men)[0];
    if (own && worst && d.turn > 0 && mind !== 'random') {
      own = false;
      ownStorm(d, worst.spot as Spot, [hand.hit(rng), hand.hit(rng), hand.hit(rng)]);
      if (outcome(d)) break;
    }
    const all = mind === 'middle' ? den.acts(d).filter((a) => a[1] === 'mid') : den.acts(d);
    const act = choose(
      all.length ? all : den.acts(d),
      d,
      mind,
      (c, a, r) => {
        guess(c, r);
        round(c, n, mind === 'watches', a, hand, r);
      },
      stand,
      rng,
    );
    round(d, n, true, act, hand, rng);
  }
  return { won: outcome(d) === 'won', end: outcome(d), turns: d.turn, men: total(d), health: 0 };
}

/** One round with the beast. */
function bout(d: Duel, t: Tempest, sees: boolean, [squad, limb]: Blow, hand: Hand, rng: Rng): void {
  const { raised } = d;
  const grades = Array.from({ length: three(squad) ? 3 : 1 }, () => hand.hit(rng));
  const hit = duel.strike(d, squad, limb, grades);
  if (squad === 'balsam') {
    for (let i = Math.floor(duel.calls(d) * reach[hand.hit(rng)]); i > 0; i--)
      duel.tend(d, [...d.picked].sort((a, b) => d.full[b] - d.men[b] - (d.full[a] - d.men[a]))[0] as Squad);
  } else duel.nurse(d);
  const marks = sees ? t.lit : [];
  if (d.health > 0 && marks.includes('her')) boltOnHer(d, t, grounds(squad, limb, raised, hit, grades));
  if (d.health > 0) duel.burnTick(d);
  if (duel.outcome(d)) return;
  let held = false;
  if (d.stopped) duel.lieDown(d, rng);
  else {
    const a = duel.nextAttack(d, rng);
    let free = 0;
    let wasted = 0;
    const real: number[] = [];
    for (const tap of hand.taps(a, rng).sort((x, y) => x - y)) {
      if (tap < free) continue;
      real.push(tap);
      const met = a.blows.some((b) => duel.judge(tap - b.at, d.braced) !== 'miss');
      wasted = met ? 0 : wasted + 1;
      free = tap + (met ? duel.DUEL.guard.lockGood : duel.lockAfter(wasted));
    }
    const got = a.blows.map((b): Grade => {
      const all = real.map((x) => duel.judge(x - b.at, d.braced));
      return all.includes('perfect') ? 'perfect' : all.includes('ok') ? 'ok' : 'miss';
    });
    a.blows.forEach((b, i) => {
      const lost = duel.takeBlow(d, b, got[i] as Grade);
      chargedLoss(
        d,
        t,
        Object.values(lost).reduce((n, k) => n + k, 0),
      );
    });
    held = duel.endAttack(d, a, got, rng) !== null;
  }
  if (marks.includes('row') && !duel.outcome(d)) boltOnLine(d, held);
}
const facing = (d: Duel): number => {
  const end = duel.outcome(d);
  const own = 1 / (d.free?.scale ?? 1);
  return (
    (end === 'won' ? 500 : end === 'lost' ? -400 : 0) -
    d.health -
    25 * duel.LIMBS.reduce((n, l) => n + d.parts[l].layers, 0) +
    own * (9 * duel.total(d) + 3 * d.wounded) +
    (d.open ? 35 : 0)
  );
};

export function beastFight(
  muster: Muster,
  season: number,
  hand: Hand,
  mind: Mind,
  seed: number,
  health: number = duel.DUEL.health,
  power = true,
) {
  const rng = duel.seeded(seed);
  const d = newBeast(muster, duel.coatsOf(season), rng);
  d.health = health;
  const t = calm(power);
  while (!duel.outcome(d)) {
    brew(d, t, rng);
    // Kept for the moment she rages, or for the last turns.
    if (t.power && (duel.raging(d) || d.turn > 7))
      unleash(d, t, d.raised, [hand.hit(rng), hand.hit(rng), hand.hit(rng)]);
    const act = choose(
      limbs(d),
      { d, t },
      mind,
      (c, a, r) => bout(c.d, c.t, mind === 'watches', a, hand, r),
      (c) => facing(c.d),
      rng,
    );
    bout(d, t, true, act, hand, rng);
  }
  return { won: duel.outcome(d) === 'won', turns: d.turn, men: duel.total(d), health: d.health };
}
/** As many tries as it takes: what she lost stays lost. */
export function triesFor(muster: Muster, season: number, hand: Hand, mind: Mind, seed: number) {
  let health: number = duel.DUEL.health;
  for (let n = 1; n <= 8; n++) {
    const f = beastFight(muster, season, hand, mind, seed * 31 + n, health);
    if (f.won) return n;
    health = f.health;
  }
  return 9;
}
export const ARMY = STORM.army;
