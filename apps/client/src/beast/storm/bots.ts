/** Players made of numbers for the storm's path. They try every move in their head; the blind ones do it without the sky. */
import { acts, aims, guarded, type Act } from '../den/bots.ts';
import {
  answer,
  burnTick,
  calls,
  endAttack,
  endRound,
  nextAttacks,
  nurse,
  outcome,
  post,
  standing,
  strike,
  tend,
  total,
  troop,
  type Muster,
  type Raid,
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
  STORM,
  unleash,
  type Tempest,
} from './storm.ts';

const three = (s: Squad) => s === 'haddam' || s === 'sanad';
const reach = { perfect: 1, ok: 0.72, miss: 0.45 } as const;

/** One round of the stage, from the player's blow to the end of theirs. */
function round(d: Raid, sky: boolean, [id, spot, part]: Act, hand: Hand, rng: Rng): void {
  const s = troop(d, id).squad;
  const aim = s === 'sakhr' || s === 'shoela' ? aims(d, id, part, hand, rng) : undefined;
  const grades = Array.from({ length: three(s) ? 3 : 1 }, () => hand.hit(rng));
  const hit = strike(d, id, spot, aim ? [aim.part ? 'perfect' : 'miss'] : grades, aim);
  if (s === 'balsam') {
    for (let i = Math.floor(calls(d, troop(d, id).men) * reach[hand.hit(rng)]); i > 0; i--)
      tend(d, [...d.troops].sort((a, b) => b.full - b.men - (a.full - a.men))[0]?.id ?? 0);
  } else {
    nurse(d);
    if (!outcome(d)) answer(d, spot, hit, rng);
  }
  burnTick(d);
  const at = sky ? lit(d) : null;
  if (at && at !== 'row' && !outcome(d)) boltOnPost(d, at);
  if (outcome(d)) return;
  d.open = null;
  if (!d.stopped)
    for (const a of nextAttacks(d, rng)) if (!outcome(d)) endAttack(d, a, guarded(d, a, hand, rng));
  if (at === 'row' && !outcome(d)) boltOnRow(d, heldAt(d));
  if (!outcome(d)) endRound(d, rng);
}
/** How things stand, in the eyes of the player: how long the middle still holds, and who is left to break it. */
const stand = (d: Raid): number => {
  const end = outcome(d);
  const mid = post(d, 'mid');
  const others = standing(d).reduce((n, p) => n + (p === mid ? 0 : p.men), 0);
  const turns = mid.life / (55 * Math.max(0.3, 1.3 - (0.05 * mid.men) / d.crew));
  const own = 60 / d.army;
  return (
    (end === 'won' ? 400 : end ? -300 : 0) -
    40 * turns -
    (1.5 * others) / d.crew +
    own * (2 * total(d) + 0.8 * d.wounded)
  );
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

export function stageFight(muster: Muster, hand: Hand, mind: Mind, seed: number) {
  const rng = duel.seeded(seed);
  const d = newStage(muster, rng);
  while (!outcome(d)) {
    const all = mind === 'middle' ? acts(d).filter((a) => a[1] === 'mid') : acts(d);
    const act = choose(all, d, mind, (c, a, r) => round(c, mind === 'watches', a, hand, r), stand, rng);
    round(d, true, act, hand, rng);
  }
  return { won: outcome(d) === 'won', turns: d.turn, men: total(d), health: 0 };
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
