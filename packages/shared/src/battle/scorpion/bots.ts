/** Players made of numbers, for the tests of the scorpion fight: how sure the hand is, and how the squad is chosen. */
import type { Limb } from '../../config/scorpion.ts';
import { DUEL } from '../../config/scorpion.ts';
import { beatsOf, endOf, obey, start, type Foe, type Hunt, type Order, type Setup } from './orders.ts';
import {
  attackOf,
  calls,
  canAct,
  CLOSE,
  coatsOf,
  judge,
  lockAfter,
  ranks,
  seeded,
  SQUADS,
  targets,
  total,
  weight,
  worth,
  type Attack,
  type Duel,
  type Grade,
  type Rng,
  type Squad,
} from './rules.ts';

export interface Hand {
  /** Times this hand taps during her turn. */
  taps(a: Attack, rng: Rng): number[];
  hit(rng: Rng): Grade;
  /** What it expects of itself: how good a blow, and the share of hers that gets through. */
  readonly q: number;
  readonly take: number;
}
export type Act = readonly [Squad, Limb | null];
export type Head = (d: Duel, hand: Hand) => Act;

const bell = (rng: Rng) => rng() + rng() + rng() + rng() - 2;
/** Reacts to every sign with this much spread, and falls for a feint this often. */
const reader =
  (spread: number, fooled: number, asleep = 0): Hand['taps'] =>
  (a, rng) =>
    a.blows.flatMap((b) => [
      ...(b.feint !== undefined && rng() < fooled ? [b.feint + 250] : []),
      ...(rng() < asleep ? [] : [b.at - 45 + bell(rng) * spread]),
    ]);
const hits =
  (perfect: number, ok: number) =>
  (rng: Rng): Grade => {
    const r = rng();
    return r < perfect ? 'perfect' : r < perfect + ok ? 'ok' : 'miss';
  };
export const HANDS = {
  good: { taps: reader(110, 0.1), hit: hits(0.8, 0.2), q: 0.96, take: 0.25 },
  average: { taps: reader(230, 0.45, 0.05), hit: hits(0.45, 0.4), q: 0.82, take: 0.55 },
  weak: { taps: reader(380, 0.8, 0.15), hit: hits(0.25, 0.4), q: 0.7, take: 0.75 },
  /** Taps all the time without looking. */
  masher: {
    taps: (_, rng) => Array.from({ length: 80 }, (_v, i) => i * 90 + rng() * 60),
    hit: hits(0.3, 0.3),
    q: 0.6,
    take: 0.9,
  },
  /** Never raises the shields. */
  sleeper: { taps: () => [], hit: hits(0.8, 0.2), q: 0.96, take: 1 },
} satisfies Record<string, Hand>;

export const acts = (d: Duel): Act[] => {
  const at = targets(d);
  const all = d.picked
    .filter((s) => canAct(d, s))
    .flatMap((s): Act[] => (s === 'balsam' || !at.length ? [[s, d.raised]] : at.map((l) => [s, l])));
  return all.length ? all : [[ranks(d).front, d.raised]];
};
const best = (d: Duel, value: (a: Act) => number): Act =>
  acts(d)
    .map((a) => [value(a), a] as const)
    .sort((a, b) => b[0] - a[0])[0]?.[1] as Act;

/** Thinks one turn ahead: what the blow does, what it stops, and who will stand in front for hers. */
export const reads: Head = (d, hand) =>
  best(d, ([s, limb]) => {
    // All in men of the usual sixty.
    const scale = d.free?.scale ?? 1;
    const man = 7 / scale;
    const missing = SQUADS.reduce((n, k) => n + d.full[k], 0) - total(d);
    const thin = Math.max(0, 30 - total(d) / scale) / 10;
    let v = 0;
    let stop = 0;
    if (s === 'balsam') v = Math.min(calls(d), d.wounded, missing) * man * 0.9 + thin * 40;
    else {
      const w = worth(d, s, limb, hand.q);
      const part = limb && d.parts[limb];
      v = w.damage + w.layers * 38 * Math.min(1, (DUEL.sunset - d.turn) / 5);
      if (part && limb === d.raised && (w.coated ? w.layers >= part.layers : part.life <= w.damage))
        stop = 0.8;
      if (s === 'shoela') v += Math.max(0, 2.4 - d.burn.turns) * 26;
      if (s === 'sanad') v += Math.min(4 * scale, d.wounded, missing) * man;
    }
    const front = CLOSE.has(s) ? s : ranks(d).front;
    const kind = attackOf(d);
    const cost =
      DUEL.blow[kind] * scale * (kind === 'claw' ? 2 : 1) * weight(front, kind) * hand.take * (1 - stop);
    return v - cost * man * (1 + thin);
  });
