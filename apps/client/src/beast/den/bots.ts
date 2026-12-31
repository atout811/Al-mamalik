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
  burstAt,
  burnTick,
  calls,
  canAct,
  DEN,
  denOf,
  endAttack,
  endRound,
  force,
  frontOf,
  heated,
  loaded,
  newRaid,
  nextAttacks,
  nurse,
  oily,
  outcome,
  pelt,
  placeOf,
  post,
  standing,
  stands,
  steadied,
  strike,
  takeBlow,
  tend,
  through,
  troop,
  total,
  weight,
  worth,
  type Aim,
  type Attack,
  type End,
  type Muster,
  type Part,
  type Raid,
  type Spot,
} from './den.ts';

export type Act = readonly [id: number, spot: Spot, part: Part | null];
export type Head = (d: Raid, hand: Hand) => Act;

/** They take aim, and hold it as long as they dare. */
const AIMS: ReadonlySet<Squad> = new Set(['sakhr', 'shoela']);
const bell = (rng: Rng) => (rng() + rng() + rng() + rng() - 2) / 2;
/** How long a hand holds on, and how often it throws into the sand: a surer one knows better when to let go. */
const holding = (hand: Hand) => ({ off: (1 - hand.q) * 1300, sand: (1 - hand.q) * 0.2 });
const LONG = { sakhr: 1900, shoela: 2700 } as const;

const parts = (d: Raid, squad: Squad, spot: Spot): (Part | null)[] =>
  !AIMS.has(squad) ? [null] : loaded(post(d, spot)) ? ['men', 'base', 'load'] : ['men', 'base'];
export const acts = (d: Raid): Act[] => {
  const all = d.troops
    .filter((t) => canAct(d, t))
    .flatMap((t): Act[] =>
      t.squad === 'balsam'
        ? [[t.id, 'mid', null]]
        : standing(d).flatMap((p) => parts(d, t.squad, p.spot).map((part) => [t.id, p.spot, part] as const)),
    );
  return all.length ? all : [[frontOf(d).id, standing(d)[0]?.spot ?? 'mid', null]];
};
const best = (list: readonly Act[], value: (a: Act) => number): Act =>
  list.map((a) => [value(a), a] as const).sort((a, b) => b[0] - a[0])[0]?.[1] as Act;
const kind = (d: Raid, a: Act): Squad => troop(d, a[0]).squad;
/** The quality a hand expects of this squad. */
export const hopes = (squad: Squad, hand: Hand): number =>
  squad === 'sakhr' ? steadied(LONG.sakhr) * 0.95 : squad === 'shoela' ? heated(LONG.shoela) * 0.9 : hand.q;

/** How far a blow brings the player on: the way through, and in the yard the chief. */
const gain = (d: Raid, a: Act, hand: Hand): number => {
  const squad = kind(d, a);
  if (squad === 'balsam') return 0;
  const p = post(d, a[1]);
  const w = worth(d, a[0], a[1], hopes(squad, hand), a[2]);
  const yard = placeOf(d) === 'yard';
  const goal = !yard ? 1 : p.kind === 'chief' ? 1.35 : p.kind === 'pen' && d.flee !== null ? 0.8 : 0.35;
  // A post nearly down is worth more than two half down.
  const near = 1 + (1 - p.life / p.full) * 0.6;
  return Math.min(p.life, w.damage) * goal * near + w.kills * 2.1 + (w.damage >= p.life && !yard ? 45 : 0);
};

