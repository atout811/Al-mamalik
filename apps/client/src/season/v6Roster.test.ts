/** Combat V6 seasons list the seven V6 types (and their V6 names) everywhere a card indexes by unit id. */
import { afterEach, describe, expect, it } from 'vitest';
import { V6_UNITS } from '@mamalik/shared';
import { allUnitsNow, rosterUnits, setCombatV6 } from '../rules.ts';
import { UNIT_NAME, UNIT_PLURAL } from './trainView.ts';

afterEach(() => setCombatV6(false));

describe('V6 roster and names', () => {
  it('lists the seven V6 types for march, move and army cards, and the old roster otherwise', () => {
    expect(rosterUnits()).not.toContain('shieldbearer');
    setCombatV6(true);
    expect([...rosterUnits()]).toEqual([...V6_UNITS]);
    expect([...allUnitsNow()]).toEqual([...V6_UNITS]);
  });
  it('uses the V6 names in a V6 season only', () => {
    expect(UNIT_PLURAL.swordsman).toBe('سيافة');
    setCombatV6(true);
    expect(UNIT_PLURAL.swordsman).toBe('هدّامين');
    expect((UNIT_NAME as Record<string, string>).halberdier).toBe('صخر');
    expect((UNIT_PLURAL as Record<string, string>).shieldbearer).toBe('حاملين الترس');
  });
});
