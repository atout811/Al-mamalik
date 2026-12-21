import type { V6xPriority, V6xStance, V6xTerrain, V6xType } from '../../config/battleSimHex.ts';
import type { RelicId, TrapId } from '../../config/loadoutV12.ts';

export type V6xSideId = 'attacker' | 'defender';
export type V6xSkillId = 'wall' | 'sweep' | 'brace' | 'charge' | 'rain' | 'cauldron' | 'antidote';
export type V6xPassiveId =
  | 'sanad_stop'
  | 'haddam_crack'
  | 'sakhr_shoulder'
  | 'barq_flank'
  | 'watar_eye'
  | 'shoela_oil'
  | 'balsam_bandage';

export const COMBAT_V6_MAX_PER_SIDE = 12;

export interface CombatV6Fighter {
  readonly type: V6xType;
  /** 1..4 */
  readonly level: number;
  readonly x: number;
  readonly y: number;
  readonly stance?: V6xStance;
  readonly priority?: V6xPriority;
}

export interface CombatV6Input {
  readonly attacker: readonly CombatV6Fighter[];
  readonly defender: readonly CombatV6Fighter[];
  readonly terrain: V6xTerrain;
  readonly seed: string;
}

export interface CombatV6TypeCount {
  readonly start: number;
  readonly remaining: number;
  readonly lost: number;
}

export interface CombatV6Survivor {
  /** Index in that side's input array. */
  readonly index: number;
  readonly type: V6xType;
  readonly level: number;
  /** Remaining HP / max HP, 0..1 (3 decimals). */
  readonly hpShare: number;
}

export interface CombatV6SideResult {
  readonly start: number;
  readonly remaining: number;
  readonly lost: number;
  readonly byType: Readonly<Record<V6xType, CombatV6TypeCount>>;
  readonly survivors: readonly CombatV6Survivor[];
  /** Total remaining HP / total max HP of the side. */
  readonly hpShare: number;
}

export interface CombatV6Result {
  readonly winner: V6xSideId;
  readonly reason: 'wiped' | 'timeout';
  readonly durationMs: number;
  readonly attacker: CombatV6SideResult;
  readonly defender: CombatV6SideResult;
  readonly totalDamage: Readonly<Record<V6xSideId, number>>;
  readonly healingDone: Readonly<Record<V6xSideId, number>>;
  readonly casts: Readonly<Record<V6xSkillId, number>>;
  readonly passiveProcs: Readonly<Record<V6xPassiveId, number>>;
  readonly firstCastMs: number | null;
}

export interface HexCell {
  readonly c: number;
  readonly r: number;
}

export interface CombatHexTrapPlacement {
  readonly id: TrapId;
  readonly c: number;
  readonly r: number;
}

export interface CombatHexLoadout {
  readonly attackerRelic?: RelicId;
  readonly defenderRelic?: RelicId;
  readonly defenderTrap?: CombatHexTrapPlacement;
}

export type HexHitKind = 'attack' | 'brace' | 'charge' | 'volley' | 'sweep' | 'flask' | 'burn';

export type HexEvent =
  | {
      readonly t: number;
      readonly k: 'move';
      readonly s: number;
      readonly from: HexCell;
      readonly to: HexCell;
      readonly ms: number;
      readonly ride?: true;
    }
  | {
      readonly t: number;
      readonly k: 'windup';
      readonly s: number;
      readonly target: number;
      readonly ms: number;
      readonly hit: HexHitKind;
    }
  | {
      readonly t: number;
      readonly k: 'arrow';
      readonly s: number;
      readonly target: number;
      readonly ms: number;
    }
  | {
      readonly t: number;
      readonly k: 'flask';
      readonly s: number;
      readonly target: number;
      readonly ms: number;
    }
  | { readonly t: number; readonly k: 'cancel'; readonly s: number }
  | {
      readonly t: number;
      readonly k: 'hit';
      readonly s: number;
      readonly target: number;
      readonly dmg: number;
      readonly hp: number;
      readonly hit: HexHitKind;
      readonly es?: number;
      readonly et?: number;
    }
  | {
      readonly t: number;
      readonly k: 'heal';
      readonly s: number;
      readonly target: number;
      readonly amount: number;
      readonly hp: number;
      readonly kind: 'heal' | 'antidote';
      readonly es?: number;
    }
  | { readonly t: number; readonly k: 'miss'; readonly s: number; readonly target: number }
  | {
      readonly t: number;
      readonly k: 'taunt';
      readonly s: number;
      readonly targets: readonly number[];
      readonly ms: number;
    }
  | {
      readonly t: number;
      readonly k: 'sweep';
      readonly s: number;
      readonly targets: readonly number[];
      readonly ms: number;
    }
  | {
      readonly t: number;
      readonly k: 'antidote';
      readonly s: number;
      readonly at: HexCell;
      readonly targets: readonly number[];
      readonly ms: number;
    }
  | {
      readonly t: number;
      readonly k: 'rear';
      readonly s: number;
      readonly target: number;
      readonly ms: number;
    }
  | {
      readonly t: number;
      readonly k: 'charge';
      readonly s: number;
      readonly target: number;
      readonly from: HexCell;
      readonly to: HexCell;
      readonly ms: number;
    }
  | { readonly t: number; readonly k: 'closed'; readonly s: number }
  | { readonly t: number; readonly k: 'stopped'; readonly s: number; readonly by: number }
  | {
      readonly t: number;
      readonly k: 'push';
      readonly s: number;
      readonly by: number;
      readonly from: HexCell;
      readonly to: HexCell;
      readonly ms: number;
    }
  | { readonly t: number; readonly k: 'stun'; readonly s: number; readonly ms: number }
  | { readonly t: number; readonly k: 'aim'; readonly s: number; readonly at: HexCell; readonly ms: number }
  | {
      readonly t: number;
      readonly k: 'volley';
      readonly s: number;
      readonly at: HexCell;
      readonly ms: number;
    }
  | {
      readonly t: number;
      readonly k: 'cauldron';
      readonly s: number;
      readonly at: HexCell;
      readonly ms: number;
      readonly durMs: number;
    }
  | { readonly t: number; readonly k: 'death'; readonly s: number; readonly killer: number }
  | { readonly t: number; readonly k: 'relic'; readonly side: V6xSideId; readonly id: RelicId }
  | {
      readonly t: number;
      readonly k: 'trap';
      readonly id: TrapId;
      readonly at: HexCell;
      readonly target: number;
    }
  | { readonly t: number; readonly k: 'rage'; readonly step: number }
  | {
      readonly t: number;
      readonly k: 'end';
      readonly winner: V6xSideId;
      readonly reason: 'wiped' | 'timeout';
    };

export interface CombatHexLogUnit {
  readonly id: number;
  readonly side: V6xSideId;
  readonly type: V6xType;
  readonly level: number;
  readonly c: number;
  readonly r: number;
  readonly maxHp: number;
  readonly energy: number;
}

export interface CombatHexLog {
  readonly sim_version: 11 | 12;
  readonly terrain: V6xTerrain;
  readonly cols: number;
  readonly rows: number;
  readonly units: readonly CombatHexLogUnit[];
  readonly events: readonly HexEvent[];
  readonly summary: CombatV6Result;
  readonly loadout?: CombatHexLoadout;
}
