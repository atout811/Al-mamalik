import { describe, expect, it } from 'vitest';
import { fordRow } from '@mamalik/shared';
import { featureSpot, FORD_LABEL, terrainMarks } from './terrainMarks.ts';

describe('formation editor terrain marks', () => {
  it('shows the defender the ford lane of its own region, in the gap', () => {
    const m = terrainMarks('river', 'defender', 'region-7');
    expect(m.fordRow).toBe(fordRow('region-7'));
    const ford = m.gap.find((g) => g.effect === 'ford');
    expect(ford?.row).toBe(fordRow('region-7'));
    // The river (x 3) is the gap column far from the defender, next to the attacker.
    expect(ford?.near).toBe(false);
    expect(terrainMarks('river', 'attacker', 'region-7').gap.find((g) => g.effect === 'ford')?.near).toBe(
      true,
    );
    expect(m.gap.filter((g) => g.effect === 'water')).toHaveLength(4);
    expect(FORD_LABEL).toBe('المخاضة هنا');
  });

  it('marks my cells with trees, rocks and high ground, each with an Arabic line', () => {
    const forest = terrainMarks('forest', 'defender');
    expect(forest.cells.some((c) => c.effect === 'tree')).toBe(true);
    expect(forest.cells.some((c) => c.effect === 'tree_near')).toBe(true);
    const mountain = terrainMarks('mountain', 'defender');
    expect(mountain.cells.filter((c) => c.effect === 'high_ground').every((c) => c.col === 2)).toBe(true);
    expect(terrainMarks('mountain', 'attacker').cells.some((c) => c.effect === 'high_ground')).toBe(false);
    for (const c of [...forest.cells, ...mountain.cells]) {
      expect(c.text.length).toBeGreaterThan(5);
      expect(c.col).toBeGreaterThanOrEqual(0);
      expect(c.col).toBeLessThan(3);
    }
    expect(terrainMarks('plain', 'defender').cells).toEqual([]);
  });

  it('mirrors the board for the attacker: its front column is next to the gap', () => {
    expect(featureSpot(2, 'attacker')).toEqual({ kind: 'mine', col: 0 });
    expect(featureSpot(0, 'attacker')).toEqual({ kind: 'mine', col: 2 });
    expect(featureSpot(5, 'defender')).toEqual({ kind: 'mine', col: 0 });
    expect(featureSpot(3, 'defender')).toEqual({ kind: 'gap', near: false });
    expect(featureSpot(3, 'attacker')).toEqual({ kind: 'gap', near: true });
    expect(featureSpot(6, 'attacker')).toEqual({ kind: 'theirs' });
  });
});
