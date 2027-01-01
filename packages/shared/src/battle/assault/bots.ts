/** Attackers led by the computer: they try a prepared land in different ways, and miss a little as a thumb does. Pure. */
import { dist } from './nav.ts';
import type { Order } from './orders.ts';
import type { Plan } from './plan.ts';
import { ASSAULT_POWER as POWER } from '../../config/powers.ts';
import {
  alive,
  ARMY,
  callPower,
  drop,
  GARRISON,
  HAND,
  inner,
  random,
  skill,
  start,
  step,
  type Army,
  type Battle,
  type Card,
  type Kind,
  type Setup,
} from './rules.ts';

type Roll = () => number;
export interface Habit {
  /** Where the first squads go, and how many of them; the others follow at `then` once the guards moved. */
  readonly first: { readonly x: number; readonly who: readonly Kind[] };
  readonly then: readonly number[];
  /** Between two drops of the main body. */
  readonly gap: number;
  /** Never fires a skill. */
  readonly plain?: true;
}
const all = (x: number, order: readonly Kind[] = HAND): Habit => ({
  first: { x, who: [] },
  then: [x],
  gap: 0,
  ...(order === HAND ? {} : { first: { x, who: order } }),
});
const bait = (x: number, then: number, who: readonly Kind[] = ['shieldbearer']): Habit => ({
  first: { x, who },
  then: [then],
  gap: 200,
});
export const HABITS: Readonly<Record<string, Habit>> = {
  'all left': all(14),
  'all middle': all(50),
  'all right': all(86),
  halves: { first: { x: 14, who: [] }, then: [14, 86], gap: 700 },
  spread: { first: { x: 50, who: [] }, then: [10, 30, 50, 70, 90], gap: 1200 },
  'bait left': bait(14, 86),
  'bait right': bait(86, 14),
  'bait left, middle': bait(14, 50),
  'bait right, middle': bait(86, 50),
  'two bait left': bait(14, 86, ['shieldbearer', 'hakim']),
  'two bait right': bait(86, 14, ['shieldbearer', 'hakim']),
  'slow middle': { first: { x: 50, who: [] }, then: [50], gap: 4500 },
};
/** An army whose player did not come: straight at the middle, and nobody to call its skills. */
export const ALONE: Habit = { ...all(50), plain: true };
const ORDER: readonly Kind[] = [
  'swordsman',
  'shieldbearer',
  'halberdier',
  'archer',
  'sapper',
  'cavalry',
  'hakim',
];
const rank = (c: Card) => ORDER.indexOf(c.kind);

/** Plays one habit. Call it before every step; it drops and fires when it wants to, and tells `did` what it did. */
export function player(habit: Habit, seed: number, did?: (o: Order) => void): (b: Battle) => void {
  const r: Roll = random(seed * 31 + 7);
  const miss = () => (r() - 0.5) * 14;
  let free = 0;
  let go: number | null = null;
  let n = 0;
  const want = new Map<number, number>();
  const early = new Set<Kind>();
  return (b) => {
    if (b.won !== null) return;
    if (b.t >= free && b.hand.length) {
      // The bait: one squad of each kind he meant, if the army has it.
      const lure = b.hand.find((c) => habit.first.who.includes(c.kind) && !early.has(c.kind));
      let send: { card: Card; x: number } | null = lure ? { card: lure, x: habit.first.x } : null;
      if (!lure) {
        if (go === null) {
          const drawn = b.squads.filter((s) => !s.mine && alive(s) && s.target !== null).length;
          const weak = b.squads.filter((s) => s.mine).every((s) => s.hp < s.max * 0.5);
          if (!early.size || drawn >= 3 || weak || b.t > 20_000)
            go = b.t + (early.size ? 700 + r() * 900 : 0);
        }
        const card = [...b.hand].sort((p, q) => rank(p) - rank(q))[0];
        if (go !== null && b.t >= go && card) send = { card, x: habit.then[n % habit.then.length] ?? 50 };
      }
      if (send) {
        const z = inner(b);
        const at =
          z && r() < 0.8
            ? { x: (z.x1 + z.x2) / 2 + miss(), y: (z.y1 + z.y2) / 2 }
            : { x: send.x + miss(), y: 22 + miss() / 2 };
        if (drop(b, send.card.id, at)) {
          did?.({ do: 'drop', t: b.t, card: send.card.id, ...at });
          if (lure) early.add(lure.kind);
          else n += 1;
          free = b.t + 650 + r() * 700 + (lure ? 0 : habit.gap);
        }
      }
    }
    if (habit.plain) return;
    fire(b, want, r, did);
    calls(b, r, did);
  };
}

