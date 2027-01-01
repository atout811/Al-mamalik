/** Players made of numbers, for the tests of the scorpion fight: how sure the hand is, and how the squad is chosen. */
import {
  attackOf,
  burnTick,
  canAct,
  CLOSE,
  coatsOf,
  DUEL,
  endAttack,
  judge,
  lieDown,
  lockAfter,
  newDuel,
  nextAttack,
  nurse,
  outcome,
  ranks,
  seeded,
  SQUADS,
  strike,
  takeBlow,
  targets,
  tend,
  total,
  weight,
  worth,
  type Attack,
  type Duel,
  type Grade,
  type Limb,
  type Rng,
  type Squad,
} from './duel.ts';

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
    const man = 7;
    const missing = DUEL.men * d.picked.length - total(d);
    const thin = Math.max(0, 30 - total(d)) / 10;
    let v = 0;
    let stop = 0;
    if (s === 'balsam') v = Math.min(12, d.wounded, missing) * man * 0.9 + thin * 40;
    else {
      const w = worth(d, s, limb, hand.q);
      const part = limb && d.parts[limb];
      v = w.damage + w.layers * 38 * Math.min(1, (DUEL.sunset - d.turn) / 5);
      if (part && limb === d.raised && (w.coated ? w.layers >= part.layers : part.life <= w.damage))
        stop = 0.8;
      if (s === 'shoela') v += Math.max(0, 2.4 - d.burn.turns) * 26;
      if (s === 'sanad') v += Math.min(4, d.wounded, missing) * man;
    }
    const front = CLOSE.has(s) ? s : ranks(d).front;
    const kind = attackOf(d);
    const cost = DUEL.blow[kind] * (kind === 'claw' ? 2 : 1) * weight(front, kind) * hand.take * (1 - stop);
    return v - cost * man * (1 + thin);
  });
/** Only counts damage. */
export const greedy: Head = (d, hand) =>
  best(d, ([s, limb]) => (s === 'balsam' ? (total(d) < 30 ? 200 : 0) : worth(d, s, limb, hand.q).damage));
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

export function fight(picked: readonly Squad[], season: number, hand: Hand, head: Head, seed: number) {
  const rng = seeded(seed);
  const d = newDuel(picked, coatsOf(season), rng);
  const uses: Partial<Record<Squad, number>> = {};
  for (;;) {
    const [s, limb] = head(d, hand);
    uses[s] = (uses[s] ?? 0) + 1;
    strike(
      d,
      s,
      limb,
      Array.from({ length: s === 'haddam' || s === 'sanad' ? 3 : 1 }, () => hand.hit(rng)),
    );
    if (s === 'balsam') {
      const reach = { perfect: 12, ok: 9, miss: 5 }[hand.hit(rng)];
      for (let i = 0; i < reach; i++) {
        const low = [...d.picked].sort((a, b) => d.men[a] - d.men[b])[0] as Squad;
        tend(d, low);
      }
    } else nurse(d);
    if (d.health > 0) burnTick(d);
    if (outcome(d)) break;
    if (d.stopped) {
      lieDown(d, rng);
      continue;
    }
    const a = nextAttack(d, rng);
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
    const grades = a.blows.map((b): Grade => {
      const all = real.map((t) => judge(t - b.at, d.braced));
      return all.includes('perfect') ? 'perfect' : all.includes('ok') ? 'ok' : 'miss';
    });
    a.blows.forEach((b, i) => takeBlow(d, b, grades[i] as Grade));
    endAttack(d, a, grades, rng);
    if (outcome(d)) break;
  }
  return { end: outcome(d), turns: d.turn, health: d.health, men: total(d), uses };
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
