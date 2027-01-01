/** What is said on the storm's path. No drawing here. */
import type { Onset } from '../den/den.ts';

export const SAYS = {
  path: 'دهليز العاصفة',
  beast: 'حارسة العاصفة',
  mine: 'الصاعقة علينا!',
  held: 'مسكناهم للصاعقة!',
  back: 'الصاعقة رجعت فيها!',
  drank: 'شربت الصاعقة!',
  grabbed: 'مسكناها للصاعقة!',
  dazed: 'داخت!',
  her: 'الحارسة',
  rain: 'نار، بس المطر هنا بيضعّفها.',
  runs: 'اهربوا من النور!',
  more: 'جايين تاني!',
  lent: 'العاصفة بقت معاك: مرة واحدة في كل معركة هنا.',
  tried: 'العاصفة معاك لمعركة واحدة: جربها في اقتحام أو وكر.',
} as const;

export interface StageWords {
  readonly name: string;
  /** What it asks for, and the one rule it adds. */
  readonly goal: string;
  readonly rule: string;
  readonly won: string;
}
/** In the order of the path; the beast stands at its end. */
export const STAGES: readonly StageWords[] = [
  {
    name: 'باب العاصفة',
    goal: 'اكسر الباب اللي في النص قبل الغروب.',
    rule: 'الصاعقة بتنزل على أكبر زحمة: عندهم أو عندك.',
    won: 'الباب اتفتح!',
  },
  {
    name: 'المدد',
    goal: 'وقّع # منهم قبل الغروب.',
    rule: 'بيجيلهم ناس جديدة بعد كل دور.',
    won: 'المدد خلص!',
  },
  {
    name: 'الهروب',
    goal: 'وقّع الزعيم قبل ما يركب ويهرب.',
    rule: 'نص اللي النور عليهم بيجري على أقل مكان.',
    won: 'الزعيم وقع!',
  },
  {
    name: 'قلب العاصفة',
    goal: 'وقّع الزعيم قبل الغروب.',
    rule: 'صاعقتين كل دور، ومعاك عاصفة واحدة.',
    won: 'الزعيم وقع!',
  },
  {
    name: SAYS.beast,
    goal: 'اللي ينقص منها يفضل ناقص المرة الجاية.',
    rule: 'السما بتنوّر عليها أو عليك.',
    won: 'وقّعتها!',
  },
];
export const SIDES = ['شمال', 'النص', 'يمين'] as const;
export const COMES: Record<Onset, string> = { arrows: 'سهام', rocks: 'صخور', charge: 'هجوم' };
