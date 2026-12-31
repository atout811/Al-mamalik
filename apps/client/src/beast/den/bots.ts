/** Players made of numbers, for the balance of the den: a hand, and a way to choose. */
import {
  CLOSE,
  DUEL,
  judge,
  lockAfter,
  SQUADS,
  type Grade,
  type Rng,
  type Squad,
  seeded,
} from '../turns/duel.ts';
import type { Hand } from '../turns/bots.ts';
import {
  AFAR,
  answer,
  advance,
  burnTick,
  canAct,
  DEN,
  denOf,
  endAttack,
  endRound,
  force,
  frontOf,
  newRaid,
  nextAttacks,
  nurse,
  oily,
  outcome,
  placeOf,
  post,
  standing,
  strike,
  takeBlow,
  tend,
  through,
  total,
  weight,
  worth,
  type Attack,
  type End,
  type Raid,
  type Spot,
} from './den.ts';

export type Act = readonly [Squad, Spot];
export type Head = (d: Raid, hand: Hand, memo: { spot?: Spot }) => Act;

const acts = (d: Raid): Act[] => {
  const all = d.picked
    .filter((s) => canAct(d, s))
    .flatMap((s): Act[] => (s === 'balsam' ? [[s, 'mid']] : standing(d).map((p) => [s, p.spot] as const)));
  return all.length ? all : [[frontOf(d), standing(d)[0]?.spot ?? 'mid']];
};
const best = (list: readonly Act[], value: (a: Act) => number): Act =>
  list.map((a) => [value(a), a] as const).sort((a, b) => b[0] - a[0])[0]?.[1] as Act;

/** How far a blow brings the player on: the way through, and in the yard the chief. */
const gain = (d: Raid, [s, spot]: Act, q: number): number => {
  if (s === 'balsam') return 0;
  const p = post(d, spot);
  const w = worth(d, s, spot, q);
  const yard = placeOf(d) === 'yard';
  const goal = !yard ? 1 : p.kind === 'chief' ? 1.35 : p.kind === 'pen' && d.flee !== null ? 0.8 : 0.35;
  // A post nearly down is worth more than two half down.
  const near = 1 + (1 - p.life / p.full) * 0.6;
  return Math.min(p.life, w.damage) * goal * near + w.kills * 2.1 + (w.damage >= p.life && !yard ? 45 : 0);
};

/** Sees who left, who hides, who aims, and who had better stand in front. */
export const reads: Head = (d, hand) =>
  best(acts(d), ([s, spot]) => {
    const man = 2.7;
    const p = post(d, spot);
    const missing = DEN.army - total(d);
    const thin = Math.max(0, 50 - total(d)) / 17;
    let v =
      s === 'balsam' ? Math.min(DEN.tend, d.wounded, missing) * man + thin * 40 : gain(d, [s, spot], hand.q);
    let stop = false;
    if (s !== 'balsam') {
      const w = worth(d, s, spot, hand.q);
      stop = w.damage >= p.life || (p.kind !== 'chief' && p.men - w.kills <= p.men / 2);
      if (!AFAR.has(s)) v -= ((p.hidden ? DEN.ambush : 0) + (oily(p) ? DEN.oil.lost : 0)) * man * 1.3;
      if (s === 'shoela' && DEN.burns.includes(p.kind) && !p.burn.turns) v += 18;
      if (s === 'sanad') v += Math.min(7, d.wounded, missing) * man;
      if (d.last === s) v *= 0.85;
    }
    const front = CLOSE.has(s) ? s : frontOf(d);
    const cost = d.raised
      .filter((at) => !(stop && at === spot))
      .map((at) => post(d, at))
      .reduce(
        (n, a) =>
          n +
          (a.spot === d.struck ? 1 : DEN.second) *
            DEN.blow[a.onset] *
            (a.onset === 'arrows' ? 2 : 1) *
            force(a) *
            weight(front, a.onset) *
            hand.take,
        0,
      );
    return v - cost * man * (1 + thin);
  });
/** Only counts damage and walks into every trap. */
export const greedy: Head = (d, hand) =>
  best(acts(d), ([s, spot]) =>
    s === 'balsam' ? (total(d) < 50 ? 200 : 0) : worth(d, s, spot, hand.q).damage,
  );
