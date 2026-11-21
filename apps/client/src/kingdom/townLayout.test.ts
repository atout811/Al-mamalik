import { describe, expect, it } from 'vitest';
import { BUILDING_SLOTS, GRID } from '@mamalik/shared';
import {
  at,
  cellAt,
  cellCentre,
  CELL,
  doorOf,
  houseCount,
  lookFor,
  PAD,
  paradeSpot,
  PLAZA,
  soldiersFor,
  WORLD_PX,
} from './townLayout.ts';

describe('town grid', () => {
  it('maps cells to world points and back', () => {
    expect(at(0, 0)).toEqual([PAD * CELL, PAD * CELL]);
    const [x, y] = cellCentre(7, 12);
    expect(cellAt(x, y)).toEqual({ col: 7, row: 12 });
    expect(cellAt(1, 1)).toBeNull();
    expect(cellAt(WORLD_PX - 1, WORLD_PX - 1)).toBeNull();
    expect(WORLD_PX).toBe((GRID + PAD * 2) * CELL);
  });
});

describe('what each slot shows', () => {
  it('shows nothing for an empty plot and something for every slot once built', () => {
    for (const [type, slot] of Object.entries(BUILDING_SLOTS)) {
      expect(lookFor(type, 0, slot.size)).toBeNull();
      const look = lookFor(type, 1, slot.size);
      expect(look?.pieces.length, type).toBeGreaterThan(0);
      for (const p of look?.pieces ?? []) {
        // every foot point stays inside its slot, so a building never stands on its neighbour
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(slot.size);
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(slot.size);
        expect(p.scale).toBeGreaterThan(0);
      }
    }
  });

  it('grows the houses with the level', () => {
    expect([1, 2, 3, 5, 6, 10].map(houseCount)).toEqual([1, 1, 2, 2, 3, 3]);
    expect(lookFor('houses', 6, 3)?.pieces).toHaveLength(3);
  });

  it('gives a door to every slot, south of the building', () => {
    for (const [type, slot] of Object.entries(BUILDING_SLOTS)) {
      const door = doorOf(type);
      expect(door?.[1]).toBeGreaterThan(slot.row + slot.size);
    }
    expect(doorOf('nowhere')).toBeNull();
  });
});

describe('soldiers on the plaza', () => {
  it('shows one soldier per ten troops, between one and the cap', () => {
    expect([0, 1, 10, 11, 35, 500].map((n) => soldiersFor(n))).toEqual([0, 1, 1, 2, 4, 4]);
    expect(soldiersFor(500, 8)).toBe(8);
  });

  it('places parade spots inside the plaza', () => {
    for (let i = 0; i < 12; i++) {
      const [c, r] = paradeSpot(i, 12);
      expect(c).toBeGreaterThanOrEqual(PLAZA.left);
      expect(c).toBeLessThanOrEqual(PLAZA.right);
      expect(r).toBeGreaterThanOrEqual(PLAZA.top);
    }
  });
});
