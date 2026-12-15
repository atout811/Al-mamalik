import { describe, expect, it } from 'vitest';
import {
  BUILD_LANES,
  ECONOMY_START,
  SITE_BUILDINGS,
  SITE_COST_GROWTH,
  SLOT_BUILDINGS,
  SLOT_PRODUCERS,
  STOCKPILE,
  STOCK_RESOURCES,
} from '../config/economy.ts';
import { MAP_SITE_KINDS } from '../config/mapgen.ts';
import {
  addStock,
  buildRefund,
  demolishRefusal,
  zeroStock,
  kingdomEconomy,
  pickLane,
  planRegionBuild,
  retuneStock,
  siteBuildCost,
  siteBuildMs,
  siteOutputPerHour,
  slotBuildCost,
  slotMaxLevel,
  spendStock,
  stockAt,
  stockCap,
  stockShortfall,
  type BuildRequest,
  type Stockpile,
} from './economy.ts';

const H = 3_600_000;
const T0 = Date.UTC(2026, 11, 1, 12);

describe('production', () => {
  it('scales with stars and level, nothing before the first build', () => {
    expect(siteOutputPerHour('farmland', 2, 0)).toBe(0);
    expect(siteOutputPerHour('farmland', 1, 1)).toBe(14);
    expect(siteOutputPerHour('farmland', 2, 1)).toBe(28);
    expect(siteOutputPerHour('farmland', 3, 3)).toBeCloseTo(3 * 14 * 2.6);
  });

  it('pasture makes a little food', () => {
    expect(siteOutputPerHour('pasture', 1, 1)).toBeGreaterThan(0);
    expect(siteOutputPerHour('pasture', 1, 1)).toBeLessThan(siteOutputPerHour('farmland', 1, 1));
  });

  it('every level costs more and takes longer', () => {
    for (const kind of MAP_SITE_KINDS) {
      for (let l = 2; l <= 5; l++) {
        const a = siteBuildCost(kind, l - 1);
        const b = siteBuildCost(kind, l);
        expect(Object.values(b).reduce((x, y) => x + (y ?? 0), 0)).toBeGreaterThan(
          Object.values(a).reduce((x, y) => x + (y ?? 0), 0),
        );
        expect(siteBuildMs(l)).toBeGreaterThan(siteBuildMs(l - 1));
      }
    }
    expect(siteBuildMs(1)).toBeLessThan(10 * 60_000);
    expect(siteBuildMs(5)).toBeGreaterThanOrEqual(H);
  });

  it('every slot building has a cost and time for each level', () => {
    for (const b of SLOT_BUILDINGS) {
      expect(slotMaxLevel(b)).toBeGreaterThanOrEqual(1);
      for (let l = 1; l <= slotMaxLevel(b); l++)
        expect(Object.keys(slotBuildCost(b, l)).length).toBeGreaterThan(0);
    }
    expect(slotMaxLevel('fort')).toBe(3);
  });

  it('keeps site upgrades and slot buildings gold-free', () => {
    for (const kind of MAP_SITE_KINDS) {
      expect(siteBuildCost(kind, 1)).toEqual(SITE_BUILDINGS[kind].baseCost);
      for (let level = 2; level <= 5; level++) {
        const expectedTotal = Object.values(SITE_BUILDINGS[kind].baseCost).reduce(
          (sum, amount) => sum + Math.round(((amount ?? 0) * SITE_COST_GROWTH ** (level - 1)) / 5) * 5,
          0,
        );
        const cost = siteBuildCost(kind, level);
        expect(Object.values(cost).reduce((sum, amount) => sum + (amount ?? 0), 0)).toBe(expectedTotal);
        expect(cost.gold).toBeUndefined();
      }
    }
    for (const b of SLOT_BUILDINGS) {
      for (let l = 1; l <= slotMaxLevel(b); l++) expect(slotBuildCost(b, l).gold).toBeUndefined();
    }
    expect(siteBuildCost('farmland', 2)).toEqual({ wood: 130, stone: 50 });
    expect(slotBuildCost('barracks', 1)).toEqual({ wood: 120, stone: 80 });
    expect(slotBuildCost('fort', 3)).toEqual({ wood: 350, stone: 750, iron: 150 });
  });

  it('no single cost needs more than the storehouse-free floor at low levels', () => {
    for (const kind of MAP_SITE_KINDS)
      for (const n of Object.values(siteBuildCost(kind, 3))) expect(n).toBeLessThanOrEqual(STOCKPILE.minCap);
  });
});

