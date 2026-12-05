import type { SimBaseUnit, SimFeatureKind, SimPieceKind, SimTerrain, SimUnit } from '../config/battleSim.ts';

export type SimSideId = 'attacker' | 'defender';
export type SimAbilityId = 'cleave' | 'brace' | 'volley' | 'massMend';
export type SimSynergyId = 'phalanx' | 'guardedBackline' | 'healerSanctuary';

/**
 * A squad's order (GDD §8). Only `auto` is offered in the first loop; `hold` and `focus` already work in the
 * sim, `advance` behaves like `auto` until the formation screen asks for more.
 */
export type SimOrder = 'auto' | 'hold' | 'advance' | { readonly focus: SimUnit };

/** One formation cell (same shape as `formations.cells`). Null col/row = reserve squad. */
export interface SimSquadInput {
  readonly unit: SimUnit;
  readonly size: number;
  /** 0 = front line, cols-1 = back line. */
  readonly col: number | null;
  /** Lane, 0..rows-1. Rows line up across both halves. */
  readonly row: number | null;
  readonly order?: SimOrder;
}

/** A fort piece the defender placed (same shape as `formations.fort_pieces`), on the defender's half. */
export interface SimFortPieceInput {
  readonly piece: SimPieceKind;
  readonly col: number;
  readonly row: number;
}

export interface SimSide {
  readonly squads: readonly SimSquadInput[];
  /** Defender only. */
  readonly fortPieces?: readonly SimFortPieceInput[];
  /** GDD §10 joint attack (attacker only): damage × `jointAttackMultiplier`. */
  readonly jointAttack?: boolean;
}

export interface SimArena {
  readonly terrain: SimTerrain;
  /** When given, the defender's fort pieces are checked against this level's allowance. */
  readonly fortLevel?: number;
  /**
   * River only: what picks the ford lane (the region id). The same key always gives the same ford, so a
   * region always shows the same ford. Omitted = the middle lane.
   */
  readonly fordKey?: string | number;
}

// ---------------------------------------------------------------------------------------------------------
// Log (sim_version 3; version 2 logs have no ford, no wade/ford/dry events and no hit flags: replay them with the same code, all optional). Board x runs across both halves: attacker x 0..cols-1 (front = cols-1), then `gap`
// empty columns, then the defender (front = cols+gap). y is the row. `rounds[i]` holds round i+1's events.
// ---------------------------------------------------------------------------------------------------------

