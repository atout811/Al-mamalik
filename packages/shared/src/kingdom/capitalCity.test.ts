/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests pick known cells */
import { describe, expect, it } from 'vitest';
import { CITY } from '../config/capitalCity.ts';
import {
  centreCell,
  enclosedCells,
  isEnclosed,
  keyOf,
  layoutPopularity,
  neighbourChips,
  rectCells,
  roadLinked,
  wallCells,
  type NeighbourSpot,
} from './capitalCity.ts';
import { GRID } from './capitalGrid.ts';
import { planMove, planRoadEdit, roadLine } from './capitalLayout.ts';
import {
  buildCity,
  capitalProductionRates,
  checkSpot,
  describePlacement,
  outsideWallsFlag,
  suggestSpot,
  type CityLayout,
  type Spot,
} from './capitalSite.ts';
import { targetPopularity, popularityReasons, type PopularityInputs } from './popularity.ts';

const SEED = 'city-test';
const b = (type: string, level = 1, spot?: Spot) => ({ type, level, ...(spot ?? {}) });
const ring = (c0: number, r0: number, c1: number, r1: number, kind = 'wall_wood') => {
  const out: { kind: string; col: number; row: number }[] = [];
  for (let c = c0; c <= c1; c++) out.push({ kind, col: c, row: r0 }, { kind, col: c, row: r1 });
  for (let r = r0 + 1; r < r1; r++) out.push({ kind, col: c0, row: r }, { kind, col: c1, row: r });
  return out;
};
const R = (col: number, row: number, size: number) => ({ col, row, w: size, h: size });

describe('drawn walls', () => {
  it('a closed ring encloses what is inside and nothing else', () => {
    const walls = wallCells(ring(2, 2, 9, 9));
    const inside = enclosedCells(walls);
    expect(inside.has(keyOf(5, 5))).toBe(true);
    expect(inside.has(keyOf(2, 2))).toBe(false); // the wall itself
    expect(inside.has(keyOf(12, 12))).toBe(false);
    expect(inside.size).toBe(6 * 6);
  });

  it('a gap in the line lets everything out', () => {
    const open = ring(2, 2, 9, 9).filter((p) => !(p.col === 5 && p.row === 2));
    expect(enclosedCells(wallCells(open)).size).toBe(0);
  });

  it('walls touching only at a corner still keep people out', () => {
    // a diamond made of diagonal neighbours
    const diamond = [
      [5, 3],
      [4, 4],
      [6, 4],
      [3, 5],
      [7, 5],
      [4, 6],
      [6, 6],
      [5, 7],
    ].map(([col, row]) => ({ kind: 'wall_stone', col: col!, row: row! }));
    expect(enclosedCells(wallCells(diamond)).has(keyOf(5, 5))).toBe(true);
  });

  it('gates and towers close the line; moats and spikes do not', () => {
    const mixed = ring(2, 2, 9, 9).map((p) =>
      p.col === 5 && p.row === 2
        ? { ...p, kind: 'gate' }
        : p.col === 2 && p.row === 5
          ? { ...p, kind: 'tower' }
          : p,
    );
    expect(enclosedCells(wallCells(mixed)).size).toBe(36);
    const moat = ring(2, 2, 9, 9, 'moat');
    expect(wallCells(moat).size).toBe(0);
    expect(enclosedCells(wallCells(moat)).size).toBe(0);
  });

  it('a wall on the map edge works the same', () => {
    expect(enclosedCells(wallCells(ring(0, 0, GRID - 1, GRID - 1))).size).toBe((GRID - 2) ** 2);
  });

  it('a building is inside when the cell under its centre is enclosed', () => {
    const inside = enclosedCells(wallCells(ring(2, 2, 9, 9)));
    expect(isEnclosed(R(4, 4, 3), inside)).toBe(true);
    expect(isEnclosed(R(8, 8, 3), inside)).toBe(false); // centre cell (9,9) is the wall
    expect(isEnclosed(R(12, 12, 2), inside)).toBe(false);
    expect(centreCell(R(4, 4, 3))).toEqual({ col: 5, row: 5 });
  });

  it('outsideWallsFlag follows the drawn walls when given, the old box when not', () => {
    const inside = enclosedCells(wallCells(ring(2, 2, 9, 9)));
    expect(outsideWallsFlag('houses', { col: 4, row: 4 }, inside)).toBe(false);
    expect(outsideWallsFlag('houses', { col: 12, row: 12 }, inside)).toBe(true);
    expect(outsideWallsFlag('houses', { col: 4, row: 4 }, new Set())).toBe(true); // no walls drawn
    expect(outsideWallsFlag('houses')).toBe(false); // the old box
  });

  it('drawing a wall around a placed building turns it from exposed to protected', () => {
    const layout0 = buildCity(SEED, [b('castle'), b('woodcutter')]);
    const spot = layout0.rects.get('woodcutter')!;
    expect(capitalProductionRates(SEED, [b('woodcutter')], { walls: [] })[0]!.factors.outside).toBe(true);
    const around = ring(spot.col - 1, spot.row - 1, spot.col + spot.w, spot.row + spot.h);
    const [made] = capitalProductionRates(SEED, [b('woodcutter')], { walls: around });
    expect(made!.factors.outside).toBe(false);
  });
});

