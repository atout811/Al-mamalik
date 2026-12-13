import type { SimTerrain } from '../../config/battleSim.ts';
import type { SimV5Log } from '../v5/types.ts';
import type {
  SimAbilityId,
  SimLog,
  SimLogPiece,
  SimLogSquad,
  SimResult,
  SimSideId,
  SimSynergyId,
} from '../types.ts';

/**
 * Combat V4 log (`sim_version` 7). Time `t` is integer milliseconds from the start of the battle. Board
 * coordinates are the same global cells as the V3 log: attacker x 0..cols-1 (front = cols-1), `gap` empty
 * columns, then the defender (front = cols+gap); y is the row. `events` are in non-decreasing `t` order.
 */
export interface SimV4Cell {
  readonly x: number;
  readonly y: number;
}

export type SimV4Event =
  /** A reserve squad enters onto the field at `(x, y)`. */
  | {
      readonly t: number;
      readonly kind: 'enter';
      readonly s: number;
      readonly x: number;
      readonly y: number;
    }
  /** Squad `s` starts stepping from `from` to the adjacent cell `to`; it arrives at `arriveT` (> t). */
  | {
      readonly t: number;
      readonly kind: 'move';
      readonly s: number;
      readonly from: SimV4Cell;
      readonly to: SimV4Cell;
      readonly arriveT: number;
    }
  /** Squad `s` starts an attack on `target`; its blow/projectile lands at `hitT` (a `hit` event then). */
  | {
      readonly t: number;
      readonly kind: 'attack';
      readonly s: number;
      readonly target: number;
      readonly hitT: number;
    }
  /**
   * The blow started by `s` lands on `target`: `dmg` hp (one decimal), `killed` soldiers fall. `dmg` 0 means
   * the target was already gone (a miss).
   */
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
      readonly piece?: number;
      readonly pieceDmg?: number;
      readonly broken?: true;
    }
  /** `s` strikes an empty fort piece (`wall` or `fence`) that blocks its way. */
  | {
      readonly t: number;
      readonly kind: 'wall';
      readonly s: number;
      readonly piece: number;
      readonly dmg: number;
      readonly crit?: true;
      readonly broken?: true;
    }
  /** Healer `s` restores `hp` to `target`; `back` wounded soldiers stand up again. */
  | {
      readonly t: number;
      readonly kind: 'heal';
      readonly s: number;
      readonly target: number;
      readonly hp: number;
      readonly back: number;
    }
  /** Squad `s` stepped into river water at `(x, y)` and is delayed by `delayMs`. */
  | {
      readonly t: number;
      readonly kind: 'wade';
      readonly s: number;
      readonly x: number;
      readonly y: number;
      readonly delayMs: number;
    }
  /** Squad `s` stepped onto the river ford at `(x, y)`: no delay, no penalty. */
  | {
      readonly t: number;
      readonly kind: 'ford';
      readonly s: number;
      readonly x: number;
      readonly y: number;
    }
  /** Squad `s` left river water onto dry ground. */
  | { readonly t: number; readonly kind: 'dry'; readonly s: number }
  /** Squad `s` breaks and runs with `men` soldiers (alive, off the field). */
  | { readonly t: number; readonly kind: 'rout'; readonly s: number; readonly men: number }
  | { readonly t: number; readonly kind: 'death'; readonly s: number }
  /** Side cohesion snapshot (`0..100`, one decimal). */
  | { readonly t: number; readonly kind: 'cohesion'; readonly side: SimSideId; readonly v: number }
  /** A side's cohesion reached zero; the battle ends with `reason: 'broken'`. */
  | { readonly t: number; readonly kind: 'break'; readonly side: SimSideId }
  /** Squad `s` casts its charged active ability. */
  | {
      readonly t: number;
      readonly kind: 'cast';
      readonly s: number;
      readonly ability: SimAbilityId;
      readonly targets: readonly number[];
      readonly cohesionGain?: number;
    }
  /** Active spatial synergy set changed for `side`. */
  | {
      readonly t: number;
      readonly kind: 'synergy';
      readonly side: SimSideId;
      readonly synergy: SimSynergyId;
      readonly squads: readonly number[];
    }
  /** Squad `s` ability charge (`0..100`). */
  | { readonly t: number; readonly kind: 'charge'; readonly s: number; readonly v: number }
  | {
      readonly t: number;
      readonly kind: 'end';
      readonly winner: SimSideId;
      readonly reason: SimV4Result['reason'];
    };

export interface SimV4Result extends SimResult {
  /** Battle length in ms. (`rounds` holds the same length in V3-round equivalents, rounded up.) */
  readonly durationMs: number;
}

export interface SimV4Log {
  readonly sim_version: 7;
  readonly board: { readonly cols: number; readonly rows: number; readonly gap: number };
  readonly terrain: SimTerrain;
  readonly ford?: number;
  readonly squads: readonly SimLogSquad[];
  readonly pieces: readonly SimLogPiece[];
  readonly durationMs: number;
  readonly events: readonly SimV4Event[];
  readonly summary: SimV4Result;
}

export type AnySimLog = SimLog | SimV4Log | SimV5Log;

/** The V1-V4 logs: the ones whose board is the 8x5 cell grid (not the V5 free-form arena). */
export type LegacySimLog = SimLog | SimV4Log;

export function isSimV4Log<T extends { readonly sim_version: number }>(log: T): log is Extract<T, SimV4Log> {
  return log.sim_version === 7;
}
