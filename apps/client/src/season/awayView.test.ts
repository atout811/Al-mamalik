import { describe, expect, it } from 'vitest';
import type { InboxItemView, KingdomEconomyView } from '@mamalik/shared';
import { AWAY_MIN_MS, buildAway, type AwayInput, type AwaySnapshot } from './awayView.ts';

const H = 3_600_000;
const stock = (amount: number, cap = 100) => ({ amount, ratePerHour: 1, cap });
const econ = (over: Partial<KingdomEconomyView> = {}): KingdomEconomyView =>
  ({
    updatedAt: 0,
    stock: { food: stock(5), wood: stock(5), stone: stock(5), iron: stock(5), gold: stock(5) },
    queue: [],
    lanes: {},
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
    ...over,
  }) as KingdomEconomyView;
const snap: AwaySnapshot = { at: 0, queue: [], training: [] };
const base = (over: Partial<AwayInput> = {}): AwayInput => ({
  now: 3 * H,
  snap,
  economy: econ(),
  regions: [{ id: 'r1' }],
  inbox: [],
  newJournals: 0,
  ...over,
});
const battle: InboxItemView = {
  id: 'i1',
  kind: 'battle',
  createdAt: 1,
  data: {
    battleId: 'b1',
    regionName: 'س',
    role: 'attacker',
    opponentName: null,
    won: true,
    regionChange: null,
  },
};

describe('away summary', () => {
  it('stays quiet on a first visit, a short absence or nothing new', () => {
    expect(buildAway(base({ snap: null }))).toBeNull();
    expect(buildAway(base({ now: AWAY_MIN_MS - 1 }))).toBeNull();
    expect(buildAway(base())).toBeNull();
  });
  it('lists finished builds, training and a battle with its replay target', () => {
    const s = buildAway(
      base({
        snap: {
          at: 0,
          queue: [{ id: 'q', regionId: 'r1', name: 'ثكنة', level: 2, completesAt: H }],
          training: [{ id: 't', unit: 'levy', count: 5, completesAt: H }],
        },
        inbox: [battle],
      }),
    );
    expect(s?.rows.map((r) => r.id)).toEqual(['i1', 'builds', 'training']);
    expect(s?.rows[0]?.target).toEqual({ kind: 'replay', battleId: 'b1' });
    expect(s?.rows[1]?.target).toEqual({ kind: 'region', regionId: 'r1' });
    expect(s?.seenIds).toEqual(['i1']);
  });
  it('does not count orders that are still running', () => {
    const q = { id: 'q', regionId: 'r1', name: 'ثكنة', level: 1, completesAt: 5 * H };
    expect(
      buildAway(base({ snap: { at: 0, queue: [q], training: [] }, now: H / 2 + AWAY_MIN_MS })),
    ).toBeNull();
  });
  it('flags full storehouses, empty gold and a new journal', () => {
    const e = econ({
      stock: { ...econ().stock, wood: stock(100), gold: { amount: 0, ratePerHour: 0, cap: 100 } },
    });
    const s = buildAway(base({ economy: e, newJournals: 2 }));
    expect(s?.rows.map((r) => r.id)).toEqual(['gold', 'cap', 'journal']);
    expect(s?.rows[0]?.tone).toBe('bad');
  });
  it('tells of chests and of tries worth coming for, on one line', () => {
    const row = (over: Partial<AwayInput>) => buildAway(base(over))?.rows.find((r) => r.id === 'camps');
    expect(row({ tries: 2 })).toBeUndefined();
    expect(row({ tries: 12 })?.title).toBe('معاك ١٢ محاولة في المعسكرات');
    expect(row({ tries: 2, chests: ['camps', 'camps'] })?.title).toBe('معاك صندوقين');
    const back = row({ tries: 5, chests: ['expedition'] });
    expect(back?.title).toBe('البعثة رجعت بصندوق');
    expect(back?.subtitle).toBe('معاك ٥ محاولات في المعسكرات');
    expect(back?.target).toEqual({ kind: 'camps' });
  });
});
