import { assert, describe, expect, it } from 'vitest';
import {
  KEEP_CENTER,
  KEEP_SLOT,
  keepFrontVertex,
  keepSpec,
  projectIso,
  unprojectGround,
} from './capitalIso.ts';

describe('capital isometric projection', () => {
  it('projects a 64 by 32 diamond and raises objects straight up', () => {
    const origin = [256, 96] as const;
    expect(projectIso(0, 0, 0, origin)).toEqual([256, 96]);
    expect(projectIso(1, 0, 0, origin)).toEqual([288, 112]);
    expect(projectIso(0, 1, 0, origin)).toEqual([224, 112]);
    expect(projectIso(1, 1, 0, origin)).toEqual([256, 128]);
    expect(projectIso(1, 1, 32, origin)).toEqual([256, 96]);
  });

  it('recovers ground coordinates at the keep and between cell corners', () => {
    const origin = [272, -165] as const;
    const cells = [
      [KEEP_CENTER.col, KEEP_CENTER.row],
      [8.625, 11.25],
      [0, 19],
    ] as const;
    for (const [col, row] of cells) {
      const [x, y] = projectIso(col, row, 0, origin);
      expect(unprojectGround(x, y, origin)).toEqual([col, row]);
    }
  });
});

describe('keep preview specifications', () => {
  it('moves from a mudbrick hall to a single tower, then to a limestone gatehouse with two flanking towers', () => {
    expect(keepSpec(1)).toMatchObject([{ material: 'mudbrick', entrance: 'hall', crown: 'parapet' }]);
    expect(keepSpec(2)).toMatchObject([
      { material: 'limestone', base: 0 },
      { material: 'mudbrick', entrance: 'hall' },
      { material: 'limestone', crown: 'glazed' },
    ]);
    const [, hall, tower] = keepSpec(2);
    assert(hall && tower);
    expect(tower.top).toBeGreaterThan(hall.top);
    const fortified = keepSpec(3);
    const entrance = fortified.find((block) => block.entrance === 'gate');
    assert(entrance);
    const towers = fortified.filter((block) => block.crown === 'merlons' && block.top > entrance.top);
    expect(fortified.every((block) => block.material === 'limestone')).toBe(true);
    expect(towers).toHaveLength(2);
    expect(towers.map(({ col }) => col < entrance.col)).toEqual([true, false]);
  });

  it.each([
    [1, 144],
    [2, 160],
    [3, 180],
  ] as const)(
    'centres the level %i footprint in the shared slot at %i logical pixels wide',
    (level, width) => {
      const [base, ...upper] = keepSpec(level);
      const { col, row, width: w, depth: d } = base;
      expect([col + w / 2, row + d / 2]).toEqual([0, 0]);
      expect(w).toBeLessThan(KEEP_SLOT.size);
      const [west] = projectIso(col, row + d);
      const [east] = projectIso(col + w, row);
      expect(east - west).toBe(width);
      expect(keepFrontVertex(level)).toEqual([0, width / 4]);
      for (const block of upper) {
        expect(block.col).toBeGreaterThanOrEqual(col);
        expect(block.row).toBeGreaterThanOrEqual(row);
        expect(block.col + block.width).toBeLessThanOrEqual(col + w);
        expect(block.row + block.depth).toBeLessThanOrEqual(row + d);
      }
    },
  );
});
