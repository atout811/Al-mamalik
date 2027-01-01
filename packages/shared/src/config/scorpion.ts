/**
 * Numbers of the scorpion, fought in turns and by hand (owner decisions 2026-12-31 and 2027-01-01). She raises the limb
 * she will strike with; coats come off layer by layer, each kind to its own weapons. All times are milliseconds.
 * Measured with hands made of numbers, and played by the friends on the trial page with three squads of twenty.
 */
import { HAND } from './den.ts';

/** Raise it with every change here or in `battle/scorpion/`: a fight kept on the phone goes on only by the same rules. */
export const SCORPION_VERSION = 1;

/** What she strikes with, and what can be stripped and broken. */
export type Limb = 'tail' | 'claws' | 'belly';
export type Coat = 'stone' | 'fur' | 'thorn';
export type AttackKind = 'sting' | 'claw' | 'dive';

/** Who goes out to her in a season: a hundred men as on any march, one squad of each kind the player likes. */
export const HUNT = {
  army: 100,
  least: 5,
  /** What an even army of three has in a squad, and how much more a larger one tells. */
  squad: 33,
  grow: 0.4,
  /** There is only so much room around her: past this a larger squad strikes no harder. */
  most: 1.1,
} as const;

/** How many squads come along on the trial page. */
export const PICKS = 3;

export const DUEL = {
  health: 700,
  /** Her turns until the sun is down. */
  sunset: 14,
  men: 20,
  /** Fewer than this in all: the army breaks. */
  breaks: 8,
  /** She rages below this share of her health. */
  rageAt: 0.45,
  guard: HAND.guard,
  /** Men lost to one blow that nobody stopped. */
  blow: { sting: 14, claw: 7, dive: 16 },
  okShare: 0.45,
  /** Whom each attack suits, and how much of a blow falls on whoever stands in front. */
  front: {
    fits: { sting: 'sanad', claw: 'haddam', dive: 'sakhr' },
    fit: 0.4,
    sanad: 0.7,
    close: 1,
    far: 1.25,
    /** Share of it that gets through even a perfect guard when the front line is not made for it. */
    leak: 0.2,
  },
  /** Share of the fallen who can still get up. */
  wounded: HAND.wounded,
  /** While Balsam lives, so many get up after each of the player's turns. */
  nurse: 4,
  /** Layers of each coat, and what the squads take off with a perfect hand. */
  coats: {
    layers: { stone: 3, fur: 2, thorn: 2 },
    off: {
      sanad: { stone: 1, fur: 0, thorn: 0 },
      sakhr: { stone: 1, fur: 1, thorn: 2 },
      haddam: { stone: 3, fur: 1, thorn: 0 },
      barq: { stone: 1, fur: 1, thorn: 0 },
      balsam: { stone: 0, fur: 0, thorn: 0 },
      shoela: { stone: 0, fur: 3, thorn: 1 },
      watar: { stone: 0, fur: 1, thorn: 3 },
    },
    /** Share of a blow that goes through a coat, and through the coat of a limb that is held. */
    through: 0.3,
    held: 0.6,
  },
  /** What a bare limb takes before it is off for good. */
  limb: 230,
  /** Time from the sign that a blow is coming to the blow itself: a ring closes on the shields all that while. */
  tell: { sting: 700, left: 740, right: 620, dive: 760 },
  /** What is left of it when she rages. */
  rush: 0.8,
  strike: {
    sanad: 3,
    watar: 4.1,
    haddam: 4.2,
    sakhr: 4,
    barq: 4.2,
    shoela: 2.4,
    balsam: 0,
    quality: HAND.quality,
    /** On a limb that was caught; the horses make the most of it. */
    open: 1.6,
    openBarq: 2,
    rally: HAND.rally,
    /** Fire that stays on her: how many of her turns, and what it takes each time from a full squad. */
    burn: { perfect: { turns: 3, hit: 22 }, ok: { turns: 2, hit: 16 } },
    /** Riders she catches when they come too slowly. */
    swatted: 2,
  },
  beat: { perfect: 95, ok: 190 },
  /** Drawing the bow; then a ring closes on her chest, and the fingers let go as it shuts. */
  bow: { full: 800, tired: 5200, ring: 660, perfect: 110, late: 130, ok: 260 },
  /** How near the gold mark on her is a perfect throw (anywhere else on her is a fair one), and how long an arm holds. */
  spear: { mark: 24, tired: 6000 },
  pot: { perfect: 30, flight: 620, tired: 7000 },
  /** The gallop: what a tap adds, what is lost in a second, how fast is fast. Then hands off, and one tap as they hit. */
  ride: {
    run: 2000,
    tap: 0.13,
    slack: 0.16,
    perfect: 0.8,
    ok: 0.45,
    dash: 1100,
    grace: 380,
    hit: { perfect: 110, ok: 230 },
  },
  /** One wounded man after another calls, each for this long. */
  tend: { every: 230, stay: 800, most: 12 },
} as const;
