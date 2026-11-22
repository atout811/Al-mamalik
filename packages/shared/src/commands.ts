/**
 * Shapes of the commands the client sends (architecture rule 1). The server parses every request
 * body with these; the client uses them to validate forms before sending.
 */
import { z } from 'zod';
import { FIELD_STANCES } from './config/regionField.ts';
import { QUEST_IDS } from './config/guidance.ts';
import { DIPLOMACY, MERCHANT, MERCHANT_INPUTS, MERCHANT_OUTPUTS } from './config/politics.ts';
import { FESTIVAL_KINDS, RATION_LEVELS, TAX_LEVELS } from './config/popularity.ts';
import { ATTACK_GOALS } from './config/raids.ts';
import { RESOURCE_IDS, type ResourceId } from './config/resources.ts';

const name = (min: number, max: number) =>
  z
    .string()
    .transform((s) => s.normalize('NFC').replace(/\s+/g, ' ').trim())
    .pipe(z.string().min(min).max(max));

export const KINGDOM_NAME_MIN = 2;
export const KINGDOM_NAME_MAX = 24;
export const DISPLAY_NAME_MAX = 40;

export const UpdateProfileCommand = z.object({ displayName: name(1, DISPLAY_NAME_MAX) });
export type UpdateProfileCommand = z.infer<typeof UpdateProfileCommand>;

export const PushSubscriptionCommand = z.object({
  endpoint: z.string().url().max(1000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});
export type PushSubscriptionCommand = z.infer<typeof PushSubscriptionCommand>;

export const PushUnsubscribeCommand = z.object({ endpoint: z.string().url().max(1000) });
export type PushUnsubscribeCommand = z.infer<typeof PushUnsubscribeCommand>;

export const JoinSeasonCommand = z.object({ kingdomName: name(KINGDOM_NAME_MIN, KINGDOM_NAME_MAX) });
export type JoinSeasonCommand = z.infer<typeof JoinSeasonCommand>;

export const BuildCommand = z.object({
  regionId: z.string().uuid(),
  type: z.string().min(1).max(40),
  /** Capital production buildings only: where to put it (top-left cell). Omitted: the default layout. */
  col: z.number().int().min(0).max(19).optional(),
  row: z.number().int().min(0).max(19).optional(),
});
export type BuildCommand = z.infer<typeof BuildCommand>;

export const MoveBuildingCommand = z.object({
  type: z.string().min(1).max(40),
  col: z.number().int().min(0).max(19),
  row: z.number().int().min(0).max(19),
});
export type MoveBuildingCommand = z.infer<typeof MoveBuildingCommand>;

export const DemolishBuildingCommand = z.strictObject({ type: z.string().min(1).max(40) });

const RoadCell = z.object({ col: z.number().int().min(0).max(19), row: z.number().int().min(0).max(19) });
export const RoadCommand = z.object({
  add: z.array(RoadCell).max(80).default([]),
  remove: z.array(RoadCell).max(80).default([]),
});
export type RoadCommand = z.infer<typeof RoadCommand>;

export const TrainCommand = z.object({
  unit: z.string().min(1).max(40),
  count: z.number().int().min(1).max(10_000),
});
export type TrainCommand = z.infer<typeof TrainCommand>;

export const ClaimQuestCommand = z.strictObject({ quest: z.enum(QUEST_IDS) });

/** The drawn attack. The server cleans it with `sanitizeAttackPlan` before use. */
export const AttackPlanSchema = z.object({
  side: z.enum(['N', 'E', 'S', 'W']).optional(),
  waves: z
    .array(z.array(z.string().max(40)).max(12))
    .max(6)
    .optional(),
  targetPriority: z.enum(['gate', 'weakest_wall', 'towers']).optional(),
  retreatLossShare: z.number().min(0).max(1).optional(),
  lanes: z.record(z.string().max(40), z.enum(['left', 'centre', 'right'])).optional(),
  siegeTarget: z
    .object({ col: z.number().int().min(0).max(19), row: z.number().int().min(0).max(19) })
    .optional(),
});

export const MarchCommand = z.object({
  fromRegionId: z.string().uuid(),
  targetRegionId: z.string().uuid(),
  units: z.record(z.string().max(40), z.number().int().min(0).max(100_000)),
  /** `siege` surrounds a foreign region and starves it out; default is a direct assault. */
  mode: z.enum(['assault', 'siege']).optional(),
  breakPactId: z.string().uuid().optional(),
  /** Raid one site of a foreign region (key from the map) instead of conquering it. */
  raidSite: z.string().min(1).max(30).optional(),
  /** What a won fight does: take the region (default), plunder stores, burn one target, or siege. */
  goal: z.enum(ATTACK_GOALS).optional(),
  /** Burn: a capital building type outside the walls, or a site key of the region. */
  burnTarget: z.string().min(1).max(30).optional(),
  /** Attack plan for a fight at the target (side, waves, priority, retreat). Optional. */
  plan: AttackPlanSchema.optional(),
  /**
   * Troops taken out of `units` to stay as garrisons in your own regions the road passes. What is left of
   * `units` marches on. Troops you hold back at the start region are simply the ones you leave out of `units`.
   */
  drops: z
    .array(
      z.object({
        regionId: z.string().uuid(),
        units: z.record(z.string().max(40), z.number().int().min(0).max(100_000)),
      }),
    )
    .max(6)
    .optional(),
});
export type MarchCommand = z.infer<typeof MarchCommand>;

export const SettleCommand = z.strictObject({
  kingdomId: z.string().uuid(),
  targetRegionId: z.string().uuid(),
});
export type SettleCommand = z.infer<typeof SettleCommand>;

export const RepairCommand = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('building'), type: z.string().min(1).max(30) }),
  z.strictObject({
    kind: z.literal('site'),
    regionId: z.string().uuid(),
    siteKey: z.string().min(1).max(30),
  }),
  z.strictObject({
    kind: z.literal('fort'),
    col: z.number().int().min(0).max(19),
    row: z.number().int().min(0).max(19),
  }),
]);
export type RepairCommand = z.infer<typeof RepairCommand>;