describe('kingdom economy', () => {
  const regions = [
    { id: 'cap', ownerId: 'k', sites: [{ kind: 'farmland' as const, stars: 2, level: 1 }], slots: [] },
    { id: 'near', ownerId: 'k', sites: [{ kind: 'forest' as const, stars: 1, level: 1 }], slots: [] },
    { id: 'enemy', ownerId: 'x', sites: [{ kind: 'quarry' as const, stars: 3, level: 5 }], slots: [] },
    {
      id: 'far',
      ownerId: 'k',
      sites: [{ kind: 'quarry' as const, stars: 1, level: 1 }],
      slots: [{ building: 'storehouse', level: 2 }],
    },
  ];
  const roads: [string, string][] = [
    ['cap', 'near'],
    ['near', 'enemy'],
    ['enemy', 'far'],
  ];
  const eco = kingdomEconomy({ kingdomId: 'k', capitalId: 'cap', regions, roads });

  it('sums own regions only', () => {
    expect(eco.ratePerHour.food).toBe(28);
    expect(eco.ratePerHour.wood).toBe(12);
    expect(eco.regions.has('enemy')).toBe(false);
  });

  it('a resource building in a slot makes what a 1-star site makes, halved when cut off', () => {
    const slots = SLOT_PRODUCERS.map((building) => ({ building, level: 2 }));
    const at = (id: string, ownerId: string, s: typeof slots) => ({ id, ownerId, sites: [], slots: s });
    const on = kingdomEconomy({
      kingdomId: 'k',
      capitalId: 'cap',
      regions: [at('cap', 'k', slots), at('far', 'k', slots)],
      roads: [],
    });
    const full = on.regions.get('cap')?.production ?? zeroStock();
    for (const b of SLOT_PRODUCERS)
      expect(full[SITE_BUILDINGS[b].resource]).toBeCloseTo(siteOutputPerHour(b, 1, 2));
    expect(full.gold).toBe(0);
    expect(on.regions.get('far')?.production.food).toBeCloseTo(full.food / 2);
    for (const b of SLOT_PRODUCERS)
      for (let l = 1; l <= slotMaxLevel(b); l++) expect(slotBuildCost(b, l)).toEqual(siteBuildCost(b, l));
  });

  it('demolishing needs own land, a building, no work and no incoming attack', () => {
    const ok = { regionOwned: true, slot: { building: 'fort' }, busy: false, underAttack: false };
    expect(demolishRefusal(ok)).toBeNull();
    expect(demolishRefusal({ ...ok, regionOwned: false })).toBe('site_not_yours');
    expect(demolishRefusal({ ...ok, slot: null })).toBe('site_not_found');
    expect(demolishRefusal({ ...ok, slot: { building: null } })).toBe('site_not_built');
    expect(demolishRefusal({ ...ok, busy: true })).toBe('demolish_busy');
    expect(demolishRefusal({ ...ok, underAttack: true })).toBe('demolish_under_attack');
  });

  it('a region cut off from the capital produces half', () => {
    expect(eco.regions.get('far')?.supplied).toBe(false);
    expect(eco.regions.get('far')?.production.stone).toBe(3.5);
    expect(eco.regions.get('near')?.supplied).toBe(true);
  });

  it('cap is 12h of production, floored, and storehouses raise both', () => {
    expect(stockCap(100, 0)).toBe(1200);
    expect(stockCap(10, 0)).toBe(STOCKPILE.minCap);
    expect(stockCap(100, 2)).toBe(100 * (12 + 2 * STOCKPILE.storehouseHoursPerLevel));
    expect(eco.storehouseLevels).toBe(2);
    expect(eco.cap.food).toBe(STOCKPILE.minCap + 2 * STOCKPILE.storehouseFloorPerLevel);
  });

  it('no capital means nothing is supplied', () => {
    const e = kingdomEconomy({ kingdomId: 'k', capitalId: null, regions, roads });
    expect(e.ratePerHour.food).toBe(14);
  });
});

