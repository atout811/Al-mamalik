import { describe, expect, it } from 'vitest';
import { rankScores, scoreKingdom } from './score.ts';

const base = { kingdomId: 'a', name: 'أ', isVassal: false, vassals: 0, battlesWon: 0 };
const land = (terrain: 'plains' | 'gold_mine' | 'pasture' | 'mountain', hasIron = false) => ({
  terrain,
  hasIron,
  isCapital: false,
});

describe('season score', () => {
  it('follows the GDD table', () => {
    const s = scoreKingdom({
      ...base,
      regions: [
        { terrain: 'plains', hasIron: false, isCapital: true },
        land('plains'),
        land('gold_mine'),
        land('mountain', true),
        land('mountain'),
      ],
      vassals: 1,
      battlesWon: 2,
    });
    expect(s.breakdown).toEqual({
      capital: 100,
      vassals: 60,
      rare: 80,
      ordinary: 40,
      battles: 10,
      citadel: 0,
    });
    expect(s.points).toBe(290);
  });
  it('a vassal loses the capital points', () => {
    expect(scoreKingdom({ ...base, isVassal: true, regions: [] }).points).toBe(0);
  });
  it('ranks, with ties sharing a rank', () => {
    const rows = rankScores([
      { ...base, kingdomId: 'a', name: 'أ', regions: [] },
      { ...base, kingdomId: 'b', name: 'ب', regions: [land('plains')] },
      { ...base, kingdomId: 'c', name: 'ج', regions: [] },
    ]);
    expect(rows.map((r) => [r.kingdomId, r.rank])).toEqual([
      ['b', 1],
      ['a', 2],
      ['c', 2],
    ]);
  });
});
