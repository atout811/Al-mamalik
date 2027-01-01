/** What is said on the reaper's path. No drawing here. */
import type { StageWords } from '../corridor/look.ts';

/** Everything that names the creature at the end or a part of it: another body, other words, here and nowhere else. */
export const CREATURE = {
  name: 'حارسة الأرواح',
  short: 'الحارسة',
  beaten: 'وقّعتها!',
  /** Its guards, and where they stand. */
  guards: 'حراسها واقفين قدام المكان اللي رافعاه، وبيصدّوا عنه.',
  rule: 'اللي يقع بيقوم بعد دور: معاها لو فاضلها حراس، ومعاك لو مفيش.',
  stage: 'قدامها حراس، واللي يقع بيقوم تاني.',
  stays: 'اللي ينقص منها يفضل ناقص المرة الجاية.',
  worn: 'اللي نقص منها هيفضل ناقص المرة الجاية.',
  blocked: 'حراسها صدّوا الضربة!',
  up: 'قاموا قدامها!',
  turned: 'منك بقوا معاها!',
  scythe: 'رفعت المنجل!',
  coming: 'الحصاد آخر الدور',
  falls: 'الحصاد!',
  guard: 'حراسها',
} as const;

export const SAYS = {
  path: 'دهليز الحاصد',
  beast: CREATURE.name,
  her: CREATURE.short,
  again: 'قاموا تاني!',
  run: 'قاموا وجريوا على الزعيم!',
  withMe: 'قاموا معاك!',
  turned: 'منك بقوا معاهم!',
  back: 'رجعوا لك!',
  stopped: 'مش هيضربوا!',
  open: 'المكان بقى بتاعك!',
  soon: 'هيقوموا',
  lent: 'الحاصد بقى معاك: مرة واحدة في كل معركة هنا.',
  tried: 'الحاصد معاك لمعركة واحدة: جربه في اقتحام أو وكر.',
} as const;

/** In the order of the path; the beast stands at its end. */
export const STAGES: readonly StageWords[] = [
  {
    name: 'باب المدافن',
    goal: 'اكسر الباب اللي في النص قبل الغروب.',
    rule: 'اللي يقع بيقوم تاني مع اللي ماسك المكان.',
    won: 'الباب اتفتح!',
  },
  {
    name: 'الحصاد',
    goal: 'خُد # منهم قبل الغروب.',
    rule: 'بيتحسب بس اللي ما يقومش معاهم تاني.',
    won: 'خدتهم كلهم!',
  },
  {
    name: 'حراسة الزعيم',
    goal: 'وقّع الزعيم قبل ما يركب ويهرب.',
    rule: 'اللي بيقوم معاهم بيجري على الزعيم.',
    won: 'الزعيم وقع!',
  },
  {
    name: 'قلب المدافن',
    goal: 'وقّع الزعيم قبل الغروب.',
    rule: 'كل اتنين يقعوا يقوموا تلاتة. معاك حصاد.',
    won: 'الزعيم وقع!',
  },
  {
    name: SAYS.beast,
    goal: CREATURE.stays,
    rule: CREATURE.stage,
    won: CREATURE.beaten,
  },
];
