import { describe, expect, it } from 'vitest';
import { ALL_SIM_UNITS, COMBAT_V2_UNITS, SIM_UNITS } from '@mamalik/shared';
import { isCombatV2, isCombatV3, rosterFor, rosterUnits, setCombatV2, setCombatV3 } from './rules.ts';
import { garrisonTotal } from './formation/draft.ts';
import { countTotal, UNIT_NAME, UNIT_PLURAL, UNIT_ROLE } from './season/trainView.ts';

describe('the unit list follows the season ruleset', () => {
  it('a default season lists the five units and no catapult or cavalry', () => {
    expect(rosterFor(false)).toEqual(SIM_UNITS);
    setCombatV2(false);
    setCombatV3(false);
    expect(isCombatV2()).toBe(false);
    expect(isCombatV3()).toBe(false);
    expect(rosterUnits()).not.toContain('catapult');
    expect(rosterUnits()).not.toContain('cavalry');
  });

  it('a Combat V2 season adds the catapult after the five', () => {
    setCombatV3(false);
    setCombatV2(true);
    expect(rosterUnits()).toEqual(COMBAT_V2_UNITS);
    expect(rosterUnits()).toEqual([...SIM_UNITS, 'catapult']);
    setCombatV2(false);
  });

  it('a Combat V3 season includes all seven units including heavy cavalry', () => {
    expect(rosterFor(false, true)).toEqual(ALL_SIM_UNITS);
    expect(rosterFor(true, true)).toEqual(ALL_SIM_UNITS);
    setCombatV2(false);
    setCombatV3(true);
    expect(isCombatV3()).toBe(true);
    expect(rosterUnits()).toEqual(ALL_SIM_UNITS);
    expect(rosterUnits()).toContain('catapult');
    expect(rosterUnits()).toContain('cavalry');
    setCombatV3(false);
  });

  it('has the Arabic name and one-line role of the catapult and cavalry', () => {
    expect(UNIT_NAME.catapult).toBe('منجنيق');
    expect(UNIT_PLURAL.catapult).toBe('مجانيق');
    expect(UNIT_ROLE.catapult).toBe('بيكسر الأسوار من بعيد');
    expect(UNIT_NAME.cavalry).toBe('فارس');
    expect(UNIT_PLURAL.cavalry).toBe('فرسان');
    expect(UNIT_ROLE.cavalry).toBe('سريع، بيكسر الرماة والمجانيق');
  });

  it('counts include catapults and cavalry wherever they stand', () => {
    expect(countTotal({ levy: 5, catapult: 5, cavalry: 4 })).toBe(14);
    expect(garrisonTotal({ spearman: 20, catapult: 5, cavalry: 10 })).toBe(35);
  });
});
