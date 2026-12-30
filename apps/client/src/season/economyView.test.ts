import { describe, expect, it } from 'vitest';
import type { KingdomEconomyView, MapViewRegion } from '@mamalik/shared';
import { setSeasonClock } from './seasonClock.ts';
import {
  countdown,
  durationText,
  shortText,
  siteAction,
  slotAction,
  stockNow,
  stockTrend,
} from './economyView.ts';

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 1, 12);

function economy(over: Partial<KingdomEconomyView> = {}): KingdomEconomyView {
  const s = (amount: number, ratePerHour = 0, cap = 800) => ({ amount, ratePerHour, cap });
  return {
    updatedAt: T0,
    stock: { food: s(400, 36), wood: s(500, 100), stone: s(10), iron: s(150), gold: s(790, 10) },
    queue: [],
    lanes: {
      main: { active: 0, queued: 0, maxActive: 2, maxQueued: 3 },
      capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
    },
    upkeep: { food: 0, gold: 0 },
    training: [],
    moves: [],
    ...over,
  };
}

const region: MapViewRegion = {
  id: 'r1',
  x: 0,
  y: 0,
  fog: 'visible',
  seenAt: null,
  isCapital: false,
  ownerId: 'k1',
  name: 'وادي',
  terrain: 'plains',
  richness: 'normal',
  sites: [
    { kind: 'farmland', stars: 2, level: 0, ratePerHour: 0 },
    { kind: 'forest', stars: 1, level: 5, ratePerHour: 42 },
  ],
  slotCount: 2,
  slots: [
    { building: 'fort', level: 1 },
    { building: null, level: 0 },
  ],
  garrison: null,
  stabilizingUntil: null,
  economy: { supplied: true, production: { food: 0, wood: 42, stone: 0, iron: 0, gold: 0 } },
};

describe('stockNow', () => {
  it('grows lazily up to the cap and flags near / full', () => {
    const lines = stockNow(economy(), T0 + 2 * HOUR);
    const by = Object.fromEntries(lines.map((l) => [l.id, l]));
    expect(by.food?.amount).toBe(472);
    expect(by.wood?.amount).toBe(700);
    expect(by.wood?.near).toBe(false);
    expect(by.gold?.amount).toBe(800);
    expect(by.gold?.full).toBe(true);
  });
});

describe('stockTrend', () => {
  const line = (rate: number, amount = 400) => {
    const e = economy();
    e.stock.food = { amount, ratePerHour: rate, cap: 800 };
    const food = stockNow(e, T0).find((l) => l.id === 'food');
    if (!food) throw new Error('no food line');
    return food;
  };
  it('marks growth with an arrow alone, a loss with its number, and nothing when still or full', () => {
    expect(line(36).id).toBe('food');
    expect(stockTrend(line(36.4))).toEqual({ dir: 'up', text: '' });
    expect(stockTrend(line(-4.25))).toEqual({ dir: 'down', text: '٤٫٣/س' });
    expect(stockTrend(line(0))).toEqual({ dir: 'flat', text: '' });
    expect(stockTrend(line(36, 800))).toEqual({ dir: 'flat', text: '' });
  });
  it('still warns when a full stock is shrinking, and stops with the season', () => {
    expect(stockTrend(line(-12, 800)).dir).toBe('down');
    expect(stockTrend(line(36), true)).toEqual({ dir: 'flat', text: '' });
  });
});

describe('site and slot actions', () => {
  it('builds an empty site and names what is short', () => {
    const a = siteAction(region, 0, economy(), T0);
    expect(a.ok && a.command).toBe('build_site');
    expect(a.ok && a.short.map((s) => s.id)).toEqual(['stone']);
    expect(a.ok && shortText(a.short)).toBe('ناقصك ١٠ حجر');
  });
  it('stops at the max level and while an order is open', () => {
    expect(siteAction(region, 1, economy(), T0)).toEqual({ ok: false, reason: 'max' });
    const e = economy({
      queue: [
        {
          id: 'q',
          regionId: 'r1',
          target: 'site',
          position: 0,
          building: 'farmland',
          targetLevel: 1,
          lane: 'main',
          status: 'in_progress',
          queuePosition: null,
          startedAt: T0,
          completesAt: T0 + HOUR,
          durationMs: HOUR,
          costPaid: {},
        },
      ],
    });
    expect(siteAction(region, 0, e, T0)).toEqual({ ok: false, reason: 'busy' });
  });
  it('shows barracks time at the selected season pace', () => {
    const season = { id: 'test', number: 1, startsAt: 0, endsAt: HOUR };
    try {
      for (const [speed, durationMs] of [
        [3, 200000],
        [1.5, 400000],
        [1, 600000],
      ] as const) {
        setSeasonClock({ season: { ...season, clock: { speed, truce: true, paced: true } } });
        expect(slotAction(region, 1, economy(), T0, 'barracks')).toMatchObject({ ok: true, durationMs });
      }
    } finally {
      setSeasonClock({ season });
    }
  });
  it('allows one of each slot building per region and refuses a full queue', () => {
    expect(slotAction(region, 1, economy(), T0, 'fort')).toEqual({ ok: false, reason: 'taken' });
    expect(slotAction(region, 1, economy(), T0, 'barracks').ok).toBe(true);
    const full = economy({
      lanes: {
        main: { active: 2, queued: 3, maxActive: 2, maxQueued: 3 },
        capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 3 },
      },
    });
    expect(slotAction(region, 0, full, T0)).toEqual({ ok: false, reason: 'queue_full' });
  });
});

describe('time text', () => {
  it('reads in Arabic-Indic digits', () => {
    expect(durationText(200_000)).toBe('٣ د ٢٠ ث');
    expect(durationText(3 * 60_000)).toBe('٣ د');
    expect(durationText(150 * 60_000)).toBe('ساعتين و٣٠ د');
    expect(countdown(65_000)).toBe('١ د ٥ ث');
    expect(countdown(HOUR + 2_000)).toBe('١ س');
  });
});
