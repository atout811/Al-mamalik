/**
 * Numbers of the bandits' den (owner decisions 2026-12-31): a free land is taken by storming the den that holds it, in
 * turns and by hand. Only seasons with `config.den` use them. Measured with hands made of numbers, not yet by people.
 */
import type { V6Unit } from './v6Units.ts';

/** Raise it with every change here or in `battle/den/`: what was saved half way is played on only by the same rules. */
export const DEN_VERSION = 201;

export const DEN_SEASON = {
  /** From opening the den to its last word: a full den takes seven or eight minutes, the rest is for a phone that rings. */
  openMs: 20 * 60_000,
} as const;

export type Squad = 'sanad' | 'sakhr' | 'haddam' | 'barq' | 'balsam' | 'shoela' | 'watar';
export type Grade = 'perfect' | 'ok' | 'miss';
/** Each soldier under the name of its character. */
export const DEN_SQUAD: Readonly<Record<V6Unit, Squad>> = {
  shieldbearer: 'sanad',
  halberdier: 'sakhr',
  swordsman: 'haddam',
  cavalry: 'barq',
  hakim: 'balsam',
  sapper: 'shoela',
  archer: 'watar',
};

export const DEN_UNIT = Object.fromEntries(Object.entries(DEN_SQUAD).map(([u, s]) => [s, u])) as Readonly<
  Record<Squad, V6Unit>
>;

export type Place = 'road' | 'entry' | 'yard';
export type Spot = 'left' | 'mid' | 'right';
export type Kind = 'tower' | 'ledge' | 'barricade' | 'gate' | 'wall' | 'fence' | 'tent' | 'pen' | 'chief';
/** What a throw is aimed at: the men, the thing itself, or what stands ready on it: the oil, the stones. */
export type Part = 'men' | 'base' | 'load';
/** Volleys from above, stones that roll, and men who run out. */
export type Onset = 'arrows' | 'rocks' | 'charge';
export interface Shape {
  readonly road: 'towers' | 'pass';
  readonly entry: 'gate' | 'fence';
  readonly yard: 'ring' | 'horses';
}

/** What a hand is worth, in every fight in turns. All times are milliseconds. */
export const HAND = {
  guard: {
    /** A tap this long before the blow, or this long after it lands, still counts. */
    perfectBefore: 150,
    okBefore: 380,
    after: 100,
    /** How long the shields stay up, and how long the arms are down after a tap that met nothing. */
    up: 380,
    lock: 850,
    lockMore: 250,
    lockMost: 1350,
    lockGood: 220,
    /** Extra time after the shields closed ranks. */
    braced: 60,
  },
  quality: { perfect: 1, ok: 0.85, miss: 0.5 },
  /** Fallen men whom Sanad gets up with each of his three blows. */
  rally: { perfect: 2.4, ok: 1.8, miss: 1 },
  /** Share of the fallen who can still get up. */
  wounded: 0.8,
  /** How much of a blow falls on whoever stands in front: one made for it, Sanad, another from close by, one from afar. */
  front: { fit: 0.4, sanad: 0.7, close: 1, far: 1.25 },
} as const;

export type DenPlan = readonly (readonly [Kind, Onset, number])[];
/** The three posts of each place: what stands there, how it strikes, and its men in a full den. */
export const DEN_PLANS: Readonly<Record<string, DenPlan>> = {
  towers: [
    ['tower', 'arrows', 9],
    ['barricade', 'charge', 12],
    ['tower', 'arrows', 9],
  ],
  pass: [
    ['ledge', 'rocks', 9],
    ['barricade', 'charge', 12],
    ['ledge', 'rocks', 9],
  ],
  gate: [
    ['tower', 'arrows', 10],
    ['gate', 'charge', 13],
    ['wall', 'rocks', 10],
  ],
  fence: [
    ['fence', 'rocks', 11],
    ['tower', 'arrows', 11],
    ['fence', 'rocks', 11],
  ],
  ring: [
    ['tent', 'arrows', 10],
    ['chief', 'charge', 15],
    ['tent', 'arrows', 10],
  ],
  horses: [
    ['tent', 'arrows', 10],
    ['chief', 'charge', 14],
    ['pen', 'charge', 10],
  ],
};

