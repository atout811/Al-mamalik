import { describe, expect, it } from 'vitest';
import {
  decreeNoteBlock,
  decreeSeenKey,
  decreeUnseen,
  markDecreeSeen,
  seasonInfoSheet,
  seasonMenuSubtitle,
} from './seasonInfo.ts';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const decree = { title: 'موسم الحصاد', line: 'السطر', effect: 'build' as const, multiplier: 0.8 };

describe('season info', () => {
  it('sums up day and rank in the menu row', () => {
    expect(seasonMenuSubtitle(1, 5, { rank: 1, total: 4 })).toBe('اليوم ١ من ٥ · المركز ١ من ٤');
    expect(seasonMenuSubtitle(3, 21, null)).toBe('اليوم ٣ من ٢١');
    // Combat V6: the points follow the rank; old seasons pass none and read as before.
    expect(seasonMenuSubtitle(1, 5, { rank: 2, total: 4 }, 247)).toBe('اليوم ١ من ٥ · المركز ٢ من ٤ · ٢٤٧ نقطة');
    expect(seasonMenuSubtitle(1, 5, { rank: 2, total: 4 }, undefined)).toBe('اليوم ١ من ٥ · المركز ٢ من ٤');
  });

  it('announces a decree once per game day', () => {
    const s = memory();
    expect(decreeUnseen(s, 'season', 1, true)).toBe(true);
    markDecreeSeen(s, 'season', 1);
    expect(s.getItem(decreeSeenKey('season'))).toBe('1');
    expect(decreeUnseen(s, 'season', 1, true)).toBe(false);
    expect(decreeUnseen(s, 'season', 2, true)).toBe(true);
    expect(decreeUnseen(s, 'other', 1, true)).toBe(true);
  });

  it('stays quiet without a decree or storage, or when storage throws', () => {
    expect(decreeUnseen(memory(), 'season', 1, false)).toBe(false);
    expect(decreeUnseen(null, 'season', 1, true)).toBe(false);
    const broken = {
      getItem: () => {
        throw new Error('blocked');
      },
    };
    expect(decreeUnseen(broken, 'season', 1, true)).toBe(false);
  });

  it('the announcement card shows the decree and dismisses on tap', () => {
    let dismissed = false;
    const block = decreeNoteBlock(decree, () => (dismissed = true));
    expect(JSON.stringify(block)).toContain('مرسوم اليوم: موسم الحصاد');
    const chips =
      block.k === 'chips'
        ? block
        : block.k === 'card'
          ? block.children.find((c) => c.k === 'chips')
          : undefined;
    if (chips?.k === 'chips') chips.items[0]?.onTap?.();
    expect(dismissed).toBe(true);
  });

  it('the season card has day, rank and the decree', () => {
    const sheet = seasonInfoSheet({
      roomName: 'الغرفة',
      day: 2,
      totalDays: 5,
      rank: { rank: 1, points: 40, total: 4 },
      decree,
      onClose: () => undefined,
    });
    expect(sheet.title).toBe('الغرفة');
    const text = JSON.stringify(sheet.blocks);
    expect(text).toContain('٢ من ٥');
    expect(text).toContain('١ من ٤');
    expect(text).toContain('مرسوم اليوم');
    expect(text).toContain('موسم الحصاد');
  });

  it('shows the active combat ruleset badge for V2, V3, V4 and V5 seasons', () => {
    const v2 = seasonInfoSheet({
      roomName: 'الغرفة',
      day: 1,
      totalDays: 7,
      combatV2: true,
      onClose: () => undefined,
    });
    expect(JSON.stringify(v2.blocks)).toContain('القواعد الجديدة (تجريبي)');

    const v3 = seasonInfoSheet({
      roomName: 'الغرفة',
      day: 1,
      totalDays: 7,
      combatV3: true,
      onClose: () => undefined,
    });
    expect(JSON.stringify(v3.blocks)).toContain('معارك V3');

    const v4 = seasonInfoSheet({
      roomName: 'الغرفة',
      day: 1,
      totalDays: 7,
      combatV4: true,
      onClose: () => undefined,
    });
    expect(JSON.stringify(v4.blocks)).toContain('معارك V4');

    const v5 = seasonInfoSheet({
      roomName: 'الغرفة',
      day: 1,
      totalDays: 7,
      combatV5: true,
      onClose: () => undefined,
    });
    expect(JSON.stringify(v5.blocks)).toContain('معارك V5');
  });
});
