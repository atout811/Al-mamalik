/** Integrity checks so a balance edit can't leave the config tables pointing at nothing. */
import { describe, expect, it } from 'vitest';
import { BUILDING_IDS, BUILDINGS } from './buildings.ts';
import { RESOURCE_IDS, RESOURCES, STARTING_RESOURCES } from './resources.ts';
import { TERRAIN_IDS, TERRAINS } from './terrain.ts';
import { UNIT_IDS, UNITS } from './units.ts';

const positive = (n: number) => Number.isFinite(n) && n > 0;

describe('config tables', () => {
  it('every table is keyed by its own id', () => {
    for (const id of BUILDING_IDS) expect(BUILDINGS[id].id).toBe(id);
    for (const id of UNIT_IDS) expect(UNITS[id].id).toBe(id);
    for (const id of TERRAIN_IDS) expect(TERRAINS[id].id).toBe(id);
    expect(RESOURCES.map((r) => r.id)).toEqual([...RESOURCE_IDS]);
  });

  it('every resource, building and unit has Arabic and English names', () => {
    for (const def of [...RESOURCES, ...Object.values(BUILDINGS), ...Object.values(UNITS)]) {
      expect(def.nameAr.trim()).not.toBe('');
      expect(def.nameEn.trim()).not.toBe('');
    }
  });

  it('starting resources name every resource and are not negative', () => {
    for (const id of RESOURCE_IDS) expect(STARTING_RESOURCES[id]).toBeGreaterThanOrEqual(0);
  });

  it('buildings have positive costs, times and max levels', () => {
    for (const b of Object.values(BUILDINGS)) {
      expect(positive(b.baseBuildSeconds)).toBe(true);
      expect(b.maxLevel).toBeGreaterThanOrEqual(1);
      const costs = Object.values(b.baseCost);
      expect(costs.length).toBeGreaterThan(0);
      for (const c of costs) expect(positive(c)).toBe(true);
    }
  });

  it('the castle and independent outpost forts have their own level caps', () => {
    expect(
      Object.values(BUILDINGS)
        .filter((b) => !b.cappedByCastle)
        .map((b) => b.id),
    ).toEqual(['castle', 'fort']);
  });

  it('production buildings sit in regions and produce positive amounts', () => {
    for (const b of Object.values(BUILDINGS)) {
      for (const rule of b.production ?? []) {
        expect(['region', 'any']).toContain(b.location);
        expect(positive(rule.ratePerHourAtLevel1)).toBe(true);
      }
    }
  });

  it('units are trained in real buildings and only reference real units', () => {
    for (const u of Object.values(UNITS)) {
      expect(BUILDING_IDS).toContain(u.trainedAt);
      for (const other of [...u.strongAgainst, ...u.weakAgainst]) expect(UNIT_IDS).toContain(other);
      expect(positive(u.trainSeconds)).toBe(true);
      expect(positive(u.speed)).toBe(true);
      expect(positive(u.hp)).toBe(true);
      expect(u.populationCost).toBeGreaterThanOrEqual(1);
    }
  });

  it('the GDD counter table holds', () => {
    expect(UNITS.spearman.strongAgainst).toContain('knight');
    expect(UNITS.knight.weakAgainst).toContain('spearman');
    expect(UNITS.knight.strongAgainst).toContain('archer');
    expect(UNITS.knight.canClimbWalls).toBe(false);
    expect(UNITS.archer.onWallMultiplier).toBeGreaterThan(1);
  });

  it('knights are the fastest unit and the catapult the slowest', () => {
    const speeds = Object.values(UNITS).map((u) => u.speed);
    expect(UNITS.knight.speed).toBe(Math.max(...speeds));
    expect(UNITS.catapult.speed).toBe(Math.min(...speeds));
  });

  it('milestone-1 units are trained in milestone-1 buildings', () => {
    for (const u of Object.values(UNITS).filter((x) => x.milestone === 1)) {
      expect(BUILDINGS[u.trainedAt].milestone).toBe(1);
    }
  });
});
