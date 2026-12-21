import { describe, expect, it } from 'vitest';
import { SCORE_V6 } from '../config/points.ts';
import { rankJournalScores, type JournalScoreRow } from '../journal/journal.ts';
import {
  holdReadAt,
  isKeySite,
  landPointsV6,
  leaderOfV6,
  nextScoreReadAt,
  objectivePoints,
  objectiveSlot,
  rankScoresV6,
  scoreDay,
  scorePointsV6,
  treatyReadAt,
} from './scoreV6.ts';

const T = Date.UTC(2026, 11, 1, 10); // 12:00 Cairo

describe('V6 score numbers', () => {
  it('land is 10 x sqrt(regions), rounded', () => {
    expect([0, 1, 2, 3, 4, 9, 15, 25].map(landPointsV6)).toEqual([0, 10, 14, 17, 20, 30, 39, 50]);
    expect(landPointsV6(9)).toBeLessThan(9 * SCORE_V6.landFactor); // sub-linear
  });
  it('total = land + independent capital + ledger', () => {
    expect(scorePointsV6(4, 25)).toBe(20 + 100 + 25);
  });
  it('objective values, x1.5 only for a ranked win over the leader', () => {
    expect(objectivePoints('ranked_win')).toBe(15);
    expect(objectivePoints('ranked_win', true)).toBe(23);
    expect(objectivePoints('key_hold')).toBe(10);
    expect(objectivePoints('repel')).toBe(10);
    expect(objectivePoints('repel', true)).toBe(10);
    expect(objectivePoints('treaty_keep')).toBe(5);
    expect(objectivePoints('betrayal_win')).toBe(10);
  });
  it('the two treaty objectives share one slot', () => {
    expect(objectiveSlot('treaty_keep')).toBe(objectiveSlot('betrayal_win'));
    expect(objectiveSlot('ranked_win')).not.toBe(objectiveSlot('repel'));
  });
  it('is deterministic', () => {
    const rows = [
      { kingdomId: 'a', name: 'أ', regions: 5, richRegions: 1, battlesWon: 3, ledgerPoints: 15 },
      { kingdomId: 'b', name: 'ب', regions: 9, richRegions: 0, battlesWon: 0, ledgerPoints: 0 },
    ];
    expect(rankScoresV6(rows)).toEqual(rankScoresV6(rows));
  });
});

describe('V6 removed sources', () => {
  const row = { kingdomId: 'a', name: 'أ', regions: 4, richRegions: 1, battlesWon: 10 };
  it('V5 still pays 5 per battle won and 20/40 per region; V6 does not', () => {
    const v5 = rankJournalScores([row])[0] as JournalScoreRow;
    expect(v5.points).toBe(3 * 20 + 40 + 10 * 5);
    const v6 = rankScoresV6([{ ...row, ledgerPoints: 0 }])[0] as {
      rank: number;
      points: number;
      kingdomId: string;
      name: string;
      regions: number;
      richRegions: number;
      battlesWon: number;
    };
    expect(v6.points).toBe(20 + 100);
    expect(
      (
        rankScoresV6([{ ...row, battlesWon: 0, ledgerPoints: 0 }])[0] as {
          rank: number;
          points: number;
          kingdomId: string;
          name: string;
          regions: number;
          richRegions: number;
          battlesWon: number;
        }
      ).points,
    ).toBe(v6.points);
  });
  it('ranks by points; ties share a rank; leader needs someone below', () => {
    const rows = rankScoresV6([
      { kingdomId: 'a', name: 'أ', regions: 4, richRegions: 0, battlesWon: 0, ledgerPoints: 30 },
      { kingdomId: 'b', name: 'ب', regions: 4, richRegions: 0, battlesWon: 0, ledgerPoints: 0 },
    ]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2]);
    expect(leaderOfV6(rows)?.kingdomId).toBe('a');
    const level = rankScoresV6([
      { kingdomId: 'a', name: 'أ', regions: 4, richRegions: 0, battlesWon: 0, ledgerPoints: 0 },
      { kingdomId: 'b', name: 'ب', regions: 4, richRegions: 0, battlesWon: 0, ledgerPoints: 0 },
    ]);
    expect(level.map((r) => r.rank)).toEqual([1, 1]);
    expect(leaderOfV6(level)).toBeNull();
  });
});

describe('V6 game days and readings', () => {
  it('speed 1 uses Cairo days; 22:00 Cairo = 20:00 UTC in December', () => {
    const d = scoreDay(1, T, T);
    expect(d.key).toBe('2026-12-01');
    expect(holdReadAt(d)).toBe(Date.UTC(2026, 11, 1, 20));
    expect(treatyReadAt(d)).toBe(Date.UTC(2026, 11, 1, 21, 59));
    // 23:30 Cairo is still the same day, 00:30 the next.
    expect(scoreDay(1, T, Date.UTC(2026, 11, 1, 21, 30)).key).toBe('2026-12-01');
    expect(scoreDay(1, T, Date.UTC(2026, 11, 1, 22, 30)).key).toBe('2026-12-02');
  });
  it('the next reading is strictly after `after`', () => {
    expect(nextScoreReadAt('hold', 1, T, T).at).toBe(Date.UTC(2026, 11, 1, 20));
    const after = Date.UTC(2026, 11, 1, 20);
    const n = nextScoreReadAt('hold', 1, T, after);
    expect(n.at).toBe(Date.UTC(2026, 11, 2, 20));
    expect(n.day.key).toBe('2026-12-02');
  });
  it('a paced season has its own short days', () => {
    const d = scoreDay(8, T, T + 4 * 3_600_000);
    expect(d.key).toBe('g1');
    expect(d.endMs - d.startMs).toBe(3 * 3_600_000);
  });
  it('key sites: the citadel, and 3-star sites outside a core', () => {
    expect(isKeySite({ terrain: 'great_citadel', maxStars: 0, isCore: false })).toBe(true);
    expect(isKeySite({ terrain: 'plains', maxStars: 3, isCore: false })).toBe(true);
    expect(isKeySite({ terrain: 'plains', maxStars: 3, isCore: true })).toBe(false);
    expect(isKeySite({ terrain: 'plains', maxStars: 2, isCore: false })).toBe(false);
  });
});
