/** Combat V6 score display as plain text rows (season card): the breakdown, today's objectives, the leaderboard. */
import { LANDMARKS, type ObjectiveSlot, type ScoreV6View } from '@mamalik/shared';
import { arDigits } from '../digits.ts';

/** What each daily slot rewards, in the words players see ("أهداف النهارده"). */
export const OBJECTIVE_LABEL: Readonly<Record<ObjectiveSlot, string>> = {
  ranked_win: 'اكسب على حد ترتيبه أعلى منك',
  key_hold: 'امسك موقع مهم لحد 10 بالليل',
  repel: 'صدّ هجوم على أرضك',
  treaty: 'حافظ على عهد طول اليوم',
};

export interface ObjectiveRow {
  readonly slot: ObjectiveSlot;
  readonly label: string;
  readonly done: boolean;
  /** The points earned (done) or on offer (not done). A plus sign is avoided: it flips sides in RTL text. */
  readonly points: string;
}

/** `landmarks`: the season pays the castle and the towers instead of the old key sites. */
export function objectiveRows(score: ScoreV6View, landmarks = false): ObjectiveRow[] {
  const { castle, tower } = LANDMARKS.points;
  return score.today.map((o) => ({
    slot: o.slot,
    label: arDigits(
      landmarks && o.slot === 'key_hold' ? 'امسك القلعة أو برج\nلحد حساب الليلة' : OBJECTIVE_LABEL[o.slot],
    ),
    done: o.done,
    points: o.done
      ? arDigits(o.points)
      : o.slot === 'treaty'
        ? `${arDigits(5)} أو ${arDigits(10)}`
        : landmarks && o.slot === 'key_hold'
          ? `${arDigits(tower)} أو ${arDigits(castle)}`
          : arDigits(o.points),
  }));
}

/** "land + capital + objectives" with the numbers. */
export function breakdownLine(score: ScoreV6View): string {
  return `أرض ${arDigits(score.land)} + العاصمة ${arDigits(score.capital)} + أهداف ${arDigits(score.ledger)}`;
}

/** The season-card summary: total, breakdown, and how many of the 4 objectives are done. */
export function scoreSummary(score: ScoreV6View): { total: string; breakdown: string; done: string } {
  const done = score.today.filter((o) => o.done).length;
  return {
    total: `${arDigits(score.points)} نقطة`,
    breakdown: breakdownLine(score),
    done: `${arDigits(done)} من ${arDigits(score.today.length)} أهداف النهارده`,
  };
}
