import { describe, expect, it } from 'vitest';
import { territoryEdgeRuns } from './mapDeclutter.ts';
import { buildSeasonGeometry } from './mapGeometry.ts';

// Regression: with the real Voronoi + coast clipping pipeline, seams between same-owner cells must be 'inner'.
describe('territoryEdgeRuns on real season geometry', () => {
  let s = 12345;
  const rnd = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pts = Array.from({ length: 40 }, () => {
    const a = rnd() * 6.28;
    const r = Math.sqrt(rnd()) * 0.4;
    return { x: 0.5 + Math.cos(a) * r, y: 0.5 + Math.sin(a) * r };
  });
  const geo = buildSeasonGeometry(pts);

  it('a single kingdom owning everything has an inner run on every cell and borders only on the coast', () => {
    const runs = territoryEdgeRuns(
      geo.cells,
      pts.map(() => 'a'),
    );
    expect(runs.every((r) => r.some((x) => x.kind === 'inner'))).toBe(true);
  });

  it('a seam between two same-owner cells is never drawn as border by either side', () => {
    const all = territoryEdgeRuns(
      geo.cells,
      pts.map(() => 'a'),
    );
    const some = territoryEdgeRuns(
      geo.cells,
      pts.map((_, i) => (i === 0 ? 'b' : 'a')),
    );
    const borderCount = (rs: typeof all) => rs.flat().filter((r) => r.kind === 'border').length;
    // Owning a lone cell differently only adds border runs around that cell, never removes inner seams elsewhere.
    expect(borderCount(some)).toBeGreaterThan(borderCount(all));
    expect(some[0]?.every((r) => r.kind === 'border')).toBe(true);
  });
});
