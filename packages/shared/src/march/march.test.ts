import { describe, expect, it } from 'vitest';
import { pathHours } from '../army/march.ts';
import { MARCH_RULES } from '../config/march.ts';
import { isTruce } from '../time/truce.ts';
import {
  afterFight,
  armyMarchHours,
  armyMarchSpeed,
  armyPosition,
  armyTotal,
  carryCapacity,
  droppedLevel,
  legEndsAt,
  lootPlan,
  marchDrag,
  marchLegs,
  planMarchGoal,
  planMarchTimes,
  recallPlan,
  returnArrival,
  roundArmySize,
  sizeBucket,
  stabilizingFactor,
  survivorsOf,
  warningMessage,
} from './march.ts';

const H = 3_600_000;
// 2026-12-01 is winter: Cairo = UTC+2. 10:00 Cairo = 08:00 UTC.
const cairo = (h: number, m = 0, day = 1) => Date.UTC(2026, 11, day, h - 2, m);

describe('march time', () => {
  it('the slowest unit sets the pace and no march is shorter than 3 hours', () => {
    expect(armyMarchHours(1, { levy: 10 })).toBe(3);
    expect(armyMarchHours(9, { levy: 10 })).toBe(9);
    expect(armyMarchHours(9, { levy: 10, catapult: 2 })).toBeCloseTo(9 / 0.75);
    expect(() => armyMarchHours(3, {})).toThrow();
  });

  it('arrives when the clock says, with the warning 3 h before', () => {
    const t = planMarchTimes(cairo(10), 8, { catapult: 10, levy: 5 });
    expect(t.arrivesAt - cairo(10)).toBeCloseTo((8 / 0.75) * H, -3);
    expect(t.arrivesAt - t.warnAt).toBe(3 * H);
  });

  it('a march that would land in the truce arrives at 09:00', () => {
    const t = planMarchTimes(cairo(21), 6, { levy: 10 }); // 21:00 + 6h = 03:00: truce
    expect(isTruce(t.arrivesAt)).toBe(false);
    // 21:00..01:00 = 4 h walked, 2 h left after 09:00 → 11:00
    expect(t.arrivesAt).toBe(cairo(11, 0, 2));
  });

  it('leaving during the truce starts at 09:00', () => {
    const t = planMarchTimes(cairo(3), 4, { levy: 10 });
    expect(t.arrivesAt).toBe(cairo(13));
  });

  it('an arrival exactly at 01:00 is moved out of the truce', () => {
    const t = planMarchTimes(cairo(21), 4, { levy: 10 });
    expect(t.arrivesAt).toBe(cairo(9, 0, 2));
  });

  it('a short march warns at departure, never in the past', () => {
    const t = planMarchTimes(cairo(12), 1, { levy: 10 });
    expect(t.warnAt).toBe(cairo(12));
    expect(t.arrivesAt).toBe(cairo(15));
  });
});

describe('marchDrag', () => {
  const fast = { speed: 8, truce: false };
  it('names the slowest unit and when the rest would arrive without it', () => {
    const units = { levy: 13, swordsman: 28, spearman: 18, archer: 20, catapult: 2 };
    const route = 3.5 / 0.75; // one mountain road
    expect(planMarchTimes(cairo(12), route, units, fast).arrivesAt - cairo(12)).toBe(2_800_000); // 46.7 min
    const drag = marchDrag(cairo(12), route, units, fast);
    expect(drag?.units).toEqual(['catapult']);
    expect(((drag?.arrivesAt ?? 0) - cairo(12)) / 60_000).toBeCloseTo(35, 2);
  });

  it('never blames foot soldiers, even beside cavalry', () => {
    expect(marchDrag(cairo(12), 8, { levy: 5, archer: 5, cavalry: 5 })).toBeNull();
  });

  it('every foot soldier walks at the same pace; cavalry is faster and the catapult slower', () => {
    for (const unit of ['levy', 'swordsman', 'spearman', 'archer', 'healer'] as const)
      expect(armyMarchSpeed({ [unit]: 1 })).toBe(1);
    expect(armyMarchSpeed({ cavalry: 1 })).toBeGreaterThan(1);
    expect(armyMarchSpeed({ catapult: 1 })).toBeLessThan(1);
  });

  it('is null when the whole army walks at one pace, or the minimum march hides the difference', () => {
    expect(marchDrag(cairo(12), 8, { catapult: 5 })).toBeNull();
    expect(marchDrag(cairo(12), 8, { levy: 5, archer: 5 })).toBeNull();
    expect(marchDrag(cairo(12), 1, { levy: 5, catapult: 1 })).toBeNull();
  });
});

