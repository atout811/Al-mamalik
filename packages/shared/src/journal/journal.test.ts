import { describe, expect, it } from 'vitest';
import { JOURNAL_SCORE } from '../config/points.ts';
import { inboxText, type InboxItemView } from '../inbox/inbox.ts';
import {
  arabicDigits,
  cairoDayKey,
  dayHeroes,
  formatGroupJournal,
  nextJournalAt,
  rankJournalScores,
  scorePoints,
  topBattles,
  type JournalData,
  type JournalBattle,
} from './journal.ts';

const T = Date.UTC(2026, 11, 1, 10); // 12:00 Cairo

describe('journal time', () => {
  it('fires at the next 09:00 Cairo, and a 09:00 instant waits for the following day', () => {
    const next = nextJournalAt(T);
    expect(new Date(next).toISOString()).toBe('2026-12-02T07:00:00.000Z');
    expect(nextJournalAt(next)).toBe(Date.UTC(2026, 11, 3, 7));
    expect(cairoDayKey(next)).toBe('2026-12-02');
  });
});

describe('score', () => {
  it('uses the config table: rich regions and wins', () => {
    expect(scorePoints(3, 1, 2)).toBe(
      2 * JOURNAL_SCORE.region + JOURNAL_SCORE.richRegion + 2 * JOURNAL_SCORE.battleWon,
    );
  });
  it('ranks by points, ties share a rank and break by wins then name', () => {
    const rows = rankJournalScores([
      { kingdomId: 'b', name: 'ب', regions: 2, richRegions: 0, battlesWon: 0 },
      { kingdomId: 'a', name: 'أ', regions: 2, richRegions: 0, battlesWon: 0 },
      { kingdomId: 'c', name: 'ج', regions: 5, richRegions: 1, battlesWon: 1 },
    ]);
    expect(rows.map((r) => [r.kingdomId, r.rank])).toEqual([
      ['c', 1],
      ['a', 2],
      ['b', 2],
    ]);
  });
});

describe('heroes and top battles', () => {
  const b = (attackerName: string, defenderName: string | null, attackerWon: boolean) => ({
    attackerName,
    defenderName,
    attackerWon,
  });
  it('picks the most wins and the most losses, never the same kingdom for both', () => {
    expect(dayHeroes([b('أ', 'ب', true), b('أ', null, true), b('ب', 'ج', false)])).toEqual({
      hero: { name: 'أ', count: 2 },
      flop: { name: 'ب', count: 2 },
    });
    const same = dayHeroes([b('أ', 'ب', true), b('أ', 'ج', false), b('أ', 'ب', true), b('ج', 'أ', true)]);
    expect(same.hero?.name).toBe('أ');
    expect(same.flop?.name).not.toBe('أ');
    expect(dayHeroes([])).toEqual({ hero: null, flop: null });
  });
  it('orders by casualties and cuts to the limit', () => {
    const list = [
      { casualties: 3, regionName: 'ك' },
      { casualties: 9, regionName: 'ب' },
      { casualties: 5, regionName: 'ج' },
    ];
    expect(topBattles(list, 2).map((x) => x.casualties)).toEqual([9, 5]);
  });
});

