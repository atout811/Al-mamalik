import { describe, expect, it } from 'vitest';
import { rankJournalScores } from '../journal/journal.ts';
import { finalStandings, formatFinalJournal } from './finalStandings.ts';

const ranking = rankJournalScores([
  { kingdomId: 'a', name: 'A', regions: 3, richRegions: 1, battlesWon: 0 },
  { kingdomId: 'b', name: 'B', regions: 4, richRegions: 0, battlesWon: 0 },
  { kingdomId: 'c', name: 'C', regions: 1, richRegions: 0, battlesWon: 0 },
]);

describe('season standings', () => {
  it('keeps shared journal ranks and crowns the first kingdom in journal order', () => {
    const standings = finalStandings(ranking, []);
    expect(standings.map(({ rank, points, titles }) => ({ rank, points, titles }))).toEqual([
      { rank: 1, points: 80, titles: ['king'] },
      { rank: 1, points: 80, titles: [] },
      { rank: 3, points: 20, titles: [] },
    ]);
    expect(formatFinalJournal(standings)).toContain('👑 ١. A · ٨٠ نقطة · ملك الموسم');
  });

  it('counts enemy losses on each side and successful player defences', () => {
    const standings = finalStandings(ranking, [
      { attackerId: 'a', defenderId: null, attackerLost: 0, defenderLost: 100, defenderWon: false },
      { attackerId: 'a', defenderId: 'b', attackerLost: 10, defenderLost: 2, defenderWon: false },
      { attackerId: 'b', defenderId: 'c', attackerLost: 1, defenderLost: 3, defenderWon: true },
    ]);
    expect(standings.map((row) => row.titles)).toEqual([['king'], ['war'], ['defence']]);
  });
});
