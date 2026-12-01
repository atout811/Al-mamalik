import type { TerrainId } from '../config/terrain.ts';
import type { UnitCounts } from './march.ts';

// v1 battle log types, kept only because the client still reads old share-link logs (`apps/client/src/api.ts`).
// The v1 simulator is gone; battles now run through `battle/sim.ts` (sim_version 2).

/** The attacker's orders. Milestone 1 only has the withdrawal line. */
export interface BattlePlan {
  /** Withdraw when this share of the army is lost (0..1). Default: fight to the end. */
  readonly retreatLossShare?: number;
}

export interface DefenceRules {
  readonly terrain: TerrainId;
}

export interface BattleRound {
  readonly round: number;
  readonly attacker: UnitCounts;
  readonly defender: UnitCounts;
}

export interface BattleLog {
  readonly terrain: TerrainId;
  readonly attackerBefore: UnitCounts;
  readonly defenderBefore: UnitCounts;
  /** Head counts at the end of each round. */
  readonly rounds: readonly BattleRound[];
  readonly attackerAfter: UnitCounts;
  readonly defenderAfter: UnitCounts;
  readonly outcome: 'attacker_won' | 'defender_won';
  /** Why it ended. */
  readonly ending: 'no_defenders' | 'defenders_wiped' | 'attackers_wiped' | 'retreat' | 'round_limit';
}

export interface BattleResult {
  readonly result: 'attacker_won' | 'defender_won';
  readonly log: BattleLog;
}
