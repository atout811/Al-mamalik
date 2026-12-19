// Season info off the map: a "الموسم" row in the menu opens the season card, and today's decree is announced
// once per game day in a small card under the HUD. Player feedback (first live season): pinned season, rank
// and decree boxes covered too much map.
import type { DailyDecree, ScoreV6View } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { breakdownLine, objectiveRows } from '../replayV6/scoreViewV6.ts';

/**
 * The menu row's subtitle: day and rank (the rank part only while the room has a ranking). A Combat V6 season
 * passes its points (land + capital + objectives, the same number the leaderboard shows) and they follow the rank.
 */
export function seasonMenuSubtitle(
  day: number,
  totalDays: number,
  rank?: { rank: number; total: number } | null,
  pointsV6?: number | null,
): string {
  const d = `اليوم ${arDigits(day)} من ${arDigits(totalDays)}`;
  if (!rank) return d;
  const r = `${d} · المركز ${arDigits(rank.rank)} من ${arDigits(rank.total)}`;
  return pointsV6 === null || pointsV6 === undefined ? r : `${r} · ${arDigits(pointsV6)} نقطة`;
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
  /** Combat V6 seasons: the score breakdown, today's objectives and the leaderboard (replaces the plain rank row). */
  scoreV6?: ScoreV6View | null;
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
    maxHeight: o.scoreV6 ? 0.9 : 0.6,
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
      ...(o.scoreV6 ? scoreBlocksV6(o.scoreV6, o.rank?.rank ?? null, o.rank?.total ?? null) : []),
      ...(o.rank && !o.scoreV6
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

/** Combat V6: total and breakdown, "أهداف النهارده" with done/not done, then the leaderboard. */
export function scoreBlocksV6(score: ScoreV6View, rank: number | null, total: number | null): Block[] {
  const rows = objectiveRows(score);
  return [
    {
      k: 'row',
      title: 'نقطك',
      subtitle: breakdownLine(score),
      value: rank && total ? `${arDigits(score.points)} · المركز ${arDigits(rank)} من ${arDigits(total)}` : `${arDigits(score.points)}`,
      h: 72,
      wrapTitle: true,
    },
    { k: 'heading', text: 'أهداف النهارده' },
    ...rows.map(
      (r): Block => ({
        k: 'row',
        title: `${r.done ? '✓' : '○'} ${r.label}`,
        value: r.points,
        h: 56,
        wrapTitle: true,
      }),
    ),
    { k: 'heading', text: 'الترتيب' },
    {
      k: 'card',
      children: score.board.map((b) => ({
        k: 'text' as const,
        text: `${arDigits(b.rank)}- ${b.name}: ${arDigits(b.points)} نقطة`,
        size: 15,
        tone: b.mine ? ('gold' as const) : ('ink' as const),
      })),
    },
  ];
}
