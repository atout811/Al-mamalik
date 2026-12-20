/** Same questions the V10 review asked, asked of the cell prototype. Infantry = sanad + sakhr. */
import { CFG, type Cfg } from './config.ts';
import { FORMATIONS } from './formations.ts';
import { cellDist, cellX, cellY, makeRng, simulate, type Cell, type Fighter, type Log } from './sim.ts';

const med = (a: number[]) => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);

/** Board state every 100 ms, rebuilt from the log alone. */
export function frames(log: Log, every = 100) {
  const st = log.units.map((u) => ({ at: { c: u.c, r: u.r } as Cell, hp: u.maxHp, alive: true, mv: null as null | { from: Cell; to: Cell; t: number; ms: number } }));
  const out: { t: number; u: { at: Cell; x: number; y: number; hp: number; alive: boolean }[] }[] = [];
  let i = 0;
  for (let t = 0; t <= log.ms; t += every) {
    for (; i < log.events.length && log.events[i]!.t <= t; i++) {
      const e = log.events[i]!;
      if (e.k === 'move' || e.k === 'leap' || e.k === 'charge' || e.k === 'push') { const s = st[e.s]!; s.at = e.to; s.mv = { from: e.from, to: e.to, t: e.t, ms: e.ms }; }
      else if (e.k === 'hit') st[e.target]!.hp = e.hp;
      else if (e.k === 'death') st[e.s]!.alive = false;
    }
    out.push({ t, u: st.map((s) => {
      const p = s.mv ? Math.min(1, (t - s.mv.t) / s.mv.ms) : 1;
      const f = s.mv?.from ?? s.at;
      return { at: s.at, x: cellX(f) + (cellX(s.at) - cellX(f)) * p, y: cellY(f) + (cellY(s.at) - cellY(f)) * p, hp: s.hp, alive: s.alive };
    }) });
  }
  return out;
}

export function measure(a: readonly Fighter[], d: readonly Fighter[], n: number, cfg: Cfg = CFG, pre = 'm') {
  let al = 0, inR = 0, fr = 0, mv = 0, rev = 0, sw = 0, win = 0, dmg = 0, rageDmg = 0, misses = 0, shots = 0, stops = 0, leaps = 0;
  const dur: number[] = [], lead: number[] = [], lastLead: number[] = [], firstDeath: number[] = [];
  for (let i = 0; i < n; i++) {
    const log = simulate(a, d, pre + i, cfg);
    win += +(log.winner === 'attacker');
    dur.push(log.ms);
    const inf = log.units.filter((u) => u.type === 'sanad' || u.type === 'sakhr');
    const F = frames(log);
    let c0 = -1, sg = 0, ch = 0, last = 0;
    const pv = new Map<number, [number, number]>();
    F.forEach((f, j) => {
      const reach = (id: number) => log.units.some((e) => e.side !== log.units[id]!.side && f.u[e.id]!.alive && cellDist(f.u[id]!.at, f.u[e.id]!.at) <= cfg.types[log.units[id]!.type].range);
      if (c0 < 0 && inf.some((u) => reach(u.id))) c0 = f.t;
      if (c0 >= 0) for (const u of inf) if (f.u[u.id]!.alive) { al++; if (reach(u.id)) inR++; }
      if (j % 4 === 0 && j >= 4) {
        const share = (s: string) => log.units.reduce((m, u) => m + (u.side === s ? f.u[u.id]!.hp / u.maxHp * u.maxHp : 0), 0) / log.units.reduce((m, u) => m + (u.side === s ? u.maxHp : 0), 0);
        const df = share('attacker') - share('defender');
        const s = df > 0.03 ? 1 : df < -0.03 ? -1 : sg;
        if (s !== sg) { if (sg !== 0) ch++; last = f.t; sg = s; }
        if (c0 >= 0 && f.t >= c0) for (const u of inf) {
          const p = F[j - 4]!.u[u.id]!, q = f.u[u.id]!;
          if (!q.alive) continue;
          fr++;
          const v: [number, number] = [q.x - p.x, q.y - p.y];
          const m = Math.hypot(...v);
          if (m > 0.03) {
            mv++;
            const w = pv.get(u.id);
            if (w && w[0] * v[0] + w[1] * v[1] < -0.2 * m * Math.hypot(...w)) rev++;
            pv.set(u.id, v);
          }
        }
      }
    });
    lead.push(ch); lastLead.push(last / log.ms);
    const alive = new Set(log.units.map((u) => u.id));
    const tg = new Map<number, number>();
    let rage = 0;
    for (const e of log.events) {
      if (e.k === 'death') { if (alive.size === log.units.length) firstDeath.push(e.t); alive.delete(e.s); }
      if (e.k === 'windup') { const o = tg.get(e.s); if (o !== undefined && o !== e.target && alive.has(o)) sw++; tg.set(e.s, e.target); }
      if (e.k === 'rage') rage = e.step;
      if (e.k === 'hit') { dmg += e.dmg; if (rage) rageDmg += e.dmg; }
      if (e.k === 'arrow') shots++;
      if (e.k === 'miss') misses++;
      if (e.k === 'leap') leaps++;
      if (e.k === 'stopped') stops++;
    }
  }
  const pc = (x: number, y: number) => +((100 * x) / (y || 1)).toFixed(1);
  return {
    win: pc(win, n), sec: +(med(dur) / 1000).toFixed(1), firstDeath: +(med(firstDeath) / 1000).toFixed(1),
    inReach: pc(inR, al), moving: pc(mv, fr), revPerMin: +(rev / ((fr * 0.4) / 60)).toFixed(1), switchesPerFight: +(sw / n).toFixed(1),
    noLeadChange: pc(lead.filter((x) => x === 0).length, n), lastLeadAt: pc(med(lastLead), 1), rageDmg: pc(rageDmg, dmg),
    wastedArrows: pc(misses, shots), dashesStopped: pc(stops, leaps), leadMean: +avg(lead).toFixed(1),
  };
}