describe('marchLegs', () => {
  const regions = [
    { id: 'a', terrain: 'plains' as const },
    { id: 'b', terrain: 'plains' as const },
    { id: 'c', terrain: 'mountain' as const },
  ];
  const edges = [
    { a: 'a', b: 'b', crossesRiver: false },
    { a: 'c', b: 'b', crossesRiver: true },
  ];
  const path = ['a', 'b', 'c'];
  const cum = pathHours(regions, edges, path);

  it('splits the walk by terrain and river, and the parts add up', () => {
    const legs = marchLegs(path, cum, edges, 80 * 60_000);
    expect(legs.map((l) => [l.regionId, l.river])).toEqual([
      ['b', false],
      ['c', true],
    ]);
    expect(legs.map((l) => Math.round((l.ms ?? 0) / 60_000))).toEqual([30, 50]);
  });

  it('counts only what is left of the first road, and gives no times for a clash arrival', () => {
    const legs = marchLegs(path, cum, edges, 65 * 60_000, 0.5);
    expect(legs.map((l) => Math.round((l.ms ?? 0) / 60_000))).toEqual([15, 50]);
    expect(marchLegs(path, cum, edges, null)[0]).toEqual({ regionId: 'b', river: false });
  });
});

describe('position and recall', () => {
  const path = ['a', 'b', 'c'];
  const cum = [0, 4, 6];
  it('finds the leg and the share along it', () => {
    expect(armyPosition(path, cum, 0, 0)).toEqual({ from: 'a', to: 'b', progress: 0 });
    expect(armyPosition(path, cum, 0, 1 / 3)).toEqual({ from: 'a', to: 'b', progress: 0.5 });
    const p = armyPosition(path, cum, 0, 5 / 6);
    expect(p.from).toBe('b');
    expect(p.progress).toBeCloseTo(0.5);
    expect(armyPosition(path, cum, 0, 1)).toEqual({ from: 'b', to: 'c', progress: 1 });
  });
  it('honours a start fraction on the first leg', () => {
    const p = armyPosition(['x', 'y'], [0, 4], 0.5, 0);
    expect(p.progress).toBeCloseTo(0.5);
    expect(armyPosition(['x', 'y'], [0, 4], 0.5, 1).progress).toBe(1);
  });
  it('a recall turns around on the current leg', () => {
    const departsAt = cairo(10);
    const arrivesAt = cairo(16);
    const now = cairo(13); // half way: 3 of 6 route hours → on leg b→c? covered 3h of [0,4,6] = leg a→b at 75%
    const r = recallPlan({ path, startFraction: 0, departsAt, arrivesAt }, cum, now);
    expect(r.path).toEqual(['b', 'a']);
    expect(r.startFraction).toBeCloseTo(0.25);
    expect(r.arrivesAt).toBe(now + 3 * H);
  });
  it('a recall at the very start still takes a minute', () => {
    const departsAt = cairo(10);
    const r = recallPlan({ path, startFraction: 0, departsAt, arrivesAt: cairo(16) }, cum, departsAt);
    expect(r.arrivesAt).toBe(departsAt + MARCH_RULES.recallMinMinutes * 60_000);
  });
  it('knows when the current leg ends', () => {
    const a = { path, startFraction: 0, departsAt: cairo(10), arrivesAt: cairo(16) };
    expect(legEndsAt(a, cum, { from: 'a', to: 'b', progress: 0.5 })).toBe(cairo(14));
    expect(legEndsAt(a, cum, { from: 'b', to: 'c', progress: 0.1 })).toBe(cairo(16));
    // A recalled army starts half way into its first leg: the leg ends after half the trip's share.
    const back = { path: ['b', 'a'], startFraction: 0.5, departsAt: cairo(10), arrivesAt: cairo(12) };
    expect(legEndsAt(back, [0, 4], { from: 'b', to: 'a', progress: 0.6 })).toBe(cairo(12));
  });
  it('a leg that runs into the truce ends after it', () => {
    const a = { path, startFraction: 0, departsAt: cairo(22), arrivesAt: cairo(13, 0, 2) };
    // 7 awake hours: 22→01 is 3 h, then 09→13 is 4 h. Leg a→b is 4/6 of it: 4h40 → 10:40 next day.
    expect(legEndsAt(a, cum, { from: 'a', to: 'b', progress: 0.2 })).toBe(cairo(10, 40, 2));
  });
  it('the way back after a battle takes as long as the way out', () => {
    expect(returnArrival(cairo(10), cairo(15), cairo(15))).toBe(cairo(20));
  });
});

