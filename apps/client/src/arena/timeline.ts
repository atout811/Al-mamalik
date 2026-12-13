/**
 * Replay state from a v2 sim log (step 6). Pure: frame 0 is the start, frame r is the board after round r.
 * The client only reads the log; it never decides anything (architecture rule 4).
 */
import {
  BATTLE_SIM_V4,
  isSimV4Log,
  type LegacySimLog,
  type SimEvent,
  type SimFeatureKind,
  type SimLog,
  type SimPieceKind,
  type SimSideId,
  type SimSynergyId,
  type SimUnit,
} from '@mamalik/shared';
import type { Lean } from './layout.ts';

export type SquadState = 'field' | 'reserve' | 'dead' | 'fled';

export interface SquadFrame {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  readonly x: number | null;
  readonly y: number | null;
  /** Soldiers standing. */
  readonly men: number;
  readonly state: SquadState;
  /** Combat V3 (`sim_version` 6): ability charge 0..100 read directly from `charge` log events (0 in v4/v5). */
  readonly charge?: number;
}

export interface ActiveSynergy {
  readonly synergy: SimSynergyId;
  readonly squads: readonly number[];
}

export interface PieceFrame {
  readonly id: number;
  readonly kind: SimPieceKind;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly broken: boolean;
}

export interface Frame {
  readonly round: number;
  readonly squads: readonly SquadFrame[];
  readonly pieces: readonly PieceFrame[];
  /** Soldiers still standing (field + reserve) per side. */
  readonly men: Readonly<Record<SimSideId, number>>;
  /** men ÷ starting men, 0–1. */
  readonly strength: Readonly<Record<SimSideId, number>>;
  /**
   * Combat V2 (sim_version 5+ logs): each side's cohesion 0..100 after this round (frame 0: 100). Null in a
   * version 4 log, which has no cohesion events, so old replays draw exactly as before.
   */
  readonly cohesion: Readonly<Record<SimSideId, number>> | null;
  /** The side whose cohesion reached zero in this round or an earlier one (Combat V2+), else null. */
  readonly broken: SimSideId | null;
  /** Combat V3 (`sim_version` 6): active spatial synergies per side recorded for this round. */
  readonly synergies?: Readonly<Record<SimSideId, readonly ActiveSynergy[]>>;
}

type MutSquad = { -readonly [K in keyof SquadFrame]: SquadFrame[K] };
type MutPiece = { -readonly [K in keyof PieceFrame]: PieceFrame[K] };

function totals(squads: readonly SquadFrame[]): Record<SimSideId, number> {
  const out: Record<SimSideId, number> = { attacker: 0, defender: 0 };
  for (const s of squads) if (s.state === 'field' || s.state === 'reserve') out[s.side] += s.men;
  return out;
}

function freeze(
  round: number,
  squads: MutSquad[],
  pieces: MutPiece[],
  start: Record<SimSideId, number>,
  cohesion: Record<SimSideId, number> | null,
  broken: SimSideId | null,
  synergies: Record<SimSideId, ActiveSynergy[]>,
): Frame {
  const men = totals(squads);
  return {
    round,
    squads: squads.map((s) => ({ ...s })),
    pieces: pieces.map((p) => ({ ...p })),
    men,
    strength: {
      attacker: start.attacker ? men.attacker / start.attacker : 0,
      defender: start.defender ? men.defender / start.defender : 0,
    },
    cohesion: cohesion ? { ...cohesion } : null,
    broken,
    synergies: {
      attacker: synergies.attacker.map((syn) => ({ synergy: syn.synergy, squads: [...syn.squads] })),
      defender: synergies.defender.map((syn) => ({ synergy: syn.synergy, squads: [...syn.squads] })),
    },
  };
}

/** Applies one event to the mutable state. */
function apply(e: SimEvent, squads: MutSquad[], pieces: MutPiece[]): void {
  const sq = (id: number) => squads[id];
  switch (e.t) {
    case 'enter':
    case 'move': {
      const s = sq(e.s);
      if (!s) return;
      s.x = e.x;
      s.y = e.y;
      if (e.t === 'enter') s.state = 'field';
      return;
    }
    case 'hit': {
      const s = sq(e.to);
      if (s) s.men = Math.max(0, s.men - e.kill);
      if (e.piece !== undefined) {
        const p = pieces[e.piece];
        if (p) {
          p.hp = Math.max(0, p.hp - (e.pieceDmg ?? 0));
          if (e.broken) p.broken = true;
        }
      }
      return;
    }
    case 'wall': {
      const p = pieces[e.piece];
      if (!p) return;
      p.hp = Math.max(0, p.hp - e.dmg);
      if (e.broken) p.broken = true;
      return;
    }
    case 'heal': {
      const s = sq(e.to);
      if (s) s.men = Math.min(s.size, s.men + e.back);
      return;
    }
    case 'rout': {
      const s = sq(e.s);
      if (!s) return;
      s.state = 'fled';
      s.men = 0;
      s.charge = 0;
      return;
    }
    case 'die': {
      const s = sq(e.s);
      if (!s) return;
      s.state = 'dead';
      s.men = 0;
      s.charge = 0;
      return;
    }
    case 'charge': {
      const s = sq(e.s);
      if (!s) return;
      s.charge = Math.max(0, Math.min(100, e.v));
      return;
    }
  }
}

