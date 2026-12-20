/** How a fight is paced, and whether the tactical answers survive. node pace.ts [n] : old rules, then the current ones. */
import { CFG, V1, type Cfg } from './config.ts';
import { CENTRE, FORMATIONS } from './formations.ts';
import { SCENARIOS } from './scenarios.ts';
import { simulate, type Fighter } from './sim.ts';

export const PAIRS: [string, Fighter[], Fighter[]][] = [
  ['open flank', SCENARIOS.open!.a, SCENARIOS.open!.d], ['spear on it', SCENARIOS.guarded!.a, SCENARIOS.guarded!.d], ['wrong side', SCENARIOS.wrongSide!.a, SCENARIOS.wrongSide!.d], ['archer moved', SCENARIOS.minor!.a, SCENARIOS.minor!.d],
  ['wedge>light', CENTRE.wedge, CENTRE.light], ['line>light', CENTRE.line, CENTRE.light], ['wedge>deep', CENTRE.wedge, CENTRE.deep], ['horses>wedge', SCENARIOS.open!.a, CENTRE.wedge],
];
export function pace(cfg: Cfg, n: number) {
  const wins: Record<string, number> = {}, per: Record<string, number> = {};
  let ms = 0, f = 0, lead = 0, over = 0, big = 0, timeout = 0;
  for (const [k, a, d] of PAIRS) {
    let w = 0;
    for (let i = 0; i < n; i++) {
      const l = simulate(a, d, 's' + i, cfg);
      w += +(l.winner === 'attacker'); ms += l.ms; f++; timeout += +(l.reason === 'timeout');
      let end = 0;
      const hp = l.units.map((u) => u.maxHp);
      for (const e of l.events) {
        const key = e.k === 'hit' ? (e.hit === 'volley' ? 'volleyHit' : 'hit') : e.k;
        per[key] = (per[key] ?? 0) + 1;
        if (e.k === 'hit' && e.t <= 5000) hp[e.target] = e.hp;
        const len = e.k === 'taunt' ? 900 : e.k === 'aim' ? 1100 : e.k === 'charge' ? e.ms + 200 : e.k === 'push' ? 600 : 0;
        if (len) { big++; over += +(e.t < end); end = Math.max(end, e.t + len); }
      }
      const share = (s: string) => l.units.reduce((m, u) => m + (u.side === s ? hp[u.id]! : 0), 0) / l.units.reduce((m, u) => m + (u.side === s ? u.maxHp : 0), 0);
      lead += +((share('attacker') > share('defender')) === (l.winner === 'attacker'));
    }
    wins[k] = Math.round((100 * w) / n);
  }
  const a = (k: string) => +((per[k] ?? 0) / f).toFixed(1);
  return { wins, sec: +(ms / f / 1000).toFixed(1), blowsPerSec: +((((per.hit ?? 0) + (per.volleyHit ?? 0)) / ms) * 1000).toFixed(1), blows: a('hit'), volleyHits: a('volleyHit'), taunt: a('taunt'), volley: a('volley'), charge: a('charge'), push: a('push'), stopped: a('stopped'), big: +(big / f).toFixed(1), overlapPct: Math.round((100 * over) / big), leaderAt5s: Math.round((100 * lead) / f), timeoutPct: +((100 * timeout) / f).toFixed(1) };
}
/** Preset v preset, attacker's share; flat numbers near 50 mean no preset rules the rest. */
export function presets(cfg: Cfg, n: number) {
  return Object.entries(FORMATIONS).map(([a, A]) => a + ' ' + Object.values(FORMATIONS).map((B) => { let w = 0; for (let i = 0; i < n; i++) w += +(simulate(A.f, B.f, 'p' + i, cfg).winner === 'attacker'); return Math.round((100 * w) / n); }).join(' ')).join(' | ');
}
if (import.meta.main) {
  const n = Number(process.argv[2] ?? 200);
  for (const [k, c] of [['old', V1], ['now', CFG]] as const) { console.log(k, JSON.stringify(pace(c, n))); console.log('   presets', presets(c, n)); }
}
