import { describe, expect, it } from 'vitest';
import {
  cairoDayKey,
  formatGroupJournal,
  formatKingdomJournal,
  nextJournalAt,
  type JournalData,
  type JournalKingdom,
} from './journal.ts';

const k = (name: string, over: Partial<JournalKingdom> = {}): JournalKingdom => ({
  id: name,
  name,
  regions: 3,
  resources: { food: 100.7, gold: 5 },
  built: [],
  trained: [],
  incoming: [],
  battlesWon: 0,
  battlesLost: 0,
  ...over,
});

const data: JournalData = {
  dayNumber: 9,
  ranking: [
    {
      kingdomId: 'النهر',
      name: 'النهر',
      rank: 1,
      points: 220,
      breakdown: { capital: 100, rare: 120, ordinary: 0, vassals: 0, battles: 0, citadel: 0 },
      catchUp: false,
      leader: true,
    },
  ],
  pointsChanges: { النهر: [{ source: 'rare', change: 40 }] },
  battles: [
    {
      regionName: 'الوادي',
      attackerName: 'الشمال',
      defenderName: 'النهر',
      attackerWon: true,
      captured: true,
      casualties: 40,
    },
    {
      regionName: 'الجبل',
      attackerName: 'النهر',
      defenderName: null,
      attackerWon: false,
      captured: false,
      casualties: 10,
    },
  ],
  kingdoms: [
    k('الشمال', { regions: 5, battlesWon: 1 }),
    k('النهر', {
      regions: 2,
      battlesLost: 1,
      incoming: [{ fromName: 'الشمال', arrivesAt: Date.UTC(2026, 10, 21, 10) }],
    }),
  ],
};

describe('nextJournalAt', () => {
  it('is 09:00 Cairo (UTC+2 in winter) the same day when asked before it', () => {
    expect(nextJournalAt(Date.UTC(2026, 10, 21, 3))).toBe(Date.UTC(2026, 10, 21, 7));
  });
  it('moves to the next day at or after 09:00, and is strictly after its input', () => {
    expect(nextJournalAt(Date.UTC(2026, 10, 21, 7))).toBe(Date.UTC(2026, 10, 22, 7));
    expect(nextJournalAt(Date.UTC(2026, 10, 21, 20))).toBe(Date.UTC(2026, 10, 22, 7));
  });
  it('keeps 09:00 local across a DST change (Cairo summer = UTC+3)', () => {
    const t = nextJournalAt(Date.UTC(2027, 5, 1, 0));
    expect(new Date(t).getUTCHours()).toBe(6);
  });
});

describe('formatters', () => {
  it('names the day by its Cairo date', () => {
    expect(cairoDayKey(Date.UTC(2026, 10, 21, 7))).toBe('2026-11-21');
    expect(cairoDayKey(Date.UTC(2026, 10, 21, 22, 30))).toBe('2026-11-22');
  });
  it('group text has battles, captures, ranking, hero and loser, and no stock figures', () => {
    const text = formatGroupJournal(data);
    expect(text).toContain('جرنال الممالك — اليوم 9');
    expect(text).toContain('واخدت الإقليم');
    expect(text).toContain('1- النهر (220 نقطة) · +40 الأقاليم النادرة');
    expect(text).toContain('بطل اليوم: مملكة الشمال');
    expect(text).toContain('خيبة اليوم: مملكة النهر');
    expect(text).not.toContain('100');
  });
  it('groups bandit victories for each kingdom', () => {
    const win = {
      regionName: 'الجبل',
      attackerName: 'النهر',
      defenderName: null,
      attackerWon: true,
      captured: true,
      casualties: 10,
    };
    const text = formatGroupJournal({ ...data, battles: [win, { ...win, regionName: 'الوادي' }] });
    expect(text).toContain('النهر كسبت 2 معارك ضد قطاع الطرق في الجبل، الوادي');
    expect(text.match(/قطاع الطرق/g)).toHaveLength(1);
  });
  it('a quiet day says so', () => {
    expect(formatGroupJournal({ ...data, battles: [], kingdoms: [k('أ')] })).toContain('يوم هادي');
  });
  it('kingdom text lists own battles, incoming armies and rounded stock', () => {
    const text = formatKingdomJournal(data, data.kingdoms[1] as JournalKingdom);
    expect(text).toContain('جيش من مملكة الشمال جاي عليك');
    expect(text).toContain('12:00');
    expect(text).toContain('أكل 100');
    expect(text).toContain('صدّ');
  });
});