describe('formatGroupJournal', () => {
  const data: JournalData = {
    dayNumber: 12,
    battleTotal: 3,
    battles: [
      {
        battleId: 'b1',
        token: 'T'.repeat(32),
        regionName: 'وادي النيل',
        attackerName: 'كريم',
        defenderName: 'منى',
        attackerWon: true,
        occupied: true,
        casualties: 40,
      },
      {
        battleId: 'b2',
        token: 'U'.repeat(32),
        regionName: 'الجبل',
        attackerName: 'سيف',
        defenderName: null,
        attackerWon: false,
        occupied: false,
        casualties: 10,
      },
    ],
    changes: [{ regionName: 'وادي النيل', fromName: 'منى', toName: 'كريم' }],
    ranking: rankJournalScores([
      { kingdomId: 'a', name: 'كريم', regions: 5, richRegions: 1, battlesWon: 2 },
      { kingdomId: 'b', name: 'منى', regions: 3, richRegions: 0, battlesWon: 1 },
    ]),
    hero: { name: 'كريم', count: 2 },
    flop: { name: 'سيف', count: 1 },
  };
  it('writes the WhatsApp text with Arabic-Indic digits and replay links', () => {
    const text = formatGroupJournal(data, 'https://game.test/');
    expect(text).toContain('📰 جرنال الممالك — اليوم ١٢');
    expect(text).toContain(`▶️ اتفرج: https://game.test/s/${'T'.repeat(32)}`);
    expect(text).toContain(
      `خبر اليوم\n⚔️ مملكة كريم أخدت وادي النيل من مملكة منى\n▶️ اتفرج: https://game.test/s/${'T'.repeat(32)}`,
    );
    expect(text).toContain('معارك تانية\n🛡️ قطاع الطرق صدّ هجوم مملكة سيف على الجبل');
    expect(text).toContain('معارك تانية في اليوم: ١');
    expect(text).toContain('• وادي النيل: مملكة منى ← مملكة كريم');
    expect(text).toContain('١- مملكة كريم:');
    expect(text).toContain('🏅 بطل اليوم: مملكة كريم (٢ انتصار)');
    expect(text).toContain('🤦 خيبة اليوم: مملكة سيف (١ هزيمة)');
    // Digits in the text are Arabic-Indic only (links excepted).
    expect(text.replace(/https?:\S+/g, '')).not.toMatch(/[0-9]/);
  });
  it('tells the landmarks first and never twice', () => {
    const text = formatGroupJournal(
      {
        ...data,
        changes: [
          ...data.changes,
          { regionName: 'القلعة الكبرى', fromName: null, toName: 'كريم', landmark: 'castle' },
        ],
        walkovers: [{ regionName: 'الواحة', attackerName: 'سيف', defenderName: 'منى', landmark: 'tower' }],
        castlePowers: [{ name: 'كريم', power: 'lighthouse' }],
      },
      '',
    );
    expect(text).toContain(
      '🚩 مملكة كريم خدت القلعة من قطاع الطرق\n🚩 مملكة سيف خدت برج الواحة من مملكة منى من غير معركة\n✨ مملكة كريم اختارت قوة المنارة من القلعة',
    );
    expect(text).not.toContain('• القلعة الكبرى');
    expect(text).not.toContain('اتاخدت من غير معركة');
    expect(text.indexOf('🚩')).toBeLessThan(text.indexOf('• وادي النيل'));
  });

  it('Combat V6: terrain, core loot, shielded loot, walkovers and the objective points of the day', () => {
    const b = data.battles[0] as JournalBattle;
    const text = formatGroupJournal(
      {
        ...data,
        battles: [
          { ...b, terrain: 'forest' },
          { ...b, battleId: 'b3', token: 'V'.repeat(32), occupied: false, core: true, terrain: 'river' },
          { ...b, battleId: 'b4', token: 'W'.repeat(32), occupied: false, core: true, lootShielded: true },
        ],
        battleTotal: 3,
        walkovers: [
          { regionName: 'الواحة', attackerName: 'سيف', defenderName: null },
          { regionName: 'الوادي', attackerName: 'منى', defenderName: 'كريم' },
        ],
        objectives: [
          { name: 'كريم', points: 25 },
          { name: 'منى', points: 10 },
        ],
      },
      'https://game.test',
    );
    expect(text).toContain('أخدت وادي النيل (غابة) من مملكة منى');
    expect(text).toContain('كسبت معركة وادي النيل (نهر) في قلب مملكة منى وخدت الغنيمة');
    expect(text).toContain('في قلب مملكة منى، والغنيمة محمية');
    expect(text).toContain('🏳️ اتاخدت من غير معركة:');
    expect(text).toContain('• الواحة: مملكة سيف دخلتها من غير معركة');
    expect(text).toContain('• الوادي: مملكة منى دخلتها من غير معركة (كانت مملكة كريم)');
    expect(text).toContain('⭐ نقاط الأهداف إمبارح: مملكة كريم +٢٥، مملكة منى +١٠');
    expect(text).not.toContain('يوم هادي');
    const walkOnly = formatGroupJournal(
      {
        ...data,
        battles: [],
        battleTotal: 0,
        changes: [],
        walkovers: [{ regionName: 'الواحة', attackerName: 'سيف', defenderName: null }],
      },
      '',
    );
    expect(walkOnly).toContain('😴 مفيش معارك إمبارح.');
  });
  it('has a quiet-day line and no links without a base', () => {
    const quiet = formatGroupJournal(
      { ...data, battles: [], battleTotal: 0, changes: [], hero: null, flop: null },
      '',
    );
    expect(quiet).toContain('😴 يوم هادي');
    expect(quiet).not.toContain('بطل اليوم');
    expect(formatGroupJournal(data, '')).not.toContain('اتفرج');
  });
  it('arabicDigits only touches digits', () => {
    expect(arabicDigits('a12')).toBe('a١٢');
  });
});

describe('inboxText', () => {
  const at = 1;
  it('describes battles, loot and region changes', () => {
    const won: InboxItemView = {
      id: '1',
      kind: 'battle',
      createdAt: at,
      data: {
        battleId: 'x',
        regionName: 'س',
        role: 'attacker',
        opponentName: 'منى',
        won: true,
        regionChange: 'gained',
      },
    };
    expect(inboxText(won)).toEqual({ title: 'كسبت في س', detail: 'واخدت س' });
    const lostDef: InboxItemView = {
      id: '2',
      kind: 'battle',
      createdAt: at,
      data: {
        battleId: 'y',
        regionName: 'س',
        role: 'defender',
        opponentName: 'منى',
        won: false,
        regionChange: 'lost',
        loot: { food: 30 },
      },
    };
    expect(inboxText(lostDef).detail).toBe('س راحت منك · اتسرق منك: ٣٠ أكل');
    const back: InboxItemView = {
      id: '3',
      kind: 'returned',
      createdAt: at,
      data: { regionName: 'ع', loot: { gold: 12 } },
    };
    expect(inboxText(back).detail).toBe('ومعاه غنيمة: ١٢ دهب');
    expect(inboxText({ ...back, data: { regionName: 'ع', loot: {} } }).detail).toBe('من غير غنيمة');
  });
});

import { rankOf } from './journal.ts';

describe('rankOf', () => {
  const rows = [
    { kingdomId: 'a', rank: 1, points: 90 },
    { kingdomId: 'b', rank: 2, points: 40 },
  ];
  it('finds a kingdom, or nothing', () => {
    expect(rankOf(rows, 'b')).toEqual({ rank: 2, points: 40, total: 2 });
    expect(rankOf(rows, 'zz')).toBeNull();
    expect(rankOf(rows, null)).toBeNull();
  });
});
