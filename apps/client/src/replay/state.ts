/** Pure replay maths: the state of a sim v2 battle at tick t, rebuilt from the stored event log. Never decides anything. */
import {
  SIEGE,
  type FortKind,
  type Phase,
  type Side,
  type SiegeEvent,
  type SiegeLog,
  type SquadRole,
  type UnitId,
} from '@mamalik/shared';

export interface SquadState {
  id: string;
  side: Side;
  unit: UnitId;
  role: SquadRole;
  count: number;
  /** On the field now (not waiting for its wave, not lost). */
  visible: boolean;
  lost: boolean;
  col: number;
  row: number;
  /** Cell one move ago, for smooth drawing between ticks. */
  fromCol: number;
  fromRow: number;
  movedAt: number;
}

export interface PieceState {
  kind: FortKind;
  col: number;
  row: number;
  maxHp: number;
  hp: number;
  destroyed: boolean;
  openUntil: number;
}

export interface ReplayState {
  tick: number;
  phase: Phase;
  squads: SquadState[];
  pieces: PieceState[];
  /** Events that happen exactly on this tick (flashes). */
  now: SiegeEvent[];
  ended: boolean;
}

/** A log from the v2 sim (the M1 `battles.log` has `rounds` instead). */
export const isSiegeLog = (x: unknown): x is SiegeLog =>
  typeof x === 'object' && x !== null && (x as { version?: unknown }).version === 2;

export function replayAt(log: SiegeLog, tick: number): ReplayState {
  const t = Math.max(0, Math.min(log.endTick, Math.floor(tick)));
  const squads = new Map<string, SquadState>();
  for (const s of log.squads) {
    squads.set(s.id, {
      id: s.id,
      side: s.side,
      unit: s.unit,
      role: s.role,
      count: s.count,
      visible: s.spawnTick <= 0,
      lost: false,
      col: s.col,
      row: s.row,
      fromCol: s.col,
      fromRow: s.row,
      movedAt: -1,
    });
  }
  const pieces = new Map<string, PieceState>(
    log.structures.map((p) => [
      `${p.col},${p.row}`,
      { kind: p.kind, col: p.col, row: p.row, maxHp: p.maxHp, hp: p.maxHp, destroyed: false, openUntil: -1 },
    ]),
  );
  let phase: Phase = 'approach';
  let ended = false;
  const now: SiegeEvent[] = [];
  const hit = (id: string | undefined, left: number) => {
    const s = id ? squads.get(id) : undefined;
    if (s) s.count = left;
  };
  for (const e of log.events) {
    if (e.t > t) break;
    if (e.t === t) now.push(e);
    switch (e.type) {
      case 'phase':
        phase = e.phase;
        break;
      case 'spawn': {
        const s = squads.get(e.squad);
        if (s) Object.assign(s, { visible: true, col: e.col, row: e.row, fromCol: e.col, fromRow: e.row });
        break;
      }
      case 'move': {
        const s = squads.get(e.squad);
        if (s) {
          s.fromCol = s.col;
          s.fromRow = s.row;
          s.col = e.col;
          s.row = e.row;
          s.movedAt = e.t;
        }
        break;
      }
      case 'shoot':
      case 'melee':
        hit(e.target, e.left);
        break;
      case 'trap':
        hit(e.squad, e.left);
        break;
      case 'wall_hit': {
        const p = pieces.get(`${e.col},${e.row}`);
        if (p) p.hp = e.hp;
        break;
      }
      case 'breach': {
        const p = pieces.get(`${e.col},${e.row}`);
        if (p) Object.assign(p, { hp: 0, destroyed: true });
        break;
      }
      case 'gate_open': {
        const p = pieces.get(`${e.col},${e.row}`);
        if (p) p.openUntil = e.t + SIEGE.gateOpenTicks;
        break;
      }
      case 'squad_lost': {
        const s = squads.get(e.squad);
        if (s) Object.assign(s, { lost: true, count: 0 });
        break;
      }
      case 'end':
        ended = true;
        break;
      default:
        break;
    }
  }
  return {
    tick: t,
    phase,
    squads: [...squads.values()].map((s) => ({ ...s, visible: s.visible && !s.lost })),
    pieces: [...pieces.values()],
    now,
    ended,
  };
}

/** Ticks worth a mark on the timeline: breaches, phase changes, lost squads, the end. */
export interface Mark {
  t: number;
  kind: 'phase' | 'breach' | 'lost_attack' | 'lost_defend' | 'trap' | 'end';
  label: string;
}

export interface MarkLabels {
  phase: (p: Phase) => string;
  breach: (k: FortKind) => string;
  lost: string;
  trap: string;
  end: string;
}

export function timelineMarks(log: SiegeLog, labels: MarkLabels): Mark[] {
  const out: Mark[] = [];
  for (const e of log.events) {
    if (e.type === 'phase' && e.t > 0 && e.phase !== 'result')
      out.push({ t: e.t, kind: 'phase', label: labels.phase(e.phase) });
    else if (e.type === 'breach') out.push({ t: e.t, kind: 'breach', label: labels.breach(e.kind) });
    else if (e.type === 'squad_lost')
      out.push({ t: e.t, kind: e.side === 'attacker' ? 'lost_attack' : 'lost_defend', label: labels.lost });
    else if (e.type === 'trap' && e.left === 0) out.push({ t: e.t, kind: 'trap', label: labels.trap });
    else if (e.type === 'end') out.push({ t: e.t, kind: 'end', label: labels.end });
  }
  return out;
}
