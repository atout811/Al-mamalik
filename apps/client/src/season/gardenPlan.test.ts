import { describe, expect, it } from 'vitest';
import { generateDistrictsMap, nameDistricts } from '@mamalik/shared';
import { buildDistrictsGeometry } from './districtsGeometry.ts';
import { oldPlaces, planGardenRegion, planGardenWall, type GardenPiece } from './gardenPlan.ts';
import { innerRadius, type Pt } from './mapGeometry.ts';
import { siteSpots } from './mapDeclutter.ts';
import { mapRoad } from './mapPasses.ts';

describe('the royal garden', () => {
  const map = generateDistrictsMap(11, 'a');
  if (!map.districts) throw new Error('no districts');
  const districts = nameDistricts(map.districts, (i) => `r${i}`);
  const regions = map.regions.map((r) => ({
    id: `r${r.index}`,
    terrain: r.terrain,
    isCapital: map.starts.some((s) => s.capital === r.index),
  }));
  const geo = buildDistrictsGeometry(regions, districts);
  const roads = map.roads.map(([a, b]) => [`r${a}`, `r${b}`] as const);
  const index = new Map(regions.map((r, i) => [r.id, i]));
  const sitesOf = (i: number) =>
    siteSpots(
      geo.centres[i] as Pt,
      innerRadius(geo.cells[i] ?? [], geo.centres[i] as Pt),
      map.regions[i]?.sites.length ?? 0,
      regions[i]?.isCapital ?? false,
      52,
    );
  const plan = (i: number) =>
    planGardenRegion(geo, districts, regions[i] as (typeof regions)[number], i, roads, index, sitesOf(i));
  const all = regions.map((_, i) => plan(i));

  it('dresses every land but the castle, the same way each time', () => {
    all.forEach((list, i) => expect(list.length > 0, `region ${i}`).toBe(`r${i}` !== districts.castle));
    expect(plan(3)).toEqual(all[3]);
  });

  it('keeps every piece on its own land, off the roads, the sites and the building', () => {
    all.forEach((list, i) => {
      const [cx, cy] = geo.centres[i] as Pt;
      for (const p of list) {
        const name = `${p.kind} in ${i}`;
        for (const k of [-0.42, 0, 0.42]) expect(geo.regionAt(p.x + p.w * k, p.y), name).toBe(i);
        expect(Math.abs(p.x - cx) > p.w * 0.3 || Math.abs(p.y - cy) > 40, name).toBe(true);
        for (const [x, y] of sitesOf(i))
          expect(Math.abs(p.x - x) < p.w * 0.4 && y <= p.y && y > p.y - 20, name).toBe(false);
        for (const [a, b] of map.roads.filter((e) => e.includes(i)))
          for (const [x, y] of mapRoad(geo, a, b, 'x'))
            expect(Math.hypot(x - p.x, y - p.y), name).toBeGreaterThan(18);
      }
    });
  });

  it('puts an old place beside every tower', () => {
    const places = oldPlaces(11);
    expect(places.size).toBe(4);
    for (const [i, kinds] of places) expect((all[i] as GardenPiece[]).map((p) => p.kind)).toContain(kinds[0]);
  });

  it('closes every wall with rocks', () => {
    for (const [a, b] of map.walls ?? []) expect(planGardenWall(geo, a, b).length).toBeGreaterThan(1);
  });
});