/** Send troops home for good: they leave the army, free their population, and nothing is refunded. */
export const DismissCommand = z.object({
  regionId: z.string().uuid(),
  units: z.record(z.string().max(40), z.number().int().min(0).max(100_000)),
});
export type DismissCommand = z.infer<typeof DismissCommand>;

const FortCellSchema = z.object({
  col: z.number().int().min(0).max(19),
  row: z.number().int().min(0).max(19),
});
export const FortCommand = z.object({
  remove: z.array(FortCellSchema).max(200).default([]),
  place: z
    .array(FortCellSchema.extend({ kind: z.string().min(1).max(20) }))
    .max(200)
    .default([]),
});
export type FortCommand = z.infer<typeof FortCommand>;

const UnitMapSchema = z.record(z.string().max(40), z.number().int().min(0).max(100_000));
export const RebellionCommand = z.strictObject({ armyId: z.string().uuid(), units: UnitMapSchema });
export type RebellionCommand = z.infer<typeof RebellionCommand>;
export const StandingDefenceCommand = z.strictObject({ enabled: z.boolean() });
export const GarrisonCommand = z.object({
  wall: UnitMapSchema.default({}),
  gate: UnitMapSchema.default({}),
  rule: z.string().min(1).max(40),
  posts: z
    .array(z.object({ col: z.number().int().min(0).max(19), row: z.number().int().min(0).max(19) }))
    .max(12)
    .optional(),
  reserveAt: z
    .object({ col: z.number().int().min(0).max(19), row: z.number().int().min(0).max(19) })
    .nullable()
    .optional(),
});
export type GarrisonCommand = z.infer<typeof GarrisonCommand>;

export const RegionFieldCommand = z.strictObject({
  stance: z.enum(FIELD_STANCES),
  fallbackLossPct: z.number().int().optional(),
  placements: z.record(z.string().max(12), UnitMapSchema),
});
export type RegionFieldCommand = z.infer<typeof RegionFieldCommand>;

/** Taxes and food rations: either one or both. */
export const PopularityCommand = z
  .strictObject({ tax: z.enum(TAX_LEVELS).optional(), ration: z.enum(RATION_LEVELS).optional() })
  .refine((c) => c.tax !== undefined || c.ration !== undefined);
export type PopularityCommand = z.infer<typeof PopularityCommand>;
export const FestivalCommand = z.strictObject({ kind: z.enum(FESTIVAL_KINDS) });
export type FestivalCommand = z.infer<typeof FestivalCommand>;

/** Staff, unstaff or equip one world site. `workers` is the crew you want (0 sends everyone home). */
export const SiteCommand = z.strictObject({
  regionId: z.string().uuid(),
  siteKey: z.string().min(1).max(30),
  workers: z.number().int().min(0).max(20),
  /** Buy the tools (one time; the price is in the site config). */
  tools: z.boolean().optional(),
});
export type SiteCommand = z.infer<typeof SiteCommand>;

