/** Two visits to the same room: does learning from the first make the second unfair? */
import { seeded } from '../../../packages/shared/src/battle/scorpion/rules.ts';
const r = seeded(5);
const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
const REAL = [9, 8, 5, 4, 3, 1, 0, 0];
/** Hours after she came at which the real fights began. */
const HOURS = [
  0, 0, 0, 0, 0, 0, 2, 2, 2, 3, 3, 4, 5, 6, 9, 11, 11, 11, 15, 15, 16, 17, 19, 19, 20, 21, 21, 23, 23, 23,
];
const hand = { S: { good: 693, average: 638, weak: 423 }, R: { good: 640, average: 567, weak: 390 } } as any;
const HP = { S: Number(process.argv[2] ?? 1200), R: Number(process.argv[3] ?? 1100) } as any;
const dealt = (m: string, h: string, i: number) =>
  Math.min(
    m === 'S' ? 700 : 660,
    Math.max(60, hand[m][i < 2 ? (h === 'good' ? 'average' : 'weak') : h] + (r() + r() + r() - 1.5) * 260),
  );
function visit(m: string, who: { h: string; k: number }[], strength: number) {
  const health = who.length * HP[m] * strength;
  const all: [number, number][] = [];
  for (const p of who) for (let i = 0; i < p.k; i++) all.push([pick(HOURS) + r(), dealt(m, p.h, i)]);
  all.sort((a, b) => a[0] - b[0]);
  let left = health;
  for (const [t, x] of all) {
    left -= x;
    if (left <= 0) return { fell: true, at: t, part: 1 };
  }
  return { fell: false, at: 24, part: 1 - left / health };
}
const out: any = {};
for (const n of [4, 8, 11])
  for (const [name, lo, hi] of [
    ['no learning', 1, 1],
    ['now: 0.6 to 1.5', 0.6, 1.5],
    ['0.6 to 1.15, 0.8 of what they did', 0.6, 1.15],
    ['0.5 to 1.15, 0.8', 0.5, 1.15],
    ['0.5 to 1, 0.8', 0.5, 1],
  ] as const) {
    let a = 0,
      b = 0,
      bIfA = 0,
      bIfNot = 0,
      both = 0;
    const D = 20000;
    const hours: number[] = [];
    for (let i = 0; i < D; i++) {
      const who = Array.from({ length: n }, () => ({
        h: pick(['good', 'average', 'average', 'weak']),
        k: pick(REAL),
      }));
      const one = visit('S', who, 1);
      const step = one.fell ? 24 / Math.max(1, one.at) : one.part * (name.includes('0.8') ? 0.8 : 1);
      // The same people, a little tired: each comes as often or up to a third less.
      const two = visit(
        'R',
        who.map((p) => ({ ...p, k: Math.round(p.k * (0.67 + 0.33 * r())) })),
        Math.min(hi, Math.max(lo, step)),
      );
      if (one.fell) {
        a++;
        hours.push(one.at);
        if (two.fell) {
          bIfA++;
        }
      } else if (two.fell) bIfNot++;
      if (two.fell) b++;
      if (!one.fell && !two.fell) both++;
    }
    hours.sort((x, y) => x - y);
    const p = (x: number, y: number) => Math.round((100 * x) / y) + '%';
    out[`n=${n} ${name}`] = {
      'first falls': p(a, D),
      'median hour': hours[hours.length >> 1]!.toFixed(0),
      'second falls': p(b, D),
      'after a win': p(bIfA, a),
      'after a loss': p(bIfNot, D - a),
      'both lost': p(both, D),
    };
  }
console.table(out);
