/**
 * Resources that come from playing (ECO-03; numbers accepted by the owner as a start, 2027-01-01). Buildings give half,
 * soldiers cost a third, the storehouse waits a whole day, and what a player wins never goes to waste: it waits in a chest.
 * Only for seasons with `config.activeEconomy`.
 */
import type { StockCost } from './economy.ts';

export const ACTIVE_ECONOMY = {
  /** Of what buildings make, and of what soldiers eat and are paid. */
  production: 0.5,
  upkeep: 0.35,
  /** Twice the hours at half the output: as many units as before. */
  stockpile: { hours: 24, storehouseHoursPerLevel: 4, minCap: 1500, storehouseFloorPerLevel: 250 },
  upgrades: {
    /** Against the first step, in each kind's own mix. */
    third: 5,
    fourth: { food: 1500, wood: 1500, stone: 1500, iron: 1400, gold: 1100 } satisfies StockCost,
  },
  loot: {
    /** Every soldier who comes home carries this much. */
    perSoldier: 15,
    /** All raiders together take no more than this from one kingdom in so many hours. */
    victimMax: 3000,
    victimHours: 24,
    /** Of a land nobody guards, or of a player who has not opened the game for so long. */
    easy: 0.5,
    absentHours: 24,
  },
  /** How long a chest waits. */
  chestHours: 24,
} as const;
