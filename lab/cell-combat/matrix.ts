import { simulate } from './sim.ts';
import { FORMATIONS } from './formations.ts';
import { CFG } from './config.ts';
const N = Number(process.argv[2] ?? 200);
const n = Object.keys(FORMATIONS);
for (const a of n) {
  let o = a.padEnd(7);
  for (const b of n) {
    let w = 0, ms = 0, to = 0;
    for (let i = 0; i < N; i++) {
      const l = simulate(FORMATIONS[a]!.f, FORMATIONS[b]!.f, 's' + i, CFG);
      w += +(l.winner === 'attacker'); ms += l.ms; to += +(l.reason === 'timeout');
    }
    o += `| ${b} ${((w / N) * 100).toFixed(0)}% ${(ms / N / 1000).toFixed(1)}s to${to} `;
  }
  console.log(FORMATIONS[a]!.f.length, o);
}
