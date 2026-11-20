import { describe, expect, it } from 'vitest';
import { BUILDING_IDS } from '@mamalik/shared';
import { BUILDING_COLOURS, GRID, layoutCapital } from './layout.ts';

const all = BUILDING_IDS.map((type) => ({ regionId: 'c', type, level: 1 }));

describe('layoutCapital', () => {
  it('places only capital buildings of level >= 1', () => {
    const out = layoutCapital(
      [
        { regionId: 'c', type: 'castle', level: 1 },
        { regionId: 'x', type: 'houses', level: 3 },
        { regionId: 'c', type: 'farm', level: 0 },
      ],
      'c',
    );
    expect(out.map((p) => p.type)).toEqual(['castle']);
    expect(layoutCapital(all, null)).toEqual([]);
  });

  it('keeps every building inside the grid, without overlaps', () => {
    const out = layoutCapital(all, 'c');
    expect(out).toHaveLength(BUILDING_IDS.length);
    const taken = new Set<string>();
    for (const p of out) {
      expect(p.col).toBeGreaterThanOrEqual(0);
      expect(p.row).toBeGreaterThanOrEqual(0);
      expect(p.col + p.size).toBeLessThanOrEqual(GRID);
      expect(p.row + p.size).toBeLessThanOrEqual(GRID);
      for (let c = p.col; c < p.col + p.size; c++)
        for (let r = p.row; r < p.row + p.size; r++) {
          expect(taken.has(`${c},${r}`)).toBe(false);
          taken.add(`${c},${r}`);
        }
    }
  });

  it('has a colour for every building', () => {
    for (const id of BUILDING_IDS) expect(BUILDING_COLOURS[id]).toBeDefined();
  });
});
