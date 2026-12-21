import { describe, expect, it, vi } from 'vitest';
import type { KingdomEconomyView, MapViewRegion, SeasonMapView } from '@mamalik/shared';

vi.mock('phaser', () => ({
  default: {
    GameObjects: {
      Container: class {
        x = 0;
      },
    },
  },
}));

import { computeNextAction } from './nextAction.ts';

const T0 = Date.UTC(2026, 11, 1, 12);
const s = (amount: number, ratePerHour = 10, cap = 800) => ({ amount, ratePerHour, cap });

function baseEconomy(overrides?: Partial<KingdomEconomyView>): KingdomEconomyView {
  return {
    updatedAt: T0,
    stock: { food: s(400), wood: s(500), stone: s(400), iron: s(100), gold: s(300) },
    queue: [],
    lanes: {
      main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
      capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
    },
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
    ...overrides,
  };
}

function makeMap(opts?: {
  barracks?: boolean;
  troops?: number;
  nearCap?: boolean;
  busyLanes?: boolean;
  warning?: boolean;
}): SeasonMapView {
  const cap: MapViewRegion = {
    id: 'cap',
    x: 0,
    y: 0,
    fog: 'visible',
    seenAt: null,
    isCapital: true,
    ownerId: 'k1',
    name: 'القاهرة',
    terrain: 'plains',
    richness: 'normal',
    sites: [{ kind: 'farmland', stars: 2, level: 1, ratePerHour: 24 }],
    slotCount: 4,
    slots: [
      { building: 'fort', level: 1 },
      { building: opts?.barracks ? 'barracks' : null, level: opts?.barracks ? 1 : 0 },
    ],
    garrison: opts?.troops ? { swordsman: opts.troops } : null,
    stabilizingUntil: null,
    economy: { supplied: true, production: { food: 24, wood: 0, stone: 0, iron: 0, gold: 0 } },
  };
  const bandit: MapViewRegion = {
    id: 'b1',
    x: 100,
    y: 0,
    fog: 'visible',
    seenAt: null,
    isCapital: false,
    ownerId: null,
    name: 'وادي الغيلان',
    terrain: 'plains',
    richness: 'poor',
    sites: [],
    slotCount: 1,
    slots: null,
    garrison: null,
    stabilizingUntil: null,
    economy: null,
  };
  const eco = baseEconomy({
    ...(opts?.nearCap
      ? {
          stock: {
            food: s(780, 10, 800),
            wood: s(500),
            stone: s(400),
            iron: s(100),
            gold: s(300),
          },
        }
      : {}),
    ...(opts?.busyLanes
      ? {
          lanes: {
            main: { active: 2, queued: 0, maxActive: 2, maxQueued: 3 },
            capital: { active: 1, queued: 0, maxActive: 1, maxQueued: 3 },
          },
        }
      : {}),
  });
  return {
    season: { id: 's1', day: 1, totalDays: 21, startsAt: T0, endsAt: T0 + 21 * 86_400_000 },
    myKingdomId: 'k1',
    kingdoms: [{ id: 'k1', name: 'مملكتي', color: 0, capitalRegionId: 'cap', regionCount: 1 }],
    regions: [cap, bandit],
    roads: [['cap', 'b1']],
    armies: [],
    warnings: opts?.warning
      ? [
          {
            armyId: 'w1',
            regionId: 'cap',
            attackerKingdomId: 'k2',
            arrivesAt: T0 + 3_600_000,
            approxSize: 40,
            dominant: 'swordsman',
            units: null,
          },
        ]
      : [],
    economy: eco,
  } as unknown as SeasonMapView;
}

describe('computeNextAction', () => {
  it('guides new players through step 1 (barracks) -> step 2 (train) -> step 3 (expand)', () => {
    const s1 = computeNextAction(makeMap({ barracks: false, troops: 0 }), T0);
    expect(s1?.id).toBe('onboard:barracks');
    expect(s1?.target).toMatchObject({ kind: 'region', regionId: 'cap', tab: 'train' });

    const s2 = computeNextAction(makeMap({ barracks: true, troops: 0 }), T0);
    expect(s2?.id).toBe('onboard:train');
    expect(s2?.target).toMatchObject({ kind: 'region', regionId: 'cap', tab: 'train' });

    // 35 or more bandits stand on the poorest land: a small army is never sent to lose.
    expect(computeNextAction(makeMap({ barracks: true, troops: 15 }), T0)?.id).not.toBe('onboard:expand:b1');
    const s3 = computeNextAction(makeMap({ barracks: true, troops: 50 }), T0);
    expect(s3?.id).toBe('onboard:expand:b1');
    expect(s3?.target).toEqual({ kind: 'bandit', regionId: 'b1' });
  });

  it('suppresses advisor when an incoming attack warning is active', () => {
    expect(computeNextAction(makeMap({ barracks: false, warning: true }), T0)).toBeNull();
  });

  it('respects dismissed ids and falls back to economy hints', () => {
    const map = makeMap({ barracks: true, troops: 15, nearCap: true });
    const dismissed = new Set(['onboard:expand:b1']);
    const next = computeNextAction(map, T0, dismissed);
    expect(next?.id).toBe('econ:cap:cap');

    dismissed.add('econ:cap:cap');
    const idle = computeNextAction(map, T0, dismissed);
    expect(idle?.id).toBe('econ:idle:cap');

    dismissed.add('econ:idle:cap');
    expect(computeNextAction(map, T0, dismissed)).toBeNull();
  });
});
