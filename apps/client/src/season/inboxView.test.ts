import { describe, expect, it } from 'vitest';
import { inboxText, type InboxItemView, type InboxView } from '@mamalik/shared';
import type { JournalEntry } from '../api.ts';
import { arDigits } from '../digits.ts';
import { activeWarning, battleRegion, bellBadge, sheetPlan, stackOf, STACK_MAX } from './inboxView.ts';
import { entryLines, journalSheet, type JournalUi } from './journalCard.ts';

const battle = (id: string, won = true): InboxItemView => ({
  id,
  kind: 'battle',
  createdAt: 1,
  data: {
    battleId: `b${id}`,
    regionName: 'س',
    role: 'attacker',
    opponentName: null,
    won,
    regionChange: null,
  },
});
const back: InboxItemView = { id: 'r', kind: 'returned', createdAt: 1, data: { regionName: 'ع', loot: {} } };
const view = (items: InboxItemView[], unseen = items.length): InboxView => ({ items, unseen });
const noop = () => undefined;

describe('inbox stack', () => {
  it('shows at most two unseen battles and counts everything else as "more"', () => {
    const { shown, more } = stackOf(view([battle('1'), battle('2'), battle('3'), back]));
    expect(shown.map((i) => i.id)).toEqual(['1', '2']);
    expect(STACK_MAX).toBe(2);
    expect(more).toBe(2);
  });
  it('is empty with nothing unseen, never holds a returned army, and the bell badge follows the count', () => {
    expect(stackOf(view([])).shown).toEqual([]);
    expect(stackOf(null)).toEqual({ shown: [], more: 0 });
    expect(stackOf(view([back])).shown).toEqual([]);
    expect(stackOf(view([back])).more).toBe(1);
    expect(bellBadge(null)).toBe(0);
    expect(bellBadge(view([back], 7))).toBe(7);
  });
});

describe('inbox sheet', () => {
  it('uses only a known explicit region ID and recognizes live warnings', () => {
    const old = battle('old');
    const current = { ...old, data: { ...old.data, regionId: 'target' } } as InboxItemView;
    expect(battleRegion(old, ['target'])).toBeNull();
    expect(battleRegion(current, ['other'])).toBeNull();
    expect(battleRegion(current, ['target'])).toBe('target');
    const warning: InboxItemView = {
      id: 'w',
      kind: 'warning',
      createdAt: 1,
      data: { armyId: 'a', regionName: 'س', attackerName: 'م', arrivesAt: 10 },
    };
    expect(activeWarning(warning, ['a'])).toBe(true);
    expect(activeWarning(warning, [])).toBe(false);
  });
  it('opens the region of a landmark card and says who took it', () => {
    const news: InboxItemView = {
      id: 'l',
      kind: 'landmark',
      createdAt: 1,
      data: {
        event: 'taken',
        landmark: 'tower',
        regionId: 't',
        regionName: 'الواحة',
        byName: 'كريم',
        fromName: null,
      },
    };
    expect(battleRegion(news, ['t'])).toBe('t');
    expect(stackOf(view([news]))).toEqual({ shown: [], more: 1 });
    expect(inboxText(news)).toEqual({
      title: 'مملكة كريم خدت برج الواحة',
      detail: `${arDigits(8)} نقط كل ليلة، من قطاع الطرق`,
    });
  });
  it('has loading and empty states, and "تمام على الكل" only for more than one card', () => {
    expect(sheetPlan(null, false).state).toBe('loading');
    expect(sheetPlan(view([]), true).state).toBe('empty');
    expect(sheetPlan(view([battle('1')]), true)).toMatchObject({ state: 'list', showAll: false });
    expect(sheetPlan(view([battle('1'), back]), true)).toMatchObject({ state: 'list', showAll: true });
  });
});

describe('journal sheet', () => {
  const entry = (over: Partial<JournalEntry> = {}): JournalEntry => ({
    id: 'e1',
    day: '2026-12-02',
    publishedAt: 1,
    text: '',
    dayNumber: 2,
    battleTotal: 2,
    battles: [
      {
        battleId: 'b',
        token: 'T'.repeat(32),
        regionName: 'س',
        attackerName: 'كريم',
        defenderName: null,
        attackerWon: true,
        occupied: true,
        casualties: 3,
      },
    ],
    changes: [{ regionName: 'س', fromName: null, toName: 'كريم' }],
    ranking: [
      { kingdomId: 'k', name: 'كريم', regions: 4, richRegions: 0, battlesWon: 1, points: 85, rank: 1 },
    ],
    hero: { name: 'كريم', count: 1 },
    flop: null,
    ...over,
  });
  const ui = (over: Partial<JournalUi> = {}): JournalUi => ({
    open: new Set(['e1']),
    copied: null,
    toggle: noop,
    watch: noop,
    copy: noop,
    onClose: noop,
    ...over,
  });
  it('tells a landmark once, on its own line', () => {
    const lines = entryLines(
      entry({
        changes: [{ regionName: 'القلعة الكبرى', fromName: null, toName: 'كريم', landmark: 'castle' }],
        castlePowers: [{ name: 'كريم', power: 'post' }],
      }),
    );
    expect(lines.slice(0, 2)).toEqual([
      '🚩 مملكة كريم خدت القلعة من قطاع الطرق',
      '✨ مملكة كريم اختارت قوة البريد من القلعة',
    ]);
    expect(lines.join()).not.toContain('القلعة الكبرى');
  });
  it('has an empty state before the first 09:00', () => {
    expect(JSON.stringify(journalSheet([], null, ui()))).toContain('الساعة ٩ الصبح');
  });
  it('opens today with battle rows, lines and the copy button; folded days show only the header', () => {
    const open = journalSheet([entry()], null, ui()).blocks;
    expect(open.some((block) => block.k === 'button')).toBe(true);
    expect(open).toContainEqual(
      expect.objectContaining({
        k: 'card',
        title: 'خبر اليوم',
        children: [expect.objectContaining({ k: 'row' })],
      }),
    );
    const folded = journalSheet([entry()], null, ui({ open: new Set() })).blocks.map((b) => b.k);
    expect(folded).toEqual(['row']);
  });
  it('the battle row opens the replay by its token and the button label shows the copy result', () => {
    let watched = '';
    const model = journalSheet([entry()], null, ui({ watch: (t) => (watched = t) }));
    const lead = model.blocks.find((b) => b.k === 'card' && b.title === 'خبر اليوم');
    const row = lead?.k === 'card' ? lead.children[0] : undefined;
    if (row?.k === 'row') row.onTap?.();
    expect(watched).toBe('T'.repeat(32));
    const ok = journalSheet([entry()], null, ui({ copied: { id: 'e1', ok: true } }));
    expect(JSON.stringify(ok)).toContain('اتنسخ');
  });
  it('lists changes, the score and the day titles with Arabic digits', () => {
    expect(entryLines(entry())).toEqual([
      '🏰 س: قطاع الطرق ← مملكة كريم',
      '١- مملكة كريم: ٨٥ نقطة',
      '🏅 بطل اليوم: مملكة كريم (١ انتصار)',
    ]);
  });
});
