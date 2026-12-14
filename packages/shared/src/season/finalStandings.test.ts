import { describe, expect, it } from 'vitest';
import { rankJournalScores } from '../journal/journal.ts';
import { finalStandings, formatFinalJournal, seasonStory } from './finalStandings.ts';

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

  it('gives the fox title for successful betrayals only', () => {
    const fox = (betrayals: { betrayerId: string; succeeded: boolean }[]) =>
      finalStandings(ranking, [], betrayals).map((row) => row.titles.includes('fox'));
    expect(fox([{ betrayerId: 'c', succeeded: false }])).toEqual([false, false, false]);
    expect(
      fox([
        { betrayerId: 'c', succeeded: true },
        { betrayerId: 'b', succeeded: true },
        { betrayerId: 'b', succeeded: true },
      ]),
    ).toEqual([false, true, false]);
  });

  it('tells a neutral story: king, conqueror, biggest battle, best defence and dated betrayals', () => {
    const standings = finalStandings(ranking, []);
    const battle = { region: 'التين', losses: 10, attackerWon: true, occupied: true };
    const story = seasonStory({
      standings,
      battles: [
        { ...battle, attacker: 'B', defender: 'C', day: 2 },
        { ...battle, attacker: 'B', defender: 'C', day: 3, losses: 40 },
        { ...battle, attacker: 'C', defender: 'A', day: 4, attackerWon: false, occupied: false },
        { ...battle, attacker: 'A', defender: null, day: 1, losses: 500 },
      ],
      betrayals: [5, 1, 3, 2].map((day) => ({ day, betrayer: 'B', victim: 'C' })),
    });
    expect(story).toEqual([
      '👑 A ملك الموسم بـ ٨٠ نقطة',
      '⚔️ B احتل ٢ إقليم',
      '🔥 أكبر معركة يوم ٣ في التين: B ضد C، وكسبها B',
      '🛡️ A صد ١ هجوم',
      '🗡️ يوم ١: B نقض العهد مع C',
      '🗡️ يوم ٢: B نقض العهد مع C',
      '🗡️ يوم ٣: B نقض العهد مع C',
    ]);
    expect(story.join(' ')).not.toMatch(/أكتر|خاين|اتخان/);
    expect(seasonStory({ standings: [], battles: [], betrayals: [] })).toEqual([]);
  });
});
