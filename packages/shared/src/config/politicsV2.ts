export const ABSENCE_SHIELD = { blockHours: 24, seasonHours: 48 } as const;
export const SCOUT = { cost: 40, cooldownHours: 6, rounding: 10 } as const;
export const NON_AGGRESSION = {
  durations: [24, 48, 72],
  proposalHours: 12,
  noticeHours: 12,
  markHours: 72,
} as const;

export const ALLIANCES = { maxDefensiveAllies: 2, maxFullGroup: 3 } as const;
