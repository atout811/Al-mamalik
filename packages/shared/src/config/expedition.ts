/**
 * The expedition of a season with `config.activeEconomy` (ECO-03; numbers accepted by the owner as a start, 2027-01-01):
 * once a day some soldiers leave for eight hours and come back with a chest. Made for who plays in the evening.
 */
import type { StockCost } from './economy.ts';

export const EXPEDITION_ROADS = ['safe', 'risky'] as const;
export type ExpeditionRoad = (typeof EXPEDITION_ROADS)[number];
export const FINDS = ['plain', 'good', 'treasure'] as const;
export type Find = (typeof FINDS)[number];

export const EXPEDITION = {
  hours: 8,
  everyHours: 24,
  roads: {
    safe: {
      soldiers: 40,
      /** Share of them who never come back. */
      dies: 0,
      costs: { food: 300, gold: 100 },
      /** `pays`: how many of the camps' prizes of the hour they left. The chances add up to 1. */
      finds: {
        plain: { chance: 0.75, pays: 1.5 },
        good: { chance: 0.2, pays: 3 },
        treasure: { chance: 0.05, pays: 8 },
      },
    },
    risky: {
      soldiers: 60,
      dies: 0.15,
      costs: { food: 450, gold: 150 },
      finds: {
        plain: { chance: 0.5, pays: 2 },
        good: { chance: 0.35, pays: 5 },
        treasure: { chance: 0.15, pays: 10 },
      },
    },
  } satisfies Record<
    ExpeditionRoad,
    {
      soldiers: number;
      dies: number;
      costs: StockCost;
      finds: Record<Find, { chance: number; pays: number }>;
    }
  >,
} as const;
