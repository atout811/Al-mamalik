import { HANDS } from '../../../packages/shared/src/battle/scorpion/bots.ts';
import { coatsOf, SQUADS, type Squad } from '../../../packages/shared/src/battle/scorpion/rules.ts';
import { RUKH } from '../../../packages/shared/src/config/rukh.ts';
import * as B from '../../../packages/shared/src/battle/rukh/bots.ts';
const K = RUKH as any;
const v = JSON.parse(process.argv[2] ?? '{}');
const N = Number(process.argv[3] ?? 3);
for (const [k, x] of Object.entries(v)) k === 'blow' ? Object.assign(K.blow, x) : (K[k] = x);
const all = Array.from({ length: 127 }, (_, m) => SQUADS.filter((_s, i) => ((m + 1) >> i) & 1)).filter(
  (k) => k.length > 1,
);
const even = (k: readonly Squad[]) =>
  k.map((squad, i) => ({ squad, men: Math.floor(100 / k.length) + (i < 100 % k.length ? 1 : 0) }));
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / (a.length || 1);
const pct = (x: number) => Math.round(100 * x);
const coatsR = (i: number) => {
  const c = coatsOf(i);
  return { wings: c.belly, talons: c.claws, beak: c.tail };
};
/** Never goes for the men in her talons. */
const never: B.Head = (d, h) => {
  const c = d.carried;
  if (!c) return B.reader()(d, h);
  const a = B.acts(d).filter((x) => x[1] !== 'talons');
  if (!a.length) return B.reader()(d, h);
  const keep = d.parts.talons.life;
  (d.parts.talons as any).life = 0;
  const r = B.reader(false)(d, h);
  (d.parts.talons as any).life = keep;
  return r;
};
const run = (hand: any, head: B.Head) =>
  all.map((k) => {
    const f: any[] = [];
    for (let s = 0; s < 6; s++)
      for (let i = 0; i < N; i++) f.push(B.fight(even(k), coatsR(s), hand, head, i * 97 + s + 1));
    return {
      k,
      win: mean(f.map((x) => +(x.end === 'won'))),
      dmg: mean(f.map((x) => x.damage)),
      turns: mean(f.map((x) => x.turns)),
    };
  });
const line = (r: ReturnType<typeof run>) => {
  const m = r.filter((x) => x.k.length >= 3);
  return (
    [2, 3, 4, 5, 6, 7].map((n) => pct(mean(r.filter((x) => x.k.length === n).map((x) => x.win)))).join('/') +
    ' dmg ' +
    Math.round(mean(m.map((x) => x.dmg))) +
    ' t' +
    mean(m.map((x) => x.turns)).toFixed(1)
  );
};
const a = run(HANDS.average, B.reader());
const t = a.filter((x) => x.k.length === 3).sort((x, y) => y.win - x.win);
console.log(
  [
    process.argv[2] ?? 'base',
    '  avg   ' + line(a),
    '  good  ' + line(run(HANDS.good, B.reader())),
    '  weak  ' + line(run(HANDS.weak, B.reader())),
    '  never ' + line(run(HANDS.average, never)),
    '  greedy ' + line(run(HANDS.average, B.greedy)),
    '  rotate ' + line(run(HANDS.average, B.rotates)),
    '  squads with/without ' +
      SQUADS.map(
        (s) =>
          `${s} ${pct(mean(t.filter((x) => x.k.includes(s)).map((x) => x.win)))}/${pct(mean(t.filter((x) => !x.k.includes(s)).map((x) => x.win)))} best-without ${pct(Math.max(...t.filter((x) => !x.k.includes(s)).map((x) => x.win)))}`,
      ).join(' | '),
    '  top ' +
      t
        .slice(0, 5)
        .map((x) => x.k.join('+') + ' ' + pct(x.win))
        .join(', '),
    '  >60%: ' + t.filter((x) => x.win > 0.6).length + '/35',
  ].join('\n'),
);
