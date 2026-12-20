/** Five tactical questions, every answer on the same seeds. Formations are drawn from each side's own seat, front row first. */
import { withHorse, type Cfg, type Horse } from './config.ts';
import { CENTRE, parse } from './formations.ts';
import { simulate, type Fighter } from './sim.ts';

export interface Scenario { name: string; a: Fighter[]; d: Fighter[] }
const p = (...l: string[]) => parse(l);
const FOOT = p('.SSSS..', '.KKKK..', '.......', '.WWWW..');
const RIDERS = p('..SSS..', '..KKK..', '.....BB', '.WWWW..');
export const SCENARIOS: Record<string, Scenario> = {
  wall: { name: '1 wall in front', a: FOOT, d: p('.SSSS..', '.KKKK..', '.......', '.WWWW..') },
  noWall: { name: '1 archers in front', a: FOOT, d: p('.WWWW..', '.......', '.KKKK..', '.SSSS..') },
  open: { name: '2 open flank', a: RIDERS, d: p('..SSSS.', '..KKKK.', '.......', '.WW.WW.') },
  guarded: { name: '3 spear on that flank', a: RIDERS, d: p('..SSSS.', '...KKK.', '.......', 'KWW.WW.') },
  guarded2: { name: '3 two spears on it', a: RIDERS, d: p('..SSSS.', '...KK..', '.K.....', 'KWW.WW.') },
  wrongSide: { name: '3 spear on wrong flank', a: RIDERS, d: p('..SSSS.', '..KKK..', '.......', '.WW.WWK') },
  minor: { name: '3 archer moved 1 cell', a: RIDERS, d: p('..SSSS.', '..KKKK.', '.......', '.WWW.W.') },
  punch: { name: '4 wedge, light centre', a: CENTRE.wedge, d: CENTRE.light },
  spread: { name: '4 same men in a line', a: CENTRE.line, d: CENTRE.light },
  hold: { name: '4 wedge, deep wall', a: CENTRE.wedge, d: CENTRE.deep },
};
export function run(s: Scenario, h: Horse, n: number, cols = 7, over: Partial<Cfg> = {}) {
  const cfg = { ...withHorse(h, cols), ...over }, off = (cols - 7) / 2;
  const w = (f: Fighter[]) => f.map((u) => ({ ...u, c: u.c + off }));
  let win = 0, ms = 0, aliveW = 0, totW = 0, melee = 0, meleeN = 0, reach = 0, stop = 0, horses = 0, breach = 0, breachT = 0;
  for (let i = 0; i < n; i++) {
    const l = simulate(w(s.a), w(s.d), 's' + i, cfg);
    win += +(l.winner === 'attacker'); ms += l.ms;
    const W = l.units.filter((u) => u.side === 'defender' && u.type === 'watar').map((u) => u.id);
    totW += W.length; aliveW += W.filter((id) => !l.events.some((e) => e.k === 'death' && e.s === id && e.t <= 9000)).length;
    const m = l.events.find((e) => e.k === 'hit' && W.includes(e.target) && l.units[e.s]!.type !== 'watar');
    if (m) { melee += m.t; meleeN++; }
    horses += l.units.filter((u) => u.side === 'attacker' && u.type === 'barq').length;
    reach += new Set(l.events.flatMap((e) => (e.k === 'hit' && l.units[e.s]!.side === 'attacker' && l.units[e.s]!.type === 'barq' && W.includes(e.target) ? [e.s] : []))).size;
    stop += new Set(l.events.flatMap((e) => (e.k === 'stopped' && l.units[e.s]!.side === 'attacker' ? [e.s] : []))).size;
    // breach: attacking infantry stands among the archers while part of the front still fights
    const front = new Set(l.units.filter((u) => u.side === 'defender' && u.type !== 'watar').map((u) => u.id));
    for (const e of l.events) {
      if (e.k === 'death') front.delete(e.s);
      if (e.k === 'hit' && e.hit !== 'volley' && l.units[e.s]!.side === 'attacker' && ['sanad', 'sakhr'].includes(l.units[e.s]!.type) && W.includes(e.target)) { if (front.size >= 2) { breach++; breachT += e.t; } break; }
    }
  }
  const pc = (x: number, y: number) => (y ? Math.round((100 * x) / y) : 0);
  return { win: pc(win, n), sec: +(ms / n / 1000).toFixed(1), archersAlive9s: pc(aliveW, totW), firstMeleeOnArchers: +(melee / (meleeN || 1) / 1000).toFixed(1), horsesReach: pc(reach, horses), horsesStopped: pc(stop, horses), breach: pc(breach, n), breachAt: +(breachT / (breach || 1) / 1000).toFixed(1) };
}
if (import.meta.main) {
  const n = Number(process.argv[2] ?? 200);
  for (const s of Object.values(SCENARIOS)) if (s.a.length !== 12 || s.d.length !== 12) console.log('COUNT', s.name, s.a.length, s.d.length);
  for (const cols of [7, 9]) for (const h of ['leap', 'flank', 'charge'] as Horse[]) { console.log('\n' + h, cols); for (const s of Object.values(SCENARIOS)) console.log(s.name.padEnd(24), JSON.stringify(run(s, h, n, cols))); }
}
