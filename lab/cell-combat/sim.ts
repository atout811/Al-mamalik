/**
 * LAB ONLY. Cell-based combat core for 12 v 12 named fighters.
 * Pure and seeded: same formations + seed = same log, whatever order the fighters are listed in.
 *
 * Shape of a battle:
 *  - Every fighter owns exactly one cell; a step reserves the next cell before leaving the old one.
 *  - A fighter commits: step, wind-up, recover. It decides only between commitments, never every tick.
 *  - It keeps its target until that target dies, leaves reach, or a taunt pulls it.
 *  - Damage exists only at impact. All impacts of one tick land together, so two fighters can kill each other.
 */
import { CFG, type Cfg, type Side, type UnitType } from './config.ts';

export interface Cell { readonly c: number; readonly r: number }
export interface Fighter extends Cell { readonly type: UnitType }
export type HitKind = 'attack' | 'brace' | 'leap' | 'charge' | 'volley' | 'sweep' | 'flask' | 'burn';
export type Ev =
  | { t: number; k: 'move'; s: number; from: Cell; to: Cell; ms: number; ride?: true }
  | { t: number; k: 'windup'; s: number; target: number; ms: number; hit: HitKind }
  | { t: number; k: 'arrow'; s: number; target: number; ms: number }
  | { t: number; k: 'flask'; s: number; target: number; ms: number }
  | { t: number; k: 'cancel'; s: number }
  | { t: number; k: 'hit'; s: number; target: number; dmg: number; hp: number; hit: HitKind; /** Charge after the blow: the striker's, the victim's. */ es?: number; et?: number }
  | { t: number; k: 'heal'; s: number; target: number; amount: number; hp: number; kind: 'heal' | 'antidote'; es?: number }
  | { t: number; k: 'miss'; s: number; target: number }
  | { t: number; k: 'taunt'; s: number; targets: number[]; ms: number }
  | { t: number; k: 'sweep'; s: number; targets: number[]; ms: number }
  | { t: number; k: 'antidote'; s: number; at: Cell; targets: number[]; ms: number }
  | { t: number; k: 'rear'; s: number; target: number; ms: number }
  | { t: number; k: 'leap'; s: number; target: number; from: Cell; to: Cell; ms: number }
  | { t: number; k: 'charge'; s: number; target: number; from: Cell; to: Cell; ms: number }
  /** The way round is closed: he turns to the fight in front of him. */
  | { t: number; k: 'closed'; s: number }
  | { t: number; k: 'stopped'; s: number; by: number }
  /** `s` is shoved out of his cell by `by`, who steps into it. */
  | { t: number; k: 'push'; s: number; by: number; from: Cell; to: Cell; ms: number }
  | { t: number; k: 'stun'; s: number; ms: number }
  | { t: number; k: 'aim'; s: number; at: Cell; ms: number }
  | { t: number; k: 'volley'; s: number; at: Cell; ms: number }
  | { t: number; k: 'cauldron'; s: number; at: Cell; ms: number; durMs: number }
  | { t: number; k: 'death'; s: number; killer: number }
  | { t: number; k: 'rage'; step: number }
  | { t: number; k: 'end'; winner: Side; reason: 'wiped' | 'timeout' };
export interface LogUnit extends Fighter { readonly id: number; readonly side: Side; readonly maxHp: number; readonly energy?: number }
export interface Log {
  readonly units: LogUnit[];
  readonly events: Ev[];
  readonly winner: Side;
  readonly reason: 'wiped' | 'timeout';
  readonly ms: number;
}

// ---------------------------------------------------------------- board
export const DIRS = {
  even: [[-1, -1], [0, -1], [1, 0], [0, 1], [-1, 1], [-1, 0]],
  odd: [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 0]],
} as const;
export const cellX = (p: Cell): number => p.c + (p.r & 1 ? 0.5 : 0);
export const cellY = (p: Cell): number => p.r * 0.866;
export function cellDist(a: Cell, b: Cell): number {
  const aq = a.c - ((a.r - (a.r & 1)) >> 1);
  const bq = b.c - ((b.r - (b.r & 1)) >> 1);
  const dq = aq - bq;
  const dr = a.r - b.r;
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(dq + dr));
}
const flat = (a: Cell, b: Cell): number => Math.hypot(cellX(a) - cellX(b), cellY(a) - cellY(b));
/** The same formation seen from the other side of the board. */
export const mirror = (f: Cell, cfg: Cfg = CFG): Cell => ({ c: cfg.cols - 1 - f.c, r: cfg.rows - 1 - f.r });

