/**
 * Numbers of the assault (owner decisions 2026-12-30 and 31): the battle an attacker plays by hand on land its owner
 * prepared. Only seasons with `config.assault` use them. Measured with attackers led by the computer, not yet by people.
 */
import type { RanksCounter } from './countersRanks.ts';
import type { V6xTerrain, V6xType } from './battleSimHex.ts';

/** Raise it with every change here or in `battle/assault/`: a stored battle is played again only by the rules it had. */
export const ASSAULT_VERSION = 105;

export const ASSAULT_SEASON = {
  /** The army stands at the border this long for its owner, then attacks by itself. Real time at every season speed. */
  waitMs: 60 * 60_000,
  /** From opening the battle to its last word: the battle is two minutes, the rest is for looking at the land. */
  openMs: 10 * 60_000,
  /** An army that comes near the end of the season waits less. */
  beforeEndMs: 10 * 60_000,
} as const;

/** What an owner has to build with. Each fort level lays one more wall piece, in the order he chose. */
export const ASSAULT_PIECES = { walls: 10, traps: 2, fort: 3 } as const;
export const ASSAULT_MOST = { men: 100, squads: 7 } as const;
/** An army that goes home without the land loses this share of the men who still stand: half (owner decision 2026-12-31). */
export const ASSAULT_RETREAT = 0.5;
/** Health and blows of each soldier level over the first. */
export const ASSAULT_LEVEL = 0.05;

/** What each land does to each soldier, on both sides alike. */
export const ASSAULT_LAND: Readonly<
  Record<
    V6xTerrain,
    Readonly<
      Partial<Record<V6xType, { readonly might?: number; readonly speed?: number; readonly range?: number }>>
    >
  >
> = {
  plain: { cavalry: { might: 1.15 }, hakim: { might: 1.15 } },
  forest: { swordsman: { might: 1.12 }, archer: { might: 0.85 }, cavalry: { might: 0.85, speed: 0.85 } },
  mountain: { archer: { might: 1.08, range: 1.12 }, swordsman: { might: 0.9, speed: 0.9 } },
  river: { halberdier: { might: 1.15 }, cavalry: { might: 0.9, speed: 0.85 } },
};

export const ASSAULT_TUNE = {
  stepMs: 50,
  limit: 120_000,
  /** Between two drops. */
  gap: 600,
  melee: 11,
  /** Room between two squads of one side, and between enemies: they fight along a line, not in a heap. */
  room: { friends: 13, pass: 7, foes: 9.5 },
  /** Seconds beside it to break or take each; Haddam works faster. */
  take: { wall: 8, gate: 5, tower: 6, flag: 6 },
  swordsman: 2.4,
  /** From the middle of a wall's cell to the squad that breaks it. */
  arm: 17,
  near: 12,
  nearTower: 18,
  /** A squad dropped this near the tower's column goes for the tower first. */
  column: 20,
  contest: 15,
  /** The flag is held only with no guard this near. */
  flagClear: 22,
  tower: { range: 35, every: 900, hurt: 11, turned: 0.55 },
  trap: { reach: 7.5, hurt: 34, riders: 1.4, daze: 1500 },
  /** Men who burn already burn little more: pots on the same squad within `again` do this `share`. */
  pot: { every: 2000, hurt: 8, wide: 12, again: 1900, share: 0.25 },
  charge: { run: 16, hurt: 24 },
  /** Guards leave their post for an attacker beyond this line, this far on foot. */
  alarm: { from: 40, flag: 56, far: 78 },
  /** All blows are this strong: lower makes a longer fight. */
  pace: 0.6,
  skill: {
    /** Shields up: arrows, the tower and fire do this much, to him and to those beside him. */
    shieldbearer: { ms: 6000, near: 16, share: 0.3 },
    /** One wall or gate falls at once; with none near, a blow on all around. */
    swordsman: { reach: 21, hurt: 26, wide: 14 },
    halberdier: { ms: 6000, share: 0.4, might: 1.6 },
    cavalry: { ms: 3500, speed: 1.7, charge: 2.2 },
    archer: { reach: 38, hurt: 20, wide: 13 },
    hakim: { near: 26, part: 0.3 },
    /** The ground burns where his target stands. */
    sapper: { reach: 32, ms: 5000, hurt: 5, wide: 13 },
    /** Fewer men than this fire a weaker skill. */
    full: 12,
  },
} as const;

export const ASSAULT_KINDS: Record<
  V6xType,
  {
    hp: number;
    dps: number;
    speed: number;
    range: number;
    sees: number;
    versus: Partial<Record<V6xType, number>>;
  }
> = {
  shieldbearer: { hp: 145, dps: 4.5, speed: 6.5, range: 0, sees: 17, versus: { cavalry: 1.2 } },
  swordsman: {
    hp: 110,
    dps: 11.5,
    speed: 7.5,
    range: 0,
    sees: 14,
    versus: { shieldbearer: 1.3, halberdier: 1.25 },
  },
  halberdier: { hp: 120, dps: 9, speed: 7, range: 0, sees: 17, versus: { cavalry: 2.1 } },
  cavalry: {
    hp: 105,
    dps: 9.5,
    speed: 14,
    range: 0,
    sees: 16,
    versus: { archer: 1.7, sapper: 1.7, hakim: 1.7, shieldbearer: 0.7 },
  },
  archer: { hp: 68, dps: 7, speed: 7, range: 28, sees: 28, versus: { shieldbearer: 0.45, swordsman: 1.2 } },
  sapper: { hp: 70, dps: 2, speed: 6.5, range: 23, sees: 23, versus: {} },
  hakim: { hp: 75, dps: 1, speed: 7, range: 17, sees: 0, versus: {} },
};

/**
 * Who beats whom in the assault, as shown to players: the same number of men, one kind against one kind on bare land.
 * Measured, not wished for; `counters.test.ts` measures it again.
 */
export const ASSAULT_COUNTERS: Readonly<Record<V6xType, RanksCounter>> = {
  shieldbearer: { beats: ['archer'], losesTo: ['swordsman', 'halberdier'] },
  swordsman: { beats: ['shieldbearer', 'halberdier'], losesTo: ['cavalry'] },
  halberdier: { beats: ['cavalry', 'shieldbearer'], losesTo: ['swordsman'] },
  cavalry: { beats: ['archer', 'sapper', 'swordsman'], losesTo: ['halberdier'] },
  archer: { beats: [], losesTo: ['cavalry', 'shieldbearer'] },
  sapper: { beats: [], losesTo: ['cavalry', 'swordsman'] },
  hakim: { beats: [], losesTo: ['cavalry'] },
};
