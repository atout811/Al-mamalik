/**
 * The scorpion «أم العقارب», fought live (trial page only, `?beast=1`; not a season rule). Her first phase: four squads
 * led by hand against one body whose blows are all announced. First-pass numbers, owner's direction of 2026-12-25.
 */
import type { V6xType } from './battleSimHex.ts';

export interface BeastSkillDef {
  readonly nameAr: string;
  /** What it does, never when to use it. */
  readonly hintAr: string;
  /** Ticks it lasts; 0 = at once. */
  readonly lasts: number;
  /** Ticks from its use until it can be used again. */
  readonly again: number;
}

export const BEAST = {
  tickMs: 100,
  /** A minute and a half. */
  maxTicks: 900,
  volleyEveryTicks: 8,
  seedVariance: 0.04,
  squads: 4,
  menPerSquad: 25,
  rows: 4,
  /** Tries kept for a player in the trial. The hours between them are not built. */
  tries: 3,
  /**
   * The event around the fight. The omen, the hour, a try every 1 hour (changed from 2 hours on 2026-12-26), health
   * that follows the number of active players and learns from the group, and half of the taken lands are the owner's.
   * The other numbers are proposals (turnout model in `docs/progress.md`).
   */
  event: {
    opensAt: 22,
    omenHours: 3,
    hours: 24,
    everyHours: 1,
    healthPerPlayer: 50_000,
    /** Active: had the game open this long before she appears. */
    activeHours: 24,
    minPlayers: 2,
    /** A fight begun before the end may still be finished. */
    graceMinutes: 3,
    /** How long the map tells how it ended. */
    afterHours: 24,
    /** What she learns from one event to the next: the least and most in one step, and over all. */
    learn: { stepMin: 0.6, stepMax: 1.5, min: 0.4, max: 3 },
    /** For everybody who hurt her, if she falls: this times his share of an average fighter's damage. */
    reward: { food: 450, wood: 600, stone: 375, iron: 300, gold: 225 },
    rewardShare: { min: 0.5, max: 2 },
  },
  /** Sanad's lesson: nobody falls, she strikes only when told to, and a warning lasts longer. */
  lesson: { windup: 45, again: 30 },
  /** Her health in the first phase, for one player with `tries` tries. */
  health: 60_000,
  /** Where she sits on the 400×540 field, and how far her body reaches. */
  home: { x: 200, y: 118 },
  body: { front: 76, side: 88 },
  /** Squads led by hand move faster than in an ordinary battle, so a warning leaves time to act. */
  pace: 2.6,
  /** Times that, for a squad told to run (wings trial only). */
  run: 1.6,
  /** Quiet ticks before her first blow, and the least and most between two. */
  mind: { first: 34, gapMin: 14, gapMax: 26 },
  /** One round of blows, shuffled every time so that seconds cannot be counted. */
  bag: ['sweep', 'sting', 'dive', 'sting', 'sweep', 'sting', 'brood'] as readonly BeastBlow[],
  /** The claws close over everything before and beside her. Nobody there: stones on the nearest squad. */
  sweep: {
    windup: 22,
    halfWidth: 150,
    above: 20,
    depth: 50,
    perMan: 40,
    wall: 0.2,
    covered: 0.55,
    cover: 78,
  },
  stones: { windup: 22, radius: 46, perMan: 34, wall: 0.25 },
  /** A blow on the marked spot. `full` from its middle everybody is hit, at `radius` nobody. */
  sting: {
    windup: 24,
    full: 14,
    radius: 50,
    perMan: 48,
    wall: 0.15,
    poison: 26,
    poisonVolleys: 6,
    /** Ticks in the ground: struck a raised wall, struck shields that were not ready, struck anything else. */
    stuck: 46,
    tug: 12,
    free: 4,
  },
  dive: {
    under: 26,
    out: 20,
    back: 10,
    full: 20,
    radius: 66,
    perMan: 50,
    /** Planted spears where she comes up. */
    guard: { unit: 'halberdier' as V6xType, share: 0.25, stun: 16, tug: 6 },
  },
  brood: { men: 10, hp: 42, power: 6, speed: 3.6, reach: 26, y: 300 },
  /** Share of a blow that goes through her shell, closed and open. */
  shell: { closed: 0.16, arrow: 0.08, axe: 0.28, open: 3.6 },
  shellBreaker: 'swordsman' as V6xType,
  /** Files of soldiers that find room in front of her and at each side. */
  room: { front: 16, side: 8 },
  /** What each kind is worth against her, on top of its power in ordinary battles. */
  versus: {
    shieldbearer: 0.35,
    halberdier: 0.8,
    archer: 1,
    cavalry: 1,
    swordsman: 1,
    sapper: 0.75,
    hakim: 0,
  } as Readonly<Record<V6xType, number>>,
  skills: {
    shieldbearer: { nameAr: 'قفل الدروع', hintAr: 'يقفوا مكانهم ورا دروعهم', lasts: 36, again: 110 },
    halberdier: { nameAr: 'غرس الرماح', hintAr: 'يثبتوا ورماحهم في الأرض', lasts: 36, again: 110 },
    cavalry: { nameAr: 'انقضاض', hintAr: 'اسحب من الزرار لخط الجري، وأول ضربة قوية', lasts: 40, again: 140 },
    swordsman: { nameAr: 'كسر الدرع', hintAr: 'ضربهم يعدّي من الدرع شوية', lasts: 40, again: 140 },
    archer: { nameAr: 'رشقة', hintAr: 'اسحب من الزرار للمكان اللي السهام تنزل فيه', lasts: 8, again: 120 },
    sapper: { nameAr: 'ولّع الأرض', hintAr: 'اسحب من الزرار للمكان اللي يولع', lasts: 60, again: 140 },
    hakim: { nameAr: 'ترياق', hintAr: 'اسحب من الزرار على الفرقة اللي تتعالج', lasts: 0, again: 110 },
  } as Readonly<Record<V6xType, BeastSkillDef>>,
  /** `trample`: what a group of young takes each tick under the hooves. */
  charge: { speed: 2, mult: 6, trample: 80 },
  breaker: { closed: 1, open: 1.4 },
  /** One volley worth `mult` that comes down on a place; it lands when the skill's time is up. */
  rain: { mult: 4, radius: 50, brood: 0.5 },
  fire: {
    radius: 52,
    reach: 190,
    ahead: 70,
    perTick: 14,
    /** On her, before the shell takes its share. */ her: 30,
  },
  cure: { radius: 150, /** How close to a squad the finger must be. */ pick: 70, perMan: 16, over: 1.2 },
  heal: 1.8,
} as const;

export type BeastBlow = 'sweep' | 'sting' | 'dive' | 'brood';