export function makeRng(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let x = Math.imul(h ^ (h >>> 15), 1 | h);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Formations are written from the attacker's seat (rows 6..9, 6 = front). Returns an error text or null. */
export function checkFormation(f: readonly Fighter[], cfg: Cfg = CFG): string | null {
  if (f.length === 0 || f.length > cfg.maxUnits) return 'count';
  const seen = new Set<string>();
  for (const u of f) {
    if (!cfg.types[u.type]) return 'type';
    if (!Number.isInteger(u.c) || !Number.isInteger(u.r)) return 'cell';
    if (u.c < 0 || u.c >= cfg.cols || u.r < cfg.rows - cfg.deployRows || u.r >= cfg.rows) return 'zone';
    const k = `${u.c},${u.r}`;
    if (seen.has(k)) return 'overlap';
    seen.add(k);
  }
  return null;
}

// ---------------------------------------------------------------- battle
interface U {
  id: number; side: Side; type: UnitType; at: Cell; hp: number; maxHp: number; alive: boolean;
  /** Free to decide again at this time. */
  freeAt: number;
  target: U | null;
  /** Bumped by stun and death: pending blows of an older commitment are dropped. */
  commit: number;
  tauntedBy: U | null; tauntUntil: number;
  guardUntil: number; tauntAt: number;
  braceAt: number; leapt: boolean; volleyAt: number;
  sweepAt: number; cauldronAt: number; antidoteAt: number;
  shredUntil: number; burnUntil: number; shield: number; shieldUntil: number;
  chargeAt: number; rideAt: number; post: boolean; track: Set<number>; pushAt: number; walkUntil: number;
  /** 0..max. Fills by landing and taking blows; a full fighter may use his skill. */
  energy: number;
}
interface Pending { t: number; order: number; run: () => void }

export function simulate(attacker: readonly Fighter[], defender: readonly Fighter[], seed: string, cfg: Cfg = CFG): Log {
  for (const f of [attacker, defender]) {
    const bad = checkFormation(f, cfg);
    if (bad) throw new Error(`formation: ${bad}`);
  }
  const rng = makeRng(seed);
  const events: Ev[] = [];
  const T = cfg.types;
  const units: U[] = [];
  const canon = (f: readonly Fighter[]) => [...f].sort((a, b) => a.r - b.r || a.c - b.c);
  for (const side of ['attacker', 'defender'] as const) {
    for (const f of canon(side === 'attacker' ? attacker : defender)) {
      const p = side === 'attacker' ? { c: f.c, r: f.r } : mirror(f, cfg);
      const hp = T[f.type].hp;
      units.push({
        id: units.length, side, type: f.type, at: p, hp, maxHp: hp, alive: true,
        freeAt: (f.type === 'barq' ? cfg.leap.atMs : cfg.startMs) + rng() * cfg.startJitterMs, target: null, commit: 0, tauntedBy: null, tauntUntil: 0,
        guardUntil: 0, tauntAt: 0, braceAt: 0, leapt: false, volleyAt: cfg.volley.firstMs + rng() * 1500,
        sweepAt: 0, cauldronAt: cfg.shoela.firstMs, antidoteAt: cfg.balsam.firstMs,
        shredUntil: 0, burnUntil: 0, shield: 0, shieldUntil: 0,
        chargeAt: 0, rideAt: 0, track: new Set(), pushAt: 0, walkUntil: 0, energy: cfg.energy.start[f.type], post: cfg.horse !== 'leap' && (f.type === 'sanad' || f.type === 'sakhr') && f.r >= cfg.rows - cfg.guard.rows,
      });
    }
  }
  const logUnits: LogUnit[] = units.map((u) => ({ id: u.id, side: u.side, type: u.type, c: u.at.c, r: u.at.r, maxHp: u.maxHp, ...(cfg.energy.on ? { energy: u.energy } : {}) }));
  const key = (p: Cell) => p.r * cfg.cols + p.c;
  const board: (U | null)[] = new Array<U | null>(cfg.cols * cfg.rows).fill(null);
  for (const u of units) board[key(u.at)] = u;
  /** Neighbours, listed from the fighter's own point of view so ties break the same way for both sides. */
  const around = (p: Cell, side: Side): Cell[] =>
    [0, 1, 2, 3, 4, 5]
      .map((i) => (p.r & 1 ? DIRS.odd : DIRS.even)[(side === 'attacker' ? i : i + 3) % 6]!)
      .map(([dc, dr]) => ({ c: p.c + dc, r: p.r + dr }))
      .filter((q) => q.c >= 0 && q.c < cfg.cols && q.r >= 0 && q.r < cfg.rows);

  let t = 0;
  let rage = 0;
  let order = 0;
  const pending: Pending[] = [];
  const later = (ms: number, run: () => void) => pending.push({ t: t + ms, order: order++, run });
  /** True once a side's infantry has landed a blow. */
  const contact = { attacker: false, defender: false };
  /** Damage of this tick, applied together. */
  let blows: { s: U; target: U; dmg: number; hit: HitKind }[] = [];

  /** With charging on, skills answer to the fighter's own charge; otherwise to the old clocks. */
  const charged = (u: U, clock: number) => (cfg.energy.on ? u.energy >= cfg.energy.max : t >= clock);
  const gain = (u: U, n: number) => { if (u.alive) u.energy = Math.min(cfg.energy.max, u.energy + n); };
  /** One big moment at a time on the whole board. Calls and volleys wait for it; a charge or a shove only claims it. */
  let stageUntil = 0;
  const stageFree = () => !cfg.stage.on || t >= stageUntil;
  const takeStage = (ms: number) => { stageUntil = Math.max(stageUntil, t + ms); };

  const foes = (u: U) => units.filter((e) => e.alive && e.side !== u.side);
  const allies = (u: U) => units.filter((a) => a.alive && a.side === u.side);
  const isFoot = (u: U) => u.type === 'sanad' || u.type === 'haddam' || u.type === 'sakhr';
  const isBackline = (u: U) => u.type === 'watar' || u.type === 'shoela' || u.type === 'balsam';
  /** One of the two cells behind him (towards his own edge) holds a comrade on foot. */
  const backed = (u: U): boolean =>
    rear(u).some((q) => { const a = board[key(q)]; return !!a && a.side === u.side && isFoot(a); });
  /** The (up to two) cells behind a fighter, towards his own edge. */
  const rear = (u: U): Cell[] => around(u.at, u.side).filter((q) => (u.side === 'attacker' ? q.r > u.at.r : q.r < u.at.r));
  /** Called when a shield's blow lands: shove a lone footman back and take his cell. */
  const shove = (u: U, e: U) => {
    if (!cfg.push.on || u.type !== 'sanad' || t < u.pushAt || !isFoot(e) || !backed(u) || backed(e) || t < e.walkUntil) return;
    if (u.side === 'attacker' ? e.at.r >= u.at.r : e.at.r <= u.at.r) return; // only forwards
    const to = rear(e).filter((q) => !board[key(q)]).sort((a, b) => flat(b, u.at) - flat(a, u.at))[0];
    if (!to) return;
    const hole = e.at;
    u.pushAt = t + cfg.push.cooldownMs;
    takeStage(cfg.push.stunMs);
    events.push({ t, k: 'push', s: e.id, by: u.id, from: hole, to, ms: cfg.push.stepMs });
    jump(e, to);
    stun(e, cfg.push.stunMs);
    events.push({ t, k: 'move', s: u.id, from: u.at, to: hole, ms: cfg.push.stepMs });
    jump(u, hole);
    u.walkUntil = t + cfg.push.stepMs;
    u.freeAt = t + cfg.push.stepMs;
    u.commit++;
  };
  const strike = (s: U, target: U, mult: number, hit: HitKind, armorIgnoreOverride?: number) => {
    const roll = 1 - cfg.variance + rng() * cfg.variance * 2;
    const guard = t < target.guardUntil ? cfg.taunt.takenMult : 1;
    const baseArmor = Math.max(0, T[target.type].armor - (t < target.shredUntil ? cfg.haddam.shredAmount : 0));
    const ignore = armorIgnoreOverride ?? (s.type === 'haddam' ? cfg.haddam.armorIgnore : 0);
    const armor = baseArmor * (1 - ignore);
    const baseAtk = hit === 'burn' ? cfg.shoela.burnTickDmg : T[s.type].atk;
    const dmg = baseAtk * mult * roll * (1 - armor) * guard * (1 + rage * cfg.ragePerStep);
    blows.push({ s, target, dmg, hit });
  };
  const stun = (u: U, ms: number) => {
    if (!u.alive) return;
    u.commit++;
    u.freeAt = Math.max(u.freeAt, t + ms);
    events.push({ t, k: 'stun', s: u.id, ms });
  };
  /** Runs after `ms` unless the fighter died or was stunned meanwhile. */
  const commitTo = (u: U, ms: number, run: () => void) => {
    const c = u.commit;
    later(ms, () => {
      if (u.alive && u.commit === c) run();
      else if (u.alive) events.push({ t, k: 'cancel', s: u.id });
    });
  };
  const jump = (u: U, to: Cell) => {
    board[key(u.at)] = null;
    u.at = to;
    board[key(to)] = u;
  };

  // -------------------------------------------------------------- decisions
  const nearestIn = (u: U, list: U[]): U | null => {
    let best: U | null = null;
    let bs = Infinity;
    for (const e of list) {
      const s = cellDist(u.at, e.at) * 100 + flat(u.at, e.at) * 10 + e.hp / e.maxHp;
      if (s < bs) { bs = s; best = e; }
    }
    return best;
  };
  const pickTarget = (u: U, range: number): U | null => {
    if (t < u.tauntUntil && u.tauntedBy?.alive && cellDist(u.at, u.tauntedBy.at) <= range) return u.tauntedBy;
    if (u.target?.alive && cellDist(u.at, u.target.at) <= range) return u.target;
    const inReach = foes(u).filter((e) => cellDist(u.at, e.at) <= range);
    if (u.type === 'haddam') {
      const armored = inReach.filter((e) => T[e.type].armor > 0);
      if (armored.length) return nearestIn(u, armored);
    }
    return nearestIn(u, inReach);
  };

  const attack = (u: U, e: U) => {
    const c = T[u.type];
    u.target = e;
    const braced = u.type === 'sakhr' && charged(u, u.braceAt);
    const hit: HitKind = braced ? 'brace' : 'attack';
    if (braced) { u.braceAt = t + cfg.brace.cooldownMs; u.energy = 0; }
    events.push({ t, k: 'windup', s: u.id, target: e.id, ms: c.windupMs, hit });
    u.freeAt = t + c.cycleMs * (cfg.cycleJitter ? 1 + (rng() * 2 - 1) * cfg.cycleJitter : 1);
    commitTo(u, c.windupMs, () => {
      if (u.type === 'watar' || u.type === 'shoela') {
        if (!e.alive) { events.push({ t, k: 'cancel', s: u.id }); u.freeAt = t + cfg.retargetMs; return; }
        const ms = Math.max(120, cellDist(u.at, e.at) * cfg.arrowMsPerCell);
        events.push({ t, k: u.type === 'shoela' ? 'flask' : 'arrow', s: u.id, target: e.id, ms });
        later(ms, () => {
          if (e.alive) {
            strike(u, e, 1, 'attack');
            if (u.type === 'shoela') {
              const spot = e.at;
              for (const x of foes(u)) if (x !== e && cellDist(x.at, spot) <= 1) strike(u, x, cfg.shoela.splashMult, 'flask');
            }
          } else events.push({ t, k: 'miss', s: u.id, target: e.id });
        });
        return;
      }
      if (!e.alive || cellDist(u.at, e.at) > c.range) {
        events.push({ t, k: 'cancel', s: u.id });
        u.freeAt = t + cfg.retargetMs;
        return;
      }
      strike(u, e, braced ? cfg.brace.mult : 1, hit);
      if (braced) stun(e, cfg.brace.stunMs);
      shove(u, e);
    });
  };

  /** First step of the shortest free walk that brings an enemy into reach (prefers the current target). */
  const step = (u: U) => {
    const range = T[u.type].range;
    const enemies = foes(u);
    const from = new Map<number, Cell | null>([[key(u.at), null]]);
    const depth = new Map<number, number>([[key(u.at), 0]]);
    const queue: Cell[] = [u.at];
    let goal: Cell | null = null;
    let goalFoe: U | null = null;
    let gs = Infinity;
    let close: Cell | null = null;
    const nowGap = Math.min(...enemies.map((e) => cellDist(u.at, e.at)));
    let cs = nowGap * 100;
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i]!;
      const d = depth.get(key(p))!;
      if (d * 100 - 150 > gs) break;
      for (const e of enemies) {
        const gap = cellDist(p, e.at);
        if (gap <= range) {
          // ranged fighters stop as soon as they reach; melee may prefer the target they already walk to
          const s = d * 100 - (e === u.target ? 101 : 0) + flat(u.at, p) * 8 + flat(p, e.at) * 4;
          if (s < gs) { gs = s; goal = p; goalFoe = e; }
        } else if (gap < nowGap && d > 0) {
          const s = gap * 100 + d * 10 + flat(p, e.at);
          if (s < cs) { cs = s; close = p; }
        }
      }
      for (const q of around(p, u.side)) {
        const k = key(q);
        if (board[k] || depth.has(k)) continue;
        depth.set(k, d + 1);
        from.set(k, p);
        queue.push(q);
      }
    }
    let p = goal ?? close;
    if (!p) { u.freeAt = t + 250; return; }
    if (goalFoe) u.target = goalFoe;
    for (let b = from.get(key(p)); b && key(b) !== key(u.at); b = from.get(key(p))) p = b;
    if (key(p) === key(u.at)) { u.freeAt = t + 250; return; }
    const ms = T[u.type].stepMs;
    events.push({ t, k: 'move', s: u.id, from: u.at, to: p, ms });
    jump(u, p);
    u.walkUntil = t + ms;
    u.freeAt = t + ms;
  };

  const leap = (u: U): boolean => {
    u.leapt = true;
    const far = (e: U) => (u.side === 'attacker' ? -e.at.r : e.at.r);
    const choose = () => {
      const c = foes(u).filter((e) => Math.abs(cellX(e.at) - cellX(u.at)) <= cfg.leap.maxSideways);
      c.sort((a, b) => far(b) - far(a) || Math.abs(cellX(a.at) - cellX(u.at)) - Math.abs(cellX(b.at) - cellX(u.at)) || a.id - b.id);
      for (const e of c) {
        const spot = around(e.at, u.side).filter((q) => !board[key(q)]).sort((a, b) => flat(a, u.at) - flat(b, u.at))[0];
        if (spot) return { e, spot };
      }
      return null;
    };
    const first = choose();
    if (!first || cellDist(u.at, first.e.at) <= 2) return false;
    events.push({ t, k: 'rear', s: u.id, target: first.e.id, ms: cfg.leap.rearMs });
    u.freeAt = t + cfg.leap.rearMs + cfg.leap.flyMs + 150;
    commitTo(u, cfg.leap.rearMs, () => {
      const go = choose();
      if (!go) { events.push({ t, k: 'cancel', s: u.id }); u.freeAt = t; return; }
      events.push({ t, k: 'leap', s: u.id, target: go.e.id, from: u.at, to: go.spot, ms: cfg.leap.flyMs });
      jump(u, go.spot);
      u.target = go.e;
      commitTo(u, cfg.leap.flyMs, () => {
        const spear = foes(u)
          .filter((e) => e.type === 'sakhr' && charged(e, e.braceAt) && cellDist(e.at, u.at) <= T.sakhr.range)
          .sort((a, b) => flat(a.at, u.at) - flat(b.at, u.at) || a.id - b.id)[0];
        if (spear) {
          spear.braceAt = t + cfg.brace.cooldownMs;
    spear.energy = 0;
          spear.target = u;
          events.push({ t, k: 'stopped', s: u.id, by: spear.id });
          strike(spear, u, cfg.brace.dashMult, 'brace');
          stun(u, cfg.brace.dashStunMs);
        } else if (go.e.alive && cellDist(go.e.at, u.at) <= 1) {
          strike(u, go.e, cfg.leap.mult, 'leap');
          stun(go.e, cfg.leap.stunMs);
        }
      });
    });
    return true;
  };

  // -------------------------------------------------------------- the ride ('flank' and 'charge')
  /** A spear can stop a horse only while it is free: one that is trading blows with an enemy in reach is pinned. */
  const spearFor = (u: U, at: Cell): U | undefined =>
    foes(u)
      .filter((e) => e.type === 'sakhr' && charged(e, e.braceAt) && cellDist(e.at, at) <= T.sakhr.range && !pinned(e, u))
      .sort((a, b) => flat(a.at, at) - flat(b.at, at) || a.id - b.id)[0];
  const pinned = (e: U, except: U): boolean =>
    e.freeAt > t && e.target !== null && e.target !== except && e.target.alive && cellDist(e.at, e.target.at) <= T[e.type].range;
  const stopHorse = (u: U, spear: U) => {
    spear.braceAt = t + cfg.brace.cooldownMs;
    spear.energy = 0;
    spear.target = u;
    events.push({ t, k: 'stopped', s: u.id, by: spear.id });
    strike(spear, u, cfg.ride.stopMult, 'brace');
    stun(u, cfg.ride.stopStunMs);
  };
  /** Cheapest way to a cell beside an enemy backliner. */
  const route = (u: U): { path: Cell[]; cost: number; prey: U } | null => {
    const enemies = foes(u);
    const prey = enemies.filter(isBackline);
    if (!prey.length) return null;
    const risk = (p: Cell) => {
      let n = 0;
      for (const e of enemies) {
        if (isBackline(e)) continue;
        const d = cellDist(p, e.at);
        if (e.type === 'sakhr' && d <= T.sakhr.range && !pinned(e, u)) n = Math.max(n, cfg.ride.inSpearReach);
        else if (d <= 1) n = Math.max(n, cfg.ride.nearEnemy);
      }
      return n;
    };
    const cost = new Map<number, number>([[key(u.at), 0]]);
    const from = new Map<number, Cell>();
    const open: Cell[] = [u.at];
    const done = new Set<number>();
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (cost.get(key(open[i]!))! < cost.get(key(open[bi]!))! - 1e-9) bi = i;
      const p = open.splice(bi, 1)[0]!;
      if (done.has(key(p))) continue;
      done.add(key(p));
      const hit = prey.filter((e) => cellDist(p, e.at) <= 1).sort((a, b) => a.hp - b.hp || a.id - b.id)[0];
      if (hit) {
        const path: Cell[] = [];
        for (let q: Cell | undefined = p; q && key(q) !== key(u.at); q = from.get(key(q))) path.unshift(q);
        return { path, cost: cost.get(key(p))!, prey: hit };
      }
      for (const q of around(p, u.side)) {
        const k = key(q);
        if (board[k] || done.has(k)) continue;
        // ground he already rode over costs extra: once he picked a side he does not dither between the two
        const c = cost.get(key(p))! + 1 + risk(q) + (u.track.has(k) ? cfg.ride.backtrack : 0);
        if (c < (cost.get(k) ?? Infinity) - 1e-9) { cost.set(k, c); from.set(k, p); open.push(q); }
      }
    }
    return null;
  };
  /** One commitment of the ride. False when he should fight like everyone else. */
  const ride = (u: U): boolean => {
    if (t < u.rideAt) return false;
    if (!contact[u.side] && t < cfg.ride.waitMs) {
      const near = foes(u).some((e) => cellDist(e.at, u.at) <= 2);
      const foot = units.some((a) => a.alive && a.side === u.side && isFoot(a));
      if (near || !foot) return near ? false : go(u);
      u.freeAt = t + 100;
      return true;
    }
    return go(u);
  };
  const go = (u: U): boolean => {
    // another horse in his way is a duel for the flank
    if (foes(u).some((e) => e.type === 'barq' && cellDist(e.at, u.at) <= 1)) return false;
    if (foes(u).some((e) => isBackline(e) && cellDist(e.at, u.at) <= 1)) return false;
    const way = route(u);
    if (!way || way.cost > cfg.ride.closedAt) {
      if (foes(u).some(isBackline)) events.push({ t, k: 'closed', s: u.id });
      u.rideAt = t + cfg.ride.recheckMs;
      return false;
    }
    u.target = way.prey;
    const ch = cfg.ride.charge;
    const end = way.path.at(-1)!;
    if (cfg.horse === 'charge' && charged(u, u.chargeAt) && way.path.length >= ch.minCells && way.path.length <= ch.maxCells && cellDist(u.at, end) === way.path.length) {
      u.chargeAt = t + ch.cooldownMs;
      u.energy = 0;
      takeStage(ch.rearMs + ch.msPerCell * ch.maxCells + 200);
      events.push({ t, k: 'rear', s: u.id, target: way.prey.id, ms: ch.rearMs });
      u.freeAt = t + ch.rearMs;
      commitTo(u, ch.rearMs, () => {
        const go = route(u);
        if (!go || go.path.length > ch.maxCells || go.path.length < 1) { events.push({ t, k: 'cancel', s: u.id }); u.freeAt = t; return; }
        // the first cell covered by a free spear is where the charge ends
        const cut = go.path.findIndex((p) => spearFor(u, p));
        const spear = cut >= 0 ? spearFor(u, go.path[cut]!) : undefined;
        // that spear is now taken: it cannot spend the same charge on somebody else while the horse is coming
        if (spear && cfg.energy.on) spear.energy = 0;
        const to = cut >= 0 ? go.path[cut]! : go.path.at(-1)!;
        const ms = ch.msPerCell * (cut >= 0 ? cut + 1 : go.path.length);
        events.push({ t, k: 'charge', s: u.id, target: go.prey.id, from: u.at, to, ms });
        jump(u, to);
        u.target = go.prey;
        u.freeAt = t + ms + 150;
        commitTo(u, ms, () => {
          if (spear?.alive) stopHorse(u, spear);
          else if (go.prey.alive && cellDist(go.prey.at, u.at) <= 1) {
            u.track.clear(); strike(u, go.prey, ch.mult, 'charge'); stun(go.prey, ch.stunMs); }
        });
      });
      return true;
    }
    const to = way.path[0]!;
    const ms = cfg.ride.stepMs;
    u.track.add(key(u.at));
    events.push({ t, k: 'move', s: u.id, from: u.at, to, ms, ride: true });
    jump(u, to);
    u.freeAt = t + ms;
    commitTo(u, ms, () => { const s = spearFor(u, u.at); if (s) stopHorse(u, s); });
    return true;
  };

  const taunt = (u: U): boolean => {
    if (!stageFree()) return false;
    const near = foes(u).filter((e) => cellDist(e.at, u.at) <= cfg.taunt.radius);
    // One call at a time per side: two shields shouting together only blur the picture.
    if (near.length < 2 || units.some((a) => a.alive && a.side === u.side && a.guardUntil > t)) return false;
    u.tauntAt = t + cfg.taunt.cooldownMs;
    u.energy = 0;
    takeStage(cfg.stage.tauntMs);
    u.guardUntil = t + cfg.taunt.ms;
    u.freeAt = t + cfg.taunt.castMs;
    for (const e of near) { e.tauntedBy = u; e.tauntUntil = t + cfg.taunt.ms; }
    events.push({ t, k: 'taunt', s: u.id, targets: near.map((e) => e.id), ms: cfg.taunt.ms });
    return true;
  };

  const volley = (u: U): boolean => {
    if (!stageFree()) return false;
    const v = cfg.volley;
    const enemies = foes(u);
    let best: U | null = null;
    let bs = v.minEnemies - 0.5;
    for (const e of enemies) {
      if (cellDist(u.at, e.at) > v.range) continue;
      const s = enemies.filter((x) => cellDist(x.at, e.at) <= 1).length - flat(u.at, e.at) * 0.01;
      if (s > bs) { bs = s; best = e; }
    }
    if (!best) return false;
    const at = best.at;
    u.volleyAt = t + v.cooldownMs;
    u.energy = 0;
    takeStage(v.aimMs + v.fallMs + cfg.stage.afterMs);
    u.freeAt = t + T.watar.cycleMs;
    events.push({ t, k: 'aim', s: u.id, at, ms: v.aimMs });
    commitTo(u, v.aimMs, () => {
      events.push({ t, k: 'volley', s: u.id, at, ms: v.fallMs });
      later(v.fallMs, () => {
        for (const e of foes(u)) if (cellDist(e.at, at) <= 1) strike(u, e, v.mult, 'volley');
      });
    });
    return true;
  };

  const sweep = (u: U): boolean => {
    if (!stageFree()) return false;
    const near = foes(u).filter((e) => cellDist(e.at, u.at) <= 1);
    if (near.length < 2 && !near.some((e) => e.type === 'sanad')) return false;
    const primary = nearestIn(u, near)!;
    u.target = primary;
    u.sweepAt = t + cfg.haddam.cooldownMs;
    u.energy = 0;
    takeStage(cfg.stage.sweepMs);
    events.push({ t, k: 'windup', s: u.id, target: primary.id, ms: cfg.haddam.windupMs, hit: 'sweep' });
    u.freeAt = t + T.haddam.cycleMs * (cfg.cycleJitter ? 1 + (rng() * 2 - 1) * cfg.cycleJitter : 1);
    commitTo(u, cfg.haddam.windupMs, () => {
      const hitFoes = foes(u).filter((e) => cellDist(e.at, u.at) <= 1);
      if (!hitFoes.length) { events.push({ t, k: 'cancel', s: u.id }); u.freeAt = t + cfg.retargetMs; return; }
      events.push({ t, k: 'sweep', s: u.id, targets: hitFoes.map((e) => e.id), ms: cfg.haddam.shredMs });
      for (const e of hitFoes) {
        e.shredUntil = Math.max(e.shredUntil, t + cfg.haddam.shredMs);
        strike(u, e, cfg.haddam.sweepMult, 'sweep');
      }
    });
    return true;
  };

  const cauldron = (u: U): boolean => {
    if (!stageFree()) return false;
    const sh = cfg.shoela;
    const enemies = foes(u);
    let best: U | null = null;
    let bs = sh.minEnemies - 0.5;
    for (const e of enemies) {
      if (cellDist(u.at, e.at) > sh.range) continue;
      const s = enemies.filter((x) => cellDist(x.at, e.at) <= 1).length - flat(u.at, e.at) * 0.01;
      if (s > bs) { bs = s; best = e; }
    }
    if (!best) return false;
    const at = best.at;
    u.cauldronAt = t + sh.cooldownMs;
    u.energy = 0;
    takeStage(sh.aimMs + sh.fallMs + cfg.stage.afterMs);
    u.freeAt = t + T.shoela.cycleMs;
    events.push({ t, k: 'aim', s: u.id, at, ms: sh.aimMs });
    commitTo(u, sh.aimMs, () => {
      events.push({ t, k: 'cauldron', s: u.id, at, ms: sh.fallMs, durMs: sh.burnDurMs });
      const ticks = Math.max(1, Math.floor(sh.burnDurMs / sh.burnTickMs));
      for (let i = 0; i < ticks; i++) {
        later(sh.fallMs + i * sh.burnTickMs, () => {
          for (const e of foes(u)) if (cellDist(e.at, at) <= 1) {
            e.burnUntil = Math.max(e.burnUntil, t + sh.burnTickMs + 100);
            strike(u, e, 1, 'burn', sh.burnArmorIgnore);
          }
        });
      }
    });
    return true;
  };

  const antidote = (u: U): boolean => {
    if (!stageFree()) return false;
    const b = cfg.balsam;
    const friends = allies(u);
    let best: U | null = null;
    let bs = 0;
    for (const a of friends) {
      if (cellDist(u.at, a.at) > T.balsam.range) continue;
      const group = friends.filter((x) => cellDist(x.at, a.at) <= b.radius);
      const missing = group.reduce((n, x) => n + (x.maxHp - x.hp), 0);
      const burning = group.some((x) => t < x.burnUntil);
      if (missing < b.minMissing && !burning) continue;
      const score = missing + (burning ? 200 : 0);
      if (score > bs) { bs = score; best = a; }
    }
    if (!best) return false;
    const at = best.at;
    const targets = friends.filter((x) => cellDist(x.at, at) <= b.radius);
    u.antidoteAt = t + b.cooldownMs;
    u.energy = 0;
    takeStage(cfg.stage.antidoteMs);
    u.freeAt = t + T.balsam.cycleMs;
    events.push({ t, k: 'antidote', s: u.id, at, targets: targets.map((x) => x.id), ms: b.shieldMs });
    commitTo(u, b.castMs, () => {
      for (const a of targets) {
        if (!a.alive) continue;
        const before = a.hp;
        a.hp = Math.min(a.maxHp, a.hp + b.heal);
        a.shield = Math.max(a.shield, b.shield);
        a.shieldUntil = Math.max(a.shieldUntil, t + b.shieldMs);
        a.burnUntil = 0;
        a.shredUntil = 0;
        events.push({ t, k: 'heal', s: u.id, target: a.id, amount: Math.round(a.hp - before), hp: Math.ceil(a.hp), kind: 'antidote' });
      }
    });
    return true;
  };

  const healAlly = (u: U): boolean => {
    const friends = allies(u).filter((a) => a.hp < a.maxHp && cellDist(u.at, a.at) <= T.balsam.range);
    if (!friends.length) return false;
    friends.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || (a === u ? 1 : 0) - (b === u ? 1 : 0) || a.id - b.id);
    const ally = friends[0]!;
    const c = T.balsam;
    u.target = ally;
    events.push({ t, k: 'windup', s: u.id, target: ally.id, ms: c.windupMs, hit: 'attack' });
    u.freeAt = t + c.cycleMs * (cfg.cycleJitter ? 1 + (rng() * 2 - 1) * cfg.cycleJitter : 1);
    commitTo(u, c.windupMs, () => {
      if (!ally.alive || cellDist(u.at, ally.at) > c.range) { events.push({ t, k: 'cancel', s: u.id }); u.freeAt = t + cfg.retargetMs; return; }
      const before = ally.hp;
      ally.hp = Math.min(ally.maxHp, ally.hp + (c.heal ?? 0));
      if (cfg.energy.on) gain(u, cfg.energy.perHit.balsam);
      events.push({ t, k: 'heal', s: u.id, target: ally.id, amount: Math.round(ally.hp - before), hp: Math.ceil(ally.hp), kind: 'heal', ...(cfg.energy.on ? { es: Math.round(u.energy) } : {}) });
    });
    return true;
  };

  const stepBalsam = (u: U) => {
    const friends = allies(u).filter((a) => a !== u);
    if (!friends.length) { u.freeAt = t + 250; return; }
    const hurt = friends.filter((a) => a.hp < a.maxHp);
    const pool = hurt.length ? hurt : friends;
    pool.sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp || cellDist(u.at, a.at) - cellDist(u.at, b.at) || a.id - b.id);
    const goalAlly = pool[0]!;
    if (cellDist(u.at, goalAlly.at) <= T.balsam.range) { u.freeAt = t + 250; return; }
    const from = new Map<number, Cell | null>([[key(u.at), null]]);
    const depth = new Map<number, number>([[key(u.at), 0]]);
    const queue: Cell[] = [u.at];
    let goal: Cell | null = null;
    for (let i = 0; i < queue.length; i++) {
      const p = queue[i]!;
      const d = depth.get(key(p))!;
      if (cellDist(p, goalAlly.at) <= T.balsam.range) { goal = p; break; }
      for (const q of around(p, u.side)) {
        const k = key(q);
        if (board[k] || depth.has(k)) continue;
        depth.set(k, d + 1);
        from.set(k, p);
        queue.push(q);
      }
    }
    if (!goal) { u.freeAt = t + 250; return; }
    let p = goal;
    for (let b = from.get(key(p)); b && key(b) !== key(u.at); b = from.get(key(p))) p = b;
    if (key(p) === key(u.at)) { u.freeAt = t + 250; return; }
    const ms = T.balsam.stepMs;
    events.push({ t, k: 'move', s: u.id, from: u.at, to: p, ms });
    jump(u, p);
    u.walkUntil = t + ms;
    u.freeAt = t + ms;
  };

  const decide = (u: U) => {
    if (u.type === 'balsam') {
      if (charged(u, u.antidoteAt) && antidote(u)) return;
      if (healAlly(u)) return;
      stepBalsam(u);
      return;
    }
    if (u.type === 'barq' && cfg.horse !== 'leap' && ride(u)) return;
    if (u.type === 'barq' && cfg.horse === 'leap' && !u.leapt) {
      if (leap(u)) return;
      u.freeAt = Math.max(t, cfg.startMs);
      if (u.freeAt > t) return;
    }
    if (u.type === 'sanad' && charged(u, u.tauntAt) && taunt(u)) return;
    if (u.type === 'haddam' && charged(u, u.sweepAt) && sweep(u)) return;
    if (u.type === 'watar' && charged(u, u.volleyAt) && volley(u)) return;
    if (u.type === 'shoela' && charged(u, u.cauldronAt) && cauldron(u)) return;
    const e = pickTarget(u, T[u.type].range);
    if (e) { attack(u, e); return; }
    if (u.post) {
      const enemies = foes(u);
      const wake = enemies.some((x) => cellDist(x.at, u.at) <= cfg.guard.wakeRange) || !enemies.some((x) => x.type === 'barq');
      if (!wake) { u.freeAt = t + 200; return; }
    }
    step(u);
  };

  // -------------------------------------------------------------- loop
  let winner: Side | null = null;
  let reason: 'wiped' | 'timeout' = 'wiped';
  while (winner === null) {
    t += cfg.tickMs;
    const step2 = t < cfg.rageFromMs ? 0 : 1 + Math.floor((t - cfg.rageFromMs) / cfg.rageEveryMs);
    if (step2 !== rage) { rage = step2; events.push({ t, k: 'rage', step: rage }); }

    const due = pending.filter((p) => p.t <= t).sort((a, b) => a.t - b.t || a.order - b.order);
    if (due.length) {
      for (const p of due) pending.splice(pending.indexOf(p), 1);
      for (const p of due) p.run();
    }
    const fell: { u: U; by: U }[] = [];
    for (const b of blows) {
      const was = b.target.hp;
      let dmgLeft = b.dmg;
      if (t < b.target.shieldUntil && b.target.shield > 0) {
        const absorbed = Math.min(b.target.shield, dmgLeft);
        b.target.shield -= absorbed;
        dmgLeft -= absorbed;
      }
      b.target.hp = Math.max(0, was - dmgLeft);
      if (cfg.energy.on) {
        if (b.hit === 'attack') gain(b.s, cfg.energy.perHit[b.s.type]);
        gain(b.target, (cfg.energy.perLife * Math.min(was, dmgLeft)) / b.target.maxHp);
      }
      events.push({ t, k: 'hit', s: b.s.id, target: b.target.id, dmg: Math.round(b.dmg), hp: Math.ceil(b.target.hp), hit: b.hit, ...(cfg.energy.on ? { es: Math.round(b.s.energy), et: Math.round(b.target.energy) } : {}) });
      if (was > 0 && b.target.hp <= 0) fell.push({ u: b.target, by: b.s });
    }
    for (const b of blows) if (isFoot(b.s)) contact[b.s.side] = true;
    blows = [];
    for (const { u, by } of fell) {
      u.alive = false;
      u.commit++;
      board[key(u.at)] = null;
      events.push({ t, k: 'death', s: u.id, killer: by.id });
    }
    const a = units.filter((u) => u.alive && u.side === 'attacker');
    const d = units.filter((u) => u.alive && u.side === 'defender');
    if (!a.length || !d.length) { winner = a.length ? 'attacker' : 'defender'; break; }
    if (t >= cfg.maxMs) {
      const share = (l: U[], s: Side) => l.reduce((n, u) => n + u.hp, 0) / units.filter((u) => u.side === s).reduce((n, u) => n + u.maxHp, 0);
      winner = share(a, 'attacker') > share(d, 'defender') ? 'attacker' : 'defender';
      reason = 'timeout';
      break;
    }
    // Who decides first inside a tick only matters for a contested cell: a seeded shuffle keeps it fair.
    const ready = units.filter((u) => u.alive && u.freeAt <= t);
    for (let i = ready.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [ready[i], ready[j]] = [ready[j]!, ready[i]!];
    }
    for (const u of ready) decide(u);
  }
  events.push({ t, k: 'end', winner, reason });
  return { units: logUnits, events, winner, reason, ms: t };
}