export const DEN = {
  /** As many as march on any land, shared out over the squads; with less than this share left the army breaks. */
  army: 100,
  breaks: 0.13,
  /**
   * What a den of up to so many bandits is made of, and the turns until the sun is down. `harm` is the share of the
   * losses below that its blows cost: a full den of a hundred is 1, and within a row it goes with the head count.
   */
  sizes: [
    { upTo: 37, of: 25, places: ['yard'], sunset: 10, harm: 0.26, life: 0.7 },
    { upTo: 67, of: 50, places: ['entry', 'yard'], sunset: 14, harm: 0.5, life: 0.9 },
    { upTo: Infinity, of: 100, places: ['road', 'entry', 'yard'], sunset: 18, harm: 1, life: 1 },
  ] as readonly {
    upTo: number;
    of: number;
    places: readonly Place[];
    sunset: number;
    harm: number;
    life: number;
  }[],
  /**
   * How many bandits hold a free land: `first` against a kingdom that has taken fewer than `free` lands, then more
   * with every land, up to a full den at `whole`. A poor land has fewer, a rich one more. `own`: what every kingdom
   * begins with, which it never took. Fitted to the maps of the game (three to seven free lands for each player) and
   * to the armies that march there: fifty or seventy-five men on the first day, a hundred later.
   */
  held: { own: 1, first: 40, free: 2, whole: 6, rich: { poor: 0.85, normal: 1, rich: 1.2 } },
  /** What a post of each place takes before it falls, and the chief. */
  life: { road: 80, entry: 95, yard: 60, chief: 210 },
  /** Share of a blow that reaches the post itself: this much when nobody guards it, less for every man there. */
  cover: { bare: 1.3, man: 0.05, least: 0.3 },
  /** What an army may be made of; `least` is for the page that draws one up. */
  squads: { most: 8, least: 5 },
  /** A squad of this many strikes with the numbers below; a larger one harder, but not by as much as it is larger. */
  squad: 33,
  grow: 0.25,
  /** What a throw at each part does to the post and to the men on it; the load falls on this many more. */
  parts: {
    men: { life: 0.5, men: 1.6 },
    base: { life: 1.3, men: 0.4 },
    load: { life: 0.8, men: 0.7, more: 7 },
  },
  /**
   * Whoever takes aim stands in the open. The spears draw together from the first number to the second in `ripe` ms;
   * meanwhile a volley comes every `every` ms, and one man falls to so many bandits.
   */
  steady: { from: 0.55, to: 1.3, ripe: 2600, first: 650, every: 560, per: 22, tired: 7000 },
  /** The pot burns in the hand: `gain` more for every second. It may burst from `safe` on, and by `last` it has. */
  fuse: { from: 0.45, gain: 0.24, safe: 1900, last: 4800, lost: 7 },
  /** Thrown into the sand. */
  sand: 0.25,
  /** What a full squad with a perfect hand does to a post, and how many men it fells there. */
  power: { sanad: 42, sakhr: 40, haddam: 56, barq: 52, balsam: 0, shoela: 38, watar: 30 },
  kills: { sanad: 5, sakhr: 7, haddam: 5, barq: 8, balsam: 0, shoela: 7, watar: 12 },
  /** Up on a tower or a ledge the ones who fight from close by reach half of them. */
  above: 0.5,
  suits: {
    tower: { sanad: 0.6, sakhr: 1, haddam: 0.9, barq: 0.4, balsam: 0, shoela: 1.3, watar: 0.7 },
    ledge: { sanad: 0.6, sakhr: 1, haddam: 1, barq: 0.4, balsam: 0, shoela: 0.5, watar: 0.7 },
    barricade: { sanad: 1, sakhr: 0.8, haddam: 1.2, barq: 0.5, balsam: 0, shoela: 1.5, watar: 0.5 },
    gate: { sanad: 0.9, sakhr: 0.5, haddam: 1.4, barq: 0.6, balsam: 0, shoela: 0.9, watar: 0.2 },
    wall: { sanad: 1.1, sakhr: 0.6, haddam: 1.2, barq: 0.9, balsam: 0, shoela: 0.3, watar: 0.2 },
    fence: { sanad: 0.8, sakhr: 0.6, haddam: 1, barq: 0.6, balsam: 0, shoela: 1.8, watar: 0.3 },
    tent: { sanad: 0.9, sakhr: 0.9, haddam: 0.9, barq: 1.5, balsam: 0, shoela: 1.8, watar: 0.8 },
    pen: { sanad: 0.9, sakhr: 1.4, haddam: 1, barq: 1.1, balsam: 0, shoela: 1.4, watar: 0.9 },
    chief: { sanad: 1, sakhr: 1, haddam: 1, barq: 1.2, balsam: 0, shoela: 1, watar: 1.2 },
  } satisfies Record<Kind, Record<Squad, number>>,
  /** What burns, and what the fire takes each round until somebody puts it out. */
  burns: ['tower', 'barricade', 'gate', 'fence', 'tent', 'pen'] as readonly Kind[],
  burn: { perfect: { turns: 3, hit: 20 }, ok: { turns: 2, hit: 15 }, men: 2 },
  /** Boiling oil over the gate, for as long as this many stand up there. */
  oil: { from: 7, lost: 8 },
  /** Men who hide behind a post that looks empty: what a squad loses that runs into them. */
  ambush: 12,
  /** A blow scares them when it takes this share of a post, or this many men. */
  scare: { life: 0.14, men: 4 },
  /** How many run to a post in danger, and with water to a fire. */
  run: 7,
  water: 5,
  /** A post with fewer than this sends nobody away; with fewer than `least` it does not strike. */
  spare: 5,
  least: 3,
  /** From the way in on, a second post strikes in the same turn while this many stand there. */
  crowd: 11,
  /** How likely they only pretend to run, for every time they were tricked before. */
  bluff: { each: 0.4, first: 0.15, most: 0.8 },
  /** Against a squad that struck twice in a row. */
  ready: 0.6,
  /** Men lost to one blow that nobody stopped, thrown by this many bandits; fewer or more change it. */
  blow: { arrows: 12, rocks: 24, charge: 26 },
  crew: { men: 10, chief: 5, least: 0.65, most: 1.4 },
  /** The ones who strike second do so with less behind it. */
  second: 0.5,
  /** Share of a blow that a half-good guard lets through, and a perfect one of a squad that is not made for it. */
  through: { ok: 0.5, perfect: 0.45 },
  /** Whom each of them suits, in front. */
  fits: { arrows: 'sanad', rocks: 'haddam', charge: 'sakhr' },
  /** Those who got away and stand with the others in the next place. */
  joins: 0.34,
  /** The fallen who get up while the army moves on. */
  rest: 18,
  /** While Balsam lives, so many get up after each of the player's turns. */
  nurse: 9,
  /** So many call for Balsam's hand in one turn. */
  tend: 18,
  /** The fallen Sanad gets up, for each one he would in a squad of twenty; riders caught in a slow charge. */
  rally: 1.6,
  swatted: 4,
  /** Rounds in the yard until the horses are saddled and the chief is gone. */
  flee: 9,
  tell: { arrows: 680, rocks: 760, charge: 720 },
  /** What each soldier level over the first adds to a squad's blows and to what it stands. */
  level: 0.05,
} as const;
