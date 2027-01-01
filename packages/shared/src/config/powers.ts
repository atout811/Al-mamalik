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
