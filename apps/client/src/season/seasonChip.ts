// The one small season chip under the HUD ("اليوم 1/5 · المركز 1" in Arabic digits) and the card it opens.
// Player feedback (first live season): three stacked boxes (season, rank, decree) covered too much map.
import type { DailyDecree } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';

/** "اليوم 1/5 · المركز 1" in Arabic digits (the rank part only while the room has a ranking). */
export function seasonChipLabel(day: number, totalDays: number, rank?: number | null): string {
  const d = `اليوم ${arDigits(day)}/${arDigits(totalDays)}`;
  return rank ? `${d} · المركز ${arDigits(rank)}` : d;
}

/** One stored value per season: the last day whose decree the player opened. */
export const decreeSeenKey = (seasonId: string) => `mamalik.decree-seen.${seasonId}`;

/** True when today has a decree and the player has not opened it yet (storage errors count as seen: no nagging). */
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
    // The dot comes back on the next visit; nothing else depends on it.
  }
}

export function seasonInfoSheet(o: {
  roomName: string;
  day: number;
  totalDays: number;
  rank?: { rank: number; points: number; total: number } | null;
  decree?: DailyDecree | null;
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