describe('roads', () => {
  const road = (cells: [number, number][]) => new Set(cells.map(([c, r]) => keyOf(c, r)));

  it('link two buildings only with an unbroken chain beside both', () => {
    const a = R(0, 0, 2);
    const c = R(5, 0, 2);
    expect(
      roadLinked(
        road([
          [2, 0],
          [3, 0],
          [4, 0],
        ]),
        a,
        c,
      ),
    ).toBe(true);
    expect(
      roadLinked(
        road([
          [2, 0],
          [4, 0],
        ]),
        a,
        c,
      ),
    ).toBe(false);
    expect(
      roadLinked(
        road([
          [2, 0],
          [3, 0],
        ]),
        a,
        c,
      ),
    ).toBe(false);
    expect(roadLinked(new Set(), a, c)).toBe(false);
    expect(
      roadLinked(
        road([
          [2, 0],
          [3, 1],
          [4, 0],
        ]),
        a,
        c,
      ),
    ).toBe(false); // diagonal does not carry
  });

  it('roadLine runs the longer leg first and never leaves a diagonal gap', () => {
    const line = roadLine({ col: 2, row: 2 }, { col: 6, row: 4 });
    expect(line[0]).toEqual({ col: 2, row: 2 });
    expect(line.at(-1)).toEqual({ col: 6, row: 4 });
    for (let i = 1; i < line.length; i++) {
      expect(Math.abs(line[i]!.col - line[i - 1]!.col) + Math.abs(line[i]!.row - line[i - 1]!.row)).toBe(1);
    }
    expect(roadLine({ col: 3, row: 3 }, { col: 3, row: 3 })).toEqual([{ col: 3, row: 3 }]);
  });

  it('planRoadEdit charges per new tile and refuses buildings, walls, water and bad cells', () => {
    const layout = buildCity(SEED, [b('castle')], [], { walls: [{ kind: 'wall_wood', col: 10, row: 5 }] });
    const ok = planRoadEdit({
      layout,
      current: [],
      add: roadLine({ col: 7, row: 3 }, { col: 11, row: 3 }),
      remove: [],
    });
    expect(ok).toMatchObject({ ok: true, cost: { stone: 5 * (CITY.roads.costPerTile.stone ?? 0) } });
    // the same tiles again are free
    if (!ok.ok) throw new Error('road refused');
    const again = planRoadEdit({ layout, current: ok.roads, add: [{ col: 7, row: 3 }], remove: [] });
    expect(again).toMatchObject({ ok: true, cost: { stone: 0 } });
    expect(planRoadEdit({ layout, current: [], add: [{ col: 9, row: 9 }], remove: [] })).toEqual({
      ok: false,
      error: 'road_on_building',
    });
    expect(planRoadEdit({ layout, current: [], add: [{ col: 10, row: 5 }], remove: [] })).toEqual({
      ok: false,
      error: 'road_on_wall',
    });
    expect(planRoadEdit({ layout, current: [], add: [{ col: -1, row: 0 }], remove: [] })).toEqual({
      ok: false,
      error: 'road_bad_cell',
    });
    expect(planRoadEdit({ layout, current: [], add: [], remove: [] })).toEqual({
      ok: false,
      error: 'road_empty_edit',
    });
    expect(planRoadEdit({ layout, current: [], add: [], remove: [{ col: 7, row: 3 }] })).toEqual({
      ok: false,
      error: 'road_nothing_to_remove',
    });
    const water = layout.deposits.find((d) => d.kind === 'water');
    if (water) {
      expect(
        planRoadEdit({ layout, current: [], add: [{ col: water.col, row: water.row }], remove: [] }),
      ).toEqual({
        ok: false,
        error: 'on_water',
      });
    }
  });

  it('planRoadEdit removes for free and enforces the tile limit', () => {
    const layout = buildCity(SEED, [b('castle')]);
    const cur = [
      { col: 7, row: 3 },
      { col: 8, row: 3 },
    ];
    const removed = planRoadEdit({ layout, current: cur, add: [], remove: [{ col: 7, row: 3 }] });
    expect(removed).toMatchObject({ ok: true, roads: [{ col: 8, row: 3 }], cost: { stone: 0 } });
    const many = Array.from({ length: CITY.roads.maxEdit + 1 }, (_, i) => ({ col: i % GRID, row: 0 }));
    expect(planRoadEdit({ layout, current: [], add: many, remove: [] })).toEqual({
      ok: false,
      error: 'road_too_many',
    });
  });

  /** A shortest road from beside `from` to beside `to`, around buildings. */
  const pave = (layout: CityLayout, from: string, to: string): Spot[] | null => {
    const solid = new Set<string>();
    for (const r of layout.rects.values()) for (const k of rectCells(r)) solid.add(k);
    for (const d of layout.deposits) if (d.kind === 'water') for (const k of rectCells(d)) solid.add(k);
    const a = layout.rects.get(from)!;
    const goal = new Set(rectCells(layout.rects.get(to)!));
    const edge = (rect: typeof a) => {
      const own = new Set(rectCells(rect));
      const out: Spot[] = [];
      for (const k of own) {
        const [c, r] = k.split(',').map(Number) as [number, number];
        for (const [dc, dr] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const n = keyOf(c + dc, r + dr);
          if (!own.has(n) && !solid.has(n) && c + dc >= 0 && r + dr >= 0 && c + dc < GRID && r + dr < GRID) {
            out.push({ col: c + dc, row: r + dr });
          }
        }
      }
      return out;
    };
    const prev = new Map<string, string | null>();
    const queue: Spot[] = [];
    for (const s of edge(a)) {
      prev.set(keyOf(s.col, s.row), null);
      queue.push(s);
    }
    while (queue.length) {
      const cur = queue.shift()!;
      const k = keyOf(cur.col, cur.row);
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nc = cur.col + dc;
        const nr = cur.row + dr;
        const nk = keyOf(nc, nr);
        if (goal.has(nk)) {
          const out: Spot[] = [];
          let at: string | null = k;
          while (at) {
            const [c, r] = at.split(',').map(Number) as [number, number];
            out.push({ col: c, row: r });
            at = prev.get(at) ?? null;
          }
          return out;
        }
        if (nc < 0 || nr < 0 || nc >= GRID || nr >= GRID || solid.has(nk) || prev.has(nk)) continue;
        prev.set(nk, k);
        queue.push({ col: nc, row: nr });
      }
    }
    return null;
  };

  it('a road to the stockpile raises the output of a far-away building', () => {
    const base = [b('castle'), b('storehouse'), b('quarry')];
    const layout = buildCity(SEED, base, [], { walls: [] });
    // find a spot for the quarry far from the storehouse so the carry costs output
    let far: Spot | null = null;
    for (let row = 0; row < GRID && !far; row++) {
      for (let col = 0; col < GRID && !far; col++) {
        const r = checkSpot('quarry', { col, row }, layout);
        if (r.ok && r.factors && r.factors.haul < 0.95) far = { col, row };
      }
    }
    expect(far).not.toBeNull();
    const placed = buildCity(SEED, [b('castle'), b('storehouse'), b('quarry', 1, far!)], [], { walls: [] });
    const before = describePlacement('quarry', far!, placed);
    const path = pave(placed, 'quarry', 'storehouse');
    expect(path).not.toBeNull();
    const withRoad = buildCity(SEED, [b('castle'), b('storehouse'), b('quarry', 1, far!)], [], {
      walls: [],
      roads: path!,
    });
    const after = describePlacement('quarry', far!, withRoad);
    expect(after.factors!.road).toBe(true);
    expect(after.percent!).toBeGreaterThan(before.percent!);
    expect(after.chips.some((c) => c.id === 'road' && c.textAr.includes('15%'))).toBe(true);
    expect(before.chips.some((c) => c.id === 'road')).toBe(false);
  });
});

