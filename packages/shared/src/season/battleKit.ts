/** Season rules of the battle kit: what a trap or preparation costs, and what a client sends. */
import { z } from 'zod';
import {
  ATTACK_BUFF_IDS,
  ATTACK_PREP_IDS,
  BATTLE_KIT,
  DEFENCE_BUFF_IDS,
  KIT_TRAP_IDS,
  type AttackBuffId,
  type AttackPrepId,
  type DefenceBuffId,
  type KitTrap,
} from '../config/battleKit.ts';
import { BATTLE_SIM_RANKS } from '../config/battleSimRanks.ts';
import type { V6xTerrain } from '../config/battleSimHex.ts';

/** What an army carries: one buff, and at most one preparation. Fixed when it leaves. */
export const MarchKitSchema = z.strictObject({
  buff: z.enum(ATTACK_BUFF_IDS),
  prep: z.enum(ATTACK_PREP_IDS).nullable(),
});
export interface MarchKit {
  readonly buff: AttackBuffId;
  readonly prep: AttackPrepId | null;
}

export const KitTrapSchema = z.strictObject({
  id: z.enum(KIT_TRAP_IDS),
  x: z.number().int().min(0).max(BATTLE_SIM_RANKS.width),
  y: z.number().int().min(BATTLE_KIT.trapStrip.yMin).max(BATTLE_KIT.trapStrip.yMax),
});
/** What a region defends with: one buff, and at most one trap that stays until an attacker steps on it. */
export const RegionKitSchema = z.strictObject({
  buff: z.enum(DEFENCE_BUFF_IDS),
  trap: KitTrapSchema.nullable(),
});
export interface RegionKit {
  readonly buff: DefenceBuffId;
  readonly trap: KitTrap | null;
}

export const DEFAULT_MARCH_KIT: MarchKit = { buff: BATTLE_KIT.defaults.attack, prep: null };
export const DEFAULT_REGION_KIT: RegionKit = { buff: BATTLE_KIT.defaults.defence, trap: null };

/** `seasons.config.battleKit`: set when the season starts, never changed after. */
export const seasonHasBattleKit = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'battleKit' in config && config.battleKit === true;

/** Where the middle of a trap may be: the whole of it stays on the ground of the battle. */
export function kitTrapRange(id: KitTrap['id'], terrain: V6xTerrain) {
  const { xMin, xMax } = BATTLE_SIM_RANKS.terrains[terrain];
  const half = BATTLE_KIT.traps[id].width / 2;
  return { xMin: Math.ceil(xMin + half), xMax: Math.floor(xMax - half), ...BATTLE_KIT.trapStrip };
}

export function placeKitTrap(id: KitTrap['id'], x: number, y: number, terrain: V6xTerrain): KitTrap {
  const r = kitTrapRange(id, terrain);
  return {
    id,
    x: Math.round(Math.max(r.xMin, Math.min(r.xMax, x))),
    y: Math.round(Math.max(r.yMin, Math.min(r.yMax, y))),
  };
}

export function validKitTrap(trap: KitTrap, terrain: V6xTerrain): boolean {
  const fixed = placeKitTrap(trap.id, trap.x, trap.y, terrain);
  return fixed.x === trap.x && fixed.y === trap.y;
}

/** Gold for putting `next` where `had` is: moving the same trap is free, another kind is a new trap. */
export const trapPrice = (had: KitTrap | null, next: KitTrap | null): number =>
  next && next.id !== had?.id ? BATTLE_KIT.traps[next.id].gold : 0;
export const prepPrice = (prep: AttackPrepId | null): number => (prep ? BATTLE_KIT.preps[prep].gold : 0);
