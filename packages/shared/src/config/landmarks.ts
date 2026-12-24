/**
 * Scarce landmarks (owner decision 2026-12-22, trial): one castle in the middle of the map and, for even player
 * counts, identical towers in the gaps between neighbours. Only seasons whose config has `landmarks: true` use
 * them; there they replace the old "key site" hold. Change the numbers here, never in the logic.
 */
export const LANDMARK_KINDS = ['castle', 'tower'] as const;
export type LandmarkKind = (typeof LANDMARK_KINDS)[number];

export const CASTLE_POWERS = ['lighthouse', 'market', 'post'] as const;
/** lighthouse = see every attack on the road; market = a cut of the others' purchases; post = faster attacks. */
export type CastlePower = (typeof CASTLE_POWERS)[number];

/** Arabic names, as cards, reports and the journal write them. */
export const LANDMARK_AR: Readonly<Record<LandmarkKind, string>> = { castle: 'القلعة', tower: 'برج' };
export const CASTLE_POWER_AR: Readonly<Record<CastlePower, string>> = {
  lighthouse: 'المنارة',
  market: 'السوق',
  post: 'البريد',
};

export const LANDMARKS = {
  /** Towers by player count. A count that is not here gets the castle only: no fair spots exist for it. */
  towersByPlayers: { 4: 2, 6: 3, 8: 4 } as Readonly<Record<number, number>>,
  /** Points for holding at the nightly reading (`SCORE_V6.holdHour`). */
  points: { castle: 12, tower: 8 } as Readonly<Record<LandmarkKind, number>>,
  /** Share of its points the best, second, … landmark of one player pays; past the list it pays nothing. */
  rankShare: [1, 0.5] as readonly number[],
  /** A leader far enough ahead at the reading gets this share of the landmark points; everyone else gets them in full. */
  leaderShare: 0.5,
  /** Points ahead of second place from which `leaderShare` applies. A smaller lead costs nothing. */
  leaderGap: 40,
  /** The season's last reading, at its very end, counts this many times. */
  finalNightMultiplier: 2,
  /** A landmark pays only if held for this long before the reading. */
  minHeldHours: 3,
  /** Seasons without an `eraPlan`: the castle cannot be attacked before this era opens. Others: `EraPlan.castleAt`. */
  castleOpensEra: 2,
  /** Soldiers guarding a landmark nobody took yet. */
  guards: { castle: 90, tower: 80 } as Readonly<Record<LandmarkKind, number>>,
  /** Gold share of every purchase by another kingdom, and the most one day can bring. */
  market: { share: 0.1, dailyCap: 100 },
  /** Attack travel speed with the post power (attacks on players keep their minimum warning). */
  postSpeed: 1.2,
  /** How many variants of a map seed to try until every player is equally far from the towers. */
  mapTries: 40,
} as const;