/** Error codes the API returns in `{ error }`. The client maps them to Arabic messages. */
export const API_ERRORS = [
  'unauthorized',
  'forbidden',
  'bad_request',
  'not_found',
  'profile_required',
  'season_closed',
  'season_full',
  'already_joined',
  'name_taken',
  'season_not_started',
  'building_unavailable',
  'wrong_location',
  'no_production_here',
  'out_of_bounds',
  'blocked_by_building',
  'on_water',
  'no_deposit_near',
  'on_road',
  'on_wall',
  'not_built',
  'move_fixed',
  'demolish_castle',
  'demolish_storage',
  'demolish_busy',
  'move_busy',
  'move_same_spot',
  'road_empty_edit',
  'road_too_many',
  'road_limit',
  'road_bad_cell',
  'road_on_building',
  'road_on_wall',
  'road_nothing_to_remove',
  'already_building',
  'max_level',
  'castle_level_too_low',
  'queue_full',
  'not_enough_resources',
  'unit_unavailable',
  'bad_count',
  'no_training_building',
  'not_enough_population',
  'training_queue_full',
  'no_army',
  'not_enough_units',
  'no_route',
  'same_region',
  'settle_not_empty',
  'settle_not_neighbor',
  'settle_already_sent',
  'fort_busy',
  'fort_empty_edit',
  'fort_too_many',
  'fort_bad_cell',
  'fort_bad_kind',
  'fort_cell_taken',
  'fort_on_building',
  'fort_nothing_to_remove',
  'fort_needs_wall',
  'fort_limit',
  'fort_castle_level',
  'garrison_bad_rule',
  'garrison_bad_unit',
  'garrison_not_enough_units',
  'garrison_wall_full',
  'garrison_gate_full',
  'garrison_bad_post',
  'field_bad_position',
  'field_bad_stance',
  'field_bad_threshold',
  'field_bad_unit',
  'rate_limited',
  'army_too_small',
  'capital_protected',
  'reserve_protected',
  'vassal_cannot_attack_overlord',
  'vassal_capital_locked',
  'vassal_land_protected',
  'vassal_garrison_required',
  'siege_not_foreign',
  'siege_not_found',
  'not_a_vassal',
  'rebellion_pending',
  'truce_hours',
  'quest_incomplete',
  'same_kingdom',
  'pact_exists',
  'pact_unavailable',
  'pact_hostilities',
  'pact_partner_cannot_pay',
  'pact_confirmation_required',
  'trade_limit',
  'trade_unavailable',
  'trade_maker_cannot_pay',
  'scout_border_only',
  'market_storage_full',
  'caravan_after_season',
  'army_not_marching',
  'drop_not_on_route',
  'drop_not_yours',
  'order_finished',
  'trade_receiver_full',
  'pact_renewal_unavailable',
  'festival_active',
  'site_not_found',
  'site_not_yours',
  'raid_not_foreign',
  'raid_no_site',
  'raid_site_idle',
  'raid_site_empty',
  'site_crew_too_big',
  'goal_not_foreign',
  'plunder_protected',
  'burn_no_target',
  'burn_already_burned',
  'nothing_to_repair',
  'repair_in_progress',
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];

export type RefusalValue = string | number | readonly string[] | Readonly<Record<string, number>>;
export interface RefusalDetails {
  storage?: { resource: ResourceId; room: number; incoming: number };
  code: ApiErrorCode | 'internal';
  need?: RefusalValue;
  have?: RefusalValue;
  hint: string;
}

export const TreatyProposalCommand = z.strictObject({
  recipientId: z.string().uuid(),
  durationHours: z.number().int().min(DIPLOMACY.pactHours.min).max(DIPLOMACY.pactHours.max),
});
export const TreatyActionCommand = z.strictObject({ action: z.enum(['accept', 'reject', 'break', 'renew']) });
const CargoCommand = z.strictObject({
  resource: z.enum(RESOURCE_IDS),
  amount: z.number().int().positive().max(DIPLOMACY.maxQuantity),
});
export const GiftCommand = z.strictObject({ recipientId: z.string().uuid(), cargo: CargoCommand });
export const TradeOfferCommand = z
  .strictObject({ give: CargoCommand, want: CargoCommand })
  .refine(({ give, want }) => give.resource !== want.resource, { path: ['want', 'resource'] });
export const MarketCommand = z
  .strictObject({
    sell: z.enum(MERCHANT_INPUTS),
    buy: z.enum(MERCHANT_OUTPUTS),
    lots: z.number().int().positive().max(MERCHANT.maxLots),
  })
  .refine(({ sell, buy }) => sell !== buy, { path: ['buy'] });
export type MarketCommand = z.infer<typeof MarketCommand>;