export function buildFrames(log: SimLog): Frame[] {
  const squads: MutSquad[] = log.squads.map((s) => ({
    id: s.id,
    side: s.side,
    unit: s.unit,
    size: s.size,
    x: s.x,
    y: s.y,
    men: s.size,
    state: s.x === null ? 'reserve' : 'field',
    charge: 0,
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
  // Only a Combat V2+ log carries cohesion events; without any, every frame's cohesion is null.
  const v2 = log.rounds.some((events) => events.some((e) => e.t === 'cohesion'));
  const cohesion: Record<SimSideId, number> = { attacker: 100, defender: 100 };
  let broken: SimSideId | null = null;
  const emptySynergies = (): Record<SimSideId, ActiveSynergy[]> => ({ attacker: [], defender: [] });
  const frames = [freeze(0, squads, pieces, start, v2 ? cohesion : null, null, emptySynergies())];
  log.rounds.forEach((events, i) => {
    const synergies = emptySynergies();
    for (const e of events) {
      apply(e, squads, pieces);
      if (e.t === 'cohesion') cohesion[e.side] = e.v;
      if (e.t === 'break') {
        broken = e.side;
        cohesion[e.side] = 0;
      }
      if (e.t === 'synergy') {
        synergies[e.side].push({ synergy: e.synergy, squads: [...e.squads] });
      }
    }
    frames.push(freeze(i + 1, squads, pieces, start, v2 ? cohesion : null, broken, synergies));
  });
  return frames;
}

/** Figures drawn for a squad (docs/visual-language.md: 3 figures, fewer as it shrinks). */
export function figureCount(men: number, size: number): number {
  if (men <= 0 || size <= 0) return 0;
  return Math.min(3, Math.max(1, Math.ceil((3 * men) / size)));
}

export interface SideLosses {
  readonly start: number;
  readonly lost: number;
  readonly fled: number;
  readonly left: number;
}

const sum = (r: Readonly<Record<string, number>>): number => Object.values(r).reduce((a, b) => a + b, 0);

/** Totals for the result card, from the sim's own summary (v4/v5/v6 and V4). */
export function losses(log: LegacySimLog, side: SimSideId): SideLosses {
  const s = log.summary[side];
  return { start: sum(s.start), lost: sum(s.lost), fled: sum(s.fled), left: sum(s.remaining) };
}

/**
 * Board terrain features for either `SimLog` (stored in `log.features`) or `SimV4Log` (derived
 * deterministically from `log.terrain` and `log.ford`, matching `simulateBattleV4`).
 */
export function logFeatures(
  log: LegacySimLog,
): readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[] {
  if (!isSimV4Log(log)) return log.features;
  const { terrain, terrainRules } = BATTLE_SIM_V4.base;
  return terrain[log.terrain].filter(
    (f) => !(f.kind === 'water' && f.x === terrainRules.riverX && f.y === log.ford),
  );
}

/**
 * Where each squad on the field stands inside its cell (layout.ts `leanOf`), from the log only:
 * - 'engaged': a foe in the column right in front (same row or diagonal), or a standing fence/wall between
 *   them (an attacker facing one, a defender standing behind one);
 * - 'closeUp': the friend right in front fell (or fled) this round and that cell is still empty; it holds
 *   while the squad stays put and nothing comes in front;
 * - 'none' otherwise.
 * `during`: the round is still being fought, so the squads that fall this round still stand where they were.
 */
export function leans(
  prev: Frame,
  now: Frame,
  before: ReadonlyMap<number, Lean>,
  during: boolean,
): Map<number, Lean> {
  const prevById = new Map(prev.squads.map((s) => [s.id, s]));
  const nowById = new Map(now.squads.map((s) => [s.id, s]));
  const present = now.squads.filter(
    (s) =>
      s.x !== null &&
      s.y !== null &&
      (s.state === 'field' || (during && prevById.get(s.id)?.state === 'field')),
  );
  const at = (x: number, y: number) => present.find((s) => s.x === x && s.y === y);
  const barrier = (x: number, y: number) =>
    now.pieces.some((p) => p.x === x && p.y === y && !p.broken && p.kind !== 'tower');
  const out = new Map<number, Lean>();
  for (const s of now.squads) {
    if (s.state !== 'field' || s.x === null || s.y === null) continue;
    const { x, y } = s;
    const fwd = s.side === 'attacker' ? 1 : -1;
    const foe = [-1, 0, 1].some((dy) => {
      const o = at(x + fwd, y + dy);
      return o !== undefined && o.side !== s.side;
    });
    const walled = s.side === 'attacker' ? barrier(x + fwd, y) : barrier(x, y);
    if (foe || walled) {
      out.set(s.id, 'engaged');
      continue;
    }
    const p = prevById.get(s.id);
    const stayed = p?.state === 'field' && p.x === x && p.y === y;
    const ahead = prev.squads.find(
      (o) => o.side === s.side && o.state === 'field' && o.x === x + fwd && o.y === y,
    );
    const fell = !during && ahead !== undefined && nowById.get(ahead.id)?.state !== 'field';
    const open = at(x + fwd, y) === undefined;
    out.set(s.id, stayed && open && (fell || before.get(s.id) === 'closeUp') ? 'closeUp' : 'none');
  }
  return out;
}
