import { describe, expect, it } from 'vitest';
import { pixelCells } from './pixelEdge.ts';

const connected = (cells: [number, number][], grid: number) =>
  cells.every((c, i) => {
    if (i === 0) return true;
    const p = cells[i - 1] as [number, number];
    return Math.abs(c[0] - p[0]) + Math.abs(c[1] - p[1]) === grid;
  });

describe('pixelCells', () => {
  it('steps a diagonal as a gap-free staircase of cells', () => {
    const cells = pixelCells(
      [
        [0, 0],
        [20, 12],
      ],
      4,
      false,
    );
    expect(cells[0]).toEqual([0, 0]);
    expect(cells.at(-1)).toEqual([20, 12]);
    expect(connected(cells, 4)).toBe(true);
    expect(cells).toHaveLength(5 + 3 + 1);
  });

  it('closes a ring back to its start without repeating cells', () => {
    const ring = pixelCells(
      [
        [1, 1],
        [30, 2],
        [17, 25],
      ],
      4,
      true,
    );
    expect(connected(ring, 4)).toBe(true);
    expect(new Set(ring.map(String)).size).toBe(ring.length);
    const [first] = ring;
    const last = ring.at(-1) as [number, number];
    expect(Math.abs(last[0] - (first?.[0] ?? 0)) + Math.abs(last[1] - (first?.[1] ?? 0))).toBe(4);
  });

  it('handles negative coordinates and a single point', () => {
    expect(pixelCells([[-5, -1]], 4, false)).toEqual([[-8, -4]]);
    expect(
      connected(
        pixelCells(
          [
            [-9, 7],
            [6, -8],
          ],
          3,
          false,
        ),
        3,
      ),
    ).toBe(true);
  });
});
