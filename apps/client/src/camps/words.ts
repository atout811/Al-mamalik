/** What is said about the camps. No drawing here. */
import {
  DEN_UNIT,
  STOCK_RESOURCES,
  STOCK_RESOURCE_NAMES,
  V6_UNIT_NAMES,
  type V6Unit,
  type CampEnd,
  type CampGoal,
  type CampKind,
  type ExpeditionRoad,
  type Find,
  type StockCost,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { End, Onset } from '../beast/den/den.ts';
import type { Squad } from '../beast/turns/duel.ts';
import { NAMES } from '../beast/turns/words.ts';

export const KINDS: Record<CampKind, string> = {
  small: 'صغير',
  medium: 'متوسط',
  strong: 'الجامد',
};
export const GOALS: Record<CampGoal, { readonly name: string; readonly rule: string; readonly won: string }> =
  {
    convoy: {
      name: 'خيل الهرب',
      rule: 'اكسر حظيرة النص قبل ما يركبوا ويهربوا.',
      won: 'مسكتهم!',
    },
    shields: {
      name: 'الزعيم المتحصن',
      rule: 'وقّع الزعيم. طول ما في حيطة واقفة جنبه بياخد نص الضربة.',
      won: 'الزعيم وقع!',
    },
    swarm: {
      name: 'الزحمة',
      rule: 'وقّع # منهم قبل الغروب. كل دور بيجيلهم ناس زيادة.',
      won: 'خلصوا!',
    },
    carts: {
      name: 'حظيرتين',
      rule: 'اكسر الحظيرتين، اليمين والشمال، قبل ما يهربوا.',
      won: 'الاتنين وقعوا!',
    },
  };
export const ROAD_NAMES: Record<ExpeditionRoad, string> = { safe: 'الطريق الآمن', risky: 'الطريق الخطر' };
export const FIND_NAMES: Record<Find, string> = { plain: 'عادية', good: 'حلوة', treasure: 'كنز' };
export const backText = (last: { readonly find: Find; readonly died: number }): string =>
  ({ plain: 'البعثة رجعت', good: 'البعثة رجعت بغنيمة حلوة', treasure: 'البعثة رجعت بكنز' })[last.find] +
  (last.died ? `، ومات ${arDigits(last.died)}` : '');
export const ENDS: Record<End, string> = {
  won: 'كسبت المعسكر!',
  fled: 'هربوا منك',
  night: 'الشمس غابت',
  lost: 'الجيش اتكسر',
  left: 'الجيش انسحب',
};
export const SIDES = ['شمال', 'النص', 'يمين'] as const;
export const COMES: Record<Onset, string> = { arrows: 'سهام', rocks: 'صخور', charge: 'هجوم' };

export const triesText = (n: number): string =>
  n === 1 ? 'محاولة' : n === 2 ? 'محاولتين' : `${arDigits(n)} ${n > 10 ? 'محاولة' : 'محاولات'}`;
/** «500 حديد و200 دهب» */
export const goods = (a: StockCost): string => {
  const have = STOCK_RESOURCES.filter((r) => (a[r] ?? 0) > 0);
  const [first] = have;
  if (first && have.length === STOCK_RESOURCES.length && have.every((r) => a[r] === a[first]))
    return `${arDigits(a[first] ?? 0)} من كل مورد`;
  return have.map((r) => `${arDigits(a[r] ?? 0)} ${STOCK_RESOURCE_NAMES[r]}`).join(' و');
};

/** The name he knows from the fights. */
export const unitName = (unit: V6Unit): string => {
  const squad = (Object.keys(DEN_UNIT) as Squad[]).find((s) => DEN_UNIT[s] === unit);
  return squad ? NAMES[squad] : V6_UNIT_NAMES[unit].nameAr;
};
/** In one line: many different numbers are told as one. */
export const holdsText = (a: StockCost): string => {
  const said = goods(a);
  if (STOCK_RESOURCES.filter((r) => (a[r] ?? 0) > 0).length < 3 || said.endsWith('من كل مورد')) return said;
  return `فيه ${arDigits(STOCK_RESOURCES.reduce((n, r) => n + (a[r] ?? 0), 0))} من موارد مختلفة`;
};

/** The last page of a fight, from what the server paid. */
export function endLines(end: CampEnd, felled: number): string[] {
  const paid = goods(end.paid);
  return [
    `وقّعت ${arDigits(felled)} منهم`,
    end.won ? `خدت ${paid}` : paid ? `وقّعت كتير منهم، فخدت ${paid}` : 'المرة دي من غير غنيمة',
    ...(end.chests ? ['واتملى لك صندوق! افتحه من صفحة المعسكرات'] : []),
    'جنودك كلهم رجعوا سالمين',
  ];
}
