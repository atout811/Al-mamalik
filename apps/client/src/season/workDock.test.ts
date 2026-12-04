import { describe, expect, it } from 'vitest';
import type { KingdomEconomyView } from '@mamalik/shared';
import { DOCK_MAX, dockItems, trainDockId, visibleDock, type DockDone } from './workDock.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 1, 12);

const base = (): KingdomEconomyView => {
  const s = (amount: number) => ({ amount, ratePerHour: 0, cap: 800 });
  return {
    updatedAt: T0,
    stock: { food: s(1), wood: s(1), stone: s(1), iron: s(1), gold: s(1) },
    queue: [],
    lanes: {
      main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
      capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
    },
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
  };
};

const build = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  regionId: 'r1',
  target: 'slot' as const,
  position: 0,
  building: 'barracks' as const,
  targetLevel: 1,
  lane: 'main' as const,
  status: 'in_progress' as const,
  queuePosition: null,
  startedAt: T0,
  completesAt: T0 + 4 * HOUR,
  durationMs: 4 * HOUR,
  costPaid: {},
  ...over,
});
const batch = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  regionId: 'r2',
  unit: 'levy' as const,
  count: 5,
  status: 'in_progress' as const,
  queuePosition: null,
  startedAt: T0,
  completesAt: T0 + HOUR,
  durationMs: HOUR,
  costPaid: {},
  ...over,
});

describe('dockItems', () => {
  it('is empty with nothing running (the dock hides)', () => {
    expect(dockItems(base(), T0)).toEqual([]);
    expect(dockItems(undefined, T0)).toEqual([]);
  });
  it('lists running builds and training batches, soonest to finish first, with progress', () => {
    const e = { ...base(), queue: [build('b1')], training: [batch('t1')] };
    const items = dockItems(e, T0 + HOUR / 2);
    expect(items.map((i) => i.id)).toEqual(['train:t1', 'build:b1']);
    expect(items[0]?.progress).toBeCloseTo(0.5);
    expect(items[0]?.art).toEqual({ type: 'unit', unit: 'levy' });
    expect(items[1]?.art).toEqual({ type: 'slot', building: 'barracks' });
    expect(items[1]?.leftMs).toBe(3.5 * HOUR);
  });
  it('skips waiting orders and shows site art for site builds', () => {
    const e = {
      ...base(),
      queue: [
        build('w', { status: 'queued', startedAt: null, completesAt: null, queuePosition: 1 }),
        build('s', { target: 'site', building: 'forest' }),
      ],
    };
    const items = dockItems(e, T0);
    expect(items.map((i) => i.id)).toEqual(['build:s']);
    expect(items[0]?.art).toEqual({ type: 'site', site: 'forest' });
  });
  it('puts finished ones first with a full ring until they are tapped away', () => {
    const done: DockDone = {
      id: 'build:old',
      kind: 'build',
      regionId: 'r9',
      art: { type: 'slot', building: 'fort' },
    };
    const items = dockItems({ ...base(), training: [batch('t1')] }, T0, [done]);
    expect(items.map((i) => [i.id, i.done])).toEqual([
      ['build:old', true],
      ['train:t1', false],
    ]);
    expect(items[0]?.progress).toBe(1);
  });
  it('does not repeat a finished entry that is somehow still running', () => {
    const e = { ...base(), training: [batch('t1')] };
    const done: DockDone = {
      id: trainDockId({ id: 't1' }),
      kind: 'train',
      regionId: 'r2',
      art: { type: 'unit', unit: 'levy' },
    };
    expect(dockItems(e, T0, [done]).length).toBe(1);
  });
});

describe('visibleDock', () => {
  it('shows everything up to the max, then collapses the rest into a +n chip', () => {
    const six = Array.from({ length: DOCK_MAX }, (_, i) => i);
    expect(visibleDock(six)).toEqual({ shown: six, more: 0 });
    const eight = Array.from({ length: 8 }, (_, i) => i);
    const v = visibleDock(eight);
    expect(v.shown.length).toBe(DOCK_MAX - 1);
    expect(v.more).toBe(8 - (DOCK_MAX - 1));
  });
});
