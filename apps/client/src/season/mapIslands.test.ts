import { describe, expect, it } from 'vitest';
import { generateIslandsMap, nameIslands } from '@mamalik/shared';
import { buildIslandsGeometry } from './islandsGeometry.ts';
import { innerRadius, placeLabels, pointInPolygon, type Pt } from './mapGeometry.ts';
import { mapRoad } from './mapPasses.ts';
import { planRidges } from './mapRidges.ts';

const build = (players: number, seed: string) => {
  const map = generateIslandsMap(players, seed);
  if (!map.islands) throw new Error('no islands');
  const regions = map.regions.map((r) => ({ id: `r${r.index}` }));
  return {
    map,
    regions,
    geo: buildIslandsGeometry(
      regions,
      nameIslands(map.islands, (i) => `r${i}`),
    ),
  };
};

describe('islands map drawing (prototype)', () => {
  for (let players = 10; players <= 20; players++)
    it(`${players} players: taps, borders, roads and bridges agree`, () => {
      for (const seed of ['a', 'd']) {
        const { map, regions, geo } = build(players, seed);
        geo.cells.forEach((cell, i) => {
          const c = geo.centres[i] as Pt;
          expect(pointInPolygon(c, cell), `centre ${i}`).toBe(true);
          expect(geo.regionAt(...c), `tap ${i}`).toBe(i);
          expect(innerRadius(cell, c), `room ${i}`).toBeGreaterThan(44);
        });
        expect(geo.regionAt(0, 0)).toBeNull();
        for (const [a, b] of map.walls ?? [])
          expect(planRidges(geo, regions, [[`r${a}`, `r${b}`]]).length, `ridge ${a}-${b}`).toBeGreaterThan(2);
        const sea = geo.bridges ?? [];
        expect(sea).toHaveLength(map.islands?.bridges.length ?? 0);
        for (const { a, b, from, to } of sea) {
          const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
          expect(len, `bridge ${a}-${b}`).toBeGreaterThan(40);
          expect(len, `bridge ${a}-${b}`).toBeLessThan(250);
          // Open water under it, except at its two feet.
          for (const t of [0.2, 0.35, 0.5, 0.65, 0.8])
            expect(
              geo.regionAt(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t),
              `bridge ${a}-${b}`,
            ).toBeNull();
        }
        // A road stays on the two regions it joins, or on their bridge.
        for (const [a, b] of map.roads) {
          const over = sea.some((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a));
          for (const p of mapRoad(geo, a, b, 'x')) {
            const at = geo.regionAt(...p);
            const edge = [a, b].some((i) =>
              (geo.cells[i] ?? []).some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 6),
            );
            expect(at === a || at === b || edge || (over && at === null), `road ${a}-${b} on ${at}`).toBe(
              true,
            );
          }
        }
      }
    });

  it.each([
    [360, 640],
    [390, 844],
    [430, 932],
  ])('names of 20 kingdoms fit without overlapping at %i px', (w, h) => {
    const { map, geo } = build(20, 'a');
    const land = geo.land ?? { w: 1, h: 1 };
    const zoom = Math.min(w / (land.w * 1.08), h / (land.h * 1.1));
    const mid = geo.size / 2;
    const at = (p: Pt): Pt => [w / 2 + (p[0] - mid) * zoom, h * 0.48 + (p[1] - mid) * zoom];
    const labels = map.starts.map(({ capital }, i) => {
      const [x, y] = at(geo.centres[capital] as Pt);
      return { x, y, w: 70 + ((i * 37) % 43), h: 24, compactW: 72 };
    });
    const [cx, cy] = at([...geo.centre]);
    const castle = { l: cx - 24, r: cx + 24, t: cy - 28, b: cy + 14 };
    const spots = placeLabels(labels, { w, h, top: 56, bottom: 64 }, 2, 30, at([...geo.centre]), [castle]);
    // Beside its own flag, not across the map.
    spots.forEach((p, i) =>
      expect(Math.hypot(p.x - (labels[i]?.x ?? 0), p.y - (labels[i]?.y ?? 0)), `${i} is far`).toBeLessThan(
        110,
      ),
    );
    const width = (i: number) => (spots[i]?.compact ? 72 : (labels[i]?.w ?? 0));
    spots.forEach((p, i) => {
      const off =
        p.x + width(i) / 2 <= castle.l ||
        p.x - width(i) / 2 >= castle.r ||
        p.y + 12 <= castle.t ||
        p.y - 12 >= castle.b;
      expect(off, `${i} over the castle`).toBe(true);
      spots.slice(0, i).forEach((q, j) => {
        const clear = Math.abs(p.x - q.x) >= (width(i) + width(j)) / 2 || Math.abs(p.y - q.y) >= 24;
        expect(clear, `${i} over ${j}`).toBe(true);
      });
    });
  });
});
