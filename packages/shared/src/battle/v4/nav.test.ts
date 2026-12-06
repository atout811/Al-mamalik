import { describe, expect, it } from 'vitest';
import { firstStepTowards } from './nav.ts';

describe('Combat V4 navigation grid', () => {
  const open = { width: 5, rows: 3, blocked: () => false };

  it('steps straight toward a goal, preferring the cheaper orthogonal route', () => {
    expect(firstStepTowards(open, 0, 1, (x, y) => x === 4 && y === 1, 1000, 1414)).toEqual({ x: 1, y: 1 });
  });

  it('takes a diagonal when it is cheaper overall', () => {
    expect(firstStepTowards(open, 0, 0, (x, y) => x === 2 && y === 2, 1000, 1414)).toEqual({ x: 1, y: 1 });
  });

  it('routes around blocked cells and returns null when walled off or already there', () => {
    const wall = { width: 5, rows: 3, blocked: (x: number, y: number) => x === 1 && y !== 2 };
    expect(firstStepTowards(wall, 0, 0, (x, y) => x === 4 && y === 0, 1000, 1414)).toEqual({ x: 0, y: 1 });
    const sealed = { width: 5, rows: 3, blocked: (x: number) => x === 1 };
    expect(firstStepTowards(sealed, 0, 0, (x) => x === 4, 1000, 1414)).toBeNull();
    expect(firstStepTowards(open, 2, 2, (x, y) => x === 2 && y === 2, 1000, 1414)).toBeNull();
  });
});
