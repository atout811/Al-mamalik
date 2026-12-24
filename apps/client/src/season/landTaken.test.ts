import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('../screens/roomArt.ts', () => ({ wavingFlagKey: vi.fn() }));
vi.mock('../ui/kit/index.ts', () => ({ kitBanner: vi.fn(), playerColor: vi.fn(), shade: vi.fn() }));
vi.mock('./mapSoldiers.ts', () => ({}));
import type { Pt } from './mapGeometry.ts';
import { denseEdge, reach, stretches, TAKEN } from './landTaken.ts';

afterEach(() => vi.restoreAllMocks());

describe('the colour running over a land', () => {
  const square: Pt[] = [
    [0, 0],
    [40, 0],
    [40, 40],
    [0, 40],
  ];

  it('walks the border in small steps and keeps its corners', () => {
    const edge = denseEdge(square);
    expect(edge).toHaveLength(32);
    for (const corner of square) expect(edge).toContainEqual(corner);
  });

  it('starts at the flag, only grows, and fills the land exactly at the end', () => {
    const edge = denseEdge(square);
    let before = reach(edge, [10, 25], 0);
    expect(before.every((v) => v === 0)).toBe(true);
    for (let k = 0.1; k < 1; k += 0.1) {
      const now = reach(edge, [10, 25], k);
      expect(now.every((v, i) => v >= (before[i] as number) - 1e-9 && v <= 1)).toBe(true);
      before = now;
    }
    expect(reach(edge, [10, 25], 1).every((v) => v === 1)).toBe(true);
  });

  it('draws the real map only once the colour has reached the border', () => {
    expect(TAKEN.settle).toBeGreaterThanOrEqual(TAKEN.spreadTo);
    expect(TAKEN.end).toBeGreaterThan(TAKEN.settle);
  });
});

describe('stretches', () => {
  it('joins neighbours, also across the end of the list, and adds the next point', () => {
    expect(stretches([true, false, false, true, true])).toEqual([{ from: 3, count: 4, whole: false }]);
    expect(stretches([true, false, true, false])).toEqual([
      { from: 2, count: 2, whole: false },
      { from: 0, count: 2, whole: false },
    ]);
  });
  it('knows a border met everywhere and one met nowhere', () => {
    expect(stretches([true, true, true])).toEqual([{ from: 0, count: 3, whole: true }]);
    expect(stretches([false, false])).toEqual([]);
  });
});
