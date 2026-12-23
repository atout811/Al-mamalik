import type { V6xTerrain, V6xType } from '../../config/battleSimHex.ts';
import type { RelicId, TrapId } from '../../config/loadoutV12.ts';
import type { CombatV6Result, CombatV6SideResult, V6xSideId } from '../hex/types.ts';

export type RanksOrder = 'hold' | 'attack' | 'left' | 'right' | { readonly protect: number };

/** When a squad moves off (battle trial). Missing = at once. */
export type RanksCue = 'contact' | 'late' | 'near' | 'shaken';

export interface CombatRanksSquadInput {
  readonly unit: V6xType;
  readonly count: number;
  readonly rows: number;
  /** 1..4 kingdom level for this unit type. */
  readonly level: number;
  /** Own deploy frame: x in 0..400, y in 282..520 (bottom half, facing north). */
  readonly x: number;
  readonly y: number;
  /** Own deploy frame angle in degrees (0 = north/forward). */
  readonly angle?: number;
  readonly order?: RanksOrder;
  readonly cue?: RanksCue;
  /** Divide on moving off and go round both sides (battle trial). */
  readonly pincer?: true;
}

export interface CombatRanksTrapPlacement {
  readonly id: TrapId;
  /** Defender's own 400×540 frame: x in 20..380, y in 200..300. */
  readonly x: number;
  readonly y: number;
}

export interface CombatRanksLoadout {
  readonly attackerRelic?: RelicId;
  readonly defenderRelic?: RelicId;
  readonly defenderTrap?: CombatRanksTrapPlacement;
}

export interface CombatRanksInput {
  readonly attacker: readonly CombatRanksSquadInput[];
  readonly defender: readonly CombatRanksSquadInput[];
  readonly terrain: V6xTerrain;
  readonly seed: string;
  /** Defender region fort level (0..3): grants +0/+10/+20/+30% morale loss resistance. */
  readonly defenderFortLevel?: number;
}

export type RanksEventKind =
  | 'charge'
  | 'brace'
  | 'flank'
  | 'rear'
  | 'rout'
  | 'rally'
  | 'trap'
  | 'relic'
  /** Shield squad (`actor`) raised its wall: cuts arrows to itself and to friends behind it. */
  | 'shieldwall'
  /** Axe squad (`actor`) broke the brace and shield wall of `target`. */
  | 'breach'
  /** Archer squad (`actor`) loosed an aimed volley at `target`. */
  | 'aimed'
  /** Ranged squad (`actor`) ran out of ammunition and drew knives. */
  | 'noammo'
  /** Cavalry (`actor`) charged into sappers (`target`): their own fire pots burst among them. */
  | 'potburst'
  /** Squad (`actor`) divided; the other half fights on as squad `target`. */
  | 'split'
  /** Squad (`actor`) heard its cue and moved off. */
  | 'go';

export interface CombatRanksEvent {
  readonly tick: number;
  readonly kind: RanksEventKind;
  readonly actor?: number;
  readonly target?: number;
  readonly side?: V6xSideId;
  readonly x?: number;
  readonly y?: number;
  readonly trap?: TrapId;
  readonly relic?: RelicId;
}

/**
 * Compact quantized squad snapshot inside a replay frame:
 * [x, y, n, rows, angle, morale, flags]
 * flags bitmask: 1 = routing, 2 = charging (>= 0.4), 4 = rooted, 8 = burning.
 */
export type CombatRanksFrameSquad = readonly [number, number, number, number, number, number, number];

export const RANKS_FLAG_ROUTING = 1;
export const RANKS_FLAG_CHARGING = 2;
export const RANKS_FLAG_ROOTED = 4;
export const RANKS_FLAG_BURNING = 8;
/** Waiting for its cue. */
export const RANKS_FLAG_WAITING = 16;

export interface CombatRanksFrame {
  readonly tick: number;
  readonly squads: readonly CombatRanksFrameSquad[];
  readonly shots?: readonly (readonly [number, number])[];
  readonly tactics?: readonly (string | null)[];
  readonly events?: readonly CombatRanksEvent[];
}

export interface CombatRanksLogSquad {
  readonly id: number;
  readonly side: V6xSideId;
  readonly unit: V6xType;
  readonly level: number;
  readonly startN: number;
  readonly startRows: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly order?: RanksOrder;
  readonly cue?: RanksCue;
  /** Divide on moving off and go round both sides (battle trial). */
  readonly pincer?: true;
  /** Set on the half that left squad `from` during the battle. */
  readonly born?: { readonly tick: number; readonly from: number };
}

export interface CombatRanksSideBreakdown {
  readonly charges: number;
  readonly braces: number;
  readonly flanks: number;
  readonly rears: number;
  readonly routs: number;
  readonly rallies: number;
  readonly standing: number;
  readonly routedSurvivors: number;
  readonly killed: number;
  readonly trapHits: number;
  readonly waterTicks: number;
  readonly treeCoverShots: number;
}

export interface CombatRanksResult {
  readonly winner: V6xSideId;
  readonly reason: 'wiped' | 'timeout';
  readonly durationMs: number;
  /** Total remaining (standing + routed survivors) and killed (`lost`), compatible with `CombatV6Result`. */
  readonly attacker: CombatV6SideResult;
  readonly defender: CombatV6SideResult;
  readonly totalDamage: Readonly<Record<V6xSideId, number>>;
  readonly healingDone: Readonly<Record<V6xSideId, number>>;
  readonly breakdown: Readonly<Record<V6xSideId, CombatRanksSideBreakdown>>;
  readonly trapTriggered?: TrapId | undefined;
}

export interface CombatRanksLog {
  readonly sim_version: 13 | 14 | 15;
  readonly terrain: V6xTerrain;
  readonly width: number;
  readonly height: number;
  readonly defenderFortLevel: number;
  readonly squads: readonly CombatRanksLogSquad[];
  readonly frames: readonly CombatRanksFrame[];
  readonly events: readonly CombatRanksEvent[];
  readonly summary: CombatRanksResult;
  readonly loadout?: CombatRanksLoadout;
}

export interface CombatRanksOutput {
  readonly result: CombatRanksResult;
  readonly log: CombatRanksLog;
}

/** Structural compatibility check: `CombatRanksResult` carries every field `afterSimV6` / `resultV6` needs. */
export type CombatSideCompat = Pick<
  CombatV6Result,
  'winner' | 'reason' | 'durationMs' | 'attacker' | 'defender' | 'totalDamage' | 'healingDone'
>;
