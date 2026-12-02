import { describe, expect, it } from 'vitest';
import {
  decreeSeenKey,
  decreeUnseen,
  markDecreeSeen,
  seasonChipLabel,
  seasonInfoSheet,
} from './seasonChip.ts';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('season chip', () => {
  it('shows day and rank in one short label', () => {
    expect(seasonChipLabel(1, 5, 1)).toBe('اليوم ١/٥ · المركز ١');
    expect(seasonChipLabel(3, 21, null)).toBe('اليوم ٣/٢١');
  });

  it('dots an unopened decree until it is opened, per day', () => {
    const s = memory();
    expect(decreeUnseen(s, 'season', 1, true)).toBe(true);
    markDecreeSeen(s, 'season', 1);
    expect(s.getItem(decreeSeenKey('season'))).toBe('1');
    expect(decreeUnseen(s, 'season', 1, true)).toBe(false);
    expect(decreeUnseen(s, 'season', 2, true)).toBe(true);
    expect(decreeUnseen(s, 'other', 1, true)).toBe(true);
  });

  it('never dots without a decree or storage, nor when storage throws', () => {
    expect(decreeUnseen(memory(), 'season', 1, false)).toBe(false);
    expect(decreeUnseen(null, 'season', 1, true)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(decreeUnseen(broken, 'season', 1, true)).toBe(false);
  });

  it('opens a card with day, rank and the decree', () => {
    const sheet = seasonInfoSheet({
      roomName: 'الغرفة',
      day: 2,
      totalDays: 5,
      rank: { rank: 1, points: 40, total: 4 },
      decree: { title: 'سوق مفتوح', line: 'السطر', effect: 'build', multiplier: 0.8 },
      onClose: () => undefined,
    });
    expect(sheet.title).toBe('الغرفة');
    const text = JSON.stringify(sheet.blocks);
    expect(text).toContain('٢ من ٥');
    expect(text).toContain('١ من ٤');
    expect(text).toContain('مرسوم اليوم');
    expect(text).toContain('سوق مفتوح');
  });
});
