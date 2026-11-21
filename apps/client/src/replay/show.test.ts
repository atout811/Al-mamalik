import { describe, expect, it } from 'vitest';
import { arc, figureCount, formation, hash01, SHOW, ticksPerSecond } from './show.ts';

describe('battle show helpers', () => {
  it('draws one soldier per few troops, capped', () => {
    expect(figureCount('spearman', 0)).toBe(0);
    expect(figureCount('spearman', 1)).toBe(1);
    expect(figureCount('spearman', 9)).toBe(5);
    expect(figureCount('spearman', 500)).toBe(SHOW.maxFigures);
    expect(figureCount('ram', 3)).toBe(SHOW.crewFigures);
  });

  it('keeps battles near the target length', () => {
    expect(59 / ticksPerSecond(59)).toBeLessThanOrEqual(SHOW.targetSeconds);
    expect(ticksPerSecond(10)).toBe(SHOW.minTicksPerSecond);
    expect(ticksPerSecond(9999)).toBe(SHOW.maxTicksPerSecond);
    expect(ticksPerSecond(120)).toBe(3);
  });

  it('is deterministic', () => {
    expect(hash01('a', 3)).toBe(hash01('a', 3));
    expect(formation(7, 17, 'q')).toEqual(formation(7, 17, 'q'));
    expect(formation(7, 17, 'q')).toHaveLength(7);
    for (const [x, y] of formation(14, 17, 'z')) expect(Math.abs(x) + Math.abs(y)).toBeLessThan(120);
  });

  it('arcs rise in the middle and land on the target', () => {
    const start = arc([0, 0], [100, 0], 0, 40);
    const mid = arc([0, 0], [100, 0], 0.5, 40);
    const end = arc([0, 0], [100, 0], 1, 40);
    expect(start.y).toBeCloseTo(0);
    expect(mid.y).toBeCloseTo(-40);
    expect(end.x).toBeCloseTo(100);
    expect(end.y).toBeCloseTo(0);
    expect(start.angle).toBeLessThan(0);
    expect(end.angle).toBeGreaterThan(0);
  });
});