describe('stockpile', () => {
  const stock = (amount: number, rate: number, cap = 1000): Stockpile =>
    Object.fromEntries(
      STOCK_RESOURCES.map((k) => [k, { amount, ratePerHour: rate, cap, updatedAt: T0 }]),
    ) as Stockpile;

  it('grows lazily up to the cap', () => {
    const s = stock(100, 50);
    expect(stockAt(s, T0 + 2 * H).food).toBe(200);
    expect(stockAt(s, T0 + 100 * H).food).toBe(1000);
  });

  it('spends after settling and refuses what it cannot cover', () => {
    const s = stock(100, 50);
    expect(stockShortfall(s, { wood: 150 }, T0)).toEqual(['wood']);
    expect(stockShortfall(s, { wood: 150 }, T0 + H)).toEqual([]);
    const after = spendStock(s, { wood: 150 }, T0 + H);
    expect(stockAt(after, T0 + H).wood).toBe(0);
    expect(stockAt(after, T0 + H).food).toBe(150);
    expect(() => spendStock(s, { iron: 500 }, T0)).toThrow(RangeError);
  });

  it('retune settles at the old rate before switching', () => {
    const s = retuneStock(
      stock(0, 10),
      { ...ECONOMY_START.stockpile, food: 100 },
      ECONOMY_START.stockpile,
      T0 + H,
    );
    expect(s.food.amount).toBe(10);
    expect(s.food.ratePerHour).toBe(100);
    expect(s.food.cap).toBe(ECONOMY_START.stockpile.food);
  });

  it('retune trims the stored amount to a smaller cap', () => {
    const s = retuneStock(
      stock(500, 0),
      ECONOMY_START.stockpile,
      { ...ECONOMY_START.stockpile, food: 100 },
      T0,
    );
    expect(s.food.amount).toBe(100);
  });

  it('refunds may go over the cap', () => {
    const s = addStock(stock(1000, 10), { gold: 50 }, T0);
    expect(stockAt(s, T0 + H).gold).toBe(1050);
  });

  it('retune preserves over-cap loot and refunds when cap did not shrink', () => {
    const base = addStock(stock(1000, 10), { food: 250, gold: 150 }, T0);
    const sameCap = { food: 1000, wood: 1000, stone: 1000, iron: 1000, gold: 1000 };
    const retunedSame = retuneStock(base, { food: 20, wood: 0, stone: 0, iron: 0, gold: 10 }, sameCap, T0);
    expect(retunedSame.food.amount).toBe(1250);
    expect(retunedSame.gold.amount).toBe(1150);

    const biggerCap = { ...sameCap, food: 1100, gold: 1500 };
    const retunedBigger = retuneStock(
      retunedSame,
      { food: 20, wood: 0, stone: 0, iron: 0, gold: 10 },
      biggerCap,
      T0,
    );
    expect(retunedBigger.food.amount).toBe(1250);
    expect(retunedBigger.gold.amount).toBe(1150);
  });
});

