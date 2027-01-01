/** What is said of the rukh. No drawing here. */
import type { Limb, Squad } from '../turns/duel.ts';

export const RUKH_NAME = 'الرخ';
export const PLACES: Record<Limb, string> = { tail: 'منقاره', claws: 'مخالبه', belly: 'جناحاته' };
export const SAID = {
  turn: 'دوره',
  raised: 'هيضرب بيه',
  open: 'مكشوف',
  rage: 'هاج!',
  slips: 'معرفش يمسكه',
  caught: {
    tail: 'منقاره غرز في الرمل!',
    claws: 'مسكتوا مخالبه!',
    belly: 'جناحاته وقعت!',
  } satisfies Record<Limb, string>,
  broken: {
    tail: 'منقاره اتكسر!',
    claws: 'مخالبه اتكسرت!',
    belly: 'مش هيطير تاني!',
  } satisfies Record<Limb, string>,
  why: {
    sting: 'الدايرة قفلت ومنقاره نازل',
    claw: 'الدايرة قفلت ونازل يخطف',
    dive: 'الريح جاية، ماتشيلش إيدك لحد ما تعدّي',
  },
};
export const SAYS = {
  ridden: 'دهستوه!',
  lit: 'ولّعت فيه!',
  moved: 'اتحرك! اسبقه',
  singed: 'مسكت فيه',
  ahead: 'اسبق حركته وسيب',
};
export const DOES: Partial<Record<Squad, string>> = {
  shoela: 'بيولّع فيه، والنار بتفضل تاكل منه.',
};
