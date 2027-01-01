import {
  HANDS,
  lead,
  reads,
  greedy as sg,
  rotates as sr,
} from '../../../packages/shared/src/battle/scorpion/bots.ts';
import { resultOf } from '../../../packages/shared/src/battle/scorpion/orders.ts';
import { coatsOf, seeded, SQUADS, type Squad } from '../../../packages/shared/src/battle/scorpion/rules.ts';
import * as B from '../../../packages/shared/src/battle/rukh/bots.ts';
const N = Number(process.argv[2] ?? 4);
const all = Array.from({ length: 127 }, (_, m) => SQUADS.filter((_s, i) => ((m + 1) >> i) & 1));
const even = (k: readonly Squad[]) =>
  k.map((squad, i) => ({ squad, men: Math.floor(100 / k.length) + (i < 100 % k.length ? 1 : 0) }));
const mean = (a: number[]) => a.reduce((n, x) => n + x, 0) / (a.length || 1);
type Row = {
  k: readonly Squad[];
  win: number;
  dmg: number;
  men: number;
  turns: number;
  taken: number;
  saved: number;
  coat: number[];
};
const coatsR = (i: number) => {
  const c = coatsOf(i);
  return { wings: c.belly, talons: c.claws, beak: c.tail };
};
function rukh(hand: any, head: B.Head): Row[] {
  return all.map((k) => {
    const fs: any[] = [];
    const coat = [0, 0, 0, 0, 0, 0];
    for (let s = 0; s < 6; s++)
      for (let i = 0; i < N; i++) {
        const f = B.fight(even(k), coatsR(s), hand, head, i * 97 + s + 1);
        fs.push(f);
        if (f.end === 'won') coat[s] += 1 / N;
      }
    return {
      k,
      win: mean(fs.map((f) => +(f.end === 'won'))),
      dmg: mean(fs.map((f) => f.damage)),
      men: mean(fs.map((f) => f.men)),
      turns: mean(fs.map((f) => f.turns)),
      taken: mean(fs.map((f) => f.taken)),
      saved: mean(fs.map((f) => f.saved)),
      coat,
    };
  });
}
function scorp(hand: any, head: any): Row[] {
  return all.map((k) => {
    const fs: any[] = [];
    for (let s = 0; s < 6; s++)
      for (let i = 0; i < N; i++) {
        const setup = { army: even(k), coats: coatsOf(s) };
        fs.push(resultOf(lead(setup, i * 97 + s, hand, head, seeded(i * 31 + s)).hunt, setup));
      }
    return {
      k,
      win: mean(fs.map((f) => +(f.end === 'won'))),
      dmg: mean(fs.map((f) => f.damage)),
      men: mean(fs.map((f) => f.men)),
      turns: mean(fs.map((f) => f.turns)),
      taken: 0,
      saved: 0,
      coat: [],
    };
  });
}
const pct = (x: number) => Math.round(100 * x);
const sum = (r: Row[]) => {
  const by = (n: number) => pct(mean(r.filter((x) => x.k.length === n).map((x) => x.win)));
  const m = r.filter((x) => x.k.length >= 3);
  return {
    w1: by(1),
    w2: by(2),
    w3: by(3),
    w4: by(4),
    w5: by(5),
    w6: by(6),
    w7: by(7),
    dmg: Math.round(mean(m.map((x) => x.dmg))),
    turns: +mean(m.map((x) => x.turns)).toFixed(1),
    men: Math.round(mean(m.map((x) => x.men))),
    taken: +mean(m.map((x) => x.taken)).toFixed(1),
    saved: +mean(m.map((x) => x.saved)).toFixed(1),
  };
};
const out: any = {};
for (const h of ['good', 'average', 'weak'] as const) {
  out['S ' + h + ' reads'] = sum(scorp(HANDS[h], reads));
  out['R ' + h + ' reads'] = sum(rukh(HANDS[h], B.reader()));
}
out['S avg greedy'] = sum(scorp(HANDS.average, sg));
out['R avg greedy'] = sum(rukh(HANDS.average, B.greedy));
out['S avg rotates'] = sum(scorp(HANDS.average, sr));
out['R avg rotates'] = sum(rukh(HANDS.average, B.rotates));
out['R avg no-save'] = sum(rukh(HANDS.average, B.reader(false)));
out['R good no-save'] = sum(rukh(HANDS.good, B.reader(false)));
out['R masher'] = sum(rukh(HANDS.masher, B.reader()));
out['R sleeper'] = sum(rukh(HANDS.sleeper, B.reader()));
console.table(out);
const sq: any = {};
const ra = rukh(HANDS.average, B.reader()),
  sa = scorp(HANDS.average, reads);
const trio = (r: Row[]) => r.filter((x) => x.k.length === 3).sort((a, b) => b.win - a.win);
for (const s of SQUADS) {
  const f = (r: Row[], w: boolean) =>
    pct(
      mean(
        trio(r)
          .filter((x) => x.k.includes(s) === w)
          .map((x) => x.win),
      ),
    );
  const b = (r: Row[], w: boolean) =>
    pct(
      Math.max(
        ...trio(r)
          .filter((x) => x.k.includes(s) === w)
          .map((x) => x.win),
      ),
    );
  sq[s] = {
    'S with': f(sa, true),
    'S without': f(sa, false),
    'R with': f(ra, true),
    'R without': f(ra, false),
    'R best with': b(ra, true),
    'R best without': b(ra, false),
  };
}
console.table(sq);
console.log(
  'best rukh trios',
  trio(ra)
    .slice(0, 6)
    .map((x) => x.k.join('+') + ' ' + pct(x.win) + ' [' + x.coat.map(pct) + ']')
    .join(' | '),
);
console.log(
  'best scorpion trios',
  trio(sa)
    .slice(0, 6)
    .map((x) => x.k.join('+') + ' ' + pct(x.win))
    .join(' | '),
);
