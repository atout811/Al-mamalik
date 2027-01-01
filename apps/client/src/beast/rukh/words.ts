/** What is said of the rukh. No drawing here. */
import type { PartWords } from '../turns/body.ts';
import type { Limb, Squad } from '../turns/duel.ts';

export const RUKH_NAME = 'الرخ';
export const PLACES: Record<Limb, string> = { tail: 'منقاره', claws: 'مخالبه', belly: 'جناحاته' };
export const RUKH_WORDS: PartWords = {
  names: PLACES,
  caught: { tail: 'منقاره غرز في الرمل!', claws: 'مسكتوا مخالبه!', belly: 'جناحاته وقعت!' },
  broken: { tail: 'منقاره اتكسر!', claws: 'مخالبه اتكسرت!', belly: 'مش هيطير تاني!' },
  sting: 'الدايرة قفلت ومنقاره نازل',
  claw: 'الدايرة قفلت ونازل يخطف',
};
export const SAID = {
  turn: 'دوره',
  raised: 'هيضرب بيه',
  open: 'مكشوف',
  rage: 'هاج!',
  slips: 'معرفش يمسكه',
  dive: 'الريح جاية، ماتشيلش إيدك لحد ما تعدّي',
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
