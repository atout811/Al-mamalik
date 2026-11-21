import {
  cellKey,
  type ApproachSide,
  type Cell,
  type FortPiece,
  type SiegeEvent,
  type SiegeLog,
} from '@mamalik/shared';
import {
  CAPITAL_HEIGHT,
  CAPITAL_ORIGIN,
  CAPITAL_WIDTH,
  ISO_HALF_HEIGHT,
  ISO_HALF_WIDTH,
  capitalDepth,
  projectIso,
  type IsoPoint,
} from '../kingdom/capitalIso.ts';

/** Local practice can supply the terrain pieces that aren't recorded in a v2 log. */
export type ReplayLog = SiegeLog & { readonly fieldPieces?: readonly FortPiece[] };

export function replayField(margin: number) {
  return {
    width: CAPITAL_WIDTH + margin * 4 * ISO_HALF_WIDTH,
    height: CAPITAL_HEIGHT + margin * 4 * ISO_HALF_HEIGHT,
    origin: [
      CAPITAL_ORIGIN[0] + margin * 2 * ISO_HALF_WIDTH,
      CAPITAL_ORIGIN[1] + margin * 2 * ISO_HALF_HEIGHT,
    ] as IsoPoint,
  };
}

/** Sim positions identify a cell, while capital projection takes a vertex or fractional point. */
export function battlePoint(col: number, row: number, origin: IsoPoint, rise = 0) {
  return projectIso(col + 0.5, row + 0.5, rise, origin);
}

/** Buildings and forts use their front vertex. Squads use their foot, even when mounted. */
export function squadDepth(col: number, row: number, order: number, mountedDepth?: number) {
  return mountedDepth === undefined
    ? capitalDepth(col + 0.5, row + 0.5, 1200 + order)
    : mountedDepth + (order + 1) * 0.000001;
}

const approach: Record<ApproachSide, IsoPoint> = { N: [0, 1], E: [-1, 0], S: [0, -1], W: [1, 0] };

export function battleHeading(side: ApproachSide, inward: boolean): IsoPoint {
  const [dc, dr] = approach[side];
  return inward ? [dc, dr] : [-dc, -dr];
}

export type Marker =
  'melee' | 'wall_hit' | 'breach' | 'gate_open' | 'oil' | 'spikes' | 'squad_lost' | 'retreat';
export type ReplayEffect =
  | { kind: 'arrow'; from: Cell | string; to: string }
  | { kind: 'melee' | 'squad_lost'; squad: string }
  | { kind: 'wall_hit' | 'breach' | 'gate_open' | 'oil' | 'spikes'; cell: Cell }
  | { kind: 'retreat' };

export function effectForEvent(e: SiegeEvent): ReplayEffect | undefined {
  switch (e.type) {
    case 'shoot': {
      const from = e.tower ?? e.squad;
      return from === undefined ? undefined : { kind: 'arrow', from, to: e.target };
    }
    case 'melee':
      return { kind: 'melee', squad: e.target };
    case 'squad_lost':
      return { kind: 'squad_lost', squad: e.squad };
    case 'wall_hit':
    case 'breach':
    case 'gate_open':
      return { kind: e.type, cell: { col: e.col, row: e.row } };
    case 'trap':
      return { kind: e.kind, cell: { col: e.col, row: e.row } };
    case 'retreat':
      return { kind: 'retreat' };
    default:
      return undefined;
  }
}

/** Older/public logs reveal a moat or trap only when an event identifies its cell. */
export function replayTerrain(log: ReplayLog) {
  const pieces = new Map<string, FortPiece>();
  const filledAt = new Map<string, number>();
  for (const { col, row } of log.field?.moat ?? []) {
    pieces.set(cellKey(col, row), { col, row, kind: 'moat' });
  }
  for (const piece of log.fieldPieces ?? []) {
    if (piece.kind === 'moat' || piece.kind === 'oil' || piece.kind === 'spikes')
      pieces.set(cellKey(piece.col, piece.row), piece);
  }
  for (const e of log.events) {
    if (e.type !== 'moat_filled' && e.type !== 'trap') continue;
    const { col, row } = e;
    const key = cellKey(col, row);
    if (e.type === 'moat_filled' && !filledAt.has(key)) filledAt.set(key, e.t);
    if (!pieces.has(key)) pieces.set(key, { col, row, kind: e.type === 'trap' ? e.kind : 'moat' });
  }
  return { pieces: [...pieces.values()], filledAt };
}
