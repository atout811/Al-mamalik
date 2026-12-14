import { describe, expect, it } from 'vitest';
import {
  detailVisible,
  isClearOfPoints,
  midKingdomAlpha,
  nameAlpha,
  nameScale,
  siteArcPositions,
  territoryEdgeRuns,
} from './mapDeclutter.ts';
import type { Pt } from './mapGeometry.ts';

// Three unit squares in a row: A | B | C
const sq = (x: number): Pt[] => [
  [x, 0],
  [x + 1, 0],
  [x + 1, 1],
  [x, 1],
];
const cells = [sq(0), sq(1), sq(2)];

describe('territoryEdgeRuns', () => {
  it('marks only the edge between different owners as border, shared same-owner edges as inner', () => {
    const runs = territoryEdgeRuns(cells, ['a', 'a', 'b']);
    // Cell 0: the edge shared with cell 1 (same owner) is inner, the rest border.
    expect(runs[0]?.some((r) => r.kind === 'inner')).toBe(true);
    const inner0 = runs[0]?.filter((r) => r.kind === 'inner') ?? [];
    expect(inner0).toHaveLength(1);
    expect(inner0[0]?.pts).toHaveLength(2);
    // Cell 1: inner towards 0, border towards 2.
    expect(runs[1]?.filter((r) => r.kind === 'inner')).toHaveLength(1);
    // Cell 2 (alone): its whole outline is border.
    expect(runs[2]).toEqual([{ kind: 'border', pts: cells[2], closed: true }]);
  });

  it('draws nothing for neutral or unseen land', () => {
    const runs = territoryEdgeRuns(cells, [null, 'a', null]);
    expect(runs[0]).toEqual([]);
    expect(runs[2]).toEqual([]);
    expect(runs[1]).toEqual([{ kind: 'border', pts: cells[1], closed: true }]);
  });

  it('treats a neighbour of the same owner across the whole outline as no border on shared edges', () => {
    const runs = territoryEdgeRuns(cells, ['a', 'a', 'a']);
    const borderPts = (runs[1] ?? []).filter((r) => r.kind === 'border').length;
    // Middle cell: only top and bottom edges are outer (coast), the two sides are inner.
    expect(borderPts).toBe(2);
  });
});

describe('territoryEdgeRuns frontier cases', () => {
  it('two kingdoms touching: both sides keep a border run on the shared edge', () => {
    const runs = territoryEdgeRuns(cells.slice(0, 2), ['a', 'b']);
    expect(runs[0]).toEqual([{ kind: 'border', pts: cells[0], closed: true }]);
    expect(runs[1]).toEqual([{ kind: 'border', pts: cells[1], closed: true }]);
  });
  it('a kingdom split by another gets a full border around each pocket', () => {
    const runs = territoryEdgeRuns(cells, ['a', 'b', 'a']);
    expect(runs[0]).toEqual([{ kind: 'border', pts: cells[0], closed: true }]);
    expect(runs[2]).toEqual([{ kind: 'border', pts: cells[2], closed: true }]);
  });
  it('coast edges stay border while the shared same-owner edge is inner', () => {
    const end = territoryEdgeRuns(cells, ['a', 'a', 'a'])[0] ?? [];
    expect(end.filter((r) => r.kind === 'inner')).toHaveLength(1);
    expect(end.filter((r) => r.kind === 'border')[0]?.pts).toHaveLength(4);
  });
});

describe('zoom bands', () => {
  it('fades names between the two thresholds', () => {
    expect(nameAlpha(1, 1.1, 1.3)).toBe(0);
    expect(nameAlpha(1.2, 1.1, 1.3)).toBeCloseTo(0.5);
    expect(nameAlpha(2, 1.1, 1.3)).toBe(1);
  });
  it('scales names modestly', () => {
    expect(nameScale(0.5, 1.2, 0.8, 1.1)).toBe(0.8);
    expect(nameScale(3, 1.2, 0.8, 1.1)).toBe(1.1);
  });
  it('shows badges only at the closest band or on the selected region', () => {
    expect(detailVisible(1.15, 1.4, false)).toBe(false);
    expect(detailVisible(1.15, 1.4, true)).toBe(true);
    expect(detailVisible(1.5, 1.4, false)).toBe(true);
  });
  it('crossfades mid-zoom kingdom titles cleanly between closeZoom and nameZoomFull', () => {
    expect(midKingdomAlpha(0.7, 0.85, 1.0, 1.2)).toBe(0);
    expect(midKingdomAlpha(0.9, 0.85, 1.0, 1.2)).toBe(1);
    expect(midKingdomAlpha(1.1, 0.85, 1.0, 1.2)).toBeCloseTo(0.5);
    expect(midKingdomAlpha(1.25, 0.85, 1.0, 1.2)).toBe(0);
  });
});

describe('siteArcPositions & clearance', () => {
  it('keeps 5 capital sites inside the region room and clear of the bottom nameplate zone', () => {
    const pts = siteArcPositions([100, 100], 85, 5, true, 52);
    expect(pts).toHaveLength(5);
    for (const [x, y] of pts) {
      expect(Math.hypot(x - 100, y - 90)).toBeLessThanOrEqual(73);
      // Must stay well above the bottom slots (cy + 36) and nameplate (cy + 52)
      expect(y).toBeLessThan(125);
    }
  });
  it('clamps sites inside tight cells so they do not spill across borders', () => {
    const pts = siteArcPositions([0, 0], 45, 3, false, 52);
    for (const [x, y] of pts) {
      expect(Math.hypot(x, y + 4)).toBeLessThanOrEqual(45 * 0.79);
    }
  });
  it('checks clearance against occupied site points', () => {
    expect(isClearOfPoints([10, 10], [[10, 20]], 20)).toBe(false);
    expect(isClearOfPoints([10, 10], [[40, 10]], 20)).toBe(true);
  });
});
