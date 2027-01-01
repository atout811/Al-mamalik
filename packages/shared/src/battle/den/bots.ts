/**
 * Players made of numbers: a hand, and a way to choose. They measure the balance, lead the bots' dens, and lead an army
 * whose owner did not come. What they do is written down as orders, like a player's.
 */
import type { Grade, Part, Spot, Squad } from '../../config/den.ts';
import { DEN, HAND } from '../../config/den.ts';
import type { PowerId } from '../../config/powers.ts';
import { beatsOf, obey, start, type Order, type Setup } from './orders.ts';
import {
  AFAR,
  burden,
  calls,
  canAct,
  CLOSE,
  denOf,
  force,
  frontOf,
  heated,
  judge,
  loaded,
  lockAfter,
  mayShove,
  nextAttacks,
  oily,
  outcome,
  placeOf,
  post,
  seeded,
  SQUADS,
  standing,
  stands,
  steadied,
  total,
  troop,
  worth,
  type Attack,
  type End,
  type Muster,
  type Post,
  type Raid,
  type Rng,
} from './rules.ts';

/** What a hand sees of a blow: when it lands, and when they pretend. */
interface Seen {
  readonly blows: readonly { readonly at: number; readonly feint?: number }[];
}
export interface Hand {
  /** Times this hand taps during their turn. */
  taps(a: Seen, rng: Rng): number[];
  hit(rng: Rng): Grade;
  /** What it expects of itself: how good a blow, and the share of theirs that gets through. */
  readonly q: number;
  readonly take: number;
}
const spread4 = (rng: Rng) => rng() + rng() + rng() + rng() - 2;
/** Reacts to every sign with this much spread, and falls for a feint this often. */
const reader =
  (spread: number, fooled: number, asleep = 0): Hand['taps'] =>
  (a, rng) =>
    a.blows.flatMap((b) => [
      ...(b.feint !== undefined && rng() < fooled ? [b.feint + 250] : []),
      ...(rng() < asleep ? [] : [b.at - 45 + spread4(rng) * spread]),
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
const hopes = (squad: Squad, hand: Hand): number =>
  squad === 'sakhr' ? steadied(LONG.sakhr) * 0.95 : squad === 'shoela' ? heated(LONG.shoela) * 0.9 : hand.q;

/** In the yard: the chief, or whatever a stage asks for. Null: this post is not it. */
const aimed = (d: Raid, p: Post): number | null =>
  d.cull !== undefined
    ? 0.1
    : d.both
      ? p.spot === 'mid'
        ? null
        : 1.35
      : p.spot === 'mid'
        ? 1.35
        : d.shielded !== undefined
          ? 0.9
          : null;

/** How far a blow brings the player on: the way through, and in the yard the chief. */
const gain = (d: Raid, a: Act, hand: Hand): number => {
  const squad = kind(d, a);
  if (squad === 'balsam') return 0;
  const p = post(d, a[1]);
  const w = worth(d, a[0], a[1], hopes(squad, hand), a[2]);
  const yard = placeOf(d) === 'yard';
  const goal = !yard ? 1 : (aimed(d, p) ?? (p.kind === 'pen' && d.flee !== null ? 0.8 : 0.35));
  // A post nearly down is worth more than two half down.
  const each = d.cull === undefined ? 2.1 : 5;
  const near = 1 + (1 - p.life / p.full) * 0.6;
  return Math.min(p.life, w.damage) * goal * near + w.kills * each + (w.damage >= p.life && !yard ? 45 : 0);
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
    const front = CLOSE.has(s) ? troop(d, id) : frontOf(d);
    // Sanad's push needs three sure blows.
    const push = mayShove(d, troop(d, id), spot) ? hand.take : 1;
    const cost = d.raised
      .filter((at) => !(stop && at === spot))
      .map((at) => post(d, at))
      .reduce(
        (n, a) =>
          n +
          (a.spot === spot ? push : 1) *
            (a.spot === d.struck ? 1 : DEN.second) *
            DEN.blow[a.onset] *
            (a.onset === 'arrows' ? 2 : 1) *
            force(d, a) *
            d.harm *
            burden(d, a.onset, front) *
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
/** Throws after a while, and is shot at meanwhile. */
export function throws(d: Raid, [id, at, part]: Act, hand: Hand, rng: Rng): Order {
  const squad = troop(d, id).squad as keyof typeof LONG;
  const { off, sand } = holding(hand);
  const ms = Math.round(Math.max(200, LONG[squad] + bell(rng) * 2 * off));
  const { first, every } = DEN.steady;
  // The mark is not on the post at once.
  const pelts = squad === 'sakhr' ? Math.max(0, Math.ceil((ms + 600 - first) / every)) : 0;
  return { do: 'throw', id, at, part: rng() < sand ? null : part, ms, pelts };
}

export function guarded(d: Raid, a: Attack, hand: Hand, rng: Rng): Grade[] {
  const taps = hand.taps(a, rng).sort((x, y) => x - y);
  const grades: Grade[] = [];
  let free = 0;
  let wasted = 0;
  let i = 0;
  for (const b of a.blows) {
    let grade: Grade = 'miss';
    for (; i < taps.length && (taps[i] as number) <= b.at + HAND.guard.after; i++) {
      const tap = taps[i] as number;
      if (tap < free) continue;
      grade = judge(tap - b.at, d.braced);
      if (grade !== 'miss') {
        wasted = 0;
        free = b.at + HAND.guard.lockGood;
        i += 1;
        break;
      }
      wasted += 1;
      free = tap + lockAfter(wasted);
    }
    grades.push(grade);
  }
  return grades;
}

/** Balsam's finger on as many as it reaches, where most are missing. */
export function heals(d: Raid, id: number, hand: Hand, rng: Rng): Order {
  const reach = Math.floor(calls(d, troop(d, id).men) * { perfect: 1, ok: 0.72, miss: 0.45 }[hand.hit(rng)]);
  const gone = d.troops.map((t) => t.full - t.men);
  const men: number[] = [];
  for (let i = Math.min(reach, Math.floor(d.wounded)); i > 0; i--) {
    const most = gone.indexOf(Math.max(...gone));
    if ((gone[most] ?? 0) < 1) break;
    gone[most] = (gone[most] ?? 0) - 1;
    men.push(most);
  }
  return { do: 'heal', id, men };
}

/** When it calls its power: in the yard, on the chief or under his worst blow; before that if the army melts. */
function calling(d: Raid): Order | null {
  if (!d.power || d.powerUsed || d.theirs) return null;
  if (placeOf(d) !== 'yard' && total(d) > d.army * 0.55) return null;
  if (d.power === 'dome')
    return d.raised.length > 1 || total(d) < d.army * 0.5 ? { do: 'power', at: null } : null;
  const goal = standing(d).find((p) => p.kind === 'chief') ?? standing(d).sort((a, b) => b.men - a.men)[0];
  return goal ? { do: 'power', at: goal.spot } : null;
}

/** A whole den, stormed by the computer, and what it did in it. */
export function lead(setup: Setup, seed: number, hand: Hand, head: Head): { d: Raid; orders: Order[] } {
  const d = start(setup, seed);
  const rng = seeded(seed ^ 0x5bd1e995);
  const orders: Order[] = [];
  while (!outcome(d)) {
    const power = calling(d);
    if (power && obey(d, power)) {
      orders.push(power);
      continue;
    }
    const [id, at, part] = d.theirs ? [0, 'mid' as const, null] : head(d, hand);
    const { squad } = troop(d, id);
    const o: Order = d.theirs
      ? { do: 'guard', grades: nextAttacks(d).map((a) => guarded(d, a, hand, rng)) }
      : squad === 'balsam'
        ? heals(d, id, hand, rng)
        : AIMS.has(squad)
          ? throws(d, [id, at, part], hand, rng)
          : { do: 'hit', id, at, grades: Array.from({ length: beatsOf(squad) }, () => hand.hit(rng)) };
    if (!obey(d, o)) throw new Error(`den: ${o.do} was refused`);
    orders.push(o);
  }
  return { d, orders };
}

/** An army whose owner did not come: it does its best without him. */
export const alone = (setup: Setup, seed: number) => lead(setup, seed, HANDS.weak, reads);

export const TRIOS: readonly (readonly Squad[])[] = SQUADS.flatMap((a, i) =>
  SQUADS.slice(i + 1).flatMap((b, j) => SQUADS.slice(i + j + 2).map((c) => [a, b, c] as const)),
);
/** Share of fights won, over all eight dens. */
export function rate(
  troops: Muster,
  hand: Hand,
  head: Head,
  n = 160,
  size: number = DEN.army,
  power: PowerId | null = null,
) {
  const all = Array.from(
    { length: n },
    (_, i) => lead({ shape: denOf(i), size, troops, power }, 1 + i * 7919, hand, head).d,
  );
  const share = (end: End) => all.filter((d) => outcome(d) === end).length / n;
  const mean = (f: (d: Raid) => number) => all.reduce((s, d) => s + f(d), 0) / n;
  return {
    won: share('won'),
    fled: share('fled'),
    night: share('night'),
    lost: share('lost'),
    turns: mean((d) => d.turn),
    men: mean(total),
  };
}
