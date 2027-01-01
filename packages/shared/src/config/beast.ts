/**
 * Numbers of the monster's visit to a season: when she comes, how much one room has to take off her, and what the end
 * brings. The fight itself is in `config/scorpion.ts`. Only seasons with `config.beasts` get visits on their own.
 */
export const BEAST = {
  /** The days of a season a monster appears on, at this hour in Cairo (owner decision 2027-01-01). */
  days: [3, 5],
  opensAt: 20,
  omenHours: 3,
  hours: 24,
  /** One try every so many hours; whoever stays away finds so many waiting. */
  everyHours: 1,
  stored: 4,
  /** Two fights of an ordinary hand (owner decision 2027-01-01): one day is short and losing is dear. */
  healthPerPlayer: 1200,
  /** Active: had the game open this long before she appears. */
  activeHours: 24,
  minPlayers: 2,
  /** A fight begun before the end may still be finished: it takes seven or eight minutes. */
  graceMinutes: 10,
  /** How long the map tells how it ended. */
  afterHours: 24,
  /**
   * What is learnt from one event to the next: the least and most in one step, and over all. After a loss the next one
   * has `eased` of what the room did take off (owner decision 2027-01-01: a good first day must not doom the second).
   */
  learn: { stepMin: 0.6, stepMax: 1.15, eased: 0.8, min: 0.4, max: 3 },
  /** Share of the taken lands lost if she stays: from whoever never hurt her, down to whoever did his part of it. */
  loss: { most: 0.5, least: 0.1 },
  /** For everybody who hurt her, if she falls: this times his share of an average fighter's damage. */
  reward: { food: 450, wood: 600, stone: 375, iron: 300, gold: 225 },
  rewardShare: { min: 0.5, max: 2 },
} as const;
