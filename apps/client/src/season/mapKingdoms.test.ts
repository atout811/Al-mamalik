import { describe, expect, it } from 'vitest';
import { generateKingdomsMap } from '@mamalik/shared';
import { buildKingdomsGeometry, innerRadius, pointInPolygon, type Pt } from './mapGeometry.ts';
import { planRidges } from './mapRidges.ts';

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
    });
  }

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
