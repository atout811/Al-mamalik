/** What each power is worth in a den. `tsx src/season/studyDenPowers.ts <power|none> <size> <hand>`. */
import { DEN_POWER, den, type PowerId } from '@mamalik/shared';

const [power = 'none', size = '100', hand = 'average', n = '400'] = process.argv.slice(2);
const army = den.share(
  ['sanad', 'sakhr', 'haddam', 'barq', 'balsam', 'shoela', 'watar'].slice(0, 5) as den.Squad[],
);
if (process.argv[6]) Object.assign(DEN_POWER.storm, JSON.parse(process.argv[6]));
const all = [
  army,
  den.share(['sanad', 'haddam', 'sakhr', 'watar'] as den.Squad[]),
  den.share(['sanad', 'barq', 'shoela'] as den.Squad[]),
].map((a) =>
  den.rate(
    a,
    den.HANDS[hand as 'average'],
    den.reads,
    Number(n),
    Number(size),
    power === 'none' ? null : (power as PowerId),
  ),
);
const mean = (f: (r: (typeof all)[number]) => number) => all.reduce((s, r) => s + f(r), 0) / all.length;
console.log(
  `${hand} ${size} ${power.padEnd(7)} won ${(mean((r) => r.won + r.fled) * 100).toFixed(1)}%  men left ${mean((r) => r.men).toFixed(0)}  turns ${mean((r) => r.turns).toFixed(1)}`,
);
