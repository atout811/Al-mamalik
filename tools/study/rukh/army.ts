import { HANDS } from '../../../packages/shared/src/battle/scorpion/bots.ts';
import { coatsOf } from '../../../packages/shared/src/battle/scorpion/rules.ts';
import * as B from '../../../packages/shared/src/battle/rukh/bots.ts';
const A: Record<string, [string, number][]> = {
  'swords only: sanad+haddam+barq': [
    ['sanad', 34],
    ['haddam', 33],
    ['barq', 33],
  ],
  'swords + balsam': [
    ['sanad', 25],
    ['haddam', 25],
    ['barq', 25],
    ['balsam', 25],
  ],
  'sanad+haddam+watar even': [
    ['sanad', 34],
    ['haddam', 33],
    ['watar', 33],
  ],
  'shoela 60, barq 20, balsam 20': [
    ['shoela', 60],
    ['barq', 20],
    ['balsam', 20],
  ],
  'watar 50 shoela 30 sakhr 20': [
    ['watar', 50],
    ['shoela', 30],
    ['sakhr', 20],
  ],
  'scorpion best sanad+sakhr+haddam': [
    ['sanad', 34],
    ['sakhr', 33],
    ['haddam', 33],
  ],
};
const o: any = {};
for (const [k, a] of Object.entries(A)) {
  o[k] = {};
  for (const h of ['good', 'average', 'weak'] as const) {
    let w = 0,
      d = 0;
    for (let i = 0; i < 600; i++) {
      const c = coatsOf(i);
      const f = B.fight(
        a.map(([squad, men]) => ({ squad: squad as any, men })),
        { wings: c.belly, talons: c.claws, beak: c.tail },
        HANDS[h],
        B.reader(),
        i * 3 + 1,
      );
      w += +(f.end === 'won');
      d += f.damage;
    }
    o[k][h] = Math.round(w / 6) + '% / ' + Math.round(d / 600);
  }
}
console.table(o);
