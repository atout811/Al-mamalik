import { describe, expect, it } from 'vitest';
import { ERA1_STARTER_UNITS, ERA2_UNLOCK_UNITS } from '../config/eras.ts';
import { isV6UnitUnlockedInEra, resolveSeasonEra, unitsAtSeasonTime, unlockedV6UnitsForEra } from './eras.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('3-Era season pacing (2026-12-20)', () => {
  it.each([7, 14, 21])('gates only new %i-day seasons at the exact opening instant', (days) => {
    const startsAt = 123456;
    const season = { startsAt, endsAt: startsAt + days * DAY_MS };
    const live = { ...season, arabianDawn: true };
    const unlock = startsAt + (days / 7) * 2 * DAY_MS;
    expect(unitsAtSeasonTime(season, startsAt)).toHaveLength(7);
    expect(unitsAtSeasonTime(live, unlock - 1)).toEqual(ERA1_STARTER_UNITS);
    expect(unitsAtSeasonTime(live, unlock)).toHaveLength(7);
  });

  it('scales cleanly across 7d, 14d, and 21d seasons', () => {
    // 7-day default: D1-2 Era 1, D3-5 Era 2, D6-7 Era 3
    expect(resolveSeasonEra(0, 7 * DAY_MS).era.id).toBe(1);
    expect(resolveSeasonEra(1.9 * DAY_MS, 7 * DAY_MS).era.id).toBe(1);
    expect(resolveSeasonEra(2 * DAY_MS, 7 * DAY_MS).era.id).toBe(2);
    expect(resolveSeasonEra(4.9 * DAY_MS, 7 * DAY_MS).era.id).toBe(2);
    expect(resolveSeasonEra(5 * DAY_MS, 7 * DAY_MS).era.id).toBe(3);

    // 21-day season: D1-6 Era 1, D7-14 Era 2, D15-21 Era 3
    expect(resolveSeasonEra(5.9 * DAY_MS, 21 * DAY_MS).era.id).toBe(1);
    expect(resolveSeasonEra(6 * DAY_MS, 21 * DAY_MS).era.id).toBe(2);
    expect(resolveSeasonEra(15 * DAY_MS, 21 * DAY_MS).era.id).toBe(3);
  });

  it('unlocks the approved 5 Era-1 starters and the remaining 2 in Era 2', () => {
    expect(unlockedV6UnitsForEra(1)).toEqual(ERA1_STARTER_UNITS);
    expect(isV6UnitUnlockedInEra('halberdier', 1)).toBe(true);
    expect(isV6UnitUnlockedInEra('cavalry', 1)).toBe(true);
    expect(isV6UnitUnlockedInEra('swordsman', 1)).toBe(false);
    expect(isV6UnitUnlockedInEra('sapper', 1)).toBe(true);
    expect(isV6UnitUnlockedInEra('hakim', 1)).toBe(false);

    for (const u of ERA2_UNLOCK_UNITS) {
      expect(isV6UnitUnlockedInEra(u, 2)).toBe(true);
      expect(isV6UnitUnlockedInEra(u, 3)).toBe(true);
    }
  });

  it('opens traps/relics in Era 2 and contested shrines in Era 3', () => {
    const e1 = resolveSeasonEra(0, 7 * DAY_MS).era;
    const e2 = resolveSeasonEra(3 * DAY_MS, 7 * DAY_MS).era;
    const e3 = resolveSeasonEra(6 * DAY_MS, 7 * DAY_MS).era;
    expect(e1.ruinsOpen).toBe(true);
    expect(e1.trapsAndRelicsOpen).toBe(false);
    expect(e2.trapsAndRelicsOpen).toBe(true);
    expect(e2.comebackBonusCharge).toBe(1);
    expect(e2.contestedShrinesOpen).toBe(false);
    expect(e3.contestedShrinesOpen).toBe(true);
  });
});