/** The same post until it falls. */
export const stubborn: Head = (d, hand) => {
  const goal = standing(d).find((p) => p.spot === 'mid') ?? standing(d)[0];
  return best(
    acts(d).filter(([s, spot]) => s === 'balsam' || spot === goal?.spot),
    ([s, spot]) => (s === 'balsam' ? (total(d) < 50 ? 200 : 0) : worth(d, s, spot, hand.q).damage),
  );
};
/** One squad after another, on whoever aims. */
export const rotates: Head = (d) => {
  const all = acts(d);
  for (let i = 0; i < 3; i++) {
    const s = d.picked[(d.turn + i) % d.picked.length];
    const mine = all.filter((a) => a[0] === s);
    if (mine.length) return mine.find((a) => a[1] === d.raised[0]) ?? (mine[0] as Act);
  }
  return all[0] as Act;
};

function guarded(d: Raid, a: Attack, hand: Hand, rng: Rng): Grade[] {
  // The hand was made for the scorpion's blows; only their times matter to it.
  const taps = hand
    .taps({ kind: 'sting', blows: a.blows.map((b) => ({ ...b, kind: 'sting', lane: 0 })) }, rng)
    .sort((x, y) => x - y);
  const grades: Grade[] = [];
  let free = 0;
  let wasted = 0;
  let i = 0;
  for (const b of a.blows) {
    let grade: Grade = 'miss';
    for (; i < taps.length && (taps[i] as number) <= b.at + DUEL.guard.after; i++) {
      const tap = taps[i] as number;
      if (tap < free) continue;
      grade = judge(tap - b.at, d.braced);
      if (grade !== 'miss') {
        wasted = 0;
        free = b.at + DUEL.guard.lockGood;
        i += 1;
        break;
      }
      wasted += 1;
      free = tap + lockAfter(wasted);
    }
    takeBlow(d, a, grade);
    grades.push(grade);
  }
  return grades;
}

export interface Told {
  readonly end: End;
  readonly turns: number;
  readonly left: number;
  readonly stage: number;
  readonly tricked: number;
  readonly ambushes: number;
}
export function fight(picked: readonly Squad[], den: number, hand: Hand, head: Head, seed: number): Told {
  const rng = seeded(seed);
  const d = newRaid(picked, denOf(den), rng);
  const memo = {};
  let ambushes = 0;
  const told = (end: End): Told => ({
    end,
    turns: d.turn,
    left: total(d),
    stage: d.stage,
    tricked: d.tricked,
    ambushes,
  });
  for (;;) {
    const [s, spot] = head(d, hand, memo);
    const three = s === 'haddam' || s === 'sanad';
    const hit = strike(
      d,
      s,
      spot,
      Array.from({ length: three ? 3 : 1 }, () => hand.hit(rng)),
    );
    if (hit.ambushed) ambushes += 1;
    if (s === 'balsam') {
      const reach = { perfect: 18, ok: 13, miss: 8 }[hand.hit(rng)];
      for (let i = 0; i < reach; i++) tend(d, [...d.picked].sort((a, b) => d.men[a] - d.men[b])[0] as Squad);
    } else {
      nurse(d);
      if (!through(d)) answer(d, spot, hit, rng);
    }
    if (!through(d)) burnTick(d);
    const end = outcome(d);
    if (end) return told(end);
    if (through(d)) {
      advance(d, rng);
      continue;
    }
    if (d.stopped) endRound(d, rng);
    else {
      for (const a of nextAttacks(d, rng)) if (!outcome(d)) endAttack(d, a, guarded(d, a, hand, rng));
      endRound(d, rng);
    }
    const now = outcome(d);
    if (now) return told(now);
  }
}

export const TRIOS: readonly (readonly Squad[])[] = SQUADS.flatMap((a, i) =>
  SQUADS.slice(i + 1).flatMap((b, j) => SQUADS.slice(i + j + 2).map((c) => [a, b, c] as const)),
);
/** Share of fights won, over all eight dens. */
export function rate(picked: readonly Squad[], hand: Hand, head: Head, n = 160, den?: number) {
  const all = Array.from({ length: n }, (_, i) => fight(picked, den ?? i % 8, hand, head, 1 + i * 7919));
  const share = (f: (t: Told) => boolean) => all.filter(f).length / n;
  const mean = (f: (t: Told) => number) => all.reduce((s, t) => s + f(t), 0) / n;
  return {
    won: share((t) => t.end === 'won'),
    fled: share((t) => t.end === 'fled'),
    night: share((t) => t.end === 'night'),
    lost: share((t) => t.end === 'lost'),
    turns: mean((t) => t.turns),
    left: mean((t) => t.left),
    stage: mean((t) => t.stage),
    tricked: mean((t) => t.tricked),
    ambushes: mean((t) => t.ambushes),
  };
}
