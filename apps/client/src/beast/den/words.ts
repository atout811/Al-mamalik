/** What is said in the den. No drawing here. */
import type { Squad } from '../turns/duel.ts';
import { DEN, type End, type Kind, type Onset, type Place, type Riches, type Shape } from './den.ts';

export const PLACE_NAMES: Record<Place, string> = { road: 'الطريق', entry: 'الدخول', yard: 'الساحة' };
/** The den before the choice: one picture for each place. */
export const AHEAD: { readonly [P in Place]: Record<Shape[P], { art: Kind; note: string }> } = {
  road: { towers: { art: 'tower', note: 'أبراج' }, pass: { art: 'ledge', note: 'صخور' } },
  entry: { gate: { art: 'gate', note: 'باب وزيت' }, fence: { art: 'fence', note: 'خشب' } },
  yard: { ring: { art: 'tent', note: 'خيم' }, horses: { art: 'pen', note: 'خيل' } },
};
export const lookOf = (shape: Shape, place: Place): { art: Kind; note: string } =>
  place === 'road'
    ? AHEAD.road[shape.road]
    : place === 'entry'
      ? AHEAD.entry[shape.entry]
      : AHEAD.yard[shape.yard];
/** Shouted by the bandits as they run to a post. */
export const HELP: Record<Kind, string> = {
  tower: 'الحقوا البرج!',
  ledge: 'الحقوا الصخر!',
  barricade: 'امسكوا المتاريس!',
  gate: 'اسندوا الباب!',
  wall: 'سدّوا الحيطة!',
  fence: 'امسكوا السور!',
  tent: 'الحقوا الخيمة!',
  pen: 'الحقوا الخيل!',
  chief: 'احموا الزعيم!',
};
export const FALLS: Record<Kind, string> = {
  tower: 'البرج وقع!',
  ledge: 'الصخر اتهدّ!',
  barricade: 'المتاريس اتكسرت!',
  gate: 'الباب اتكسر!',
  wall: 'الحيطة اتفتحت!',
  fence: 'السور وقع!',
  tent: 'الخيمة وقعت!',
  pen: 'الخيل هربت!',
  chief: 'الزعيم وقع!',
};
/** Why a blow of the right squad leaves them open. */
export const SPENT: Record<Onset, string> = {
  arrows: 'سهامهم خلصت!',
  rocks: 'الصخر خلص!',
  charge: 'وقعوا على الأرض!',
};
export const SIGNS: Record<Onset, string> = {
  arrows: 'الدايرة قفلت والسهام نازلة',
  rocks: 'الدايرة قفلت والصخرة وصلت',
  charge: 'الدايرة قفلت وهجموا عليكم',
};
export const DOES: Partial<Record<Squad, string>> = {
  sakhr: 'رماح طويلة، بتقوى كل ما تثبت.',
  shoela: 'نار بتكبر في إيده وبتاكل الخشب والقماش.',
  watar: 'سهام من بعيد بتوقّع رجالة كتير.',
  haddam: 'فؤوس تقيلة بتكسّر.',
};
export const HANDS: Partial<Record<Squad, string>> = {
  sakhr: 'وجّه واثبت وسيب',
  shoela: 'شد لورا واستنى وسيب',
};
export const ENDS: Record<End, string> = {
  won: 'الوكر وقع!',
  fled: 'الزعيم هرب!',
  night: 'الشمس غابت',
  lost: 'الجيش اتكسر',
  left: 'الجيش انسحب',
};
export const LANDS: Record<Riches, string> = { poor: 'إقليم فقير', normal: 'إقليم عادي', rich: 'إقليم غني' };
/** What a den of one, two and three places looks like from outside. */
export const HOLDS: readonly string[] = ['ساحة بس', 'مدخل وساحة', 'طريق ومدخل وساحة'];
/** Why there are so many of them, on the land before the army marches. */
export const reasonFor = (lands: number): string =>
  lands < DEN.held.free
    ? 'مملكتك لسه صغيرة، فأوكارهم صغيرة.'
    : lands < DEN.held.whole
      ? 'مملكتك كبرت، فقطاع الطرق اتجمعوا أكتر.'
      : 'مملكتك بقت كبيرة، فاتجمعوا عليك كلهم.';
