/**
 * Combat V5 (`sim_version` 8) replay sampler. The log is turned into per-squad tracks once (move segments, soldier
 * counts, attacks, wading, charge), so `sampleV5(log, tMs)` is a handful of binary searches per squad: it stays
 * smooth with ~80 squads and ~7k events, and it is pure, deterministic and scrub-safe (no state between calls).
 * Positions are fine cells (x right, y down, the squad centre); the V5 sim moves squads one fine cell per step.
 */
import {
  BATTLE_SIM_V5,
  type SimAbilityId,
  type SimSideId,
  type SimSynergyId,
  type SimUnit,
  type SimV5Event,
  type SimV5Log,
} from '@mamalik/shared';
import type { ActiveSynergy, PieceFrame } from './timeline.ts';

export type V5State = 'field' | 'dead' | 'fled';
export type V5Action = 'idle' | 'run' | 'strike';

export interface V5SquadFrame {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  /** Interpolated centre, fine cells. */
  readonly x: number;
  readonly y: number;
  readonly men: number;
  readonly state: V5State;
  /** Ms since it died / broke (0 while on the field): the renderer's fall and run-off animation clock. */
  readonly sinceEnd: number;
  readonly action: V5Action;
  /** Step direction (cells) while moving, else 0. */
  readonly moveDx: number;
  readonly moveDy: number;
  /** Horizontal facing for the side-on art: 1 right, -1 left (towards the target while striking). */
  readonly facing: 1 | -1;
  /** Id of the squad it is striking, else -1. */
  readonly target: number;
  /** Start time of the attack being played (restarts the swing), else -1. */
  readonly strikeT: number;
  readonly wet: boolean;
  /** Ability charge 0..100. */
  readonly charge: number;
}

export interface V5Frame {
  readonly tMs: number;
  readonly durationMs: number;
  readonly squads: readonly V5SquadFrame[];
  readonly pieces: readonly PieceFrame[];
  readonly men: Readonly<Record<SimSideId, number>>;
  /** men ÷ starting men, 0..1. */
  readonly strength: Readonly<Record<SimSideId, number>>;
  /** Side cohesion 0..100. */
  readonly cohesion: Readonly<Record<SimSideId, number>>;
  readonly broken: SimSideId | null;
  readonly synergies: Readonly<Record<SimSideId, readonly ActiveSynergy[]>>;
}

export interface V5Projectile {
  readonly s: number;
  readonly target: number;
  readonly kind: 'arrow' | 'stone';
  readonly side: SimSideId;
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
  /** 0..1 along the flight. */
  readonly progress: number;
  readonly startT: number;
  readonly hitT: number;
}

export interface V5Cast {
  readonly t: number;
  readonly s: number;
  readonly ability: SimAbilityId;
  readonly targets: readonly number[];
}

/** A strike lasts this long after the blow lands (the swing's follow-through). */
const STRIKE_TAIL_MS = 170;
/** Only ranged units throw something that flies. */
const RANGED: Partial<Record<SimUnit, 'arrow' | 'stone'>> = { archer: 'arrow', catapult: 'stone' };

interface Track {
  readonly x0: number;
  readonly y0: number;
  readonly moveT: number[];
  readonly moveArrive: number[];
  readonly fx: number[];
  readonly fy: number[];
  readonly tx: number[];
  readonly ty: number[];
  readonly menT: number[];
  readonly menV: number[];
  readonly attackT: number[];
  readonly attackHit: number[];
  readonly attackTarget: number[];
  readonly wetT: number[];
  readonly wetV: boolean[];
  readonly chargeT: number[];
  readonly chargeV: number[];
  /** When it left the field (death, rout or its side breaking), and how. */
  endT: number;
  endState: V5State;
}

interface Series {
  readonly t: number[];
  readonly v: number[];
}

interface PieceTrack {
  readonly t: number[];
  readonly hp: number[];
  brokenAt: number;
}

export interface V5Tracks {
  readonly log: SimV5Log;
  readonly squads: readonly Track[];
  readonly startMen: Readonly<Record<SimSideId, number>>;
  readonly cohesion: Readonly<Record<SimSideId, Series>>;
  readonly breakT: Readonly<Record<SimSideId, number>>;
  readonly pieces: readonly PieceTrack[];
  readonly synergies: readonly {
    readonly t: number;
    readonly side: SimSideId;
    readonly synergy: SimSynergyId;
    readonly squads: readonly number[];
  }[];
  readonly casts: readonly V5Cast[];
  /** Every attack, in time order, for the projectile window. */
  readonly attacks: readonly {
    readonly t: number;
    readonly hitT: number;
    readonly s: number;
    readonly target: number;
  }[];
  readonly attackTimes: readonly number[];
  readonly maxFlight: number;
}

