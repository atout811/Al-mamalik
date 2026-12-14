import { describe, expect, it } from 'vitest';
import type { BookOfKingsView, FinalStanding } from '@mamalik/shared';
import { formatFinaleShare } from '../share/text.ts';
import { bookOfKingsSheet, nextSeasonBlocks, storyBlocks } from './bookOfKings.ts';

const row = (name: string, rank: number, titles: FinalStanding['titles']): FinalStanding =>
  ({
    kingdomId: name,
    name,
    rank,
    points: 100 - rank,
    regions: 3,
    richRegions: 0,
    battlesWon: 0,
    titles,
  }) as FinalStanding;

const texts = (blocks: unknown[]): string[] =>
  JSON.stringify(blocks)
    .match(/"text":"[^"]*"|"label":"[^"]*"/g)
    ?.map((m) => (m.split('":"')[1] ?? '').slice(0, -1)) ?? [];

describe('Book of Kings', () => {
  const book: BookOfKingsView = {
    roomName: 'الشلة',
    seasons: [
      {
        number: 2,
        endedAt: 2,
        standings: [row('كريم', 1, ['king', 'fox']), row('منى', 2, []), row('سيف', 3, ['defence'])],
        story: ['👑 كريم ملك الموسم بـ ٩٩ نقطة', '🗡️ يوم ٣: كريم نقض العهد مع منى'],
      },
      { number: 1, endedAt: 1, standings: [row('منى', 1, ['king'])], story: [] },
    ],
  };

  it('lists seasons newest first, only title holders, and their story', () => {
    const sheet = bookOfKingsSheet({ book, onClose: () => undefined });
    expect(sheet.title).toBe('سجل الملوك · الشلة');
    const lines = texts(sheet.blocks);
    expect(lines.indexOf('الموسم ٢')).toBeLessThan(lines.indexOf('الموسم ١'));
    expect(lines.some((t) => t.includes('كريم') && t.includes('الثعلب'))).toBe(true);
    expect(lines.some((t) => t.startsWith('٢. منى'))).toBe(false);
    expect(lines).toContain('🗡️ يوم ٣: كريم نقض العهد مع منى');
  });

  it('shows loading, error and empty states', () => {
    expect(texts(bookOfKingsSheet({ book: null, onClose: () => undefined }).blocks)).toEqual([
      'بنفتح السجل…',
    ]);
    expect(texts(bookOfKingsSheet({ book: null, error: 'x', onClose: () => undefined }).blocks)).toEqual([
      'x',
    ]);
    const empty = texts(
      bookOfKingsSheet({ book: { roomName: 'x', seasons: [] }, onClose: () => undefined }).blocks,
    );
    expect(empty[0]).toContain('لسه مفيش موسم خلص');
    expect(storyBlocks([])).toEqual([]);
  });

  it('offers the next-season vote until the player has voted', () => {
    const votes = { ready: ['منى'], members: 3, mine: false };
    expect(texts(nextSeasonBlocks(votes, false, () => undefined))).toEqual([
      'جاهزين للموسم الجاي (١ من ٣): منى',
      'أنا معاكم',
    ]);
    expect(texts(nextSeasonBlocks({ ...votes, mine: true }, false, () => undefined))[1]).toBe(
      'انت قلت إنك معاهم ✓',
    );
    expect(nextSeasonBlocks(undefined, false, () => undefined)).toEqual([]);
  });

  it('puts the story in the WhatsApp finale', () => {
    const text = formatFinaleShare([row('كريم', 1, ['king'])], 'الشلة', ['🔥 أكبر معركة']);
    expect(text.split('\n')).toEqual([
      '👑 الموسم خلص — الشلة',
      '👑 ١. كريم · ٩٩ نقطة · ملك الموسم',
      '',
      'حكاية الموسم:',
      '🔥 أكبر معركة',
    ]);
  });
});
