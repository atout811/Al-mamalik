/**
 * Continuous Combat V4 (`sim_version` 7) replay sampler: computes exact interpolated squad positions,
 * soldier counts, fort piece HP, side cohesion, active synergies, and event windows at any timestamp `tMs`
 * (`0..log.durationMs`). Pure, deterministic, scrub-safe, and free of global round barriers.
 */
import {
  BATTLE_SIM_V4,
  type SimSideId,
  type SimSynergyId,
  type SimUnit,
  type SimV4Cell,
  type SimV4Event,
  type SimV4Log,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { Lean } from './layout.ts';
import type { ActiveSynergy, PieceFrame, SquadState } from './timeline.ts';

export interface V4ActiveMove {
  readonly from: SimV4Cell;
  readonly to: SimV4Cell;
  readonly startT: number;
  readonly arriveT: number;
  readonly progress: number;
}

export interface V4SquadFrame {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  /** Continuous board coordinates (interpolated float during an active move; null if reserve). */
  readonly x: number | null;
  readonly y: number | null;
  /** Logical cell (destination once a move starts; null if reserve). */
  readonly cellX: number | null;
  readonly cellY: number | null;
  /** Non-null strictly during `[move.t, move.arriveT)` while the squad is in flight. */
  readonly moving: V4ActiveMove | null;
  readonly men: number;
  readonly state: SquadState;
  readonly charge: number;
  readonly wet: boolean;
}

export interface V4Frame {
  readonly tMs: number;
  readonly durationMs: number;
  readonly squads: readonly V4SquadFrame[];
  readonly pieces: readonly PieceFrame[];
  readonly men: Readonly<Record<SimSideId, number>>;
  readonly strength: Readonly<Record<SimSideId, number>>;
  readonly cohesion: Readonly<Record<SimSideId, number>>;
  readonly broken: SimSideId | null;
  readonly synergies: Readonly<Record<SimSideId, readonly ActiveSynergy[]>>;
}

export interface IndexedV4Event {
  readonly index: number;
  readonly event: SimV4Event;
}

type MutSquad = { -readonly [K in keyof V4SquadFrame]: V4SquadFrame[K] };
type MutPiece = { -readonly [K in keyof PieceFrame]: PieceFrame[K] };

function totals(squads: readonly V4SquadFrame[]): Record<SimSideId, number> {
  const out: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  for (const s of squads) if (s.state === 'field' || s.state === 'reserve') out[s.side] += s.men;
  return out;
}

/**
 * Samples the exact continuous board state of a Combat V4 log at timestamp `tMs` (clamped to
 * `0..log.durationMs`). Safe for forward playback and arbitrary scrubbing/seeking.
 */
export function sampleV4(log: SimV4Log, tMs: number): V4Frame {
  const t = Math.max(0, Math.min(log.durationMs, tMs));

  const squads: MutSquad[] = log.squads.map((s) => ({
    id: s.id,
    side: s.side,
    unit: s.unit,
    size: s.size,
    x: s.x,
    y: s.y,
    cellX: s.x,
    cellY: s.y,
    moving: null,
    men: s.size,
    state: s.x === null ? 'reserve' : 'field',
    charge: 0,
    wet: false,
  }));

  const pieces: MutPiece[] = log.pieces.map((p) => ({
    id: p.id,
    kind: p.kind,
    x: p.x,
    y: p.y,
    hp: p.hp,
    maxHp: p.hp,
    broken: false,
  }));

  const start = totals(squads);
  const wallCount = log.pieces.filter((p) => p.kind === 'wall').length;
  const cohesion: Record<SimSideId, number> = {
    attacker: BATTLE_SIM_V4.cohesion.start,
    defender: BATTLE_SIM_V4.cohesion.start + BATTLE_SIM_V4.cohesion.wallStart * wallCount,
  };
  let broken: SimSideId | null = null;

  const synMaps: Record<SimSideId, Map<SimSynergyId, readonly number[]>> = {
    attacker: new Map(),
    defender: new Map(),
  };
  const activeMoves = new Map<
    number,
    { from: SimV4Cell; to: SimV4Cell; startT: number; arriveT: number }
  >();

  for (const e of log.events) {
    if (e.t > t) continue;
    switch (e.kind) {
      case 'enter': {
        const s = squads[e.s];
        if (!s) break;
        s.state = 'field';
        s.cellX = e.x;
        s.cellY = e.y;
        s.x = e.x;
        s.y = e.y;
        activeMoves.delete(e.s);
        break;
      }
      case 'move': {
        const s = squads[e.s];
        if (!s) break;
        s.cellX = e.to.x;
        s.cellY = e.to.y;
        if (t < e.arriveT) {
          activeMoves.set(e.s, { from: e.from, to: e.to, startT: e.t, arriveT: e.arriveT });
        } else {
          activeMoves.delete(e.s);
          s.x = e.to.x;
          s.y = e.to.y;
        }
        break;
      }
      case 'wade': {
        const s = squads[e.s];
        if (s) s.wet = true;
        break;
      }
      case 'dry': {
        const s = squads[e.s];
        if (s) s.wet = false;
        break;
      }
      case 'hit': {
        const target = squads[e.target];
        if (target) target.men = Math.max(0, target.men - e.killed);
        if (e.piece !== undefined) {
          const p = pieces[e.piece];
          if (p) {
            p.hp = Math.max(0, p.hp - (e.pieceDmg ?? 0));
            if (e.broken) p.broken = true;
          }
        }
        break;
      }
      case 'wall': {
        const p = pieces[e.piece];
        if (!p) break;
        p.hp = Math.max(0, p.hp - e.dmg);
        if (e.broken) p.broken = true;
        break;
      }
      case 'heal': {
        const target = squads[e.target];
        if (target) target.men = Math.min(target.size, target.men + e.back);
        break;
      }
      case 'rout': {
        const s = squads[e.s];
        if (!s) break;
        s.state = 'fled';
        s.men = 0;
        s.charge = 0;
        s.wet = false;
        activeMoves.delete(e.s);
        break;
      }
      case 'death': {
        const s = squads[e.s];
        if (!s) break;
        s.state = 'dead';
        s.men = 0;
        s.charge = 0;
        s.wet = false;
        activeMoves.delete(e.s);
        break;
      }
      case 'charge': {
        const s = squads[e.s];
        if (s) s.charge = Math.max(0, Math.min(100, e.v));
        break;
      }
      case 'cohesion': {
        cohesion[e.side] = e.v;
        break;
      }
      case 'break': {
        broken = e.side;
        cohesion[e.side] = 0;
        for (const sq of squads) {
          if (sq.side === e.side && (sq.state === 'field' || sq.state === 'reserve')) {
            sq.state = 'fled';
            sq.men = 0;
            sq.charge = 0;
            sq.wet = false;
            activeMoves.delete(sq.id);
          }
        }
        break;
      }
      case 'synergy': {
        if (e.squads.length > 0) synMaps[e.side].set(e.synergy, [...e.squads]);
        else synMaps[e.side].delete(e.synergy);
        break;
      }
      case 'attack':
      case 'ford':
      case 'cast':
      case 'end':
        break;
    }
  }

  for (const [id, mv] of activeMoves) {
    const s = squads[id];
    if (!s || s.state !== 'field') continue;
    const span = Math.max(1, mv.arriveT - mv.startT);
    const progress = Math.max(0, Math.min(1, (t - mv.startT) / span));
    s.x = mv.from.x + (mv.to.x - mv.from.x) * progress;
    s.y = mv.from.y + (mv.to.y - mv.from.y) * progress;
    s.moving = {
      from: mv.from,
      to: mv.to,
      startT: mv.startT,
      arriveT: mv.arriveT,
      progress,
    };
  }

  const men = totals(squads);
  const toSynergyList = (m: Map<SimSynergyId, readonly number[]>): ActiveSynergy[] =>
    [...m.entries()].map(([synergy, ids]) => ({ synergy, squads: [...ids] }));

  return {
    tMs: t,
    durationMs: log.durationMs,
    squads,
    pieces,
    men,
    strength: {
      attacker: start.attacker ? men.attacker / start.attacker : 0,
      defender: start.defender ? men.defender / start.defender : 0,
    },
    cohesion: { ...cohesion },
    broken,
    synergies: {
      attacker: toSynergyList(synMaps.attacker),
      defender: toSynergyList(synMaps.defender),
    },
  };
}

/**
 * Returns all events whose timestamp lies in `(fromExclusiveMs, toInclusiveMs]`, preserving log order.
 * Passing `fromExclusiveMs = -1` and `toInclusiveMs = 0` collects all `t === 0` events.
 */
export function eventsInRange(
  log: SimV4Log,
  fromExclusiveMs: number,
  toInclusiveMs: number,
): IndexedV4Event[] {
  if (toInclusiveMs < fromExclusiveMs) return [];
  const out: IndexedV4Event[] = [];
  for (let i = 0; i < log.events.length; i++) {
    const event = log.events[i];
    if (!event) continue;
    if (event.t > toInclusiveMs) break;
    if (event.t > fromExclusiveMs) out.push({ index: i, event });
  }
  return out;
}

/**
 * In-cell lean for stationary field squads in a `V4Frame` (`'engaged'` when facing an adjacent foe or
 * standing fence/wall so two opposing lines keep a clear strip of grass between them).
 */
export function v4Leans(frame: V4Frame): Map<number, Lean> {
  const present = frame.squads.filter(
    (s) => s.state === 'field' && s.cellX !== null && s.cellY !== null,
  );
  const at = (x: number, y: number) => present.find((s) => s.cellX === x && s.cellY === y);
  const barrier = (x: number, y: number) =>
    frame.pieces.some((p) => p.x === x && p.y === y && !p.broken && p.kind !== 'tower');
  const out = new Map<number, Lean>();
  for (const s of frame.squads) {
    if (s.state !== 'field' || s.cellX === null || s.cellY === null || s.moving !== null) {
      if (s.state === 'field') out.set(s.id, 'none');
      continue;
    }
    const cx = s.cellX;
    const cy = s.cellY;
    const fwd = s.side === 'attacker' ? 1 : -1;
    const foe = [-1, 0, 1].some((dy) => {
      const o = at(cx + fwd, cy + dy);
      return o !== undefined && o.side !== s.side;
    });
    const walled = s.side === 'attacker' ? barrier(cx + fwd, cy) : barrier(cx, cy);
    out.set(s.id, foe || walled ? 'engaged' : 'none');
  }
  return out;
}

function formatMmSs(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = String(sec % 60).padStart(2, '0');
  return `${arDigits(m)}:${arDigits(s)}`;
}

/** Formats elapsed / total battle clock in Arabic-Indic digits (e.g. `0:07 / 0:15` converted via `arDigits`). */
export function formatV4Clock(tMs: number, durationMs: number): string {
  const totalMs = Math.max(0, Math.ceil(durationMs / 1000) * 1000);
  return `${formatMmSs(Math.min(tMs, durationMs))} / ${formatMmSs(totalMs)}`;
}
