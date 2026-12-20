/** The three horses on the same formations and seeds. node horses.ts [n] [cols] */
import { withHorse, type Horse } from './config.ts';
import { FORMATIONS } from './formations.ts';
import { simulate, type Fighter } from './sim.ts';
const N = Number(process.argv[2] ?? 100), cols = Number(process.argv[3] ?? 7);
const wide = (f: readonly Fighter[]) => f.map((u) => ({ ...u, c: u.c + (cols - 7) / 2 }));
for (const h of ['leap', 'flank', 'charge'] as Horse[]) {
  const cfg = withHorse(h, cols);
  let o = h.padEnd(7), ms = 0, n = 0, stop = 0, reach = 0, closed = 0, horses = 0, firstReach = 0, lead = 0;
  for (const [a, A] of Object.entries(FORMATIONS)) for (const [b, B] of Object.entries(FORMATIONS)) {
    let w = 0;
    for (let i = 0; i < N; i++) {
      const l = simulate(wide(A.f), wide(B.f), 'h' + i, cfg);
      w += +(l.winner === 'attacker'); ms += l.ms; n++;
      const R = new Map<number, number>(), S = new Set<number>(), C = new Set<number>();
      const hp = l.units.map((u) => u.maxHp);
      for (const e of l.events) {
        if (e.k === 'hit' && l.units[e.s]!.type === 'barq' && l.units[e.target]!.type === 'watar' && !R.has(e.s)) R.set(e.s, e.t);
        if (e.k === 'stopped') S.add(e.s);
        if (e.k === 'closed') C.add(e.s);
        if (e.k === 'hit' && e.t <= 5000) hp[e.target] = e.hp;
      }
      const sh = (s: string) => l.units.reduce((m, u) => m + (u.side === s ? hp[u.id]! / 1 : 0), 0) / l.units.reduce((m, u) => m + (u.side === s ? u.maxHp : 0), 0);
      lead += +((sh('attacker') > sh('defender')) === (l.winner === 'attacker'));
      horses += l.units.filter((u) => u.type === 'barq').length; reach += R.size; stop += S.size; closed += C.size;
      for (const t of R.values()) firstReach += t;
    }
    o += ` ${a[0]}${a[1]}>${b[0]}${b[1]} ${((100 * w) / N).toFixed(0)}`;
  }
  console.log(o, `| ${(ms / n / 1000).toFixed(1)}s reach ${((100 * reach) / horses).toFixed(0)}% at ${(firstReach / reach / 1000).toFixed(1)}s stopped ${((100 * stop) / horses).toFixed(0)}% closed ${((100 * closed) / horses).toFixed(0)}% leader@5s ${((100 * lead) / n).toFixed(0)}%`);
}
