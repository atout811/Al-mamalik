import { assert, describe, expect, it } from 'vitest';
import {
  CAPITAL_ORIGIN,
  capitalDepth,
  EDIT_ZOOM,
  isoQuad,
  KEEP_CENTER,
  KEEP_SLOT,
  keepFrontVertex,
  keepSpec,
  pickCapitalArt,
  pickCapitalCell,
  projectIso,
  unprojectGround,
} from './capitalIso.ts';
import { BUILDING_IDS, BUILDING_SLOTS, GRID } from '@mamalik/shared';
import { buildingSpec } from './capitalSpecs.ts';
import { localPose, localRoute } from './capitalLocals.ts';

describe('capital isometric projection', () => {
  it('projects a 64 by 32 diamond and raises objects straight up', () => {
    const origin = [256, 96] as const;
    expect(projectIso(0, 0, 0, origin)).toEqual([256, 96]);
    expect(projectIso(1, 0, 0, origin)).toEqual([288, 112]);
    expect(projectIso(0, 1, 0, origin)).toEqual([224, 112]);
    expect(projectIso(1, 1, 0, origin)).toEqual([256, 128]);
    expect(projectIso(1, 1, 32, origin)).toEqual([256, 96]);
  });

  it('recovers ground coordinates at the keep and between cell corners', () => {
    const origin = [272, -165] as const;
    const cells = [
      [KEEP_CENTER.col, KEEP_CENTER.row],
      [8.625, 11.25],
      [0, 19],
    ] as const;
    for (const [col, row] of cells) {
      const [x, y] = projectIso(col, row, 0, origin);
      expect(unprojectGround(x, y, origin)).toEqual([col, row]);
    }
  });

  it('picks the same cells as the defence grid, including its clipped edges and shared seams', () => {
    for (let col = 0; col < GRID; col++) {
      for (let row = 0; row < GRID; row++) {
        expect(pickCapitalCell(...projectIso(col + 0.5, row + 0.5, 0, CAPITAL_ORIGIN))).toEqual({ col, row });
      }
    }
    expect(pickCapitalCell(...projectIso(4, 12.25, 0, CAPITAL_ORIGIN))).toEqual({ col: 4, row: 12 });
    expect(pickCapitalCell(...projectIso(3.99, 12.25, 0, CAPITAL_ORIGIN))).toEqual({ col: 3, row: 12 });
    for (const [col, row] of [
      [-0.01, 8],
      [8, -0.01],
      [GRID, 8],
      [8, GRID],
    ] as const) {
      expect(pickCapitalCell(...projectIso(col, row, 0, CAPITAL_ORIGIN))).toBeNull();
    }
    const [north, , front] = isoQuad(0, 0, 1, 1);
    expect((front[1] - north[1]) * EDIT_ZOOM).toBe(44);
  });

  it('picks the visible opaque front sprite in normal mode, with ground picking available underneath', () => {
    const [x, y] = projectIso(9.2, 7.4, 0, CAPITAL_ORIGIN);
    const keepRoof = { value: { col: 8, row: 8 }, depth: capitalDepth(10.4, 10.4, 2), contains: () => true };
    const otherRoof = { value: { col: 7, row: 3 }, depth: capitalDepth(8.5, 4.5, 1), contains: () => true };
    const transparent = { value: { col: 9, row: 8 }, depth: capitalDepth(12, 12, 3), contains: () => false };
    expect(pickCapitalArt(x, y, [transparent, keepRoof, otherRoof])).toEqual({ col: 8, row: 8 });
    expect(pickCapitalArt(x, y, [otherRoof, keepRoof])).toEqual({ col: 8, row: 8 });
    expect(pickCapitalArt(x, y, [transparent])).toBeUndefined();
    expect(pickCapitalCell(x, y)).toEqual({ col: 9, row: 7 });
  });

  it('puts the carrier behind the same house on the rear leg and in front near the drop-off', () => {
    const house = buildingSpec('houses', 2, 3);
    assert(house?.kind === 'plot');
    const { main } = house;
    const edge = capitalDepth(5.5 + main.col + main.width, 9.5 + main.row + main.depth + 0.27, 1);
    const route = localRoute('carrier', 5.5, 9.5, house.span);
    const rear = localPose('carrier', route, 1500, false);
    const drop = localPose('carrier', route, route.journey + 650, false);
    expect(capitalDepth(rear.point[0], rear.point[1], 650)).toBeLessThan(edge);
    expect(capitalDepth(drop.point[0], drop.point[1], 650)).toBeGreaterThan(edge);
    expect(rear.pose).toBe('loaded');
    expect(drop.pose).toBe('work');
    expect(localPose('carrier', route, route.journey + 1600, false).pose).toBe('walk');
    expect(localPose('carrier', route, 0, true)).toEqual(localPose('carrier', route, 6000, true));
    expect(capitalDepth(7, 8, 1)).toBeLessThan(capitalDepth(8, 7, 2));
  });
});