/** Largest index `i` with `arr[i] <= v`, or -1. */
function lastAtOrBefore(arr: readonly number[], v: number): number {
  let lo = 0;
  let hi = arr.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((arr[mid] as number) <= v) {
      best = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return best;
}

const cache = new WeakMap<SimV5Log, V5Tracks>();

export function tracksV5(log: SimV5Log): V5Tracks {
  const hit = cache.get(log);
  if (hit) return hit;
  const tracks = buildTracks(log);
  cache.set(log, tracks);
  return tracks;
}

function buildTracks(log: SimV5Log): V5Tracks {
  const squads: Track[] = log.squads.map((s) => ({
    x0: s.x,
    y0: s.y,
    moveT: [],
    moveArrive: [],
    fx: [],
    fy: [],
    tx: [],
    ty: [],
    menT: [0],
    menV: [s.size],
    attackT: [],
    attackHit: [],
    attackTarget: [],
    wetT: [],
    wetV: [],
    chargeT: [],
    chargeV: [],
    endT: Infinity,
    endState: 'field',
  }));
  const men = log.squads.map((s) => s.size);
  const startMen: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  for (const s of log.squads) startMen[s.side] += s.size;
  const walls = log.pieces.filter((p) => p.kind === 'wall').length;
  const cohesion: Record<SimSideId, Series> = {
    attacker: { t: [0], v: [BATTLE_SIM_V5.cohesion.start] },
    defender: { t: [0], v: [BATTLE_SIM_V5.cohesion.start + BATTLE_SIM_V5.cohesion.wallStart * walls] },
  };
  const breakT: Record<SimSideId, number> = { attacker: Infinity, defender: Infinity };
  const pieces: PieceTrack[] = log.pieces.map(() => ({ t: [], hp: [], brokenAt: Infinity }));
  const pieceHp = log.pieces.map((p) => p.hp);
  const synergies: V5Tracks['synergies'][number][] = [];
  const casts: V5Cast[] = [];
  const attacks: { t: number; hitT: number; s: number; target: number }[] = [];
  let maxFlight = 0;

  const end = (id: number, t: number, state: V5State) => {
    const tr = squads[id];
    if (!tr || tr.endT !== Infinity) return;
    tr.endT = t;
    tr.endState = state;
    tr.menT.push(t);
    tr.menV.push(0);
    men[id] = 0;
  };
  const setMen = (id: number, t: number, v: number) => {
    const tr = squads[id];
    if (!tr || tr.endT !== Infinity) return;
    men[id] = v;
    tr.menT.push(t);
    tr.menV.push(v);
  };
  const hurtPiece = (i: number, t: number, dmg: number, broken: boolean | undefined) => {
    const p = pieces[i];
    if (!p) return;
    pieceHp[i] = Math.max(0, (pieceHp[i] ?? 0) - dmg);
    p.t.push(t);
    p.hp.push(pieceHp[i] as number);
    if (broken && p.brokenAt === Infinity) p.brokenAt = t;
  };

  for (const e of log.events as readonly SimV5Event[]) {
    switch (e.kind) {
      case 'move': {
        const tr = squads[e.s];
        if (!tr) break;
        tr.moveT.push(e.t);
        tr.moveArrive.push(e.arriveT);
        tr.fx.push(e.from.x);
        tr.fy.push(e.from.y);
        tr.tx.push(e.to.x);
        tr.ty.push(e.to.y);
        break;
      }
      case 'attack': {
        const tr = squads[e.s];
        if (!tr) break;
        tr.attackT.push(e.t);
        tr.attackHit.push(e.hitT);
        tr.attackTarget.push(e.target);
        attacks.push({ t: e.t, hitT: e.hitT, s: e.s, target: e.target });
        maxFlight = Math.max(maxFlight, e.hitT - e.t);
        break;
      }
      case 'hit': {
        setMen(e.target, e.t, Math.max(0, (men[e.target] ?? 0) - e.killed));
        if (e.piece !== undefined) hurtPiece(e.piece, e.t, e.pieceDmg ?? 0, e.broken);
        break;
      }
      case 'wall':
        hurtPiece(e.piece, e.t, e.dmg, e.broken);
        break;
      case 'heal': {
        const size = log.squads[e.target]?.size ?? 0;
        setMen(e.target, e.t, Math.min(size, (men[e.target] ?? 0) + e.back));
        break;
      }
      case 'wade':
      case 'dry': {
        const tr = squads[e.s];
        if (!tr) break;
        tr.wetT.push(e.t);
        tr.wetV.push(e.kind === 'wade');
        break;
      }
      case 'charge': {
        const tr = squads[e.s];
        if (!tr) break;
        tr.chargeT.push(e.t);
        tr.chargeV.push(Math.max(0, Math.min(100, e.v)));
        break;
      }
      case 'rout':
        end(e.s, e.t, 'fled');
        break;
      case 'death':
        end(e.s, e.t, 'dead');
        break;
      case 'cohesion':
        cohesion[e.side].t.push(e.t);
        cohesion[e.side].v.push(e.v);
        break;
      case 'break': {
        breakT[e.side] = Math.min(breakT[e.side], e.t);
        cohesion[e.side].t.push(e.t);
        cohesion[e.side].v.push(0);
        for (const s of log.squads) if (s.side === e.side) end(s.id, e.t, 'fled');
        break;
      }
      case 'synergy':
        synergies.push({ t: e.t, side: e.side, synergy: e.synergy, squads: e.squads });
        break;
      case 'cast':
        casts.push({ t: e.t, s: e.s, ability: e.ability, targets: e.targets });
        break;
      case 'ford':
      case 'end':
        break;
    }
  }
  return {
    log,
    squads,
    startMen,
    cohesion,
    breakT,
    pieces,
    synergies,
    casts,
    attacks,
    attackTimes: attacks.map((a) => a.t),
    maxFlight,
  };
}

/** Interpolated centre of squad `id` at `t`, plus its current step vector. */
function placeAt(tr: Track, t: number): { x: number; y: number; dx: number; dy: number } {
  const i = lastAtOrBefore(tr.moveT, t);
  if (i < 0) return { x: tr.x0, y: tr.y0, dx: 0, dy: 0 };
  const a = tr.moveArrive[i] as number;
  const fx = tr.fx[i] as number;
  const fy = tr.fy[i] as number;
  const tx = tr.tx[i] as number;
  const ty = tr.ty[i] as number;
  if (t >= a) return { x: tx, y: ty, dx: 0, dy: 0 };
  const start = tr.moveT[i] as number;
  const k = Math.max(0, Math.min(1, (t - start) / Math.max(1, a - start)));
  return { x: fx + (tx - fx) * k, y: fy + (ty - fy) * k, dx: tx - fx, dy: ty - fy };
}

function menAt(tr: Track, t: number): number {
  const i = lastAtOrBefore(tr.menT, t);
  return i < 0 ? 0 : (tr.menV[i] as number);
}

/** Last horizontal step direction up to `t` (so a squad keeps facing the way it walked). */
function lastFacing(tr: Track, t: number, fallback: 1 | -1): 1 | -1 {
  for (let i = lastAtOrBefore(tr.moveT, t); i >= 0; i--) {
    const dx = (tr.tx[i] as number) - (tr.fx[i] as number);
    if (dx !== 0) return dx > 0 ? 1 : -1;
    if (t - (tr.moveT[i] as number) > 4000) break;
  }
  return fallback;
}

/** Centre of squad `id` at `t` (clamped to `0..durationMs`). */
export function squadPosV5(tracks: V5Tracks, id: number, tMs: number): { x: number; y: number } {
  const tr = tracks.squads[id];
  if (!tr) return { x: 0, y: 0 };
  const p = placeAt(tr, tMs);
  return { x: p.x, y: p.y };
}

/** Samples the whole board at `tMs` (clamped to `0..log.durationMs`). */
export function sampleV5(log: SimV5Log, tMs: number): V5Frame {
  const tracks = tracksV5(log);
  const t = Math.max(0, Math.min(log.durationMs, tMs));
  const squads: V5SquadFrame[] = [];
  const men: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  for (let id = 0; id < log.squads.length; id++) {
    const s = log.squads[id] as SimV5Log['squads'][number];
    const tr = tracks.squads[id] as Track;
    const pos = placeAt(tr, t);
    const state: V5State = t >= tr.endT ? tr.endState : 'field';
    const alive = menAt(tr, t);
    const k = lastAtOrBefore(tr.attackT, t);
    let action: V5Action = pos.dx !== 0 || pos.dy !== 0 ? 'run' : 'idle';
    let target = -1;
    let strikeT = -1;
    if (state === 'field' && k >= 0 && t <= (tr.attackHit[k] as number) + STRIKE_TAIL_MS) {
      action = 'strike';
      target = tr.attackTarget[k] as number;
      strikeT = tr.attackT[k] as number;
    }
    const dflt: 1 | -1 = s.side === 'attacker' ? 1 : -1;
    let facing = lastFacing(tr, t, dflt);
    if (target >= 0) {
      const tt = tracks.squads[target];
      if (tt) {
        const dx = placeAt(tt, t).x - pos.x;
        if (Math.abs(dx) >= 1) facing = dx > 0 ? 1 : -1;
      }
    }
    const wi = lastAtOrBefore(tr.wetT, t);
    const ci = lastAtOrBefore(tr.chargeT, t);
    squads.push({
      id,
      side: s.side,
      unit: s.unit,
      size: s.size,
      x: pos.x,
      y: pos.y,
      men: state === 'field' ? alive : 0,
      state,
      sinceEnd: state === 'field' ? 0 : t - tr.endT,
      action,
      moveDx: pos.dx,
      moveDy: pos.dy,
      facing,
      target,
      strikeT,
      wet: wi >= 0 && (tr.wetV[wi] as boolean) && state === 'field',
      charge: ci >= 0 ? (tr.chargeV[ci] as number) : 0,
    });
    if (state === 'field') men[s.side] += alive;
  }

  const pieces: PieceFrame[] = log.pieces.map((p, i) => {
    const pt = tracks.pieces[i] as PieceTrack;
    const j = lastAtOrBefore(pt.t, t);
    return {
      id: p.id,
      kind: p.kind,
      x: p.x,
      y: p.y,
      hp: j < 0 ? p.hp : (pt.hp[j] as number),
      maxHp: p.hp,
      broken: t >= pt.brokenAt,
    };
  });

  const coh = (side: SimSideId): number => {
    const s = tracks.cohesion[side];
    const i = lastAtOrBefore(s.t, t);
    return i < 0 ? 100 : (s.v[i] as number);
  };
  const broken: SimSideId | null =
    t >= tracks.breakT.attacker ? 'attacker' : t >= tracks.breakT.defender ? 'defender' : null;

  const synMaps: Record<SimSideId, Map<SimSynergyId, readonly number[]>> = {
    attacker: new Map(),
    defender: new Map(),
  };
  for (const e of tracks.synergies) {
    if (e.t > t) break;
    if (e.squads.length > 0) synMaps[e.side].set(e.synergy, e.squads);
    else synMaps[e.side].delete(e.synergy);
  }
  const list = (m: Map<SimSynergyId, readonly number[]>): ActiveSynergy[] =>
    [...m.entries()].map(([synergy, ids]) => ({ synergy, squads: [...ids] }));

  return {
    tMs: t,
    durationMs: log.durationMs,
    squads,
    pieces,
    men,
    strength: {
      attacker: tracks.startMen.attacker ? men.attacker / tracks.startMen.attacker : 0,
      defender: tracks.startMen.defender ? men.defender / tracks.startMen.defender : 0,
    },
    cohesion: { attacker: coh('attacker'), defender: coh('defender') },
    broken,
    synergies: { attacker: list(synMaps.attacker), defender: list(synMaps.defender) },
  };
}

/** Arrows and stones in the air at `tMs`: ranged attacks that started and have not landed yet. */
export function projectilesV5(log: SimV5Log, tMs: number): V5Projectile[] {
  const tracks = tracksV5(log);
  const out: V5Projectile[] = [];
  // A shot that would land after the last event never lands in the log: nothing flies once the battle is over.
  if (tMs >= log.durationMs) return out;
  const atk = tracks.attacks;
  // Attacks are in time order: start at the first one that could still be flying.
  const first = lastAtOrBefore(tracks.attackTimes, tMs - tracks.maxFlight - 1);
  for (let i = Math.max(0, first); i < atk.length; i++) {
    const a = atk[i] as V5Tracks['attacks'][number];
    if (a.t > tMs) break;
    if (tMs >= a.hitT) continue;
    const sq = log.squads[a.s];
    const kind = sq ? RANGED[sq.unit] : undefined;
    if (!sq || !kind) continue;
    const from = squadPosV5(tracks, a.s, a.t);
    const to = squadPosV5(tracks, a.target, a.hitT);
    out.push({
      s: a.s,
      target: a.target,
      kind,
      side: sq.side,
      from,
      to,
      progress: Math.max(0, Math.min(1, (tMs - a.t) / Math.max(1, a.hitT - a.t))),
      startT: a.t,
      hitT: a.hitT,
    });
  }
  return out;
}

/** Casts in `(fromExclusive, toInclusive]`, for the banners. */
export function castsV5(log: SimV5Log, fromExclusive: number, toInclusive: number): readonly V5Cast[] {
  return tracksV5(log).casts.filter((c) => c.t > fromExclusive && c.t <= toInclusive);
}

/** Index range `[lo, hi)` of the events with `fromExclusive < t <= toInclusive` (events are in time order). */
export function eventRangeV5(
  log: SimV5Log,
  fromExclusive: number,
  toInclusive: number,
): readonly [number, number] {
  const ev = log.events;
  const bound = (v: number): number => {
    let lo = 0;
    let hi = ev.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((ev[mid] as SimV5Event).t <= v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return [bound(fromExclusive), bound(toInclusive)];
}