describe('neighbours', () => {
  const spot = (type: string, rect: ReturnType<typeof R>, built = true): NeighbourSpot => ({
    type,
    rect,
    built,
  });

  it('a market beside the houses raises popularity, a far one does not', () => {
    const houses = spot('houses', R(4, 8, 3));
    expect(layoutPopularity([houses, spot('market', R(6, 6, 2))]).market).toBe(
      CITY.neighbours.marketPopularity,
    );
    expect(layoutPopularity([houses, spot('market', R(14, 1, 2))]).market).toBe(0);
    expect(layoutPopularity([houses, spot('market', R(6, 6, 2), false)]).market).toBe(0);
  });

  it('workshops touching the houses lower it, down to a floor', () => {
    const houses = spot('houses', R(8, 8, 3));
    const one = layoutPopularity([houses, spot('blacksmith', R(6, 8, 2))]);
    expect(one.industry).toBe(CITY.neighbours.industryPopularity);
    const crowd = layoutPopularity([
      houses,
      spot('blacksmith', R(6, 8, 2)),
      spot('barracks', R(11, 8, 3)),
      spot('quarry', R(8, 6, 2)),
      spot('mine', R(8, 11, 2)),
    ]);
    expect(crowd.industry).toBe(CITY.neighbours.industryFloor);
    expect(layoutPopularity([houses, spot('blacksmith', R(1, 1, 2))]).industry).toBe(0);
    expect(layoutPopularity([spot('market', R(6, 6, 2))]).total).toBe(0); // no houses, nobody to please
  });

  it('chips say what a spot would do', () => {
    const others = [spot('houses', R(8, 8, 3))];
    const bad = neighbourChips('blacksmith', R(6, 8, 2), others);
    expect(bad).toEqual([expect.objectContaining({ id: 'industry', tone: 'bad' })]);
    const good = neighbourChips('market', R(8, 5, 2), others);
    expect(good).toEqual([expect.objectContaining({ id: 'market', tone: 'good' })]);
    expect(neighbourChips('market', R(16, 16, 2), others)).toEqual([]);
  });

  it('feeds the target popularity as one named reason', () => {
    const inputs: PopularityInputs = {
      tax: 'normal',
      ration: 'normal',
      settingsAt: null,
      festival: null,
      lastDefeatAt: null,
      foodEmptyAt: null,
      populationCap: 100,
      military: 0,
    };
    const t0 = targetPopularity(inputs, 10, 0);
    expect(targetPopularity({ ...inputs, layoutMod: 4 }, 10, 0)).toBe(t0 + 4);
    expect(popularityReasons({ ...inputs, layoutMod: -3 }, 10, 0)).toContainEqual({
      kind: 'layout',
      value: -3,
    });
    expect(popularityReasons(inputs, 10, 0).some((r) => r.kind === 'layout')).toBe(false);
  });

  it('a granary beside a farm adds output', () => {
    const layout = buildCity(SEED, [b('castle'), b('granary')], [], { walls: [] });
    let near: Spot | null = null;
    let far: Spot | null = null;
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        const r = checkSpot('farm', { col, row }, layout);
        if (!r.ok || !r.factors) continue;
        if (r.factors.granaryNear && !near) near = { col, row };
        if (!r.factors.granaryNear && r.factors.gap === 0 && !far) far = { col, row };
      }
    }
    if (!near) return; // this seed has no fertile land next to the granary
    const d = describePlacement('farm', near, layout);
    expect(d.chips.some((c) => c.id === 'granary')).toBe(true);
    expect(far).not.toBeNull();
  });
});

