import { MAX_SEASON_PLAYERS } from './map.ts';

/** First-pass diplomacy and merchant balance for playtest round 1. */
export const DIPLOMACY = {
  pactHours: { min: 12, max: 168, default: 48 },
  offerHours: 24,
  offerReminderHours: 6,
  keptPactGoldReward: 5,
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

export const FULL_ALLIANCE_CAP = [
  { maxPlayers: 5, cap: 2 },
  { maxPlayers: 14, cap: 3 },
  { maxPlayers: MAX_SEASON_PLAYERS, cap: 4 },
] as const;
export const fullAllianceCap = (players: number): number =>
  FULL_ALLIANCE_CAP.find((rule) => players <= rule.maxPlayers)?.cap ?? FULL_ALLIANCE_CAP[2].cap;
