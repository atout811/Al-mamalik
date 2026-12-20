import type { V6xTerrain, V6xType } from '../../config/battleSimV6x.ts';
import type { CombatV6Result } from '../v6x/combat.ts';
import type { V6xSideId } from '../v6x/types.ts';

export interface HexCell {
  readonly c: number;
  readonly r: number;
}

export type HexHitKind = 'attack' | 'brace' | 'charge' | 'volley' | 'sweep' | 'flask' | 'burn';

export type HexEvent =
  | { readonly t: number; readonly k: 'move'; readonly s: number; readonly from: HexCell; readonly to: HexCell; readonly ms: number; readonly ride?: true }
  | { readonly t: number; readonly k: 'windup'; readonly s: number; readonly target: number; readonly ms: number; readonly hit: HexHitKind }
  | { readonly t: number; readonly k: 'arrow'; readonly s: number; readonly target: number; readonly ms: number }
  | { readonly t: number; readonly k: 'flask'; readonly s: number; readonly target: number; readonly ms: number }
  | { readonly t: number; readonly k: 'cancel'; readonly s: number }
  | { readonly t: number; readonly k: 'hit'; readonly s: number; readonly target: number; readonly dmg: number; readonly hp: number; readonly hit: HexHitKind; readonly es?: number; readonly et?: number }
  | { readonly t: number; readonly k: 'heal'; readonly s: number; readonly target: number; readonly amount: number; readonly hp: number; readonly kind: 'heal' | 'antidote'; readonly es?: number }
  | { readonly t: number; readonly k: 'miss'; readonly s: number; readonly target: number }
  | { readonly t: number; readonly k: 'taunt'; readonly s: number; readonly targets: readonly number[]; readonly ms: number }
  | { readonly t: number; readonly k: 'sweep'; readonly s: number; readonly targets: readonly number[]; readonly ms: number }
  | { readonly t: number; readonly k: 'antidote'; readonly s: number; readonly at: HexCell; readonly targets: readonly number[]; readonly ms: number }
  | { readonly t: number; readonly k: 'rear'; readonly s: number; readonly target: number; readonly ms: number }
  | { readonly t: number; readonly k: 'charge'; readonly s: number; readonly target: number; readonly from: HexCell; readonly to: HexCell; readonly ms: number }
  | { readonly t: number; readonly k: 'closed'; readonly s: number }
  | { readonly t: number; readonly k: 'stopped'; readonly s: number; readonly by: number }
  | { readonly t: number; readonly k: 'push'; readonly s: number; readonly by: number; readonly from: HexCell; readonly to: HexCell; readonly ms: number }
  | { readonly t: number; readonly k: 'stun'; readonly s: number; readonly ms: number }
  | { readonly t: number; readonly k: 'aim'; readonly s: number; readonly at: HexCell; readonly ms: number }
  | { readonly t: number; readonly k: 'volley'; readonly s: number; readonly at: HexCell; readonly ms: number }
  | { readonly t: number; readonly k: 'cauldron'; readonly s: number; readonly at: HexCell; readonly ms: number; readonly durMs: number }
  | { readonly t: number; readonly k: 'death'; readonly s: number; readonly killer: number }
  | { readonly t: number; readonly k: 'rage'; readonly step: number }
  | { readonly t: number; readonly k: 'end'; readonly winner: V6xSideId; readonly reason: 'wiped' | 'timeout' };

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
  readonly sim_version: 11;
  readonly terrain: V6xTerrain;
  readonly cols: number;
  readonly rows: number;
  readonly units: readonly CombatHexLogUnit[];
  readonly events: readonly HexEvent[];
  readonly summary: CombatV6Result;
}
