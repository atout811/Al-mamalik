import { describe, expect, it } from 'vitest';
import { generateDistrictsMap, nameDistricts } from '@mamalik/shared';
import { buildDistrictsGeometry } from './districtsGeometry.ts';
import { innerRadius, pointInPolygon, type Pt } from './mapGeometry.ts';
import { mapRoad, sharedBorder } from './mapPasses.ts';

/** Every room size, each turned over in a different way. */
const CASES = Array.from({ length: 18 }, (_, k) => [k + 3, [k % 2 === 1, k % 4 > 1]] as const);

describe('districts map drawing', () => {
  it.each(CASES)('%i players: taps, borders, roads and bridges agree', (players, flip) => {
    const map = generateDistrictsMap(players, 'a');
    if (!map.districts) throw new Error('no districts');
    const n = map.regions.length;
    // The server sends regions in another order than the drawing.
    const step = n % 7 ? 7 : 11;
    const regions = map.regions.map((r) => ({ id: `r${(r.index * step) % n}` }));
    const index = new Map(regions.map((r, i) => [r.id, i]));
    const at = (plan: number) => index.get(`r${plan}`) as number;
    const geo = buildDistrictsGeometry(
      regions,
      nameDistricts({ ...map.districts, flip }, (i) => `r${i}`),
    );
    const castle = at(map.districts.castle);

    geo.cells.forEach((cell, i) => {
      const c = geo.centres[i] as Pt;
      expect(pointInPolygon(c, cell), `centre ${i}`).toBe(true);
      expect(geo.regionAt(...c), `tap ${i}`).toBe(i);
      expect(innerRadius(cell, c), `room ${i}`).toBeGreaterThan(44);
    });
    expect(geo.regionAt(0, 0)).toBeNull();

    const bridges = geo.bridges ?? [];
    for (const { a, b, from, to } of bridges) {
      expect(geo.regionAt(...from), `${a}-${b} from`).toBe(b === castle ? castle : a);
      expect(geo.regionAt(...to), `${a}-${b} to`).toBe(b);
    }
    for (const [p, q] of map.roads) {
      const [a, b] = [at(p), at(q)];
      const over = bridges.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
      if (over) continue;
      expect(sharedBorder(geo, a, b).length, `border ${p}-${q}`).toBeGreaterThan(1);
      for (const [x, y] of mapRoad(geo, a, b, 'x'))
        expect([a, b], `road ${p}-${q}`).toContain(geo.regionAt(x, y));
    }
  });
});
