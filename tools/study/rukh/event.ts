/** One day of a monster against a whole room: how often she falls, by health for each active player. */
import { HANDS, lead, reads, greedy as sg } from '../../../packages/shared/src/battle/scorpion/bots.ts';
import { resultOf } from '../../../packages/shared/src/battle/scorpion/orders.ts';
import { coatsOf, seeded, SQUADS, type Squad } from '../../../packages/shared/src/battle/scorpion/rules.ts';
import { nextBeastStrength } from '../../../packages/shared/src/season/beastEvent.ts';
import * as B from '../../../packages/shared/src/battle/rukh/bots.ts';
const r = seeded(11);
const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / (a.length || 1);
const kinds = Array.from({ length: 127 }, (_, m) => SQUADS.filter((_s, i) => ((m + 1) >> i) & 1)).filter(
  (k) => k.length >= 2,
);
const even = (k: readonly Squad[]) =>
  k.map((squad, i) => ({ squad, men: Math.floor(100 / k.length) + (i < 100 % k.length ? 1 : 0) }));
type H = 'good' | 'average' | 'weak';
const pool: Record<string, number[]> = {};
const S = 500;
for (const h of ['good', 'average', 'weak'] as H[])
  for (const m of ['S', 'R'])
    for (const head of ['think', 'blunt']) {
      pool[m + h + head] = Array.from({ length: S }, (_, i) => {
        const k = even(pick(kinds));
        const c = coatsOf(i);
        if (m === 'S') {
          const setup = { army: k, coats: c };
          return resultOf(
            lead(setup, i * 7 + 1, HANDS[h], head === 'think' ? reads : sg, seeded(i * 31 + 5)).hunt,
            setup,
          ).damage;
        }
        return B.fight(
          k,
          { wings: c.belly, talons: c.claws, beak: c.tail },
          HANDS[h],
          head === 'think' ? B.reader() : B.greedy,
          i * 7 + 1,
        ).damage;
      });
    }
console.table(
  Object.fromEntries(
    Object.entries(pool).map(([k, a]) => {
      const s = [...a].sort((x, y) => x - y);
      return [k, { mean: Math.round(mean(a)), p10: s[S / 10], p50: s[S / 2], p90: s[S * 0.9] }];
    }),
  ),
);
/** Fights of each counted player in the scorpion's day of the trial season, 2026-12-25. */
const REAL = [9, 8, 5, 4, 3, 1, 0, 0];
const TURN: Record<string, () => number> = {
  'as last time': () => pick(REAL),
  'half of it': () => Math.round(pick(REAL) / 2),
  '60% come 5x': () => (r() < 0.6 ? 5 : 0),
  'all come 4x': () => 4,
};
const MIX: Record<string, H[]> = {
  mixed: ['good', 'average', 'average', 'weak'],
  weak: ['average', 'weak', 'weak'],
};
function day(m: string, n: number, turnout: string, mix: string) {
  return Array.from({ length: n }, () => {
    const h = pick(MIX[mix]!),
      head = r() < 0.5 ? 'think' : 'blunt';
    const k = TURN[turnout]!();
    // The first two fights with a monster go worse than the hand could do.
    return Array.from({ length: k }, (_, i) =>
      pick(pool[m + (i < 2 && h === 'good' ? 'average' : i < 2 ? 'weak' : h) + head]!),
    ).reduce((a, x) => a + x, 0);
  });
}
const D = 3000;
for (const mix of Object.keys(MIX))
  for (const m of ['S', 'R']) {
    const t: any = {};
    for (const turnout of Object.keys(TURN))
      for (const n of [4, 8, 11]) {
        const days = Array.from({ length: D }, () => day(m, n, turnout, mix).reduce((a, x) => a + x, 0) / n);
        t[`${turnout} n=${n}`] = {
          'dealt/player': Math.round(mean(days)),
          ...Object.fromEntries(
            [1000, 1100, 1200, 1400, 1600, 1800].map((h) => [
              h,
              Math.round((100 * days.filter((x) => x >= h).length) / D),
            ]),
          ),
        };
      }
    console.log(
      m === 'S' ? 'SCORPION' : 'RUKH',
      mix,
      'hands: % of days she falls, by health per active player',
    );
    console.table(t);
  }
console.log(
  'second visit: strength after a first that fell in 3h / 12h / 20h:',
  [3, 12, 20]
    .map((h) =>
      nextBeastStrength({ strength: 1, health: 100, left: 0, opensAt: 0, closesAt: 24, endedAt: h }),
    )
    .join(' / '),
);
/** When she stays: what a player loses of his taken lands by how often he fought, and the same over both visits. */
const loss = (x: number, part: number) => 0.5 - 0.4 * Math.min(1, x / part);
const tax: any = {};
for (const [m, hp] of [
  ['S', 1200],
  ['R', 1100],
  ['S', 1400],
] as const)
  tax[`${m} ${hp}`] = Object.fromEntries(
    [0, 1, 2, 3].map((k) => [
      k + ' fights',
      Math.round(
        100 *
          mean(
            Array.from({ length: 4000 }, () =>
              loss(
                Array.from({ length: k }, () =>
                  pick(pool[m + pick(['good', 'average', 'average', 'weak']) + pick(['think', 'blunt'])]!),
                ).reduce((a, x) => a + x, 0),
                hp,
              ),
            ),
          ),
      ) + '%',
    ]),
  );
console.table(tax);
