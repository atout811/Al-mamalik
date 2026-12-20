import { CFG, withHorse, type Cfg, type Horse } from './config.ts';
import { FORMATIONS } from './formations.ts';
import { makeRng, simulate, type Fighter } from './sim.ts';
const rate = (a: readonly Fighter[], d: readonly Fighter[], n: number, cfg: Cfg, pre = 'z') => { let w = 0; for (let i = 0; i < n; i++) w += +(simulate(a, d, pre + i, cfg).winner === 'attacker'); return Math.round((100 * w) / n); };
console.log('storm against the other three');
const S = FORMATIONS.storm!.f, O = ['wall', 'bait', 'wings'].map((k) => FORMATIONS[k]!.f);
const line = (n: string, cfg: Cfg, s = S) => console.log(n.padEnd(26), O.map((o) => rate(s, o, 200, cfg)).join(' / '));
for (const h of ['leap', 'flank', 'charge'] as Horse[]) { const b = withHorse(h); line(h, b); line('  no volley', { ...b, volley: { ...b.volley, firstMs: 1e9 } }); line('  spears cannot stop horses', { ...b, brace: { ...b.brace, dashMult: 0, dashStunMs: 0 }, ride: { ...b.ride, stopMult: 0, stopStunMs: 0 } }); line('  archers -15% damage', { ...b, types: { ...b.types, watar: { ...b.types.watar, atk: b.types.watar.atk * 0.85 } } }); }
// best reply with the very same 12 fighters
const mutate = (f: Fighter[], r: () => number) => { const o = f.map((u) => ({ ...u })); for (let k = 0; k < 1 + Math.floor(r() * 3); k++) { const i = Math.floor(r() * 12), to = { c: Math.floor(r() * 7), r: 6 + Math.floor(r() * 4) }; const j = o.findIndex((u) => u.c === to.c && u.r === to.r); if (j >= 0) { o[j] = { ...o[j]!, c: o[i]!.c, r: o[i]!.r }; } o[i] = { ...o[i]!, ...to }; } return o; };
const show = (f: Fighter[]) => [6, 7, 8, 9].map((r) => Array.from({ length: 7 }, (_, c) => { const u = f.find((x) => x.c === c && x.r === r); return u ? { sanad: 'S', haddam: 'H', sakhr: 'K', barq: 'B', watar: 'W', shoela: 'F', balsam: 'M' }[u.type] : '.'; }).join('')).join(' / ');
for (const h of ['leap', 'charge'] as Horse[]) {
  const cfg = withHorse(h), r = makeRng('search' + h);
  let champ = FORMATIONS.wall!.f.map((u) => ({ ...u }));
  const pool = [...O, S];
  let cs = 0;
  const climb = (start: Fighter[], against: Fighter[][], steps: number) => { let b = start, bs = -1; for (let i = 0; i < steps; i++) { const x = i ? mutate(b, r) : b; const s = against.reduce((m, o) => m + rate(x, o, 16, cfg, 'c' + i), 0) / against.length; if (s >= bs) { b = x; bs = s; } } return b; };
  champ = climb(champ, pool, 120); cs = pool.reduce((m, o) => m + rate(champ, o, 200, cfg, 'v'), 0) / pool.length;
  console.log(h, 'champion', show(champ), 'vs pool', cs.toFixed(0));
  let prev = champ;
  for (let k = 0; k < 3; k++) { const rep = climb(FORMATIONS.wall!.f.map((u) => ({ ...u })), [prev], 150); console.log('  reply', show(rep), 'beats it', rate(rep, prev, 300, cfg, 'v'), '%  vs pool', (pool.reduce((m, o) => m + rate(rep, o, 100, cfg, 'v'), 0) / pool.length).toFixed(0)); prev = rep; }
}
