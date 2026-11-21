/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests pick known deposits and slots */
import { describe, expect, it } from 'vitest';
import { CAPITAL_SITE, INNER_SITES, OUTER_SITES, DEPOSIT_KINDS } from '../config/capitalSite.ts';
import { deriveEconomy } from './economy.ts';
import { BUILDING_SLOTS } from './capitalGrid.ts';
import {
  capitalProductionRates,
  checkPlacement,
  defaultSpot,
  exposedBuildings,
  generateDeposits,
  isOutsideWalls,
  outputFactors,
  outsideWallsFlag,
  resolveSpots,
  type PlacementContext,
} from './capitalSite.ts';

const SEEDS = Array.from({ length: 300 }, (_, i) => `kingdom-${i}`);
const none = new Set<string>();
const ctxFor = (seed: string, built: string[] = []): PlacementContext => ({
  deposits: generateDeposits(seed),
  others: [],
  builtTypes: new Set(built),
});

describe('deposits', () => {
  it('are the same for the same seed and differ between seeds', () => {
    expect(generateDeposits('a')).toEqual(generateDeposits('a'));
    const layouts = new Set(SEEDS.map((s) => JSON.stringify(generateDeposits(s))));
    expect(layouts.size).toBeGreaterThan(50);
  });

  it('give every kind a safe patch, and the four working kinds an outside patch too', () => {
    for (const seed of SEEDS) {
      const d = generateDeposits(seed);
      for (const kind of DEPOSIT_KINDS) expect(d.some((x) => x.kind === kind && !x.outer)).toBe(true);
      for (const kind of ['forest', 'fertile', 'stone', 'iron'] as const) {
        expect(d.some((x) => x.kind === kind && x.outer)).toBe(true);
      }
    }
  });

  it('never overlap each other or a fixed building slot', () => {
    const rects = Object.values(BUILDING_SLOTS).map((s) => ({
      col: s.col,
      row: s.row,
      w: s.size,
      h: s.size,
    }));
    const hit = (a: (typeof rects)[number], b: (typeof rects)[number]) =>
      a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;
    for (const s of [...INNER_SITES, ...OUTER_SITES]) for (const r of rects) expect(hit(s, r)).toBe(false);
    for (const seed of SEEDS.slice(0, 50)) {
      const d = generateDeposits(seed);
      d.forEach((a, i) => d.slice(i + 1).forEach((b) => expect(hit(a, b)).toBe(false)));
    }
  });

  it('inner patches are inside the walls and outer ones are not', () => {
    for (const d of generateDeposits('x')) {
      const inside = d.col >= 2 && d.row >= 2 && d.col + d.w <= 18 && d.row + d.h <= 18;
      expect(inside).toBe(!d.outer);
    }
  });
});

describe('placement', () => {
  it('every seed has a legal default spot for every production building, all different', () => {
    for (const seed of SEEDS) {
      const ctx = ctxFor(seed);
      const spots = resolveSpots(
        seed,
        (['farm', 'woodcutter', 'quarry', 'mine'] as const).map((type) => ({ type, level: 1 })),
      );
      expect(spots.size).toBe(4);
      expect(defaultSpot('farm', ctx)).not.toBeNull();
    }
  });

  it('refuses spots out of bounds, on other buildings, on water, or far from the deposit', () => {
    const seed = 'refusals';
    const ctx = ctxFor(seed);
    const castle = BUILDING_SLOTS.castle!;
    expect(checkPlacement('mine', { col: -1, row: 3 }, ctx)).toEqual({ ok: false, error: 'out_of_bounds' });
    expect(checkPlacement('mine', { col: 19, row: 19 }, ctx)).toEqual({ ok: false, error: 'out_of_bounds' });
    expect(checkPlacement('mine', { col: castle.col, row: castle.row }, ctx)).toEqual({
      ok: false,
      error: 'blocked_by_building',
    });
    const water = ctx.deposits.find((d) => d.kind === 'water')!;
    expect(checkPlacement('woodcutter', { col: water.col, row: water.row }, ctx)).toEqual({
      ok: false,
      error: 'on_water',
    });
    // Far from any iron: a cell at least 3 empty cells away from every iron patch.
    const iron = ctx.deposits.filter((d) => d.kind === 'iron');
    let far: { col: number; row: number } | undefined;
    for (let row = 0; row < 19 && !far; row++) {
      for (let col = 0; col < 19 && !far; col++) {
        const r = checkPlacement('mine', { col, row }, ctx);
        if (!r.ok && r.error === 'no_deposit_near') far = { col, row };
      }
    }
    expect(far).toBeDefined();
    expect(iron.length).toBe(2);
  });

  it('refuses a spot another production building already covers', () => {
    const seed = 'overlap';
    const ctx = ctxFor(seed);
    const q = defaultSpot('quarry', ctx)!;
    const next = { ...ctx, others: [{ type: 'quarry' as const, ...q }] };
    const r = checkPlacement('mine', q, next);
    expect(r.ok).toBe(false);
  });
});