export type SimEvent =
  /** A reserve squad takes the place of a fallen one. */
  | { readonly t: 'enter'; readonly s: number; readonly x: number; readonly y: number }
  | { readonly t: 'move'; readonly s: number; readonly x: number; readonly y: number }
  /**
   * `s` strikes squad `to`: `dmg` hp lands, `kill` soldiers fall. When `to` stands on a fence or wall, the
   * piece takes `pieceDmg` and `broken` marks the hit that brings it down.
   */
  | {
      readonly t: 'hit';
      readonly s: number;
      readonly to: number;
      readonly dmg: number;
      readonly kill: number;
      readonly crit?: true;
      readonly counter?: true;
      /** The target stood where trees stopped half the arrows (on a tree, or an archer next to one). */
      readonly cover?: true;
      /** An archer of the defender shot from high ground (mountain): +20%. */
      readonly high?: true;
      /** The striker stood in water: -25%. */
      readonly wet?: true;
      /** Combat V3: heavy cavalry passive Charge bonus on first strike after >= 2 cells moved. */
      readonly charge?: true;
      readonly piece?: number;
      readonly pieceDmg?: number;
      readonly broken?: true;
    }
  /** `s` strikes an empty fort piece that blocks its way. */
  | {
      readonly t: 'wall';
      readonly s: number;
      readonly piece: number;
      readonly dmg: number;
      readonly crit?: true;
      readonly broken?: true;
    }
  /** Healer `s` restores `hp` to `to`; `back` wounded soldiers stand up again. */
  | {
      readonly t: 'heal';
      readonly s: number;
      readonly to: number;
      readonly hp: number;
      readonly back: number;
    }
  /** Squad `s` stepped into river water at (x, y): it loses `delay` rounds and strikes weaker while there. */
  | { readonly t: 'wade'; readonly s: number; readonly x: number; readonly y: number; readonly delay: number }
  /** Squad `s` stepped onto the ford at (x, y): no delay, no penalty. */
  | { readonly t: 'ford'; readonly s: number; readonly x: number; readonly y: number }
  /** Squad `s` left the water. */
  | { readonly t: 'dry'; readonly s: number }
  /** Squad `s` breaks and runs with `men` soldiers (they survive, off the field). */
  | { readonly t: 'rout'; readonly s: number; readonly men: number }
  | { readonly t: 'die'; readonly s: number }
  /**
   * Combat V2 log contract (`sim_version` 5 only; absent from version 4 logs): a side's cohesion (0..100, one
   * decimal) at the end of every round, one event per side.
   */
  | { readonly t: 'cohesion'; readonly side: SimSideId; readonly v: number }
  /**
   * Combat V2 log contract: a side's cohesion reached zero; the battle ends with `summary.reason === 'broken'`
   * and the other side as winner. Survivors of the broken side are partly lost in pursuit (counted in `lost`).
   */
  | { readonly t: 'break'; readonly side: SimSideId }
  /** Combat V3 (`sim_version` 6): a squad casts its charged active ability. */
  | {
      readonly t: 'cast';
      readonly s: number;
      readonly ability: SimAbilityId;
      readonly targets: readonly number[];
      readonly cohesionGain?: number;
    }
  /** Combat V3 (`sim_version` 6): active spatial synergy for a side this round. */
  | {
      readonly t: 'synergy';
      readonly side: SimSideId;
      readonly synergy: SimSynergyId;
      readonly squads: readonly number[];
    }
  /** Combat V3 (`sim_version` 6): squad's charge (0..100) at the end of the round. */
  | { readonly t: 'charge'; readonly s: number; readonly v: number };

export interface SimLogSquad {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly size: number;
  /** Null for a reserve. */
  readonly x: number | null;
  readonly y: number | null;
}

export interface SimLogPiece {
  readonly id: number;
  readonly kind: SimPieceKind;
  readonly x: number;
  readonly y: number;
  readonly hp: number;
}

/** Per-unit soldier counts. `catapult` enters in `sim_version` 5; `cavalry` enters in `sim_version` 6. */
export type SimUnitCounts = Record<SimBaseUnit, number> & { catapult?: number; cavalry?: number };

export interface SimSideSummary {
  readonly start: SimUnitCounts;
  /** Still standing at the end (on the field or unused reserve). */
  readonly remaining: SimUnitCounts;
  /** Routed: alive, but left the field. */
  readonly fled: SimUnitCounts;
  readonly lost: SimUnitCounts;
}

export interface SimResult {
  readonly winner: SimSideId;
  /**
   * `wiped`: the loser has no squad left; `timeout`: round limit, the defender holds; `undefended`;
   * `broken` (Combat V2, `sim_version` 5): the loser's cohesion reached zero (see the `break` event).
   */
  readonly reason: 'wiped' | 'timeout' | 'undefended' | 'broken';
  readonly rounds: number;
  readonly attacker: SimSideSummary;
  readonly defender: SimSideSummary;
  /** Ids of fort pieces brought down. */
  readonly brokenPieces: readonly number[];
}

export interface SimLog {
  readonly sim_version: number;
  readonly board: { readonly cols: number; readonly rows: number; readonly gap: number };
  readonly terrain: SimTerrain;
  /** River only: the ford lane (row). Absent in version 2 logs, where every lane was water. */
  readonly ford?: number;
  readonly features: readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[];
  readonly squads: readonly SimLogSquad[];
  readonly pieces: readonly SimLogPiece[];
  readonly rounds: readonly (readonly SimEvent[])[];
  readonly summary: SimResult;
}
