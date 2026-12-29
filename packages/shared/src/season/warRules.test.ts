import { describe, expect, it } from 'vitest';
import { WAR_RULES } from '../config/warRules.ts';
import { realMs } from '../time/clock.ts';
import { planTrain, trainMs } from '../training/training.ts';
import { inboxText } from '../inbox/inbox.ts';
import {
  WAR_MAX_ORDER,
  besiegedRegions,
  isInnerRegion,
  newlyBesieged,
  refillNeed,
  refillShare,
  returningWounded,
  sameMix,
  seasonHasWarRules,
  warTrainFactor,
  type WarMap,
} from './warRules.ts';

// cap - near - front - far - farther, and `front` touches the enemy.
const map = (owners: Partial<Record<string, string | null>> = {}): WarMap => ({
  kingdomId: 'me',
  capitalId: 'cap',
  regions: ['cap', 'near', 'front', 'far', 'farther', 'enemy', 'wild'].map((id) => ({
    id,
    ownerId: id in owners ? (owners[id] ?? null) : id === 'enemy' ? 'foe' : id === 'wild' ? null : 'me',
  })),
  roads: [
    { a: 'cap', b: 'near' },
    { a: 'near', b: 'front' },
    { a: 'front', b: 'far' },
    { a: 'far', b: 'farther' },
    { a: 'enemy', b: 'front' },
    { a: 'near', b: 'wild' },
  ],
});

describe('war rules', () => {
  it('belong only to seasons that started with them', () => {
    expect(seasonHasWarRules({ warRules: true })).toBe(true);
    for (const old of [null, undefined, {}, { warRules: 'true' }, { battlePlan: true }])
      expect(seasonHasWarRules(old)).toBe(false);
  });

  it('train 100 soldiers in 3.5 to 5.5 real hours of a 7-day season, and twice that under siege', () => {
    const hours = (unit: 'swordsman' | 'cavalry' | 'shieldbearer', supplied = true) =>
      realMs({ speed: 3, truce: true }, trainMs(unit, 100, 1, true) * warTrainFactor(supplied)) / 3_600_000;
    for (const unit of ['swordsman', 'cavalry', 'shieldbearer'] as const) {
      expect(hours(unit)).toBeGreaterThan(3.5);
      expect(hours(unit)).toBeLessThan(5.5);
      expect(hours(unit, false)).toBeCloseTo(hours(unit) * 2, 5);
    }
  });

  it('take a full region in one order at any barracks level', () => {
    const order = (count: number, maxCount?: number) =>
      planTrain({
        regionOwned: true,
        barracksLevel: 1,
        unit: 'swordsman',
        combatV6: true,
        count,
        running: false,
        waiting: 0,
        ...(maxCount ? { maxCount } : {}),
      });
    expect(order(150, WAR_MAX_ORDER).ok).toBe(true);
    expect(order(151, WAR_MAX_ORDER)).toEqual({ ok: false, error: 'batch_too_big' });
    expect(order(26)).toEqual({ ok: false, error: 'batch_too_big' });
  });

  it('return half of the fallen by type, never more than fell', () => {
    expect(returningWounded({ swordsman: 41, archer: 1 }, { swordsman: 20 })).toEqual({ swordsman: 10 });
    expect(returningWounded({ swordsman: 10 }, { swordsman: 10 })).toEqual({});
  });

  it('find the regions with no road, and only the ones this loss cut', () => {
    expect(besiegedRegions(map())).toEqual([]);
    expect(besiegedRegions(map({ front: 'foe' }))).toEqual(['far', 'farther']);
    expect(newlyBesieged(map({ front: 'foe' }), ['front'])).toEqual(['far', 'farther']);
    // `farther` was already cut off when `near` falls.
    expect(newlyBesieged(map({ far: 'foe', near: 'foe' }), ['near'])).toEqual(['front']);
  });

  it('count a region as inner when it touches no other player, bandits or not', () => {
    expect(isInnerRegion(map(), 'near')).toBe(true);
    expect(isInnerRegion(map(), 'front')).toBe(false);
  });

  it('refill to 100 within the cap, keep 50 behind and send the same mix', () => {
    expect(refillNeed({ present: 30, load: 30 })).toBe(70);
    expect(refillNeed({ present: 30, load: 130 })).toBe(20);
    expect(refillNeed({ present: 120, load: 120 })).toBe(0);
    expect(refillShare({ swordsman: 60, archer: 30 }, 70)).toEqual({ swordsman: 27, archer: 13 });
    expect(refillShare({ swordsman: 90 }, 10)).toEqual({ swordsman: 10 });
    expect(refillShare({ swordsman: WAR_RULES.refillKeep + 4 }, 70)).toBeNull();
    for (let take = 0; take <= 11; take++) {
      const mix = sameMix({ swordsman: 7, archer: 3, cavalry: 1 }, take) as Record<string, number>;
      expect(Object.values(mix).reduce((n, v) => n + v, 0)).toBe(take);
    }
  });

  it('say the siege in counted Arabic', () => {
    const title = (cut: string[]) =>
      inboxText({ id: '1', kind: 'siege', createdAt: 0, data: { regionName: 'الوادي', cut } }).title;
    expect(title(['أ'])).toBe('الطريق اتقطع، إقليم محاصر');
    expect(title(['أ', 'ب'])).toBe('الطريق اتقطع، إقليمين محاصرين');
    expect(title(['أ', 'ب', 'ج'])).toMatch(/أقاليم محاصرين$/);
    const card = { id: '1', kind: 'siege', createdAt: 0 } as const;
    expect(inboxText({ ...card, data: { regionName: 'و', cut: ['أ', 'ب', 'ج'] } }).detail).toMatch(
      /^أ، ب و. كمان · التدريب/,
    );
  });
});
