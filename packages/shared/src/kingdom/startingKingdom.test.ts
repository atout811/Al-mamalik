import { describe, expect, it } from 'vitest';
import { RESOURCE_IDS, STARTING_RESOURCES } from '../config/resources.ts';
import { currentAmount } from '../resources/currentAmount.ts';
import { startingKingdom } from './startingKingdom.ts';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 10, 23, 7);

describe('startingKingdom', () => {
  it('starts with the configured stock for every resource', () => {
    const k = startingKingdom(START + HOUR, START);
    for (const id of RESOURCE_IDS) expect(k.resources[id].amount).toBe(STARTING_RESOURCES[id]);
  });

  it('caps are never below starting stock', () => {
    const k = startingKingdom(START, START);
    for (const id of RESOURCE_IDS) expect(k.resources[id].cap).toBeGreaterThanOrEqual(k.resources[id].amount);
  });

  it('joining before the season starts earns nothing until it starts', () => {
    const joinedAt = START - 48 * HOUR;
    const k = startingKingdom(joinedAt, START);
    expect(k.resources.food.updatedAt).toBe(START);
    expect(currentAmount(k.resources.food, START)).toBe(STARTING_RESOURCES.food);
    expect(currentAmount(k.resources.food, START + HOUR)).toBeGreaterThan(STARTING_RESOURCES.food);
  });

  it('joining late starts the clock at the join time', () => {
    const k = startingKingdom(START + 5 * HOUR, START);
    expect(k.resources.wood.updatedAt).toBe(START + 5 * HOUR);
  });

  it('starts with a level-1 castle', () => {
    expect(startingKingdom(START, START).capitalBuildings).toEqual([{ type: 'castle', level: 1 }]);
  });
});
