/** The scout's report in words: on the land's card, and at the enemy's side of the planning board. */
import { V6_UNIT_NAMES, type ScoutReport, type V6Unit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';

const names = (units: readonly V6Unit[]) => units.map((u) => V6_UNIT_NAMES[u].nameAr).join('، ');

/** One line for each word that has soldiers in it. */
export const mixLines = (mix: NonNullable<ScoutReport['mix']>): string[] => [
  ...(mix.many.length ? [`كتير: ${names(mix.many)}`] : []),
  ...(mix.some.length ? [`متوسط: ${names(mix.some)}`] : []),
  ...(mix.few.length ? [`قليل: ${names(mix.few)}`] : []),
];

export function reportAge(report: ScoutReport, now: number): string {
  const hours = Math.floor(Math.max(0, now - report.scoutedAt) / 3_600_000);
  if (hours === 0) return 'من أقل من ساعة';
  if (hours === 1) return 'من ساعة';
  if (hours === 2) return 'من ساعتين';
  return `من ${arDigits(hours)} ${hours <= 10 ? 'ساعات' : 'ساعة'}`;
}

export const fortText = (report: ScoutReport): string =>
  report.fortLevel ? `الحصن مستوى ${arDigits(report.fortLevel)}` : 'من غير حصن';

/** The report over the board: how many and how old, the fort, then the kinds. */
export const boardReport = (report: ScoutReport, now: number): string[] => [
  `الكشّاف ${reportAge(report, now)}: حوالي ${arDigits(report.approxTotal)} جندي، ${fortText(report)}`,
  ...(report.mix ? mixLines(report.mix) : []),
];

/** The newer of my own report and one an ally shared. */
export const latestReport = (own?: ScoutReport, shared?: ScoutReport): ScoutReport | undefined =>
  own && shared ? (own.scoutedAt >= shared.scoutedAt ? own : shared) : (own ?? shared);
