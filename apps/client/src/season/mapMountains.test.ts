import { describe, expect, it } from 'vitest';
import { generateSeasonMap } from '@mamalik/shared';
import { siteArcPositions } from './mapDeclutter.ts';
import { buildSeasonGeometry, innerRadius, pointInPolygon, type Pt } from './mapGeometry.ts';
import { planMountains } from './mapMountains.ts';
import { roadCurve } from './marchView.ts';

const STEP = 52;

function season(players: number, seed: string) {
  const map = generateSeasonMap(players, seed);
  const geo = buildSeasonGeometry(map.regions);
  const regions = map.regions.map((r, i) => ({
    id: `${seed}${i}`,
    terrain: r.terrain as string,
    isCapital: false,
    sites: r.sites,
  }));
  const roads = map.roads.map(([x, y]) => [`${seed}${x}`, `${seed}${y}`] as const);
  return { map, geo, regions, roads };
}

describe('planMountains', () => {
  it('raises peaks only in mountain regions, the same way every time', () => {
    const { geo, regions, roads } = season(6, 'b');
    const mountains = planMountains(geo, regions, roads, STEP);
    const expected = regions.flatMap((r, i) => (r.terrain === 'mountain' ? [i] : []));
    expect(expected.length).toBeGreaterThan(0);
    expect(mountains.map((m) => m.region)).toEqual(expected);
    expect(planMountains(geo, regions, roads, STEP)).toEqual(mountains);
  });

  it('keeps peaks inside the region and off the house, the sites and the roads', () => {
    let fewest = Infinity;
    let seen = 0;
    for (let k = 0; k < 24; k++) {
      const { map, geo, regions, roads } = season([3, 6, 9, 12][k % 4] as number, `m${k}`);
      for (const m of planMountains(geo, regions, roads, STEP)) {
        seen++;
        fewest = Math.min(fewest, m.peaks.length);
        const centre = geo.centres[m.region] as Pt;
        const cell = geo.cells[m.region] as readonly Pt[];
        const region = regions[m.region];
        const sites = siteArcPositions(
          centre,
          innerRadius(cell, centre),
          region?.sites?.length ?? 0,
          false,
          STEP,
        );
        const curves = map.roads
          .filter((r) => r.includes(m.region))
          .map(([a, b]) =>
            roadCurve(geo.centres[a] as Pt, geo.centres[b] as Pt, `${regions[a]?.id}|${regions[b]?.id}`),
          );
        for (const p of m.peaks) {
          expect(pointInPolygon([p.x, p.y], cell)).toBe(true);
          expect(pointInPolygon([p.x, p.y - p.h], cell)).toBe(true);
          expect(Math.hypot(p.x - centre[0], p.y - centre[1])).toBeGreaterThan(p.r + 24);
          for (const [x, y] of sites) expect(Math.hypot(p.x - x, p.y - y)).toBeGreaterThan(p.r);
          for (const q of curves.flat()) expect(Math.hypot(p.x - q[0], p.y - q[1])).toBeGreaterThan(p.r);
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
    expect(fewest).toBeGreaterThanOrEqual(5);
  });
});