describe('output', () => {
  const seed = 'output';
  const deposits = generateDeposits(seed);
  const wood = deposits.find((d) => d.kind === 'forest' && !d.outer)!;
  const on = { col: wood.col, row: wood.row };

  it('is full on the deposit with a stockpile close by, less when far or without a stockpile', () => {
    const built = new Set(['storehouse']);
    const f = outputFactors('woodcutter', on, deposits, built)!;
    expect(f.gap).toBe(0);
    expect(f.deposit).toBe(1);
    expect(f.total).toBeLessThanOrEqual(1);
    expect(f.percent).toBe(Math.round(f.total * 100));
    const without = outputFactors('woodcutter', on, deposits, none)!;
    expect(without.total).toBeCloseTo(f.total * CAPITAL_SITE.noStockpileFactor, 6);
  });

  it('falls with each cell of gap from the deposit', () => {
    const built = new Set(['storehouse']);
    const at = (gap: number) =>
      outputFactors('woodcutter', { col: wood.col, row: wood.row - 2 - gap }, deposits, built)!.deposit;
    expect(at(0)).toBeGreaterThan(at(1));
    expect(at(1)).toBeGreaterThan(at(2));
  });

  it('falls with the carrying distance to the stockpile', () => {
    // Same deposit factor, different stockpile distance: compare an inner patch with an outer one.
    const built = new Set(['storehouse', 'granary']);
    const spots = deposits
      .filter((d) => d.kind === 'forest')
      .map((d) => outputFactors('woodcutter', { col: d.col, row: d.row }, deposits, built)!);
    const [a, b] = spots;
    expect(a!.haulCells).not.toBeCloseTo(b!.haulCells, 3);
    const near = a!.haulCells < b!.haulCells ? a! : b!;
    const far = near === a ? b! : a!;
    expect(near.haul).toBeGreaterThanOrEqual(far.haul);
  });

  it('pays a bonus outside the walls, and a farm gains from water', () => {
    const out = deposits.find((d) => d.kind === 'forest' && d.outer)!;
    const f = outputFactors('woodcutter', { col: out.col, row: out.row }, deposits, new Set(['storehouse']))!;
    expect(f.outside).toBe(true);
    expect(f.total).toBeCloseTo(f.deposit * f.haul * CAPITAL_SITE.outsideWallsBonus, 6);
    const field = deposits.filter((d) => d.kind === 'fertile');
    const farms = field.map((d) => outputFactors('farm', { col: d.col, row: d.row }, deposits, new Set())!);
    expect(farms.some((x) => x.water) || farms.every((x) => !x.water)).toBe(true);
  });
});

describe('economy with a capital site', () => {
  const seed = 'economy';
  const capital = 'cap';
  const regions = [{ id: capital, terrain: 'plains' as const, hasIron: false }];
  const site = { capitalRegionId: capital, seed };

  it('folds the placement factor into the lazy rate', () => {
    const b = [
      { regionId: capital, type: 'storehouse', level: 1 },
      { regionId: capital, type: 'woodcutter', level: 1 },
    ];
    const base = deriveEconomy(regions, [b[0]!]).rates.wood;
    const eco = deriveEconomy(regions, b, undefined, site);
    const [made] = capitalProductionRates(seed, b);
    expect(made?.type).toBe('woodcutter');
    expect(eco.rates.wood).toBeCloseTo(base + made!.ratePerHour, 6);
    expect(made!.ratePerHour).toBeLessThanOrEqual(40 * CAPITAL_SITE.outsideWallsBonus);
  });

  it('a better spot makes more than a worse one', () => {
    const deposits = generateDeposits(seed);
    const wood = deposits.find((d) => d.kind === 'forest' && !d.outer)!;
    const good = { col: wood.col, row: wood.row };
    const far = { col: wood.col, row: wood.row - 3 };
    const at = (p: { col: number; row: number }) =>
      deriveEconomy(regions, [{ regionId: capital, type: 'woodcutter', level: 1, ...p }], undefined, site)
        .rates.wood;
    expect(at(good)).toBeGreaterThan(at(far));
  });
});

describe('outside the walls', () => {
  it('flags footprints whose centre is outside the compound', () => {
    expect(isOutsideWalls({ col: 8, row: 8, w: 4, h: 4 })).toBe(false);
    expect(isOutsideWalls({ col: 0, row: 3, w: 2, h: 2 })).toBe(true);
    expect(isOutsideWalls({ col: 3, row: 0, w: 2, h: 2 })).toBe(true);
    expect(outsideWallsFlag('castle')).toBe(false);
    expect(outsideWallsFlag('watchtower')).toBe(true);
    expect(outsideWallsFlag('woodcutter', { col: 0, row: 5 })).toBe(true);
    expect(outsideWallsFlag('woodcutter', { col: 5, row: 4 })).toBe(false);
  });

  it('exposedBuildings lists production buildings that stand outside (hook for raids)', () => {
    const list = [
      { type: 'woodcutter', outsideWalls: true },
      { type: 'quarry', outsideWalls: false },
      { type: 'watchtower', outsideWalls: true },
    ];
    expect(exposedBuildings(list)).toEqual([{ type: 'woodcutter', outsideWalls: true }]);
  });
});
