/** What each power is worth in the assault: bots against the three ready plans. `tsx src/season/studyPowers.ts <case> [seeds]`. */
import { ASSAULT_POWER, assault, type PowerId } from '@mamalik/shared';

const { CAMPS, CAMP_IDS, HABITS, duel, fight, cell } = assault;
const [name = 'none', seeds = '40', net = '{}', only = '', row = '5'] = process.argv.slice(2);
// Other numbers for the owner's net, to compare.
Object.assign(ASSAULT_POWER.net.defence, JSON.parse(net));
const [id, side] = name.split('-') as [PowerId | 'none', 'A' | 'D' | undefined];
// Where an owner would hide it: in front of the flag, on a free cell.
const spot = (plan: assault.Plan) =>
  [3, 2, 4, 1, 5, 0, 6]
    .map((col) => cell(col, Number(row)))
    .find((c) => !assault.thingAt(plan, c) && assault.canStand(c)) ?? null;
let won = 0;
let n = 0;
const camps = CAMP_IDS.filter((c) => !only || c === only).map((camp) => {
  const plan = CAMPS[camp];
  const base = duel(
    side === 'D' && id !== 'none'
      ? { ...plan, power: { id, at: assault.hasPlace(id) ? spot(plan) : null } }
      : plan,
  );
  const setup = side === 'A' && id !== 'none' ? { ...base, attack: { ...base.attack, power: id } } : base;
  let w = 0;
  let m = 0;
  for (const habit of Object.values(HABITS))
    for (let s = 2001; s <= 2000 + Number(seeds); s++) {
      m++;
      if (fight(setup, s, habit).won) w++;
    }
  won += w;
  n += m;
  return `${camp} ${Math.round((100 * w) / m)}`;
});
console.log(
  `${name.padEnd(9)} ${((100 * won) / n).toFixed(1)}%  [${camps.join(', ')}] n=${n} ${net} row ${row}`,
);
