import { describe, expect, it } from 'vitest';
import { SCOUTING } from '../config/map.ts';
import { banditsAt } from '../map/bandits.ts';
import { estimateBattle, troopRange } from './estimate.ts';
import { recallRoute, unitTotal } from './march.ts';
import { hoursUntilEmpty, starveArmy } from '../kingdom/upkeep.ts';
import { regionExposure } from '../map/exposure.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';

const HOUR = MS_PER_HOUR;

describe('round-one command rules', () => {
  it('bounds bandits using the current reinforced garrison without publishing the mix', () => {
    const before = { spearman: 17, archer: 7 };
    const garrison = banditsAt(before, 0, 48 * HOUR);
    expect(garrison).toEqual({ spearman: 19, archer: 7 });
    expect(troopRange(unitTotal(before), SCOUTING.banditRangeStep)).toEqual({ min: 20, max: 24 });
    const troops = troopRange(unitTotal(garrison), SCOUTING.banditRangeStep);
    expect(troops).toEqual({ min: 25, max: 29 });
    const defence = { kind: 'bandits', troops, terrain: 'mountain', fortLevel: 0 } as const;
    const estimate = estimateBattle({ spearman: 90 }, {}, defence);
    expect(estimate).toMatchObject({ source: 'bandits', outlook: 'favorable', defenders: troops });
    expect(estimateBattle({ spearman: 90 }, {}, defence)).toEqual(estimate);
    expect(estimateBattle({ spearman: 90 }, {}, { kind: 'unknown' })).toEqual({
      source: 'unknown',
      outlook: 'unknown',
    });
  });

  it('does not turn a concealed last-seen garrison into a free capture', () => {
    const scout = {
      regionId: 'outpost',
      terrain: 'forest',
      units: {},
      unitsConcealed: true,
      pieces: [],
      seenAt: HOUR,
    } as const;
    expect(
      estimateBattle({ spearman: 10 }, {}, { kind: 'last_seen', scout, isCapital: false, fortLevel: 0 }),
    ).toEqual({ source: 'last_seen', outlook: 'unknown', seenAt: HOUR });
  });

  it('retraces the partial current leg and pauses outbound progress during the truce', () => {
    const depart = Date.UTC(2026, 10, 21, 21);
    const truce = Date.UTC(2026, 10, 21, 23);
    const duringTruce = truce + 2 * HOUR;
    const arrival = depart + 16 * HOUR;
    const units = { spearman: 10 };
    const before = recallRoute(['a', 'b', 'c'], [4, 4], [6, 4], units, depart, arrival, truce);
    const later = recallRoute(['a', 'b', 'c'], [4, 4], [6, 4], units, depart, arrival, duringTruce);
    expect(before).toEqual({ path: ['b', 'a'], startFraction: 0.5, arrivesAt: truce + 11 * HOUR });
    expect(later).toEqual(before);
  });

  it('forecasts depletion and apportions hourly starvation without mutating the army', () => {
    expect(hoursUntilEmpty({ amount: 24, updatedAt: 0, cap: 1000, ratePerHour: -2 }, 2 * HOUR)).toBe(10);
    const units = { spearman: 30, archer: 10 };
    expect(starveArmy(units)).toEqual({ spearman: 28, archer: 10 });
    expect(starveArmy({ archer: 1 })).toEqual({});
    expect(units).toEqual({ spearman: 30, archer: 10 });
  });

  it('marks an empty enemy border as exposed', () => {
    const enemy = { ownerKingdomId: 'enemy' };
    expect(regionExposure('mine', 0, [enemy]).exposed).toBe(true);
    expect(regionExposure('mine', 1, [enemy]).exposed).toBe(false);
    expect(regionExposure('mine', 0, [{ ownerKingdomId: null }]).exposed).toBe(false);
  });
});

describe('round 3 recon estimates', () => {
  it('never turns an unverified old headcount into combat odds', () => {
    const scout = { regionId: 'enemy', terrain: 'plains', pieces: [], units: {}, seenAt: HOUR } as const;
    expect(
      estimateBattle({ spearman: 30 }, {}, { kind: 'last_seen', scout, isCapital: false, fortLevel: 0 }),
    ).toEqual({ source: 'last_seen', outlook: 'unknown', seenAt: HOUR });
  });
});
