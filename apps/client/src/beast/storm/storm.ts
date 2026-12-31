/**
 * Trial: the storm's path. One rule holds from the first stage to the beast at its end: the sky lights a place before the
 * bolt, and the bolt takes whoever stands there when it falls. On a post it falls after the player's blow and what the
 * bandits do about it; on the front row after the others have struck, so whoever is held there takes it instead.
 * The stage is a scene of the den, the beast is the scorpion. Only rules and numbers here: no drawing, no clock.
 */
import {
  crew,
  frontOf,
  leave,
  newRaid,
  post,
  raise,
  SPOTS,
  standing,
  stands,
  troop,
  type Kind,
  type Muster,
  type Onset,
  type Post,
  type Raid,
  type Spot,
} from '../den/den.ts';
import {
  CLOSE,
  DUEL,
  off,
  raging,
  ranks,
  type Duel,
  type Grade,
  type Limb,
  newDuel,
  type Coat,
  type Rng,
  type Squad,
  type Struck,
} from '../turns/duel.ts';

export interface StageRow {
  readonly goal: 'door' | 'cull' | 'chief';
  /** What their blows cost, against a full den. */
  readonly harm: number;
  readonly sunset: number;
  /** Who holds which side: what stands there, how they strike, how many, and what it takes. */
  readonly posts: readonly (readonly [Kind, Onset, number, number])[];
  /** So many of them have to fall; and so many more come after each round. */
  readonly cull?: number;
  readonly wave?: number;
  readonly flee?: number;
  readonly shy?: boolean;
  readonly bolts?: 1 | 2;
  readonly power?: boolean;
}

export const STORM = {
  /** As many as go down the path, of any kinds and in any numbers: one squad of each kind. */
  army: 100,
  /** What an even army of three has in a squad: a larger one strikes harder, a smaller one hides from the sky. */
  squad: 33,
  stage: {
    /** What the size of a squad tells here. */
    grow: 0.6,
    /** Bandits on a post against one of the den, and how many more fall to a blow. */
    crew: 1.67,
    deadly: 1.9,
    /** It rains here: fire is worth this much. */
    rain: 0.35,
    /** Share of the men on a post who fall to a bolt, and what it takes off the post itself. */
    fells: 0.8,
    cracks: 0.3,
    /** Share of the squad in front, and the bandits who are held there when it falls. */
    row: 0.5,
    held: 0.8,
    /** The player's own storm on a post, against a bolt from the sky. */
    own: { perfect: 1, ok: 0.6, miss: 0 },
    /** Share of a lit post that runs from the light. */
    runs: 0.5,
  },
  /** One rule more at each step; the thickest crowd draws the bolt in all of them. */
  stages: [
    {
      goal: 'door',
      harm: 0.75,
      sunset: 7,
      posts: [
        ['ledge', 'rocks', 22, 60],
        ['barricade', 'charge', 31, 320],
        ['tower', 'arrows', 22, 60],
      ],
    },
    {
      /** More of them come after every round: posts matter little here, crowds do. */
      goal: 'cull',
      harm: 1,
      sunset: 6,
      cull: 145,
      wave: 22,
      posts: [
        ['barricade', 'charge', 20, 400],
        ['tower', 'arrows', 20, 400],
        ['barricade', 'charge', 20, 400],
      ],
    },
    {
      /** They run from the light, and their chief is about to ride away. */
      goal: 'chief',
      harm: 1.1,
      sunset: 9,
      flee: 7,
      shy: true,
      posts: [
        ['tent', 'arrows', 22, 60],
        ['chief', 'charge', 26, 315],
        ['pen', 'charge', 22, 60],
      ],
    },
    {
      /** Two bolts, on the two thickest crowds. One storm is his own. */
      goal: 'chief',
      harm: 1.3,
      sunset: 9,
      bolts: 2,
      power: true,
      posts: [
        ['tower', 'arrows', 27, 90],
        ['chief', 'charge', 31, 540],
        ['wall', 'rocks', 27, 90],
      ],
    },
  ] as readonly StageRow[],
  beast: {
    grow: 0.75,
    /** Struck from close by on the limb she holds up: the bolt runs back into her. */
    back: { perfect: 30, ok: 20, miss: 0 },
    /** Else she drinks it: it heals her, and her next blow takes this many times the men. */
    charged: 1.6,
    drinks: 110,
    /** Held on the lit row, she takes it herself. */
    held: 40,
    row: 0.55,
    /** The player's own storm, once in a fight: three bolts that no coat stops. It never ends the fight by itself. */
    power: { each: 24, quality: { perfect: 1, ok: 0.6, miss: 0 }, stops: 2 },
  },
} as const;

/* ------------------------------------------------------------- the stage */

/** `row` is the player's own front line. */
export type Lit = Spot | 'row';
export const stageOf = (n: number): StageRow => STORM.stages[n] as StageRow;
/** Step `n` of the path: three posts in one place. */
export function newStage(muster: Muster, n: number, seed: number): Raid {
  const { crew, grow, deadly, rain } = STORM.stage;
  const { harm, sunset, posts, cull, flee } = stageOf(n);
  const d: Raid = {
    ...newRaid(muster, { road: 'pass', entry: 'gate', yard: 'ring' }, seed),
    size: posts.reduce((sum, [, , men]) => sum + men, 0),
    places: ['yard'],
    crew,
    harm,
    grow,
    deadly,
    rain,
    ...(cull === undefined ? {} : { cull }),
    flee: flee ?? null,
    sunset,
    posts: posts.map(([kind, onset, men, full], i): Post => ({
      spot: SPOTS[i] as Spot,
      kind,
      onset,
      spent: false,
      full,
      life: full,
      men,
      hidden: 0,
      busy: 0,
      burn: { turns: 0, hit: 0 },
    })),
  };
  d.struck = null;
  raise(d);
  return d;
}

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

/** Her, against an army of any make. */
export const newBeast = (muster: Muster, coats: Readonly<Record<Limb, Coat>>, rng: Rng): Duel =>
  newDuel(
    muster.map((t) => t.squad),
    coats,
    rng,
    {
      men: Object.fromEntries(muster.map((t) => [t.squad, t.men])),
      per: STORM.squad,
      grow: STORM.beast.grow,
    },
  );

export type Mark = 'her' | 'row';
export interface Tempest {
  /** Both of them once she rages. */
  lit: readonly Mark[];
  /** She drank a bolt. */
  charged: boolean;
  /** The player's own storm is still to come. */
  power: boolean;
}
export const calm = (power: boolean): Tempest => ({ lit: [], charged: false, power });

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
export function unleash(d: Duel, t: Tempest, limb: Limb | null, grades: readonly Grade[]): number {
  const { each, quality, stops } = STORM.beast.power;
  t.power = false;
  const sum = grades.reduce((n, g) => n + quality[g], 0) * each;
  for (const g of grades) if (g === 'perfect') peel(d, limb);
  if (grades.filter((g) => g === 'perfect').length >= stops) d.stopped = true;
  return hurt(d, Math.min(d.health - 1, Math.round(sum)));
}
