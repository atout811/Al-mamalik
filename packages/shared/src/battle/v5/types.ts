import type { SimPieceKind, SimTerrain, SimUnit } from '../../config/battleSim.ts';
import type { AnySimLog } from '../v4/types.ts';
import type { SimAbilityId, SimLogPiece, SimOrder, SimResult, SimSideId, SimSynergyId } from '../types.ts';

/**
 * Combat V5 types (`sim_version` 8). Coordinates are fine cells: x to the right, y downwards, (0,0) top-left.
 * The attacker deploys in the bottom band and advances towards y = 0; the defender deploys in the top band.
 * "Forward" for the attacker is -y, for the defender +y.
 */

/** Cell characters of `SimV5Arena.rows`. */
export const V5_CELL = {
  open: '.',
  blocked: '#',
  water: '~',
  /** Dry crossing inside the river band (bridge / ford). */
  bridge: '=',
  tree: 'T',
  /** Mountain high ground (defender rear). Open ground otherwise. */
  high: '^',
} as const;

/** Arena geometry as persisted with a battle: enough to replay it even after the templates change. */
export interface SimV5Arena {
  /** Geometry generator version (`ARENA_V5_VERSION`). */
  readonly version: number;
  /** Region-stable key the geometry was generated from. */
  readonly key: string;
  readonly terrain: SimTerrain;
  readonly width: number;
  readonly height: number;
  /** `height` strings of `width` characters (see `V5_CELL`), row 0 on top (the defender's rear). */
  readonly rows: readonly string[];
  /** Inclusive row ranges of the two deployment bands. */
  readonly zones: {
    readonly attacker: { readonly y0: number; readonly y1: number };
    readonly defender: { readonly y0: number; readonly y1: number };
  };
  /** Max squads per side (derived from the deployment-band area). */
  readonly squadCap: number;
  /** An attacker with y <= defenderBackY reached the defender's back column; a defender with y >= attackerBackY, the attacker's. */
  readonly breach: { readonly defenderBackY: number; readonly attackerBackY: number };
  /** When given, the defender's fort pieces are checked against this level's allowance. */
  readonly fortLevel?: number;
}

export interface SimV5SquadInput {
  readonly unit: SimUnit;
  readonly size: number;
  readonly order?: SimOrder;
  /** Squad centre, fine cells. */
  readonly x: number;
  readonly y: number;
}

export interface SimV5FortPieceInput {
  readonly piece: SimPieceKind;
  /** Piece centre, fine cells (K x K footprint). */
  readonly x: number;
  readonly y: number;
}

export interface SimV5Side {
  readonly squads: readonly SimV5SquadInput[];
  /** Defender only. */
  readonly fortPieces?: readonly SimV5FortPieceInput[];
  /** GDD §10 joint attack (attacker only). */
  readonly jointAttack?: boolean;
}

export interface SimV5Cell {
  readonly x: number;
  readonly y: number;
}

export type SimV5Event =
  /** Squad `s` starts stepping from `from` to the neighbouring fine cell `to`; it arrives at `arriveT`. */
  | {
      readonly t: number;
      readonly kind: 'move';
      readonly s: number;
      readonly from: SimV5Cell;
      readonly to: SimV5Cell;
      readonly arriveT: number;
    }
  | {
      readonly t: number;
      readonly kind: 'attack';
      readonly s: number;
      readonly target: number;
      readonly hitT: number;
    }
  | {
      readonly t: number;
      readonly kind: 'hit';
      readonly s: number;
      readonly target: number;
      readonly dmg: number;
      readonly killed: number;
      readonly crit?: true;
      readonly counter?: true;
      readonly cover?: true;
      readonly high?: true;
      readonly wet?: true;
      readonly charge?: true;
      readonly flank?: true;
      readonly piece?: number;
      readonly pieceDmg?: number;
      readonly broken?: true;
    }
  | {
      readonly t: number;
      readonly kind: 'wall';
      readonly s: number;
      readonly piece: number;
      readonly dmg: number;
      readonly crit?: true;
      readonly broken?: true;
    }
  | {
      readonly t: number;
      readonly kind: 'heal';
      readonly s: number;
      readonly target: number;
      readonly hp: number;
      readonly back: number;
    }
  /** Squad `s` stepped from dry ground into river water at `(x, y)`; each water step is delayed `delayMs`. */
  | {
      readonly t: number;
      readonly kind: 'wade';
      readonly s: number;
      readonly x: number;
      readonly y: number;
      readonly delayMs: number;
    }
  /** Squad `s` stepped onto a bridge / ford cell at `(x, y)`. */
  | { readonly t: number; readonly kind: 'ford'; readonly s: number; readonly x: number; readonly y: number }
  | { readonly t: number; readonly kind: 'dry'; readonly s: number }
  | { readonly t: number; readonly kind: 'rout'; readonly s: number; readonly men: number }
  | { readonly t: number; readonly kind: 'death'; readonly s: number }
  | { readonly t: number; readonly kind: 'cohesion'; readonly side: SimSideId; readonly v: number }
  | { readonly t: number; readonly kind: 'break'; readonly side: SimSideId }
  | {
      readonly t: number;
      readonly kind: 'cast';
      readonly s: number;
      readonly ability: SimAbilityId;
      readonly targets: readonly number[];
      readonly cohesionGain?: number;
    }
  | {
      readonly t: number;
      readonly kind: 'synergy';
      readonly side: SimSideId;
      readonly synergy: SimSynergyId;
      readonly squads: readonly number[];
    }
  | { readonly t: number; readonly kind: 'charge'; readonly s: number; readonly v: number }
  | {
      readonly t: number;
      readonly kind: 'end';
      readonly winner: SimSideId;
      readonly reason: SimV5Result['reason'];
    };

/** Same shape as `SimV4Result`: survivors and losses per unit and side, so the server applies it like V4. */
export interface SimV5Result extends SimResult {
  readonly durationMs: number;
}

export interface SimV5LogSquad {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  readonly x: number;
  readonly y: number;
}

export interface SimV5Log {
  readonly sim_version: 8;
  /** Fine cells per V4 cell; a squad's footprint is `scale` x `scale`. */
  readonly scale: number;
  /** The full geometry the battle ran on. */
  readonly arena: SimV5Arena;
  readonly squads: readonly SimV5LogSquad[];
  readonly pieces: readonly SimLogPiece[];
  readonly durationMs: number;
  readonly events: readonly SimV5Event[];
  readonly summary: SimV5Result;
}

/**
 * Every log shape the server stores. The client-facing `AnySimLog` (and `BattleReplayView.log`) stay V1-V4 until
 * the client learns V5 replays; the server widens with this type and the replay view casts V5 logs through.
 */
export type AnySimLogV5 = AnySimLog | SimV5Log;

export function isSimV5Log(log: { readonly sim_version: number }): log is SimV5Log {
  return log.sim_version === 8;
}