/** The same 12 fighters in random cells against a fixed opponent. */
export function placements(base: readonly Fighter[], opp: readonly Fighter[], layouts: number, n: number, cfg: Cfg = CFG) {
  const rng = makeRng('layouts');
  const rates: number[] = [];
  for (let k = 0; k < layouts; k++) {
    const cells = Array.from({ length: 28 }, (_, i) => ({ c: i % 7, r: 6 + Math.floor(i / 7) }));
    for (let i = 27; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [cells[i], cells[j]] = [cells[j]!, cells[i]!]; }
    const f = base.map((u, i) => ({ type: u.type, ...cells[i]! }));
    let w = 0;
    for (let i = 0; i < n; i++) w += +(simulate(f, opp, `p${k}-${i}`, cfg).winner === 'attacker');
    rates.push((100 * w) / n);
  }
  const m = avg(rates);
  return { min: Math.min(...rates), max: Math.max(...rates), mean: +m.toFixed(0), sd: +Math.sqrt(avg(rates.map((x) => (x - m) ** 2))).toFixed(1) };
}

if (import.meta.main) {
  const N = Number(process.argv[2] ?? 80);
  const k = Object.keys(FORMATIONS);
  for (const a of k) for (const b of k) if (a <= b) console.log(a, 'v', b, JSON.stringify(measure(FORMATIONS[a]!.f, FORMATIONS[b]!.f, N)));
  console.log('placement', JSON.stringify(placements(FORMATIONS.wall!.f, FORMATIONS.bait!.f, 60, 40)));
}
if (import.meta.main) {
  const w = FORMATIONS.wall!.f;
  console.log('SAME MIX wall v wall 200', JSON.stringify(measure(w, w, 200)));
  // Can each opponent be beaten? Best of 150 random layouts of three mixes.
  const { auto } = await import('./tune.ts');
  for (const [k, o] of Object.entries(FORMATIONS)) console.log('solvable', k, [auto(3, 3, 2, 4), auto(2, 2, 6, 2), auto(4, 4, 0, 4), auto(3, 3, 3, 3)].map((b) => JSON.stringify(placements(b, o.f, 100, 20))).join(' '));
}