describe('placing and moving any building', () => {
  /** A legal spot for the houses that is not where they stand now. */
  const farFree = (layout: CityLayout): Spot => {
    let best: Spot | null = null;
    for (let row = 0; row < GRID; row++) {
      for (let col = 0; col < GRID; col++) {
        const own = layout.rects.get('houses')!;
        if (col === own.col && row === own.row) continue;
        if (checkSpot('houses', { col, row }, layout).ok && (!best || col + row > best.col + best.row))
          best = { col, row };
      }
    }
    return best!;
  };
  const full = [b('castle'), b('houses'), b('market'), b('blacksmith'), b('granary'), b('storehouse')];

  it('a fixed building stands on free ground only', () => {
    const layout = buildCity(SEED, full);
    expect(checkSpot('houses', { col: 4, row: 8 }, layout)).toMatchObject({ ok: true }); // its own slot
    expect(checkSpot('houses', { col: 8, row: 8 }, layout)).toEqual({
      ok: false,
      error: 'blocked_by_building',
    });
    expect(checkSpot('houses', { col: 19, row: 19 }, layout)).toEqual({ ok: false, error: 'out_of_bounds' });
  });

  it('a moved building frees its old ground', () => {
    const moved = buildCity(SEED, [
      ...full.filter((x) => x.type !== 'houses'),
      b('houses', 1, { col: 4, row: 3 }),
    ]);
    expect(moved.rects.get('houses')).toMatchObject({ col: 4, row: 3 });
    expect(checkSpot('blacksmith', { col: 4, row: 8 }, moved)).toMatchObject({ ok: true });
  });

  it('planMove: instant, small cost, and it follows the ground rules', () => {
    const layout = buildCity(SEED, full, [], { walls: [] });
    const free = farFree(layout);
    const plan = planMove({ type: 'houses', to: free, layout, busyTypes: new Set() });
    expect(plan).toMatchObject({ ok: true, cost: CITY.move.cost });
    expect(planMove({ type: 'castle', to: { col: 1, row: 1 }, layout, busyTypes: new Set() })).toEqual({
      ok: false,
      error: 'move_fixed',
    });
    expect(planMove({ type: 'barracks', to: free, layout, busyTypes: new Set() })).toEqual({
      ok: false,
      error: 'not_built',
    });
    expect(planMove({ type: 'houses', to: free, layout, busyTypes: new Set(['houses']) })).toEqual({
      ok: false,
      error: 'move_busy',
    });
    expect(planMove({ type: 'houses', to: { col: 4, row: 8 }, layout, busyTypes: new Set() })).toEqual({
      ok: false,
      error: 'move_same_spot',
    });
    expect(planMove({ type: 'houses', to: { col: 8, row: 8 }, layout, busyTypes: new Set() })).toEqual({
      ok: false,
      error: 'blocked_by_building',
    });
  });

  it('cannot go on a road or a wall', () => {
    const plain = buildCity(SEED, full);
    const free = farFree(plain);
    const layout = buildCity(SEED, full, [], { roads: [{ col: free.col, row: free.row }] });
    expect(checkSpot('houses', free, layout)).toEqual({ ok: false, error: 'on_road' });
    const walled = buildCity(SEED, full, [], {
      walls: [{ kind: 'wall_wood', col: free.col + 1, row: free.row + 1 }],
    });
    expect(checkSpot('houses', free, walled)).toEqual({ ok: false, error: 'on_wall' });
  });

  it('moving the houses next to a workshop shows the cost to the people before you commit', () => {
    const layout = buildCity(SEED, full, [], { walls: [] });
    const d = describePlacement('houses', { col: 4, row: 8 }, layout); // beside the smith at (1,9)
    expect(d.ok).toBe(true);
    expect(d.chips.some((c) => c.id === 'industry')).toBe(true);
    expect(d.chips.some((c) => c.id === 'outside')).toBe(true); // no walls drawn yet
  });

  it('a placed building moves like any other and keeps its deposit rules', () => {
    const layout = buildCity(SEED, [b('castle'), b('storehouse'), b('woodcutter')], [], { walls: [] });
    const far = checkSpot('woodcutter', { col: 10, row: 17 }, layout);
    expect(far).toEqual({ ok: false, error: expect.stringMatching(/no_deposit_near|blocked_by_building/) });
    const spot = suggestSpot('woodcutter', layout);
    expect(spot).not.toBeNull();
  });

  it('suggestSpot gives the ghost a legal start, the own slot first', () => {
    const layout = buildCity(SEED, [b('castle')]);
    expect(suggestSpot('barracks', layout)).toEqual({ col: 4, row: 13 });
    const taken = buildCity(SEED, [b('castle'), b('houses', 1, { col: 4, row: 13 })]);
    const s = suggestSpot('barracks', taken)!;
    expect(checkSpot('barracks', s, taken).ok).toBe(true);
  });
});
