/** Names, and the message a player copies for the group. No drawing here. */
import { arDigits } from '../../digits.ts';
import type { Coat, Limb, Squad } from './duel.ts';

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
  sanad: 'هيقف قدام',
  sakhr: 'هيقف قدام',
  haddam: 'هيقف قدام',
  barq: 'هيقف قدام',
  balsam: 'علاج',
  shoela: 'من بعيد',
  watar: 'من بعيد',
};

export const LIMB_NAMES: Record<Limb, string> = { tail: 'ديلها', claws: 'كلّاباتها', belly: 'بطنها' };
export const COAT_NAMES: Record<Coat, string> = { stone: 'حجر', fur: 'شعر', thorn: 'شوك' };

export interface Played {
  /** Which trial, and how it ended, when it was not the scorpion. */
  readonly trial?: string;
  readonly result?: string;
  readonly picked: readonly Squad[];
  readonly won: boolean;
  /** The sun went down on her still alive. */
  readonly night: boolean;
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
    `${p.trial ?? 'تجربة العقرب'}: ${p.result ?? (p.won ? 'كسبت' : p.night ? 'الشمس غابت' : 'خسرت')} (المحاولة ${arDigits(p.tries)})`,
    `فرقي: ${p.picked.map((s) => NAMES[s]).join('، ')}`,
    `الأدوار: ${arDigits(p.turns)}`,
    p.end,
    `صدّات مظبوطة: ${arDigits(p.caught)} من ${arDigits(p.blows)}`,
    `فاتتني: ${arDigits(p.early)} بدري، ${arDigits(p.late)} متأخر`,
    ...said.map(([q, a]) => `${q}: ${a}`),
  ].join('\n');
