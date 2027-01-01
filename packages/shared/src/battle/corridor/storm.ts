/**
 * The storm's corridor. One rule holds from the first stage to the beast at its end: the sky lights a place before the
 * bolt, and the bolt takes whoever stands there when it falls. On a post it falls after the player's blow and what the
 * bandits do about it; on the front row after the others have struck, so whoever is held there takes it instead.
 * The stage is a scene of the den, the beast is the scorpion. Pure.
 */
import { STORM, type StageRow } from '../../config/corridors.ts';
import {
  crew,
  frontOf,
  leave,
  outcome,
  post,
  standing,
  stands,
  troop,
  type Post,
  type Raid,
} from '../den/rules.ts';
import type { Spot } from '../../config/den.ts';
import { DUEL, type Limb } from '../../config/scorpion.ts';
import {
  CLOSE,
  off,
  outcome as beaten,
  raging,
  ranks,
  type Duel,
  type Grade,
  type Rng,
  type Squad,
  type Struck,
} from '../scorpion/rules.ts';
import { way, type Walk } from './engine.ts';

/* ------------------------------------------------------------- the stage */

/** `row` is the player's own front line. */
export type Lit = Spot | 'row';
export const stageOf = (n: number): StageRow => STORM.stages[n] as StageRow;
/**
 * Where the bolts would fall now: on the thickest crowds of all, theirs or the player's front row. Men who run change it,
 * and so does another squad in front.
 */
export function lit(d: Raid, bolts = 1): Lit[] {
  const all: { at: Lit; men: number }[] = [
    ...standing(d).map((p) => ({ at: p.spot, men: crew(p) })),
    { at: 'row', men: frontOf(d).men },
  ];
  return all
    .filter((c) => c.men > 0)
    .sort((a, b) => b.men - a.men || (a.at === 'row' ? 1 : b.at === 'row' ? -1 : 0))
    .slice(0, bolts)
    .map((c) => c.at);
}

export interface Flight {
  readonly from: Spot;
  readonly to: Spot;
  readonly men: number;
}
/** The ones in the light run to where there are fewest, and the light may well run after them. */
export function shy(d: Raid): Flight | null {
  const [at] = lit(d);
  if (!at || at === 'row') return null;
  const from = post(d, at);
  const [to] = standing(d)
    .filter((p) => p !== from)
    .sort((a, b) => crew(a) - crew(b));
  const men = Math.floor(from.men * STORM.stage.runs);
  if (!to || men < 1) return null;
  from.men -= men;
  to.men += men;
  return { from: at, to: to.spot, men };
}
/** More of them, to the post that has the fewest. */
export function wave(d: Raid, men: number): Spot | null {
  const [to] = standing(d).sort((a, b) => crew(a) - crew(b));
  if (!to) return null;
  to.men += men;
  return to.spot;
}

function fell(d: Raid, p: Post, n: number): number {
  let left = Math.min(n, crew(p));
  d.felled += left;
  const down = left;
  for (const role of ['hidden', 'busy', 'men'] as const) {
    const gone = Math.min(left, p[role]);
    p[role] -= gone;
    left -= gone;
  }
  return down;
}

export interface Bolt {
  /** Bandits it felled, and what it took off the post. */
  readonly foes: number;
  readonly damage: number;
  /** The player's men, and which squad they were of. */
  readonly mine: number;
  readonly squad: number;
}
/** On a post. Those who are left do not strike this turn. */
export function boltOnPost(d: Raid, spot: Spot, force = 1): Bolt {
  const { fells, cracks } = STORM.stage;
  const p = post(d, spot);
  const none = { foes: 0, damage: 0, mine: 0, squad: 0 };
  if (!stands(p)) return none;
  const foes = fell(d, p, Math.ceil(crew(p) * fells * force));
  const damage = Math.min(p.life, Math.round(p.full * cracks * force));
  p.life -= damage;
  if (force >= 0.6 && d.raised.includes(spot)) {
    d.raised = d.raised.filter((s) => s !== spot);
    d.stopped = !d.raised.length;
  }
  if (!stands(p)) leave(d, p);
  return { ...none, foes, damage };
}
/** The player's own storm on a post: three bolts called down by hand. */
export const ownStorm = (d: Raid, spot: Spot, grades: readonly Grade[]): Bolt =>
  boltOnPost(d, spot, grades.reduce((n, g) => n + STORM.stage.own[g], 0) / Math.max(1, grades.length));
/** On the front row: the bandits of `held`, if a charge was stopped there, else the squad in front. */
export function boltOnRow(d: Raid, held: Spot | null): Bolt {
  const { row, held: share } = STORM.stage;
  if (held) {
    const p = post(d, held);
    return { foes: fell(d, p, Math.ceil(p.men * share)), damage: 0, mine: 0, squad: 0 };
  }
  const front = frontOf(d);
  const mine = Math.min(front.men, Math.ceil(front.men * row));
  troop(d, front.id).men -= mine;
  d.wounded += mine * DUEL.wounded;
  return { foes: 0, damage: 0, mine, squad: front.id };
}
/** The post whose men are held on the row: only those who ran out can be. */
export const heldAt = (d: Raid): Spot | null =>
  d.open && post(d, d.open).onset === 'charge' ? d.open : null;

/* ------------------------------------------------------------- the beast */

export type Mark = 'her' | 'row';
export interface Tempest {
  /** Both of them once she rages. */
  lit: readonly Mark[];
  /** She drank a bolt. */
  charged: boolean;
}
export const calm = (): Tempest => ({ lit: [], charged: false });