describe('build queue', () => {
  const empty = { main: { active: 0, queued: 0 }, capital: { active: 0, queued: 0 } };
  const base: BuildRequest = {
    command: 'build_site',
    regionOwned: true,
    isCapital: false,
    target: { kind: 'site', siteKind: 'forest', level: 0 },
    otherSlotBuildings: [],
    targetBusy: false,
    lanes: empty,
  };

  it('builds a site from level 0', () => {
    const p = planRegionBuild(base);
    expect(p).toMatchObject({ ok: true, lane: 'main', startsNow: true, targetLevel: 1, building: null });
  });

  it('only on own land', () => {
    expect(planRegionBuild({ ...base, regionOwned: false })).toEqual({ ok: false, error: 'site_not_yours' });
  });

  it('refuses a missing target, a busy target, the wrong command and max level', () => {
    expect(planRegionBuild({ ...base, target: null })).toMatchObject({ error: 'site_not_found' });
    expect(planRegionBuild({ ...base, targetBusy: true })).toMatchObject({ error: 'already_building' });
    expect(planRegionBuild({ ...base, command: 'upgrade' })).toMatchObject({ error: 'site_not_built' });
    expect(planRegionBuild({ ...base, command: 'build_slot' })).toMatchObject({ error: 'site_not_found' });
    expect(
      planRegionBuild({ ...base, target: { kind: 'site', siteKind: 'forest', level: 1 } }),
    ).toMatchObject({
      error: 'already_building',
    });
    expect(
      planRegionBuild({
        ...base,
        command: 'upgrade',
        target: { kind: 'site', siteKind: 'forest', level: 5 },
      }),
    ).toMatchObject({ error: 'max_level' });
  });

  it('slots: empty only, a known building, once per region, no houses', () => {
    const slot = {
      ...base,
      command: 'build_slot' as const,
      target: { kind: 'slot' as const, building: null, level: 0 },
    };
    expect(planRegionBuild({ ...slot, building: 'barracks' })).toMatchObject({
      ok: true,
      building: 'barracks',
    });
    expect(planRegionBuild({ ...slot, building: 'houses' })).toMatchObject({ error: 'building_unavailable' });
    expect(planRegionBuild({ ...slot, building: 'fort', otherSlotBuildings: ['fort'] })).toMatchObject({
      error: 'building_once_per_region',
    });
    expect(
      planRegionBuild({
        ...slot,
        building: 'fort',
        target: { kind: 'slot', building: 'barracks', level: 1 },
      }),
    ).toMatchObject({ error: 'slot_taken' });
    const up = { ...slot, command: 'upgrade' as const };
    expect(planRegionBuild({ ...up, target: { kind: 'slot', building: 'fort', level: 2 } })).toMatchObject({
      ok: true,
      targetLevel: 3,
    });
    expect(planRegionBuild({ ...up, target: { kind: 'slot', building: 'fort', level: 3 } })).toMatchObject({
      error: 'max_level',
    });
    expect(
      planRegionBuild({ ...up, target: { kind: 'slot', building: 'watchtower', level: 1 } }),
    ).toMatchObject({
      ok: true,
      targetLevel: 2,
    });
    expect(
      planRegionBuild({ ...up, target: { kind: 'slot', building: 'watchtower', level: 2 } }),
    ).toMatchObject({
      error: 'max_level',
    });
    expect(planRegionBuild({ ...up, target: { kind: 'slot', building: null, level: 0 } })).toMatchObject({
      error: 'site_not_built',
    });
  });

  it('2 running + 3 waiting, then full', () => {
    expect(pickLane(false, { ...empty, main: { active: 1, queued: 0 } })).toEqual({
      lane: 'main',
      startsNow: true,
    });
    expect(pickLane(false, { ...empty, main: { active: 2, queued: 2 } })).toEqual({
      lane: 'main',
      startsNow: false,
    });
    expect(pickLane(false, { ...empty, main: { active: 2, queued: 3 } })).toBeNull();
    expect(BUILD_LANES.main).toEqual({ active: 2, queued: 3 });
  });

  it('the capital has its own lane first, then spills into the main one', () => {
    expect(pickLane(true, empty)).toEqual({ lane: 'capital', startsNow: true });
    expect(pickLane(true, { ...empty, capital: { active: 1, queued: 0 } })).toEqual({
      lane: 'main',
      startsNow: true,
    });
    expect(pickLane(true, { main: { active: 2, queued: 0 }, capital: { active: 1, queued: 0 } })).toEqual({
      lane: 'capital',
      startsNow: false,
    });
    expect(pickLane(true, { main: { active: 2, queued: 3 }, capital: { active: 1, queued: 3 } })).toBeNull();
  });

  it('cancel gives all of a waiting order back and half of a running one', () => {
    expect(buildRefund({ wood: 101, stone: 40 }, 'queued')).toEqual({ wood: 101, stone: 40 });
    expect(buildRefund({ wood: 101, stone: 40 }, 'in_progress')).toEqual({ wood: 50, stone: 20 });
  });
});
