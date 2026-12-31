/** Names, and the message a player copies for the group. No drawing here. */
import { arDigits } from '../../digits.ts';
import type { Squad } from './duel.ts';

export const NAMES: Record<Squad, string> = {
  sanad: 'سند',
  sakhr: 'صخر',
  haddam: 'هدّام',
  barq: 'برق',
  balsam: 'بلسم',
  shoela: 'شعلة',
  watar: 'وتر',
};
/** On the card in the fight. */
export const ACTS: Record<Squad, string> = {
  sanad: 'لمّوا الصف',
  sakhr: 'رماح',
  haddam: 'بالفؤوس',
  barq: 'هجمة خيل',
  balsam: 'علاج',
  shoela: 'جرار نار',
  watar: 'وابل سهام',
};

export interface Played {
  readonly picked: readonly Squad[];
  readonly won: boolean;
  /** One line on how the fight ended. */
  readonly end: string;
  readonly caught: number;
  readonly blows: number;
  /** Blows that got through after a tap too soon, and all others that did. */
  readonly early: number;
  readonly late: number;
  readonly tries: number;
  /** Turns the player took. */
  readonly turns: number;
}

export const message = (p: Played, said: readonly (readonly [string, string])[]): string =>
  [
    `تجربة العقرب: ${p.won ? 'كسبت' : 'خسرت'} (المحاولة ${arDigits(p.tries)})`,
    `فرقي: ${p.picked.map((s) => NAMES[s]).join('، ')}`,
    `الأدوار: ${arDigits(p.turns)}`,
    p.end,
    `صدّات مظبوطة: ${arDigits(p.caught)} من ${arDigits(p.blows)}`,
    `فاتتني: ${arDigits(p.early)} بدري، ${arDigits(p.late)} متأخر`,
    ...said.map(([q, a]) => `${q}: ${a}`),
  ].join('\n');
