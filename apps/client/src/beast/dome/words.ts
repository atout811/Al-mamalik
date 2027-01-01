/** What is said on the dome's path. No drawing here. */
import type { Limb } from '../turns/duel.ts';
import type { StageWords } from '../corridor/look.ts';

/** Everything that names the creature or a part of it: when its body is another one, only this changes. */
export const BEAST = {
  name: 'حارسة القبة',
  short: 'الحارسة',
  /** What she strikes with after all. */
  instead: {
    tail: 'هتضرب بديلها!',
    claws: 'هتضرب بكلّاباتها!',
    belly: 'هتضرب ببطنها!',
  } satisfies Record<Limb, string>,
  hides: 'قفلت على نفسها!',
  jammed: 'مسكتوها والقبة اتكسرت!',
  won: 'وقّعتها!',
  worn: 'اللي نقص منها هيفضل ناقص المرة الجاية.',
  goal: 'اللي ينقص منها يفضل ناقص المرة الجاية.',
  rule: 'القبة على آخر حتة ضربتها فيها.',
  warns: [
    'القبة بتقفل على آخر حتة ضربتها، واللي تحتها ما يتضربش ولا يضرب.',
    'لو قفلت على اللي رافعاه، هتضرب باللي القبة سابته.',
    'معاك قبة واحدة. الزرار على الشمال.',
  ],
} as const;

export const SAYS = {
  path: 'دهليز الدرع',
  rang: 'رنّت ورجعت فيهم!',
  shut: 'اتحبسوا جوه!',
  crowned: 'القبة راحت للزعيم!',
  gone: 'القبة راحت!',
  more: 'المدد تحت القبة!',
  moreOut: 'جايين تاني!',
  mine: 'قبتك فوقكم!',
  /** The same words as in every den (`den/DenScene.ts`). */
  held: 'القبة صدّتها!',
  cracked: 'القبة اتكسرت!',
  lent: 'الدرع بقى معاك: قبة واحدة في كل معركة هنا.',
  tried: 'الدرع معاك لمعركة واحدة: جربه في اقتحام أو وكر.',
} as const;
/** In the order of the path; the beast stands at its end. */
export const STAGES: readonly StageWords[] = [
  {
    name: 'باب القبة',
    goal: 'اكسر الباب اللي في النص قبل الغروب.',
    rule: 'القبة على آخر مكان ضربته: لا داخل ولا خارج.',
    won: 'الباب اتفتح!',
  },
  {
    name: 'المدد',
    goal: 'وقّع # منهم قبل الغروب.',
    rule: 'بعد كل دور بيجيلهم ناس جديدة تحت القبة.',
    won: 'المدد خلص!',
  },
  {
    name: 'درع الزعيم',
    goal: 'وقّع الزعيم قبل ما يركب ويهرب.',
    rule: 'لو جنب وقع، قبته بتروح للزعيم.',
    won: 'الزعيم وقع!',
  },
  {
    name: 'القبتين',
    goal: 'وقّع الزعيم قبل الغروب.',
    rule: 'قبة تانية بتلف لوحدها، ومعاك قبة.',
    won: 'الزعيم وقع!',
  },
  {
    name: BEAST.name,
    goal: BEAST.goal,
    rule: BEAST.rule,
    won: BEAST.won,
  },
];
