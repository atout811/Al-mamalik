import { describe, expect, it } from 'vitest';
import { warGoals, warOdds, troopShare } from './warCard.ts';

describe('war card goals', () => {
  const region = { isCapital: false, ownVassal: false, pactPartner: false, plunderStock: 0, burnTargets: [] };

  it('offers only capture on a region with no loot or burn targets', () => {
    expect(warGoals(region)).toEqual({ goals: ['capture'], breaksPact: false });
  });

  it('adds plunder and burn independently, and never offers siege on a region', () => {
    expect(warGoals({ ...region, plunderStock: 5 }).goals).toEqual(['capture', 'plunder']);
    expect(warGoals({ ...region, burnTargets: ['forest-0'] }).goals).toEqual(['capture', 'burn']);
    expect(warGoals({ ...region, plunderStock: 5, burnTargets: ['forest-0'] }).goals).toEqual([
      'capture',
      'plunder',
      'burn',
    ]);
  });

  it('offers capital goals and keeps them when attacking a pact partner', () => {
    const capital = { ...region, isCapital: true, pactPartner: true, burnTargets: ['farm'] };
    expect(warGoals(capital)).toEqual({ goals: ['capture', 'plunder', 'burn', 'siege'], breaksPact: true });
    expect(warGoals({ ...capital, burnTargets: [], plunderProtected: true }).goals).toEqual([
      'capture',
      'siege',
    ]);
    expect(warGoals({ ...capital, occupied: true }).goals).toEqual(['capture']);
  });

  it.each([false, true])('hides all attacks on an own vassal (capital=%s)', (isCapital) => {
    expect(
      warGoals({
        ...region,
        isCapital,
        ownVassal: true,
        pactPartner: true,
        plunderStock: 50,
        burnTargets: ['farm'],
      }),
    ).toEqual({ goals: [], breaksPact: false });
  });
});

describe('war card odds', () => {
  it.each([
    [0, 'خسارة أكيدة', 1],
    [0.01, 'ضعيفة', 2],
    [0.349, 'ضعيفة', 2],
    [0.35, 'متقاربة', 3],
    [0.649, 'متقاربة', 3],
    [0.65, 'كويسة', 4],
    [0.899, 'كويسة', 4],
    [0.9, 'مضمونة تقريباً', 5],
    [1, 'مضمونة تقريباً', 5],
  ] as const)('places %s in the %s band', (share, label, filled) => {
    expect(warOdds(share)).toEqual({ label, filled });
  });

  it('does not turn missing scout odds into a loss', () => {
    expect(warOdds(null)).toBeNull();
    expect(warOdds(undefined)).toBeNull();
  });

  it('rounds a mixed army once and keeps small armies marchable', () => {
    expect(troopShare({ spearman: 11, archer: 9, swordsman: 1 }, 0.5)).toEqual({ spearman: 6, archer: 5 });
    expect(troopShare({ spearman: 1 }, 0.1)).toEqual({ spearman: 1 });
    expect(troopShare({ spearman: 11, archer: 9 }, 1)).toEqual({ spearman: 11, archer: 9 });
  });
});
