import { describe, expect, it } from 'vitest';
import { generateSeasonMap } from '@mamalik/shared';
import { buildSeasonGeometry, inset, pointInPolygon, type Pt } from './mapGeometry.ts';
import { planRivers, waterDistance } from './mapRivers.ts';

/** A hex-like patch of regions; `wet` names the river ones. */
function patch(wet: readonly number[]) {
  // Centres one REGION_SPACING apart, as in a real season.
  const spots: Pt[] = [
    [0.17, 0.5],
    [0.5, 0.5],
    [0.83, 0.5],
    [0.335, 0.215],
    [0.665, 0.215],
    [0.335, 0.785],
    [0.665, 0.785],
  ];
  const geo = buildSeasonGeometry(spots.map(([x, y]) => ({ x, y })));
  const regions = spots.map((_, i) => ({ id: `r${i}`, terrain: wet.includes(i) ? 'river' : 'plains' }));
  const roads = [
    ['r0', 'r1'],
    ['r1', 'r2'],
    ['r1', 'r5'],
    ['r1', 'r6'],
  ] as const;
  return { geo, regions, roads };
}

describe('planRivers', () => {
  it('draws a river only in river regions, the same way every time', () => {
    const { geo, regions, roads } = patch([1]);
    const rivers = planRivers(geo, regions, roads);
    expect(rivers.map((r) => r.region)).toEqual([1]);
    expect(planRivers(geo, regions, roads)).toEqual(rivers);
    expect(planRivers(geo, patch([]).regions, roads)).toEqual([]);
  });

  it('keeps the water off the house and the building slots', () => {
    const { geo, regions, roads } = patch([1]);
    const rivers = planRivers(geo, regions, roads);
    const [cx, cy] = geo.centres[1] as Pt;
    expect(waterDistance([cx, cy], rivers)).toBeGreaterThan(30);
    for (const dx of [-38, 0, 38]) expect(waterDistance([cx + dx, cy + 34], rivers)).toBeGreaterThan(0);
  });

  it('joins neighbouring river regions at one point of their border', () => {
    const { geo, regions, roads } = patch([0, 1]);
    const [a, b] = planRivers(geo, regions, roads);
    expect(a?.ends[1]).toBe('joint');
    expect(b?.ends[0]).toBe('joint');
    const gap = Math.min(
      ...(a?.pts ?? []).flatMap((p) => (b?.pts ?? []).map((q) => Math.hypot(p.x - q.x, p.y - q.y))),
    );
    expect(gap).toBeLessThan(1.5);
  });

  it('puts one bridge on a river that roads cross, inside its own region', () => {
    const { geo, regions, roads } = patch([1]);
    const [river] = planRivers(geo, regions, roads);
    expect(river?.crossings.length).toBeGreaterThan(0);
    expect(river?.crossings.filter((c) => c.bridge)).toHaveLength(1);
    for (const c of river?.crossings ?? [])
      expect(pointInPolygon(c.at, geo.cells[1] as readonly Pt[])).toBe(true);
  });

  it('holds on generated maps: finite points, clear houses, dry fields inside the region', () => {
    let seen = 0;
    for (const [players, seed] of [
      [3, 'a'],
      [6, 'b'],
      [6, 'c'],
      [12, 'd'],
    ] as const) {
      const map = generateSeasonMap(players, seed);
      const geo = buildSeasonGeometry(map.regions);
      const regions = map.regions.map((r, i) => ({ id: `${seed}${i}`, terrain: r.terrain }));
      const roads = map.roads.map(([x, y]) => [`${seed}${x}`, `${seed}${y}`] as const);
      for (const river of planRivers(geo, regions, roads)) {
        seen++;
        const centre = geo.centres[river.region] as Pt;
        expect(river.pts.every((p) => Number.isFinite(p.x + p.y + p.half) && p.half > 0)).toBe(true);
        expect(waterDistance(centre, [river])).toBeGreaterThan(15);
        const cell = inset(geo.cells[river.region] as readonly Pt[], centre, 0.93);
        for (const f of river.fields) {
          expect(pointInPolygon([f.x, f.y], cell)).toBe(true);
          expect(waterDistance([f.x + f.w / 2, f.y], [river])).toBeGreaterThan(2);
        }
      }
    }
    expect(seen).toBeGreaterThan(5);
  });
});
