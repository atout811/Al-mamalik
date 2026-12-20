import { describe, expect, it } from 'vitest';
import { ALL_SIM_UNITS } from './battleSim.ts';
import { BATTLE_SIM_HEX, V6X_TYPES } from './battleSimHex.ts';
import {
  ALL_STORED_UNITS,
  V6_ONLY_UNITS,
  V6_TRAIN,
  V6_UNITS,
  V6_UNIT_NAMES,
  V6_UPGRADES,
  V6_UPGRADE_STEPS,
  V6_LEVELS,
} from './v6Units.ts';

describe('Combat V6 unit vocabulary and economy config', () => {
  it('has the seven sim types, each with a name, a train def and an upgrade def', () => {
    expect([...V6_UNITS]).toEqual([...V6X_TYPES]);
    for (const u of V6_UNITS) {
      expect(V6_UNIT_NAMES[u].nameAr.length).toBeGreaterThan(0);
      expect(V6_TRAIN[u].seconds).toBeGreaterThan(0);
      expect(Object.keys(V6_UPGRADES[u].cost).length).toBeGreaterThan(0);
    }
    expect(V6_UPGRADE_STEPS).toHaveLength(V6_LEVELS.max - V6_LEVELS.min);
    expect(V6_LEVELS.max).toBe(BATTLE_SIM_HEX.levels.max);
  });

  it('the four V6-only ids are new; the other three reuse old ids', () => {
    for (const u of V6_ONLY_UNITS) expect((ALL_SIM_UNITS as readonly string[]).includes(u)).toBe(false);
    for (const u of ['swordsman', 'archer', 'cavalry'])
      expect((ALL_SIM_UNITS as readonly string[]).includes(u)).toBe(true);
    expect(new Set(ALL_STORED_UNITS).size).toBe(ALL_SIM_UNITS.length + 4);
  });

  it('every V6 type trains from barracks level 1 (a weak player can fill 12 slots)', () => {
    for (const u of V6_UNITS) expect(V6_TRAIN[u].unlockLevel).toBe(1);
  });
});
