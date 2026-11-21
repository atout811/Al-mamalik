/** First-pass diplomacy and merchant balance for playtest round 1. */
export const DIPLOMACY = {
  pactHours: { min: 12, max: 168, default: 48 },
  offerHours: 24,
  noticeHours: 12,
  /** Both sides get a push this many game hours before an active pact ends. */
  endWarningHours: 6,
  betrayalHours: 72,
  pactGold: 20,
  betrayalCostMultiplier: 2,
  satisfactionLoss: 20,
  caravanSpeed: 1.5,
  raidChance: 0.15,
  maxOpenOffers: 5,
  maxQuantity: 10_000,
} as const;

export const MERCHANT_INPUTS = ['food', 'wood', 'stone'] as const;
export const MERCHANT_OUTPUTS = ['gold', 'iron'] as const;

export const MERCHANT = {
  unitsPerLot: 100,
  grossPerLot: { gold: 25, iron: 15 },
  feePct: 20,
  maxLots: 100,
} as const;
