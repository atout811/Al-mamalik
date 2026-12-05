import { describe, expect, it } from 'vitest';
import { SIM_UNITS } from '@mamalik/shared';
import { isCombatV2, rosterFor, rosterUnits, setCombatV2 } from './rules.ts';
import { garrisonTotal } from './formation/draft.ts';
import { countTotal, UNIT_NAME, UNIT_PLURAL, UNIT_ROLE } from './season/trainView.ts';

describe('the unit list follows the season ruleset', () => {
  it('a default season lists the five units and no catapult', () => {
    expect(rosterFor(false)).toEqual(SIM_UNITS);
    setCombatV2(false);
    expect(isCombatV2()).toBe(false);
    expect(rosterUnits()).not.toContain('catapult');
  });

  it('a Combat V2 season adds the catapult after the five', () => {
    setCombatV2(true);
    expect(rosterUnits()).toEqual([...SIM_UNITS, 'catapult']);
    setCombatV2(false);
  });

  it('has the Arabic name and one-line role of the catapult', () => {
    expect(UNIT_NAME.catapult).toBe('منجنيق');
    expect(UNIT_PLURAL.catapult).toBe('مجانيق');
    expect(UNIT_ROLE.catapult).toBe('بيكسر الأسوار من بعيد');
  });

  it('counts include catapults wherever they stand', () => {
    expect(countTotal({ levy: 5, catapult: 5 })).toBe(10);
    expect(garrisonTotal({ spearman: 20, catapult: 5 })).toBe(25);
  });
});
