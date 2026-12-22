import { describe, expect, it } from 'vitest';
import { generateKingdomsMap } from '@mamalik/shared';
import { buildKingdomsGeometry, innerRadius, pointInPolygon, type Pt } from './mapGeometry.ts';
import { mapRoad } from './mapPasses.ts';
import { planRidges } from './mapRidges.ts';
import { planWoods } from './mapWoods.ts';

const build = (players: number) => {
  const map = generateKingdomsMap(players, 'draw');
  const regions = map.regions.map((r) => ({
    id: `r${r.index}`,
    x: r.x,
    y: r.y,
    isCapital: r.capitalOf !== null,
  }));
  return { map, regions, geo: buildKingdomsGeometry(regions) };
};

describe('kingdoms map drawing (prototype)', () => {
  for (const players of [3, 4, 5, 6, 8, 11, 15, 20]) {
    it(`${players} players: taps, borders and buildings agree`, () => {
      const { map, regions, geo } = build(players);
      geo.cells.forEach((cell, i) => {
        const c = geo.centres[i] as Pt;
        expect(pointInPolygon(c, cell), `centre ${i}`).toBe(true);
        expect(geo.regionAt(...c)).toBe(i);
        // Room for a building and its name.
        expect(innerRadius(cell, c), `room ${i}`).toBeGreaterThan(28);
      });
      expect(geo.regionAt(0, 0)).toBeNull();
      // Every wall has mountains on it.
      for (const [a, b] of map.walls ?? [])
        expect(planRidges(geo, regions, [[`r${a}`, `r${b}`]]).length, `ridge ${a}-${b}`).toBeGreaterThan(2);
      // A road stays on the two regions it joins.
      for (const [a, b] of map.roads)
        for (const p of mapRoad(geo, a, b, 'x')) {
          const on = [a, b].some((i) => pointInPolygon(p, geo.cells[i] ?? []));
          const edge = [a, b].some((i) =>
            (geo.cells[i] ?? []).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 6),
          );
          expect(on || edge, `road ${a}-${b} at ${p.map(Math.round).join()}`).toBe(true);
        }
    });
  }

  it('grows woods only inside forests, clear of the building in the middle', () => {
    const { map, regions, geo } = build(6);
    const woods = regions.map((r, i) => ({ ...r, terrain: i % 2 ? 'forest' : 'plains' }));
    const trees = planWoods(
      geo,
      woods,
      map.roads.map(([a, b]) => [`r${a}`, `r${b}`] as const),
    );
    expect(trees.length).toBeGreaterThan(100);
    for (const t of trees) {
      const at = geo.cells.findIndex((c) => pointInPolygon([t.x, t.y], c));
      expect(at % 2).toBe(1);
      const [cx, cy] = geo.centres[at] as Pt;
      expect(Math.hypot(t.x - cx, t.y - cy)).toBeGreaterThan(44);
    }
  });

  it('answers a tap near a curved border with the region drawn there', () => {
    const { geo } = build(6);
    let wrong = 0;
    let all = 0;
    for (let x = 0; x < geo.size; x += 11)
      for (let y = 0; y < geo.size; y += 11) {
        const at = geo.regionAt(x, y);
        if (at === null) continue;
        all++;
        if (!pointInPolygon([x, y], geo.cells[at] ?? [])) wrong++;
      }
    expect(all).toBeGreaterThan(1000);
    expect(wrong / all).toBeLessThan(0.01);
  });
});