export function brew(d: Duel, t: Tempest, rng: Rng): void {
  const [last] = t.lit;
  if (raging(d)) t.lit = ['her', 'row'];
  else t.lit = [last === undefined || rng() < 0.3 ? (last ?? 'her') : last === 'her' ? 'row' : 'her'];
  t.charged = false;
}

const hurt = (d: Duel, n: number): number => {
  const damage = Math.min(d.health, n);
  d.health -= damage;
  return damage;
};
const peel = (d: Duel, limb: Limb | null): void => {
  if (limb && !off(d, limb)) d.parts[limb].layers = Math.max(0, d.parts[limb].layers - 1);
};
const grade = (grades: readonly Grade[]): Grade => {
  const good = grades.filter((g) => g === 'perfect').length;
  return good * 2 > grades.length ? 'perfect' : grades.every((g) => g === 'miss') ? 'miss' : 'ok';
};

/** How well the blow that has just landed will ground a bolt. `raised` is what she held up before it. */
export const grounds = (
  squad: Squad,
  limb: Limb | null,
  raised: Limb | null,
  hit: Struck,
  grades: readonly Grade[],
): Grade =>
  limb !== raised || squad === 'balsam'
    ? 'miss'
    : CLOSE.has(squad)
      ? grade(grades)
      : hit.bared || hit.broken
        ? 'ok'
        : 'miss';
/** The bolt on her, after the player's blow: back into her, or she drinks it (then the number is below zero). */
export function boltOnHer(d: Duel, t: Tempest, how: Grade): number {
  if (how === 'miss') {
    t.charged = true;
    const before = d.health;
    d.health = Math.min(DUEL.health, before + STORM.beast.drinks);
    return before - d.health;
  }
  if (how === 'perfect') peel(d, d.raised);
  return hurt(d, STORM.beast.back[how]);
}
/** Men lost besides, to a blow with a bolt in it. */
export function chargedLoss(d: Duel, t: Tempest, lost: number): number {
  const { front } = ranks(d);
  if (!t.charged) return 0;
  return drop(d, front, Math.round(lost * (STORM.beast.charged - 1)));
}
function drop(d: Duel, s: Squad, n: number): number {
  const gone = Math.min(d.men[s], n);
  d.men[s] -= gone;
  d.wounded += gone * DUEL.wounded;
  return gone;
}
/** On the row, after her blow. */
export function boltOnLine(d: Duel, held: boolean): { damage: number; mine: number; squad: Squad } {
  const { front } = ranks(d);
  if (held) return { damage: hurt(d, STORM.beast.held), mine: 0, squad: front };
  return { damage: 0, mine: drop(d, front, Math.ceil(d.men[front] * STORM.beast.row)), squad: front };
}
/** The player's own storm. */
export function unleash(d: Duel, limb: Limb | null, grades: readonly Grade[]): number {
  const { each, quality, stops } = STORM.beast.power;
  const sum = grades.reduce((n, g) => n + quality[g], 0) * each;
  for (const g of grades) if (g === 'perfect') peel(d, limb);
  if (grades.filter((g) => g === 'perfect').length >= stops) d.stopped = true;
  return hurt(d, Math.min(d.health - 1, Math.round(sum)));
}

/* ---------------------------------------------------------- the corridor */

/** Where the bolts of this round fall, once nothing moves them any more. */
export interface Aimed {
  aimed: readonly Lit[];
}
/** The bolt on the row, if it has not fallen yet. `held`: the bandits who are stopped there. */
function strikeRow({ d, x }: Walk<Aimed>, held: Spot | null): void {
  if (!x.aimed.includes('row') || outcome(d)) return;
  boltOnRow(d, held);
  x.aimed = [];
}
export const stormWay = way<Aimed, Tempest>({
  numbers: STORM,
  stage: {
    fresh: () => ({ aimed: [] }),
    /** Some run from the light, then it falls on the posts. */
    between: ({ d, stage, x }) => {
      const row = stageOf(stage);
      if (row.shy) shy(d);
      x.aimed = lit(d, row.bolts);
      for (const l of x.aimed) if (l !== 'row' && !outcome(d)) boltOnPost(d, l);
    },
    /** Whoever is stopped on the lit row takes the bolt there. */
    met: (w, a, held) => {
      if (held && a.onset === 'charge') strikeRow(w, a.spot);
    },
    closing: (w) => {
      strikeRow(w, null);
      w.x.aimed = [];
      const more = stageOf(w.stage).wave;
      if (more && !outcome(w.d)) wave(w.d, more);
    },
    own: ({ d }, at, grades) => void ownStorm(d, at, grades),
  },
  beast: {
    fresh: calm,
    dawn: ({ d, x, rng }) => {
      x.charged = false;
      if (!beaten(d)) brew(d, x, rng);
    },
    between: ({ d, x }, o, hit, raised) => {
      if (!x.lit.includes('her')) return;
      boltOnHer(d, x, o && hit ? grounds(o.squad, o.limb, raised, hit, o.grades) : 'miss');
    },
    lost: ({ d, x }, men) => void chargedLoss(d, x, men),
    met: ({ d, x }, open) => {
      if (!x.lit.includes('row') || beaten(d)) return;
      boltOnLine(d, open !== null);
      x.lit = [];
    },
    own: ({ d }, limb, grades) => void unleash(d, limb, grades),
  },
  habits: {
    /** On the thickest post, when it is about to strike. */
    calls: ({ d }) =>
      standing(d)
        .filter((p) => d.raised.includes(p.spot))
        .sort((a, b) => b.men - a.men)[0]?.spot ?? null,
  },
});
