// Season info off the map: a "الموسم" row in the menu opens the season card, and today's decree is announced
// once per game day in a small card under the HUD. Player feedback (first live season): pinned season, rank
// and decree boxes covered too much map.
import type { DailyDecree } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

/** The menu row's subtitle: day and rank (the rank part only while the room has a ranking). */
export function seasonMenuSubtitle(
  day: number,
  totalDays: number,
  rank?: { rank: number; total: number } | null,
): string {
  const d = `اليوم ${arDigits(day)} من ${arDigits(totalDays)}`;
  return rank ? `${d} · المركز ${arDigits(rank.rank)} من ${arDigits(rank.total)}` : d;
}

/** One stored value per season: the last game day whose decree was announced. */
export const decreeSeenKey = (seasonId: string) => `mamalik.decree-seen.${seasonId}`;

/** True when today has a decree not announced yet (storage errors count as seen: never nag on every visit). */
export function decreeUnseen(
  storage: Pick<Storage, 'getItem'> | null,
  seasonId: string,
  day: number,
  hasDecree: boolean,
): boolean {
  if (!hasDecree || !storage) return false;
  try {
    return storage.getItem(decreeSeenKey(seasonId)) !== String(day);
  } catch {
    return false;
  }
}

export function markDecreeSeen(
  storage: Pick<Storage, 'setItem'> | null,
  seasonId: string,
  day: number,
): void {
  try {
    storage?.setItem(decreeSeenKey(seasonId), String(day));
  } catch {
    // Worst case the decree is announced once more on the next visit.
  }
}

/** Slim single-line pill announcing today's decree under the HUD; tapping dismisses it. */
export function decreeNoteBlock(decree: DailyDecree, onDismiss: () => void): Block {
  return {
    k: 'chips',
    items: [{ label: `مرسوم اليوم: ${decree.title} · ${decree.line} ✕`, onTap: onDismiss }],
  };
}

export function seasonInfoSheet(o: {
  roomName: string;
  day: number;
  totalDays: number;
  rank?: { rank: number; points: number; total: number } | null;
  decree?: DailyDecree | null;
  /** The season fights with the opt-in Combat V2 test rules. */
  combatV2?: boolean;
  /** The season fights with the Combat V3 rules (heavy cavalry, abilities, synergies). */
  combatV3?: boolean;
  /** The season fights with the Combat V4 rules (full deployment). */
  combatV4?: boolean;
  /** The season fights with the Combat V5 rules (free-form warfare). */
  combatV5?: boolean;
  onClose: () => void;
}): PanelModel {
  return {
    title: o.roomName,
    maxHeight: 0.6,
    onClose: o.onClose,
    blocks: [
      {
        k: 'row',
        title: 'اليوم',
        value: `${arDigits(o.day)} من ${arDigits(o.totalDays)}`,
        h: 56,
      },
      ...(o.combatV5
        ? [{ k: 'row' as const, title: 'المعارك', value: 'معارك V5 (ساحة حرة)', h: 56 }]
        : o.combatV4
          ? [{ k: 'row' as const, title: 'المعارك', value: 'معارك V4 (الانتشار الكامل)', h: 56 }]
          : o.combatV3
            ? [{ k: 'row' as const, title: 'المعارك', value: 'معارك V3 (الفرسان والقدرات)', h: 56 }]
            : o.combatV2
              ? [{ k: 'row' as const, title: 'المعارك', value: 'القواعد الجديدة (تجريبي)', h: 56 }]
              : []),
      ...(o.rank
        ? [
            {
              k: 'row' as const,
              title: 'المركز',
              subtitle: `${arDigits(o.rank.points)} نقطة`,
              value: `${arDigits(o.rank.rank)} من ${arDigits(o.rank.total)}`,
              h: 64,
            },
          ]
        : []),
      ...(o.decree
        ? [
            { k: 'heading' as const, text: 'مرسوم اليوم' },
            {
              k: 'card' as const,
              title: o.decree.title,
              children: [{ k: 'text' as const, text: o.decree.line, size: 16 }],
            },
          ]
        : []),
    ],
  };
}
