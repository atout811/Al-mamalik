/** Words for the plans on the board: who, when, what. */
import {
  V6_UNIT_NAMES,
  type RanksCue,
  type RanksFormationSquad,
  type RanksOrder,
  type RanksTarget,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';

export const CUES: readonly { readonly cue?: RanksCue; readonly label: string; readonly text: string }[] = [
  { label: 'فورًا', text: 'من أول المعركة' },
  { cue: 'contact', label: 'الاشتباك', text: 'لما الصفوف تشتبك' },
  { cue: 'late', label: 'بعده بشوية', text: 'بعد الاشتباك بـ 4 ثواني' },
  { cue: 'near', label: 'لما يقرّبوا', text: 'لما العدو يقرّب منهم' },
  { cue: 'shaken', label: 'لما نتزنق', text: 'لما صف من عندنا يتهز' },
];

/** Prototype (`?trial=1` only): two more moments. */
export const TRIAL_CUES: typeof CUES = [
  ...CUES,
  { cue: 'broken', label: 'لما ينهاروا', text: 'لما أول فرقة عندهم تنهار' },
  { cue: 'horse', label: 'فرسانهم يهجموا', text: 'لما فرسانهم يهجموا' },
];
export const TARGETS: readonly {
  readonly target?: RanksTarget;
  readonly label: string;
  readonly text: string;
}[] = [
  { label: 'حسب دوره', text: '' },
  { target: 'back', label: 'صفهم الخلفي', text: 'صفهم الخلفي' },
  { target: 'horse', label: 'فرسانهم', text: 'فرسانهم' },
  { target: 'front', label: 'صفهم الأمامي', text: 'صفهم الأمامي' },
];
export const targetLabel = (t: RanksTarget): string => TARGETS.find((c) => c.target === t)?.label ?? '';

export const cueLabel = (cue: RanksCue): string => TRIAL_CUES.find((c) => c.cue === cue)?.label ?? '';

const act = (o: RanksOrder | undefined): string => {
  if (typeof o === 'object') return `يحموا فرقة ${o.protect + 1}`;
  if (o === 'hold') return 'يثبتوا مكانهم';
  if (o === 'attack') return 'يهجموا على طول';
  if (o === 'left') return 'يلفوا من الشمال';
  if (o === 'right') return 'يلفوا من اليمين';
  return 'يتصرفوا حسب دورهم';
};

/** One sentence for the selected squad, as it will play out. */
export function planSentence(
  s: Pick<RanksFormationSquad, 'unit' | 'order' | 'cue' | 'pincer' | 'target'>,
): string {
  const when = TRIAL_CUES.find((c) => c.cue === s.cue)?.text ?? CUES[0]?.text;
  return arDigits(
    `${V6_UNIT_NAMES[s.unit].nameAr}: ${when}، ${s.pincer ? 'يتقسموا ويلفوا من الجنبين' : act(s.order)}${s.target ? `، وهدفهم ${targetLabel(s.target)}` : ''}`,
  );
}