describe('goals', () => {
  const base = { hasBurnTarget: false, myKingdomId: 'me', targetIsCapital: false };
  it('capitals can only be raided; bandit land only occupied; never your own', () => {
    expect(planMarchGoal({ ...base, goal: 'occupy', targetOwnerId: 'x', targetIsCapital: true })).toBe(
      'capital_raid_only',
    );
    expect(
      planMarchGoal({ ...base, goal: 'raid', raidAction: 'loot', targetOwnerId: 'x', targetIsCapital: true }),
    ).toBeNull();
    expect(planMarchGoal({ ...base, goal: 'raid', raidAction: 'loot', targetOwnerId: null })).toBe(
      'neutral_occupy_only',
    );
    expect(planMarchGoal({ ...base, goal: 'occupy', targetOwnerId: null })).toBeNull();
    expect(planMarchGoal({ ...base, goal: 'occupy', targetOwnerId: 'me' })).toBe('own_region_target');
    expect(planMarchGoal({ ...base, goal: 'raid', targetOwnerId: 'x' })).toBe('raid_action_required');
    expect(planMarchGoal({ ...base, goal: 'raid', raidAction: 'burn', targetOwnerId: 'x' })).toBe(
      'burn_target_required',
    );
    expect(
      planMarchGoal({ ...base, goal: 'raid', raidAction: 'burn', hasBurnTarget: true, targetOwnerId: 'x' }),
    ).toBeNull();
  });
});

describe('loot, burn, occupation', () => {
  const stock = { food: 1000, wood: 500, stone: 0, iron: 100, gold: 50 };
  it('takes 20% of each resource when the army can carry it', () => {
    expect(lootPlan(stock, 10_000)).toEqual({ food: 200, wood: 100, iron: 20, gold: 10 });
  });
  it('scales down to what the army carries, never above 20%', () => {
    const loot = lootPlan(stock, 165); // wants 330
    const total = Object.values(loot).reduce((a, b) => a + b, 0);
    expect(total).toBeLessThanOrEqual(165);
    expect(total).toBeGreaterThan(155);
    expect(loot.food).toBeLessThanOrEqual(200);
    expect(lootPlan(stock, 0)).toEqual({});
  });
  it('carry capacity follows the units', () => {
    expect(carryCapacity({ levy: 10, spearman: 5 })).toBe(10 * 8 + 5 * 12);
  });
  it('levels never go below 0', () => {
    expect(droppedLevel(3)).toBe(2);
    expect(droppedLevel(0)).toBe(0);
  });
  it('stabilizing halves output until the moment passes', () => {
    expect(stabilizingFactor(100, 50)).toBe(0.5);
    expect(stabilizingFactor(100, 100)).toBe(1);
    expect(stabilizingFactor(null, 0)).toBe(1);
  });
});

describe('after a fight', () => {
  it('survivors are those standing plus those who fled', () => {
    expect(survivorsOf({ remaining: { levy: 3 }, fled: { levy: 2, archer: 1 } })).toEqual({
      levy: 5,
      archer: 1,
    });
  });
  it('soldiers who did not fight stay in the garrison', () => {
    expect(afterFight({ levy: 100, archer: 10 }, { levy: 80 }, { levy: 30 })).toEqual({
      levy: 50,
      archer: 10,
    });
  });
});

describe('the warning', () => {
  it('size buckets and rounding', () => {
    expect(sizeBucket(10)).toBe('small');
    expect(sizeBucket(60)).toBe('medium');
    expect(sizeBucket(200)).toBe('large');
    expect(roundArmySize(47)).toBe(45);
    expect(roundArmySize(2)).toBe(5);
    expect(armyTotal({ levy: 3, healer: 2 })).toBe(5);
  });
  const base = {
    regionName: 'الحصن',
    units: { spearman: 40, archer: 10 },
    arrivesAt: cairo(15),
    now: cairo(12),
  };
  it('shows size and arrival time, no unit types below watchtower level 2', () => {
    const m = warningMessage({ ...base, watchtowerLevel: 1 });
    expect(m.body).toContain('حوالي 50');
    expect(m.body).toContain('15:00');
    expect(m.body).not.toContain('رماحة');
  });
  it('names the unit types with a level 2 watchtower', () => {
    expect(warningMessage({ ...base, watchtowerLevel: 2 }).body).toContain('رماحة');
  });
});
