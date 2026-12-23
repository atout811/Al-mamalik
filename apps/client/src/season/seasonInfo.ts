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

/** "باقي 5 أيام": whole days while two or more are left, then hours. */
export function seasonLeftText(ms: number): string | null {
  if (ms <= 0) return null;
  const hours = Math.floor(ms / 3_600_000);
  if (hours < 1) return 'باقي أقل من ساعة';
  if (hours < 48) {
    if (hours === 1) return 'باقي ساعة';
    if (hours === 2) return 'باقي ساعتين';
    return `باقي ${arDigits(hours)} ${hours <= 10 ? 'ساعات' : 'ساعة'}`;
  }
  const days = Math.floor(hours / 24);
  if (days === 2) return 'باقي يومين';
  return `باقي ${arDigits(days)} ${days <= 10 ? 'أيام' : 'يوم'}`;
}

/** The chip on the map: "المركز 1 · باقي 5 أيام" (rank only while the room has a ranking). */
export function seasonChipText(rank: number | null, msLeft: number): string | null {
  const left = seasonLeftText(msLeft);
  if (!left) return null;
  return rank === null ? left : `المركز ${arDigits(rank)} · ${left}`;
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
  /** The season has a castle and towers. */
  landmarks?: boolean;
  decree?: DailyDecree | null;
  /** The era now and what opens next (`eraBlocks`). */
  era?: readonly Block[];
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
      ...(o.era ?? []),
      ...(o.scoreV6
        ? scoreBlocksV6(o.scoreV6, o.rank?.rank ?? null, o.rank?.total ?? null, o.landmarks)
        : []),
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

/** The longest objective label (characters) that stays on one line at 360 px. */
const ONE_LINE_LABEL = 20;

/** Combat V6: total and breakdown, "أهداف النهارده" with done/not done, then the leaderboard. */
export function scoreBlocksV6(
  score: ScoreV6View,
  rank: number | null,
  total: number | null,
  landmarks = false,
): Block[] {
  const rows = objectiveRows(score, landmarks);
  return [
    {
      k: 'row',
      title: 'نقطك',
      value:
        rank && total
          ? `${arDigits(score.points)} · المركز ${arDigits(rank)} من ${arDigits(total)}`
          : `${arDigits(score.points)}`,
      h: 56,
    },
    // Under the row, not inside it: beside the total and the rank it has no room and ran over the frame.
    { k: 'text', text: breakdownLine(score), tone: 'muted', size: 15 },
    { k: 'heading', text: 'أهداف النهارده' },
    ...rows.map((r): Block => ({
      k: 'row',
      title: `${r.done ? '✓' : '○'} ${r.label}`,
      value: r.points,
      // Longer labels take two lines on a phone, which a 56 px frame cuts.
      h: r.label.length > ONE_LINE_LABEL ? 80 : 56,
      wrapTitle: true,
    })),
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
