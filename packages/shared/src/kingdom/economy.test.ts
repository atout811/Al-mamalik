import { describe, expect, it } from 'vitest';
import {
  CAPITAL_BASE_POPULATION_CAP,
  CAPITAL_BASE_RATE_PER_HOUR,
  MIN_STORAGE_CAP,
} from '../config/resources.ts';
import { productionPerHour } from '../buildings/levels.ts';
import { deriveEconomy } from './economy.ts';

const regions = [
  { id: 'pla', terrain: 'plains', hasIron: false },
  { id: 'for', terrain: 'forest', hasIron: false },
  { id: 'cap', terrain: 'plains', hasIron: false },
] as const;

describe('deriveEconomy', () => {
  it('gives the base capital economy with no buildings', () => {
    const e = deriveEconomy(regions, []);
    expect(e.rates).toEqual(CAPITAL_BASE_RATE_PER_HOUR);
    expect(e.populationCap).toBe(CAPITAL_BASE_POPULATION_CAP);
    expect(e.caps.wood).toBe(MIN_STORAGE_CAP);
  });

  it('adds production, houses and storage floors', () => {
    const e = deriveEconomy(regions, [
      { regionId: 'pla', type: 'farm', level: 2 },
      { regionId: 'for', type: 'woodcutter', level: 1 },
      { regionId: 'cap', type: 'houses', level: 3 },
      { regionId: 'cap', type: 'storehouse', level: 2 },
      { regionId: 'cap', type: 'granary', level: 1 },
    ]);
    const farm = productionPerHour('farm', 2, regions[0])?.ratePerHour ?? 0;
    expect(e.rates.food).toBeCloseTo(CAPITAL_BASE_RATE_PER_HOUR.food + farm);
    expect(e.rates.wood).toBe(CAPITAL_BASE_RATE_PER_HOUR.wood + 40);
    expect(e.populationCap).toBe(CAPITAL_BASE_POPULATION_CAP + 120);
    expect(e.caps.wood).toBe(MIN_STORAGE_CAP + 1000);
    expect(e.caps.food).toBe(Math.max(MIN_STORAGE_CAP + 500, e.rates.food * 12));
  });

  it('ignores buildings in regions the kingdom no longer owns', () => {
    const e = deriveEconomy([regions[2]], [{ regionId: 'pla', type: 'farm', level: 1 }]);
    expect(e.rates.food).toBe(CAPITAL_BASE_RATE_PER_HOUR.food);
  });
});
