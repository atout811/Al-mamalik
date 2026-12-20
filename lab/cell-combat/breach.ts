/** Does massing men in the middle pay, and what answers it? With and without the shield push. */
import { CFG, type Cfg } from './config.ts';
import { CENTRE as C } from './formations.ts';
import { run, SCENARIOS } from './scenarios.ts';
import { simulate, type Fighter } from './sim.ts';
const n = Number(process.argv[2] ?? 500), horses = SCENARIOS.open!.a;
const Q: [string, Fighter[], Fighter[]][] = [
  ['wedge > light centre', C.wedge, C.light], ['line > light centre', C.line, C.light], ['wedge > deep wall', C.wedge, C.deep], ['deep wall > wedge', C.deep, C.wedge],
  ['wedge > line', C.wedge, C.line], ['horses > wedge', horses, C.wedge], ['horses > light centre', horses, C.light], ['line > line (fair)', C.line, C.line],
];
for (const on of [false, true]) {
  const o: Partial<Cfg> = { push: { ...CFG.push, on } };
  console.log(on ? 'push on' : 'push off');
  for (const [k, a, d] of Q) {
    const r = run({ name: k, a, d }, CFG.horse, n, 7, o);
    let p = 0, first = 0, f = 0;
    for (let i = 0; i < n; i++) { const l = simulate(a, d, 's' + i, { ...CFG, ...o }); const e = l.events.filter((x) => x.k === 'push' && l.units[x.by]!.side === 'attacker'); p += e.length; if (e[0]) { f++; first += e[0].t; } }
    console.log('  ' + k.padEnd(24), `win ${r.win}%  pushes ${(p / n).toFixed(1)}${f ? ` first ${(first / f / 1000).toFixed(1)}s` : ''}  reached archers ${r.breach}%  ${r.sec}s`);
  }
}
