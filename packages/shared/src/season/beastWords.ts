/** What is told of each monster in the inbox and in the notifications. */
import type { BeastKind } from '../config/beast.ts';

export interface BeastWords {
  readonly name: string;
  readonly here: string;
  /** What to do about it, in the notification and in the inbox. */
  readonly call: string;
  readonly blood: string;
  readonly together: string;
  readonly slain: string;
  /** For whoever did not fight: the notification, and the inbox. */
  readonly others: string;
  readonly away: string;
  readonly survived: string;
}
export const BEAST_WORDS: Readonly<Record<BeastKind, BeastWords>> = {
  scorpion: {
    name: 'أم العقارب',
    here: 'أم العقارب ظهرت!',
    call: 'لازم كلنا نهجم عليها ونهزمها سوا',
    blood: 'دمها',
    together: 'لازم نهزمها سوا',
    slain: 'أم العقارب وقعت!',
    others: 'اللي هاجموها بس خدوا من الغنيمة',
    away: 'مهاجمتهاش، فمفيش نصيب',
    survived: 'أم العقارب كسبت',
  },
  rukh: {
    name: 'الرخ',
    here: 'الرخ ظهر!',
    call: 'لازم كلنا نهجم عليه ونهزمه سوا',
    blood: 'دمه',
    together: 'لازم نهزمه سوا',
    slain: 'الرخ وقع!',
    others: 'اللي هاجموه بس خدوا من الغنيمة',
    away: 'مهاجمتوش، فمفيش نصيب',
    survived: 'الرخ كسب',
  },
};
