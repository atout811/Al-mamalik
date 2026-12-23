/** Words for the battle trial's plans: who, when, what. */
import { V6_UNIT_NAMES, type RanksCue, type RanksFormationSquad, type RanksOrder } from '@mamalik/shared';
import { arDigits } from '../digits.ts';

export const CUES: readonly { readonly cue?: RanksCue; readonly label: string; readonly text: string }[] = [
  { label: 'فورًا', text: 'من أول المعركة' },
  { cue: 'contact', label: 'الاشتباك', text: 'لما الصفوف تشتبك' },
  { cue: 'late', label: 'بعده بشوية', text: 'بعد الاشتباك بـ 4 ثواني' },
  { cue: 'near', label: 'لما يقرّبوا', text: 'لما العدو يقرّب منهم' },
  { cue: 'shaken', label: 'لما نتزنق', text: 'لما صف من عندنا يتهز' },
];

export const cueLabel = (cue: RanksCue): string => CUES.find((c) => c.cue === cue)?.label ?? '';

const act = (o: RanksOrder | undefined): string => {
  if (typeof o === 'object') return `يحموا فرقة ${o.protect + 1}`;
  if (o === 'hold') return 'يثبتوا مكانهم';
  if (o === 'attack') return 'يهجموا على طول';
  if (o === 'left') return 'يلفوا من الشمال';
  if (o === 'right') return 'يلفوا من اليمين';
  return 'يتصرفوا حسب دورهم';
};

/** One sentence for the selected squad, as it will play out. */
export function planSentence(s: Pick<RanksFormationSquad, 'unit' | 'order' | 'cue' | 'pincer'>): string {
  const when = CUES.find((c) => c.cue === s.cue)?.text ?? CUES[0]?.text;
  return arDigits(
    `${V6_UNIT_NAMES[s.unit].nameAr}: ${when}، ${s.pincer ? 'يتقسموا ويلفوا من الجنبين' : act(s.order)}`,
  );
}
