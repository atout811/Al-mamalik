import { arDigits } from '../digits.ts';
import type { V6xTerrain } from '@mamalik/shared';
import { TERRAIN_NAME } from '../replayV6/terrainInfo.ts';
import { skillList } from '../skills/words.ts';
import { FULL, menIn, strays, type Answer, type Battle, type Kind } from './engine.ts';

export const NAMES: Record<Kind, string> = {
  shieldbearer: 'سند',
  swordsman: 'هدّام',
  halberdier: 'صخر',
  cavalry: 'برق',
  archer: 'وتر',
  hakim: 'بلسم',
  sapper: 'شعلة',
};
/** What a squad does by itself after it is dropped. */
export const ABOUT: Record<Kind, string> = {
  shieldbearer: 'دروعه بتستحمل السهام',
  swordsman: 'بيكسر السور والبوابة أسرع',
  halberdier: 'رماحه بتوقّف الخيل',
  cavalry: 'سريع، وبيروح للرماة',
  archer: 'بيضرب من بعيد',
  hakim: 'بيمشي ورا الجيش ويعالج',
  sapper: 'ناره بتأذي الزحمة',
};
/** Its one skill, fired by a touch on its card: on the card, and in a line. */
export const SKILLS: Record<Kind, { name: string; about: string }> = {
  shieldbearer: { name: 'دروع', about: 'دروعه اترفعت على اللي جنبه' },
  swordsman: { name: 'هدّة', about: 'بيهد أقرب سور بخبطة' },
  halberdier: { name: 'رماح', about: 'ثابت، ورماحه أقوى' },
  cavalry: { name: 'انطلق', about: 'أسرع، وخبطته أقوى' },
  archer: { name: 'سهام', about: 'مطر سهام على هدفه' },
  hakim: { name: 'علاج', about: 'عالج اللي حواليه مرة واحدة' },
  sapper: { name: 'حريقة', about: 'الأرض بتولع تحت هدفه' },
};
export const ORDERS: Record<Answer, { name: string; about: string }> = {
  run: { name: 'اهجموا', about: 'بيجروا على اللي ييجي، من أي ناحية' },
  half: { name: 'كل واحد ناحيته', about: 'كل فرقة بتحمي نصها من الأرض' },
  stay: { name: 'احموا الراية', about: 'بيستنوا لحد ما العدو يقرّب' },
};
/** What the land does to the men on it, both sides alike (`ASSAULT_LAND`). */
export const LAND_LINE: Record<V6xTerrain, string> = {
  plain: `${TERRAIN_NAME.plain}: برق وبلسم أقوى`,
  forest: `${TERRAIN_NAME.forest}: هدّام أقوى، ووتر وبرق أضعف`,
  mountain: `${TERRAIN_NAME.mountain}: وتر أقوى وأبعد، وهدّام أضعف`,
  river: `${TERRAIN_NAME.river}: صخر أقوى، وبرق أضعف وأبطأ`,
};

export const soldiers = (n: number): string =>
  n === 1 ? 'جندي' : n === 2 ? 'جنديين' : n <= 10 ? `${n} جنود` : `${n} جندي`;

/** What the battle's own count says, largest first. No advice. */
export function facts(b: Battle, owner = false): { text: string; good: boolean }[] {
  const men = (health: number, each: number) => Math.round((health / each) * FULL);
  const lost = soldiers;
  const f = owner
    ? {
        tower: 'برجك وقّع منهم',
        pots: 'نار شعلة وقّعت منهم',
        trap: 'فخاخك وقّعت منهم',
        charge: 'خيلك وقّعت منهم',
        turned: 'البرج اللي خدوه وقّع منك',
      }
    : {
        tower: 'برجهم وقّع منك',
        pots: 'نار شعلة وقّعت منك',
        trap: 'الفخاخ وقّعت منك',
        charge: 'خبطة خيلهم وقّعت منك',
        turned: 'البرج اللي خدته وقّع منهم',
      };
  const list = [
    { n: men(b.tally.towerOnMe, 110), good: owner, say: (x: string) => `${f.tower} ${x}` },
    { n: men(b.tally.pots, 110), good: owner, say: (x: string) => `${f.pots} ${x}` },
    { n: men(b.tally.trap, 110), good: owner, say: (x: string) => `${f.trap} ${x}` },
    { n: men(b.tally.charge, 110), good: owner, say: (x: string) => `${f.charge} ${x}` },
    { n: men(b.tally.towerForMe, 98), good: !owner, say: (x: string) => `${f.turned} ${x}` },
  ];
  const told = list
    .filter((q) => q.n > 0)
    .sort((p, q) => q.n - p.n)
    .slice(0, 3)
    .map((q) => ({ text: arDigits(q.say(lost(q.n))), good: q.good }));
  // Only those that did their work: what the other side has learned and did not use stays its own.
  for (const mine of [true, false]) {
    const ids = b.events.flatMap((e) => (e.knack && !!e.mine === mine ? [e.knack] : []));
    const good = mine !== owner;
    if (ids.length) told.push({ text: `${good ? 'سند بتاعك' : 'سند عندهم'}: ${skillList(ids)}`, good });
  }
  const back = b.won === false ? menIn(strays(b)) : 0;
  return back
    ? [
        ...told,
        {
          text: arDigits(`${owner ? 'وهم راجعين وقع منهم' : 'وهم راجعين وقع منك'} ${lost(back)}`),
          good: owner,
        },
      ]
    : told;
}