/** Sees who left, who hides, who aims, and who had better stand in front. */
export const reads: Head = (d, hand) =>
  best(acts(d), (act) => {
    const [id, spot, part] = act;
    const s = kind(d, act);
    const man = (2.7 * DEN.army) / d.army;
    const p = post(d, spot);
    const missing = d.army - total(d);
    // How dear a man is when few are left, and in a small army.
    const thin = Math.max(0, 50 - (total(d) * DEN.army) / d.army) / 17;
    let v =
      s === 'balsam'
        ? Math.min(calls(d, troop(d, id).men), d.wounded, missing) * man + thin * 40
        : gain(d, act, hand);
    let stop = false;
    if (s !== 'balsam') {
      const w = worth(d, id, spot, hopes(s, hand), part);
      stop = part === 'load' || w.damage >= p.life || (p.kind !== 'chief' && p.men - w.kills <= p.men / 2);
      if (!AFAR.has(s))
        v -= ((p.hidden ? DEN.ambush : 0) + (oily(d, p) ? DEN.oil.lost : 0)) * d.harm * man * 1.3;
      if (s === 'shoela' && DEN.burns.includes(p.kind) && !p.burn.turns) v += 18;
      if (s === 'sakhr')
        v -=
          (d.posts.reduce((n, o) => n + (stands(o) ? o.men : 0), 0) / d.crew / DEN.steady.per) *
          4 *
          d.harm *
          man;
      if (s === 'sanad') v += Math.min((7 * d.army) / DEN.army, d.wounded, missing) * man;
      if (d.last === s) v *= 0.85;
    }
    const front = CLOSE.has(s) ? s : frontOf(d).squad;
    const cost = d.raised
      .filter((at) => !(stop && at === spot))
      .map((at) => post(d, at))
      .reduce(
        (n, a) =>
          n +
          (a.spot === d.struck ? 1 : DEN.second) *
            DEN.blow[a.onset] *
            (a.onset === 'arrows' ? 2 : 1) *
            force(d, a) *
            d.harm *
            weight(front, a.onset) *
            hand.take,
        0,
      );
    return v - cost * man * (1 + thin);
  });
const damage = (d: Raid, hand: Hand, a: Act) =>
  kind(d, a) === 'balsam'
    ? total(d) < d.army / 2
      ? 200
      : 0
    : worth(d, a[0], a[1], hopes(kind(d, a), hand), a[2]).damage;
/** Only counts damage and walks into every trap. */
export const greedy: Head = (d, hand) => best(acts(d), (a) => damage(d, hand, a));
/** The same post until it falls. */
export const stubborn: Head = (d, hand) => {
  const goal = standing(d).find((p) => p.spot === 'mid') ?? standing(d)[0];
  return best(
    acts(d).filter((a) => kind(d, a) === 'balsam' || a[1] === goal?.spot),
    (a) => damage(d, hand, a),
  );
};
/** One squad after another, on whoever aims. */
export const rotates: Head = (d) => {
  const all = acts(d);
  for (let i = 0; i < d.troops.length; i++) {
    const mine = all.filter((a) => a[0] === (d.turn + i) % d.troops.length);
    if (mine.length) return mine.find((a) => a[1] === d.raised[0]) ?? (mine[0] as Act);
  }
  return all[0] as Act;
};
/** The one who throws holds on, and is shot at or burnt meanwhile. */
export function aims(d: Raid, id: number, part: Part | null, hand: Hand, rng: Rng): Aim {
  const squad = troop(d, id).squad as keyof typeof LONG;
  const { off, sand } = holding(hand);
  const held = Math.max(200, LONG[squad] + bell(rng) * 2 * off);
  const at = rng() < sand ? null : part;
  if (squad === 'shoela')
    return burstAt(rng) < held ? { q: 0, part: null, burst: true } : { q: heated(held), part: at };
  // The mark is not on the post at once.
  const { first, every } = DEN.steady;
  for (let t = first; t < held + 600; t += every) pelt(d, id, rng);
  return { q: steadied(held), part: at };
}

export function guarded(d: Raid, a: Attack, hand: Hand, rng: Rng): Grade[] {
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
export function fight(
  muster: Muster,
  den: number,
  hand: Hand,
  head: Head,
  seed: number,
  size?: number,
): Told {
  const rng = seeded(seed);
  const d = newRaid(muster, denOf(den), rng, size);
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
    const [id, spot, part] = head(d, hand);
    const s = troop(d, id).squad;
    const three = s === 'haddam' || s === 'sanad';
    const aim = AIMS.has(s) ? aims(d, id, part, hand, rng) : undefined;
    const grades = Array.from({ length: three ? 3 : 1 }, () => hand.hit(rng));
    const hit = strike(d, id, spot, aim ? [aim.part ? 'perfect' : 'miss'] : grades, aim);
    if (hit.ambushed) ambushes += 1;
    if (s === 'balsam') {
      const reach = calls(d, troop(d, id).men) * { perfect: 1, ok: 0.72, miss: 0.45 }[hand.hit(rng)];
      for (let i = 0; i < Math.floor(reach); i++)
        tend(d, [...d.troops].sort((a, b) => b.full - b.men - (a.full - a.men))[0]?.id ?? 0);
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
export function rate(muster: Muster, hand: Hand, head: Head, n = 160, den?: number, size?: number) {
  const all = Array.from({ length: n }, (_, i) =>
    fight(muster, den ?? i % 8, hand, head, 1 + i * 7919, size),
  );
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
