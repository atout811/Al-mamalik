/**
 * The four powers of a kingdom (owner's idea 2026-12-31): each is won at the end of a corridor and kept until the season
 * ends. One in a battle, once. Only seasons with `config.powers` have them. The numbers were measured with attackers led
 * by the computer, not yet by people.
 */
export const POWER_IDS = ['storm', 'dome', 'reaper', 'net'] as const;
export type PowerId = (typeof POWER_IDS)[number];

/** In the assault. The attacker calls his by hand; the owner's stands in his plan and works by itself. */
export const ASSAULT_POWER = {
  /** The ground is lit, then a bolt falls on every enemy in it. */
  storm: { wide: 13, warn: 1200, hurt: 25, daze: 1000 },
  /** Nothing hurts those who stand in it. The owner's is over the flag, and the flag is not taken meanwhile. */
  dome: { attack: { wide: 15, ms: 4000 }, defence: { wide: 18, ms: 9000, near: 24 } },
  /** The first squad the enemy loses gets up on this side, with this share of its health, until the battle ends. */
  reaper: { attack: 0.45, defence: 0.3, daze: 800 },
  /** Whoever is caught stands still. The owner's is one more trap nobody sees. */
  net: {
    wide: 13,
    attack: { warn: 500, hurt: 25, daze: 6000 },
    /** It waits until somebody is this near, so that those behind him are caught too. */
    defence: { near: 7.5, warn: 0, hurt: 35, daze: 5000 },
  },
} as const;

/** In a den, where only the player has one: once, in his own turn and before his blow, which he keeps. */
export const DEN_POWER = {
  /** On a post: what it takes off the post, and the share of its men who fall. */
  storm: { life: 0.1, men: 0.2 },
  /** Their next blows hurt nobody. */
  dome: {},
  /** The first post that falls gives him this many, against a full den. They stand in front of everybody. */
  reaper: { men: 14 },
  /** The men of a post are caught: they do not strike, nobody guards it against his next blow, and twice as many fall to it. */
  net: {},
} as const;

/**
 * The corridors that end in them: five fights, the last with the beast that guards the power. They are paid with the tries
 * of the camps. The fights themselves are in `corridors.ts`.
 */
export const CORRIDOR = {
  stages: 5,
  /** After this one the power may be tried in one battle. */
  trialAfter: 3,
  /** Corridors whose fights exist. A season says which of them it opens (`corridorsOf`); the others are shown as closed. */
  built: ['storm', 'dome', 'reaper', 'net'] as readonly PowerId[],
  /** What a season has that does not say. */
  first: ['storm'] as readonly PowerId[],
  /** What each stage takes; a fight that was lost takes one, whatever it was. */
  tries: [1, 1, 2, 2, 2],
  /** A stage pays this share of what a camp pays for as many tries. */
  pays: 0.6,
  /**
   * The day of the season each stage opens on, so that every day has something new and a power is won in the middle of
   * the week (owner, 2027-01-01). Whoever comes late finds open all that he missed.
   */
  opensOn: [1, 1, 2, 2, 3],
  /** Doors to a stage: three kinds, of which a kingdom finds two. The first stage and the beast have one way in. */
  doors: {
    /** Harder blows, and a try less; where there is only one to pay, a larger prize. */
    risk: { harm: 1.45, pays: 1.5 },
    /** All of the prize in what the kingdom is shortest of. */
    need: {},
    /** The character it has raised the most fights as if it stood this many levels higher. */
    hero: { levels: 4 },
  },
} as const;
export type DoorKind = keyof typeof CORRIDOR.doors;