/** Only counts damage. */
export const greedy: Head = (d, hand) =>
  best(d, ([s, limb]) =>
    s === 'balsam' ? (total(d) < 30 * (d.free?.scale ?? 1) ? 200 : 0) : worth(d, s, limb, hand.q).damage,
  );
/** One after another, whatever she does. */
export const rotates: Head = (d) => {
  const all = acts(d);
  for (let i = 0; i < 3; i++) {
    const s = d.picked[(d.turn + i) % d.picked.length];
    const mine = all.filter((a) => a[0] === s);
    if (mine.length) return mine.at(-1) as Act;
  }
  return all[0] as Act;
};

/** What this hand makes of his turn. `at`: what can be struck now. */
export function blow(d: Duel, hand: Hand, [s, limb]: Act, rng: Rng, at = targets(d)): Order {
  if (s !== 'balsam')
    return {
      do: 'hit',
      squad: s,
      limb: at.length ? limb : null,
      grades: Array.from({ length: beatsOf(s) }, () => hand.hit(rng)),
    };
  // The ones who miss most are reached first.
  const n = Math.floor(calls(d) * { perfect: 1, ok: 0.75, miss: 0.42 }[hand.hit(rng)]);
  const left = d.picked.map((k) => ({ k, gone: d.full[k] - d.men[k] }));
  const men = Array.from({ length: n }, () => {
    const worst = left.sort((a, b) => b.gone - a.gone)[0];
    if (worst) worst.gone -= 1;
    return worst?.k ?? s;
  });
  return { do: 'heal', men };
}
/** The shields: what comes of the taps of this hand. */
export function shields(d: Duel, a: Attack, hand: Hand, rng: Rng): Order {
  let free = 0;
  let wasted = 0;
  const real: number[] = [];
  for (const t of hand.taps(a, rng).sort((x, y) => x - y)) {
    if (t < free) continue;
    real.push(t);
    const met = a.blows.some((b) => judge(t - b.at, d.braced) !== 'miss');
    wasted = met ? 0 : wasted + 1;
    free = t + (met ? DUEL.guard.lockGood : lockAfter(wasted));
  }
  return {
    do: 'guard',
    grades: a.blows.map((b): Grade => {
      const all = real.map((t) => judge(t - b.at, d.braced));
      return all.includes('perfect') ? 'perfect' : all.includes('ok') ? 'ok' : 'miss';
    }),
  };
}

/** Plays a hunt to its end. */
export function lead(setup: Setup, seed: number, hand: Hand, head: Head, rng: Rng, foe?: Foe) {
  const h: Hunt = start(setup, seed, foe);
  const orders: Order[] = [];
  while (!endOf(h)) {
    const o = h.attack
      ? shields(h.d, h.attack, hand, rng)
      : blow(h.d, hand, head(h.d, hand), rng, foe?.targets(h.d));
    if (!obey(h, o)) throw new Error(`refused: ${JSON.stringify(o)}`);
    orders.push(o);
  }
  return { hunt: h, orders };
}

/** On the trial page: three squads of twenty. */
export function fight(picked: readonly Squad[], season: number, hand: Hand, head: Head, seed: number) {
  const { hunt, orders } = lead(
    { army: picked, coats: coatsOf(season) },
    seed,
    hand,
    head,
    seeded(seed + 7919),
  );
  const { d } = hunt;
  return { end: endOf(hunt), turns: d.turn, health: d.health, men: total(d), orders };
}

export const TRIOS = SQUADS.flatMap((a, i) =>
  SQUADS.slice(i + 1).flatMap((b, j) => SQUADS.slice(i + j + 2).map((c) => [a, b, c] as const)),
);
/** Share of `n` fights won. */
export function rate(picked: readonly Squad[], season: number, hand: Hand, head: Head, n: number): number {
  let won = 0;
  for (let i = 1; i <= n; i++) if (fight(picked, season, hand, head, i * 97).end === 'won') won += 1;
  return won / n;
}
