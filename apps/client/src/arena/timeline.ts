/**
 * Replay state from a v2 sim log (step 6). Pure: frame 0 is the start, frame r is the board after round r.
 * The client only reads the log; it never decides anything (architecture rule 4).
 */
import type { SimEvent, SimLog, SimPieceKind, SimSideId, SimUnit } from '@mamalik/shared';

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
      return;
    }
    case 'die': {
      const s = sq(e.s);
      if (!s) return;
      s.state = 'dead';
      s.men = 0;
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
  const frames = [freeze(0, squads, pieces, start)];
  log.rounds.forEach((events, i) => {
    for (const e of events) apply(e, squads, pieces);
    frames.push(freeze(i + 1, squads, pieces, start));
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

/** Totals for the result card, from the sim's own summary. */
export function losses(log: SimLog, side: SimSideId): SideLosses {
  const s = log.summary[side];
  return { start: sum(s.start), lost: sum(s.lost), fled: sum(s.fled), left: sum(s.remaining) };
}