/** The power: a bolt or a net where they stand thickest, a dome over whoever is losing his fight. */
function calls(b: Battle, r: Roll, did?: (o: Order) => void): void {
  const p = b.powers.mine;
  if (!p || p.used || p.id === 'reaper') return;
  let at: { x: number; y: number } | null = null;
  if (p.id === 'dome') {
    const s = b.squads.find((q) => q.mine && alive(q) && q.state === 'fight' && q.hp < q.max * 0.7);
    if (s) at = { x: s.x, y: s.y };
  } else if (b.t >= 6000) {
    const { wide } = POWER[p.id];
    const foes = b.squads.filter((q) => !q.mine && alive(q));
    let most = 1;
    for (const s of foes)
      for (const q of foes) {
        const mid = { x: (s.x + q.x) / 2, y: (s.y + q.y) / 2 };
        const n = foes.filter((z) => dist(z, mid) < wide).length;
        if (n > most) [most, at] = [n, mid];
      }
    if (at) at = { x: at.x + (r() - 0.5) * 8, y: at.y + (r() - 0.5) * 8 };
  }
  if (at && callPower(b, at)) did?.({ do: 'power', t: b.t, ...at });
}

/** Fires each skill when it has something to do, about a second after it is seen. */
function fire(b: Battle, want: Map<number, number>, r: Roll, did?: (o: Order) => void): void {
  for (const s of b.squads) {
    const { card, kind } = s;
    if (card === null || !alive(s) || s.used) continue;
    const at = want.get(card);
    if (at !== undefined) {
      if (b.t >= at && skill(b, card)) {
        want.delete(card);
        did?.({ do: 'skill', t: b.t, card });
      }
      continue;
    }
    const foes = b.squads.filter((q) => !q.mine && alive(q));
    const near = (n: number) => foes.filter((q) => dist(q, s) < n).length;
    const friends = b.squads.filter((q) => q.mine && alive(q) && dist(q, s) < 26);
    const wanted = {
      shieldbearer: s.hp < s.max * 0.85 && (dist(s, b.tower.at) < 38 || near(30) > 1),
      swordsman: s.breaks !== null || near(13) > 1,
      halberdier: s.state === 'fight' && s.hp < s.max * 0.85,
      cavalry: s.state === 'fight',
      archer: s.state === 'shoot',
      hakim: friends.filter((q) => q.hp < q.max * 0.6).length > 0,
      sapper: s.state === 'shoot',
    }[kind];
    if (wanted) want.set(card, b.t + 500 + r() * 900);
  }
}

/** Two sides of first-level men on open ground: what the numbers were measured with. */
export const duel = (plan: Plan, army: Army = ARMY, garrison: Army = GARRISON): Setup => ({
  plan,
  terrain: 'plain',
  attack: { army },
  defence: { army: garrison },
});

/** A whole battle led by the computer, and what it did in it. */
export function lead(setup: Setup, seed: number, habit: Habit): { b: Battle; orders: Order[] } {
  const b = start(setup, seed);
  const orders: Order[] = [];
  const act = player(habit, seed, (o) => orders.push(o));
  while (b.won === null) {
    act(b);
    step(b);
  }
  return { b, orders };
}
export const fight = (setup: Setup, seed: number, habit: Habit): Battle => lead(setup, seed, habit).b;
