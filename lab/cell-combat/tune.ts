import { CFG } from './config.ts';
import { simulate, type Fighter } from './sim.ts';
/** Sensible default layout for a mix: shields front, spears behind them, horses on the wings, archers at the back. */
export function auto(s: number, k: number, b: number, w: number): Fighter[] {
  const mid = [3, 2, 4, 1, 5, 0, 6], wing = [0, 6, 1, 5, 2, 4, 3];
  const used = new Set<string>(); const out: Fighter[] = [];
  const put = (type: Fighter['type'], n: number, r0: number, cols: number[]) => { let r = r0; while (n > 0) { for (const c of cols) { if (n && !used.has(c + ',' + r)) { used.add(c + ',' + r); out.push({ type, c, r }); n--; } } r = r === 9 ? 6 : r + 1; } };
  put('sanad', s, 6, mid); put('barq', b, 7, wing); put('watar', w, 9, [1, 5, 2, 4, 3, 0, 6]); put('sakhr', k, 7, mid);
  return out;
}
const mixes: Record<string, [number, number, number, number]> = { even: [3, 3, 3, 3], shield: [6, 2, 2, 2], spear: [2, 6, 2, 2], horse: [2, 2, 6, 2], archer: [2, 2, 2, 6], noHorse: [4, 4, 0, 4], noSpear: [4, 0, 4, 4], noShield: [0, 4, 4, 4], noArcher: [4, 4, 4, 0] };
const atk = Number(process.argv[2] ?? 1), N = Number(process.argv[3] ?? 60);
const T = Object.fromEntries(Object.entries(CFG.types).map(([k, v]) => [k, { ...v, atk: v.atk * atk }])) as typeof CFG.types;
const cfg = { ...CFG, types: T };
if (import.meta.main) {
const n = Object.keys(mixes);
console.log(''.padEnd(9), n.map((x) => x.padStart(8)).join(''), '   avg  sec stop%');
for (const a of n) { let o = a.padEnd(9), tot = 0, ms = 0, st = 0, lp = 0;
  for (const b of n) { let w = 0; for (let i = 0; i < N; i++) { const l = simulate(auto(...mixes[a]!), auto(...mixes[b]!), 't' + i, cfg); w += +(l.winner === 'attacker'); ms += l.ms; for (const e of l.events) { if (e.k === 'leap') lp++; if (e.k === 'stopped') st++; } }
    tot += w / N; o += ((100 * w) / N).toFixed(0).padStart(8); }
  console.log(o, '  ', ((100 * tot) / n.length).toFixed(0), (ms / N / n.length / 1000).toFixed(1), ((100 * st) / (lp || 1)).toFixed(0)); }
}
