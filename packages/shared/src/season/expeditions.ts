import { z } from 'zod';
import { ALL_RELIC_IDS, type RelicId, type TrapId } from '../config/loadoutV12.ts';
import { RegionKitSchema } from './battleKit.ts';
import { EXPEDITION_RULES, type RuinPuzzleDef } from '../config/ruins.ts';
import { FORMATION_V6 } from '../config/formation.ts';
import { FormationSquadRanksSchema, TrapPlacementRanksSchema } from '../formation/formationRanks.ts';
import type { CombatRanksTrapPlacement } from '../battle/ranks/types.ts';

export const ExpeditionCommand = z.strictObject({
  revision: z.number().int().nonnegative(),
  action: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('fight'),
      puzzleId: z.enum(['phalanx_tomb', 'wind_spire', 'djinn_crucible']),
      squads: z.array(FormationSquadRanksSchema).min(1).max(FORMATION_V6.maxSquads),
    }),
    z.strictObject({
      kind: z.literal('equip'),
      relic: z.enum(ALL_RELIC_IDS).nullable(),
    }),
    z.strictObject({
      kind: z.literal('place_trap'),
      regionId: z.string().uuid(),
      trap: TrapPlacementRanksSchema.nullable(),
    }),
    /** Seasons with a battle kit: the region's defence buff and its paid trap. */
    z.strictObject({
      kind: z.literal('defence_kit'),
      regionId: z.string().uuid(),
      kit: RegionKitSchema,
    }),
  ]),
});
export type ExpeditionCommand = z.infer<typeof ExpeditionCommand>;

export interface ExpeditionProgress {
  revision: number;
  charges: number;
  updatedAtMs: number;
  clearedRuins: RuinPuzzleDef['id'][];
  unlockedRelics: RelicId[];
  selectedRelic: RelicId | null;
  trapCharges: Partial<Record<TrapId, number>>;
  /** Seasons with a battle kit: traps or preparations that cost no gold, won in the ruins. */
  freeKits?: number;
}

export interface ExpeditionView extends ExpeditionProgress {
  traps: Record<string, CombatRanksTrapPlacement>;
}

export function newExpedition(startsAt: number): ExpeditionProgress {
  return {
    revision: 0,
    charges: EXPEDITION_RULES.baseCap,
    updatedAtMs: startsAt,
    clearedRuins: [],
    unlockedRelics: [],
    selectedRelic: null,
    trapCharges: {},
  };
}
