import { describe, expect, it } from 'vitest';
import type { KingdomView } from '../api.ts';
import { AWAY_MIN_MS, awaySummary } from './away.ts';
import { readyByRegion, readyItems } from './ready.ts';

const HOUR = 3_600_000;
const NOW = 100 * HOUR;
const res = (amount: number, rate = 0) => ({ amount, ratePerHour: rate, cap: 10_000, updatedAt: NOW });

function kingdom(over: Partial<KingdomView> = {}): KingdomView {
  return {
    id: 'k',
    capitalRegionId: 'cap',
    regions: [{ id: 'cap', name: 'سهل الرمان' }],
    resources: {
      food: res(500),
      wood: res(300),
      stone: res(0),
      iron: res(0),
      gold: res(100),
      horses: res(0),
    },
    resourceBreakdown: {
      food: [{ kind: 'building', regionId: 'cap', building: 'farm', rate: 40 }],
      wood: [],
      stone: [],
      iron: [],
      gold: [],
      horses: [],
    },
    results: [],
    battles: [],
    liveBattles: [],
    incoming: [],
    ...over,
  } as unknown as KingdomView;
}

describe('awaySummary', () => {
  it('says nothing when nothing changed', () => {
    const seen = { at: NOW - AWAY_MIN_MS, amounts: { food: 500, wood: 300, gold: 100 } };
    expect(awaySummary(kingdom(), seen, NOW)).toBeNull();
  });

  it('lists enemy armies first, then finished work newer than the stamp, and the gains', () => {
    const k = kingdom({
      incoming: [
        { armyId: 'e', fromKingdomName: 'الصعيد', targetRegionId: 'cap', arrivesAt: NOW + 2 * HOUR },
      ],
      results: [
        { id: 'old', at: NOW - 20 * HOUR, kind: 'train', line: 'قديم' },
        {
          id: 'b',
          at: NOW - 3 * HOUR,
          kind: 'build',
          regionId: 'cap',
          building: 'farm',
          line: 'مزرعة · مستوى 2',
        },
      ],
    });
    const s = awaySummary(k, { at: NOW - 10 * HOUR, amounts: { food: 100, wood: 300 } }, NOW);
    expect(s?.rows.map((r) => r.id)).toEqual(['incoming:e', 'b']);
    expect(s?.rows[1]?.target).toEqual({ kind: 'capital' });
    expect(s?.gains).toBe('+400 أكل');
  });

  it('caps the rows and counts the rest', () => {
    const results = Array.from({ length: 9 }, (_, i) => ({
      id: `t${i}`,
      at: NOW - HOUR,
      kind: 'train' as const,
      line: 'x',
    }));
    const s = awaySummary(kingdom({ results }), { at: NOW - 5 * HOUR, amounts: {} }, NOW);
    expect(s?.rows).toHaveLength(6);
    expect(s?.more).toBe(3);
  });
});

describe('readyItems', () => {
  it('offers finished buildings once, with what they made since', () => {
    const k = kingdom({
      results: [{ id: 'b', at: NOW - 2 * HOUR, kind: 'build', regionId: 'cap', building: 'farm', line: '' }],
    });
    const items = readyItems(k, new Set(), NOW);
    expect(items).toEqual([{ id: 'b', regionId: 'cap', building: 'farm', lines: ['+80 أكل'] }]);
    expect(readyByRegion(items)).toEqual([{ regionId: 'cap', count: 1 }]);
    expect(readyItems(k, new Set(['b']), NOW)).toEqual([]);
  });
});
