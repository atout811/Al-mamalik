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
  type SideAmbush,
} from '../config/battleKit.ts';
import { RANKS_TARGETS } from '../config/battleBrain.ts';
import { BATTLE_SIM_RANKS } from '../config/battleSimRanks.ts';
import { FORMATION_V6 } from '../config/formation.ts';
import { V6_UNITS, type V6Unit } from '../config/v6Units.ts';
import type { V6xTerrain } from '../config/battleSimHex.ts';
import type { RanksTarget } from '../battle/ranks/types.ts';

/** The squad that hides: out of the army's own soldiers, at the level its kingdom has. */
export type MarchAmbush = Omit<SideAmbush, 'level'>;
export const MarchAmbushSchema = z.strictObject({
  unit: z.enum(V6_UNITS),
  count: z.number().int().min(BATTLE_KIT.ambush.minMen).max(BATTLE_KIT.ambush.maxMen),
  rows: z.number().int().min(1).max(BATTLE_SIM_RANKS.maxRows),
  side: z.enum(['left', 'right']),
  target: z.enum(Object.keys(RANKS_TARGETS) as [RanksTarget, ...RanksTarget[]]).optional(),
});

/** What an army carries: one buff, and at most one preparation, or a side ambush in its place. Fixed when it leaves. */
export const MarchKitSchema = z
  .strictObject({
    buff: z.enum(ATTACK_BUFF_IDS),
    prep: z.enum(ATTACK_PREP_IDS).nullable(),
    ambush: MarchAmbushSchema.optional(),
  })
  .refine((k) => !k.prep || !k.ambush, 'one preparation');
export interface MarchKit {
  readonly buff: AttackBuffId;
  readonly prep: AttackPrepId | null;
  readonly ambush?: MarchAmbush | undefined;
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

/** A player sets a region's defence buff and its trap. Sending the same one twice costs nothing the second time. */
export const RegionKitCommand = z.strictObject({ regionId: z.string().uuid(), kit: RegionKitSchema });
export type RegionKitCommand = z.infer<typeof RegionKitCommand>;

export const DEFAULT_MARCH_KIT: MarchKit = { buff: BATTLE_KIT.defaults.attack, prep: null };
export const DEFAULT_REGION_KIT: RegionKit = { buff: BATTLE_KIT.defaults.defence, trap: null };

/** `seasons.config.battleKit`: set when the season starts, never changed after. */
export const seasonHasBattleKit = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'battleKit' in config && config.battleKit === true;

/** `seasons.config.battlePlan`: targets, the two newer cues, the side ambush and the scout's report in words. */
export const seasonHasBattlePlan = (config: unknown): boolean =>
  seasonHasBattleKit(config) && (config as { battlePlan?: unknown }).battlePlan === true;

export const ambushClosedOn = (terrain: V6xTerrain): boolean =>
  (BATTLE_KIT.ambush.closedOn as readonly string[]).includes(terrain);

/** The army's soldiers who stand in line while `hidden` waits. */
export function lineWithout(
  units: Readonly<Partial<Record<V6Unit, number>>>,
  hidden: Pick<MarchAmbush, 'unit' | 'count'> | null | undefined,
): Partial<Record<V6Unit, number>> {
  if (!hidden) return { ...units };
  const { [hidden.unit]: had = 0, ...rest } = units;
  const left = had - hidden.count;
  return left > 0 ? { ...rest, [hidden.unit]: left } : rest;
}

/** Can this army spare the squad? It needs the soldiers, and a line of at least one squad in front. */
export function ambushFits(
  units: Readonly<Partial<Record<V6Unit, number>>>,
  hidden: Pick<MarchAmbush, 'unit' | 'count'>,
): boolean {
  if ((units[hidden.unit] ?? 0) < hidden.count) return false;
  const line = Object.values(lineWithout(units, hidden)).reduce((n, c) => n + (c ?? 0), 0);
  return line >= FORMATION_V6.minSquadSize;
}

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
export const marchKitPrice = (kit: MarchKit): number =>
  kit.ambush ? BATTLE_KIT.ambush.gold : prepPrice(kit.prep);