describe('keep preview specifications', () => {
  it('moves from a mudbrick hall to a single tower, then to a limestone gatehouse with two flanking towers', () => {
    expect(keepSpec(1)).toMatchObject([{ material: 'mudbrick', entrance: 'hall', crown: 'parapet' }]);
    expect(keepSpec(2)).toMatchObject([
      { material: 'limestone', base: 0 },
      { material: 'mudbrick', entrance: 'hall' },
      { material: 'limestone', crown: 'glazed', banner: true },
      { material: 'limestone', top: 16 },
      { material: 'limestone', top: 16 },
    ]);
    const [, hall, tower] = keepSpec(2);
    assert(hall && tower);
    expect(tower.top).toBeGreaterThan(hall.top);
    const fortified = keepSpec(3);
    const entrance = fortified.find((block) => block.entrance === 'gate');
    assert(entrance);
    const towers = fortified.filter((block) => block.crown === 'merlons' && block.top > entrance.top);
    expect(fortified.every((block) => block.material === 'limestone')).toBe(true);
    expect(towers).toHaveLength(2);
    expect(towers.map(({ col }) => col < entrance.col)).toEqual([true, false]);
  });

  it.each([
    [1, 144],
    [2, 168],
    [3, 180],
  ] as const)(
    'centres the level %i footprint in the shared slot at %i logical pixels wide',
    (level, width) => {
      const [base, ...upper] = keepSpec(level);
      const { col, row, width: w, depth: d } = base;
      expect([col + w / 2, row + d / 2]).toEqual([0, 0]);
      expect(w).toBeLessThan(KEEP_SLOT.size);
      const [west] = projectIso(col, row + d);
      const [east] = projectIso(col + w, row);
      expect(east - west).toBe(width);
      expect(keepFrontVertex(level)).toEqual([0, width / 4]);
      for (const block of upper) {
        expect(block.col).toBeGreaterThanOrEqual(col);
        expect(block.row).toBeGreaterThanOrEqual(row);
        expect(block.col + block.width).toBeLessThanOrEqual(col + w);
        expect(block.row + block.depth).toBeLessThanOrEqual(row + d);
      }
    },
  );
});

describe('capital building specifications', () => {
  it('has a distinct module for every shared building type and keeps all visual tiers inside their plots', () => {
    const jobs = new Set<string>();
    for (const id of BUILDING_IDS) {
      const slot = BUILDING_SLOTS[id];
      assert(slot);
      expect(buildingSpec(id, 0, slot.size)).toBeNull();
      const levels = [1, 2, 3, 4, 7].map((level) => buildingSpec(id, level, slot.size));
      let last = 0;
      for (const spec of levels) {
        assert(spec);
        expect(spec.span).toBeGreaterThan(last);
        expect(spec.span).toBeLessThan(slot.size);
        last = spec.span;
        jobs.add(spec.kind === 'keep' ? 'keep' : spec.job);
        if (spec.kind === 'plot') {
          expect(spec.main.material).toBe(spec.tier >= 3 ? 'limestone' : 'mudbrick');
          expect(!!spec.annex).toBe(spec.tier >= 2);
          expect(spec.main.crown === 'glazed').toBe(spec.civic && spec.tier >= 2);
        }
      }
    }
    expect(jobs.size).toBe(BUILDING_IDS.length);
  });
});
