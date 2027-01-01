/** What is said on the net's path. No drawing here. */
import type { StageWords } from '../corridor/look.ts';

/** Everything that names the beast or a part of it: another body needs other words only here. */
export const BEAST = {
  name: 'أم الشباك',
  short: 'أم الشباك',
  worn: 'اللي نقص منها هيفضل ناقص المرة الجاية.',
  down: 'وقّعتها!',
  spins: 'لفّت شبكة على حتة منها!',
  web: 'الشبكة ملفوفة هنا',
  aims: (squad: string) => `هترمي على ${squad}!`,
  own: 'اتشبكت في شبكتها!',
  bound: 'اتربطت!',
  rule: 'بتلف شبكة على حتة منها، وبترمي التانية عليك.',
  warnWeb: 'لافّة شبكة على حتة منها. اللي يدخل فيها الأول بيتشبك.',
  warnThrow: 'بترمي شبكة على فرقة منك، وبيبان على مين قبلها. اللي بيجري عليها بيفلت.',
} as const;

export const SAYS = {
  path: 'دهليز الفخاخ',
  mine: 'اتشبكنا!',
  theirs: 'وقعوا في شبكتهم!',
  cut: 'قطعنا الشبكة!',
  free: 'فكّوا نفسهم!',
  laid: 'فرشوا شبكة!',
  tied: 'اتربطوا!',
  slipped: 'الشبكة فلتت!',
  more: 'جايين تاني!',
  sand: 'وقعت على الرمل!',
  off: 'متشبك',
  lessonBig: 'فيه حاجة تحت الرمل!',
  lessonSmall: 'أول ناس تدوس هنا هتتشبك',
  castBig: 'الشبكة في إيديهم!',
  castSmall: 'هتترمي على اللي يضربهم من بعيد',
  up: 'شالوا الشبكة!',
  lent: 'الشبكة بقت معاك: مرة واحدة في كل معركة هنا.',
  tried: 'الشبكة معاك لمعركة واحدة: جربها في اقتحام أو وكر.',
  owned: 'قدرة سيد الفخاخ بقت بتاعتك لآخر الموسم.',
  button: 'معاك شبكة واحدة. الزرار على الشمال.',
} as const;

/** In the order of the path; the beast stands at its end. */
export const STAGES: readonly StageWords[] = [
  {
    name: 'باب الفخاخ',
    goal: 'اكسر الباب اللي في النص قبل الغروب.',
    rule: 'الشبكة على الأرض للي يدوس عليها، وفي إيديهم للي يضربهم من بعيد.',
    won: 'الباب اتفتح!',
  },
  {
    name: 'الفخ الماشي',
    goal: 'وقّع # منهم قبل الغروب.',
    rule: 'بيفرشوا الشبكة في آخر مكان ضربته، وبيجيلهم ناس كل دور.',
    won: 'المكان فضي!',
  },
  {
    name: 'الأثر الكداب',
    goal: 'وقّع الزعيم قبل ما يركب ويهرب.',
    rule: 'فيه مكان تاني متحفور ومفيش فيه شبكة.',
    won: 'الزعيم وقع!',
  },
  {
    name: 'بيت الشباك',
    goal: 'وقّع الزعيم قبل الغروب.',
    rule: 'شبكتين وأثر كداب، ومعاك شبكة واحدة بتاعتك.',
    won: 'الزعيم وقع!',
  },
  {
    name: BEAST.name,
    goal: 'اللي ينقص منها يفضل ناقص المرة الجاية.',
    rule: BEAST.rule,
    won: BEAST.down,
  },
];
