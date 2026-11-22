/** Types of battle sim v2: inputs (attack plan) and the per-tick event log the replay player reads. */
import type { UnitCounts } from '../army/march.ts';
import type { FortKind } from '../config/fortify.ts';
import type { TerrainId } from '../config/terrain.ts';
import type { UnitId } from '../config/units.ts';
import type { FieldStance } from '../config/regionField.ts';
import type { FieldPosition } from './regionField.ts';

export const APPROACH_SIDES = ['N', 'E', 'S', 'W'] as const;
export type ApproachSide = (typeof APPROACH_SIDES)[number];
export const TARGET_PRIORITIES = ['gate', 'weakest_wall', 'towers'] as const;
export type TargetPriority = (typeof TARGET_PRIORITIES)[number];

export const LANES = ['left', 'centre', 'right'] as const;
export type Lane = (typeof LANES)[number];
export interface PlanCell {
  readonly col: number;
  readonly row: number;
}

/** The attacker's orders. Everything is optional: the empty plan is the "lazy" attack (south side, all at once). */
export interface AttackPlanV2 {
  /** Side the army approaches from. Default S. */
  readonly side?: ApproachSide;
  /** Wave order: each wave is a list of unit types; units named in no wave join the last one. Default: one wave. */
  readonly waves?: readonly (readonly UnitId[])[];
  /** What the army and its siege units go for first. Default gate. */
  readonly targetPriority?: TargetPriority;
  /** Withdraw when this share of the army (head count) is lost (0..1). Default: fight to the end. */
  readonly retreatLossShare?: number;
  /** Start zone along the chosen side for each unit type (default centre). */
  readonly lanes?: Readonly<Partial<Record<UnitId, Lane>>>;
  /** A wall, tower or gate the attacker tapped: the army and its siege units go for that piece first. */
  readonly siegeTarget?: PlanCell;
}

/** A standing fortification piece. `hp` defaults to the full value from config. */
export interface SimPiece {
  readonly kind: FortKind;
  readonly col: number;
  readonly row: number;
  readonly hp?: number;
}

export interface SiegeDefenceRules {
  /** Blacksmith bonus per side in permille (1000 = none); scales the damage that side's units deal. */
  readonly attackerStrengthPermille?: number;
  readonly defenderStrengthPermille?: number;
  readonly terrain: TerrainId;
  readonly field?: {
    readonly posts: readonly (FieldPosition & { units: UnitCounts })[];
    readonly stance: FieldStance;
    readonly fallbackLossPct: number | undefined;
    readonly playerStance?: boolean;
    readonly ambushRevealed?: boolean;
  };
}

export type Side = 'attacker' | 'defender';
export type SquadRole = 'attack' | 'wall' | 'gate' | 'reserve';
export type Phase = 'approach' | 'siege' | 'assault' | 'inside' | 'result';
export type SiegeEnding =
  | 'no_defenders'
  | 'defenders_wiped'
  | 'castle_taken'
  | 'attackers_wiped'
  | 'retreat'
  | 'defender_retreat'
  | 'time_up'
  | 'surrender';

export interface SquadInfo {
  readonly id: string;
  readonly side: Side;
  readonly unit: UnitId;
  readonly count: number;
  readonly role: SquadRole;
  /** Tick the squad enters the field (waves). 0 = there from the start. */
  readonly spawnTick: number;
  /** Start cell (grid coordinates; outside 0..19 = open ground around the capital). */
  readonly col: number;
  readonly row: number;
}

/** Cells use grid coordinates: col/row 0..19 are the capital, anything else is the field around it. */
export type SiegeEvent =
  | { t: number; type: 'phase'; phase: Phase }
  | { t: number; type: 'spawn'; squad: string; col: number; row: number }
  | { t: number; type: 'move'; squad: string; col: number; row: number }
  | {
      t: number;
      type: 'shoot' | 'melee';
      /** Attacking squad, or `tower` coordinates for a tower shot. */
      squad?: string;
      tower?: { col: number; row: number };
      target: string;
      damage: number;
      /** Head count of the target after the tick. */
      left: number;
    }
  | {
      t: number;
      type: 'wall_hit';
      squad: string;
      col: number;
      row: number;
      kind: FortKind;
      damage: number;
      /** HP of the piece after the tick. */
      hp: number;
    }
  | { t: number; type: 'breach'; col: number; row: number; kind: FortKind }
  | { t: number; type: 'gate_open'; col: number; row: number; squad: string }
  | { t: number; type: 'ladder'; squad: string; col: number; row: number }
  | { t: number; type: 'moat_filled'; squad: string; col: number; row: number }
  | {
      t: number;
      type: 'trap';
      kind: 'spikes' | 'oil';
      col: number;
      row: number;
      squad: string;
      damage: number;
      left: number;
    }
  | { t: number; type: 'squad_lost'; squad: string; side: Side }
  | { t: number; type: 'retreat'; lostShare: number; side?: Side }
  | { t: number; type: 'end'; outcome: 'attacker_won' | 'defender_won'; ending: SiegeEnding };

export interface StructureSummary {
  readonly col: number;
  readonly row: number;
  readonly kind: FortKind;
  readonly maxHp: number;
  readonly hp: number;
  /** Total damage it took. */
  readonly damageTaken: number;
  /** Damage towers dealt to attackers (towers only). */
  readonly damageDealt: number;
  readonly destroyedAt?: number;
}

export interface SiegeLog {
  readonly version: 2;
  readonly ticks: number;
  readonly terrain: TerrainId;
  /** Region-only metadata. Replays still use the same cells and events. */
  readonly field?: {
    readonly positions: readonly FieldPosition[];
    readonly stance: FieldStance;
    readonly moat?: readonly { col: number; row: number }[];
  };
  /** Open ground around the capital grid, in cells. */
  readonly margin: number;
  readonly side: ApproachSide;
  readonly squads: readonly SquadInfo[];
  readonly attackerBefore: UnitCounts;
  readonly defenderBefore: UnitCounts;
  readonly attackerAfter: UnitCounts;
  readonly defenderAfter: UnitCounts;
  readonly events: readonly SiegeEvent[];
  readonly structures: readonly StructureSummary[];
  readonly outcome: 'attacker_won' | 'defender_won';
  readonly ending: SiegeEnding;
  /** Tick the battle stopped. */
  readonly endTick: number;
}

export interface SiegeResult {
  readonly result: 'attacker_won' | 'defender_won';
  readonly log: SiegeLog;
}
