import { describe, expect, it } from 'vitest';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import {
  maxBatch,
  netRate,
  planGarrisonMove,
  planTrain,
  runsOutAt,
  starvationLoss,
  trainCost,
  trainMs,
  trainRefund,
  upkeepPerHour,
} from './training.ts';

const base = { regionOwned: true, barracksLevel: 1, unit: 'spearman', count: 10, running: false, waiting: 0 };

describe('planTrain', () => {
  it('prices and times a batch; starts now when idle', () => {
    const p = planTrain(base);
    expect(p).toMatchObject({ ok: true, startsNow: true, cost: { food: 300, wood: 300, iron: 50 } });
    expect(p.ok && p.durationMs).toBe(10 * 45 * 1000);
  });
  it('level speeds up and enlarges batches', () => {
    expect(trainMs('spearman', 10, 3)).toBeLessThan(trainMs('spearman', 10, 1));
    expect(maxBatch(1)).toBeLessThan(maxBatch(3));
    expect(maxBatch(0)).toBe(0);
  });
  it('refuses with clear reasons', () => {
    expect(planTrain({ ...base, regionOwned: false })).toEqual({ ok: false, error: 'not_your_region' });
    expect(planTrain({ ...base, barracksLevel: 0 })).toEqual({ ok: false, error: 'no_barracks' });
    expect(planTrain({ ...base, unit: 'knight' })).toEqual({ ok: false, error: 'unit_unavailable' });
    expect(planTrain({ ...base, unit: 'healer' })).toEqual({ ok: false, error: 'unit_locked' });
    expect(planTrain({ ...base, barracksLevel: 2, unit: 'healer' }).ok).toBe(true);
    expect(planTrain({ ...base, count: 0 })).toEqual({ ok: false, error: 'bad_count' });
    expect(planTrain({ ...base, count: 21 })).toEqual({ ok: false, error: 'batch_too_big' });
    expect(planTrain({ ...base, running: true, waiting: 3 })).toEqual({ ok: false, error: 'queue_full' });
    expect(planTrain({ ...base, running: true, waiting: 2 })).toMatchObject({ ok: true, startsNow: false });
  });
  it('refunds all while waiting and half once running', () => {
    const paid = trainCost('spearman', 5);
    expect(trainRefund(paid, 'queued')).toEqual(paid);
    expect(trainRefund(paid, 'in_progress')).toEqual({ food: 75, wood: 75, iron: 12 });
  });
});

describe('upkeep', () => {
  it('home soldiers eat and cost salary; abroad food doubles, gold does not', () => {
    expect(upkeepPerHour({ spearman: 10 })).toEqual({ food: 10, gold: 2.5 });
    expect(upkeepPerHour({}, { spearman: 10 })).toEqual({ food: 20, gold: 2.5 });
    expect(upkeepPerHour({ levy: 10 }).gold).toBe(0);
  });
  it('net rate subtracts upkeep and food can run out', () => {
    const net = netRate({ food: 24, wood: 5, stone: 0, iron: 0, gold: 10 }, { food: 40, gold: 4 });
    expect(net).toMatchObject({ food: -16, wood: 5, gold: 6 });
    const t = runsOutAt({ amount: 32, ratePerHour: -16, cap: 800, updatedAt: 0 }, 0);
    expect(t).toBe(2 * MS_PER_HOUR);
    expect(runsOutAt({ amount: 32, ratePerHour: 1, cap: 800, updatedAt: 0 }, 0)).toBeNull();
  });
  it('starvation takes 5%, at least one', () => {
    expect(starvationLoss(100)).toBe(5);
    expect(starvationLoss(3)).toBe(1);
    expect(starvationLoss(0)).toBe(0);
  });
});

describe('planGarrisonMove', () => {
  const ok = {
    fromOwned: true,
    toOwned: true,
    sameRegion: false,
    adjacent: true,
    units: { levy: 5 },
    available: { levy: 8 },
    inFlight: 0,
  };
  it('accepts a legal move and refuses the rest', () => {
    expect(planGarrisonMove(ok)).toBeNull();
    expect(planGarrisonMove({ ...ok, sameRegion: true })).toBe('same_region');
    expect(planGarrisonMove({ ...ok, toOwned: false })).toBe('not_your_region');
    expect(planGarrisonMove({ ...ok, adjacent: false })).toBe('no_road');
    expect(planGarrisonMove({ ...ok, units: { levy: 9 } })).toBe('not_enough_troops');
    expect(planGarrisonMove({ ...ok, units: { levy: 0 } })).toBe('bad_units');
    expect(planGarrisonMove({ ...ok, units: { knight: 1 } as never })).toBe('bad_units');
    expect(planGarrisonMove({ ...ok, inFlight: 6 })).toBe('too_many_moves');
  });
});
