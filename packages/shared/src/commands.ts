/**
 * Shapes of the commands the client sends (architecture rule 1). The server parses every request
 * body with these; the client uses them to validate forms before sending.
 */
import { CASTLE_POWERS } from './config/landmarks.ts';
import { z } from 'zod';
import { DIPLOMACY } from './config/politics.ts';
import { ATTACK_GOALS } from './config/raids.ts';
import { PUSH_LEVELS } from './config/push.ts';
import { RESOURCE_IDS, type ResourceId } from './config/resources.ts';
import { ROOM } from './config/rooms.ts';
import { SLOT_BUILDINGS } from './config/economy.ts';
import { MARKET, MARKET_RESOURCES } from './config/market.ts';
import { ALL_STORED_UNITS, V6_UNITS } from './config/v6Units.ts';
import { FormationSquadRanksSchema } from './formation/formationRanks.ts';
import { FORMATION_V6 } from './config/formation.ts';
import { MarchKitSchema } from './season/battleKit.ts';
import { isInviteCode, normalizeInviteCode } from './rooms/invite.ts';

const FIELD_STANCES = ['hold', 'delay', 'ambush'] as const;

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

export const PushLevelCommand = z.strictObject({ level: z.enum(PUSH_LEVELS) });
export type PushLevelCommand = z.infer<typeof PushLevelCommand>;

/** The game is open on screen (true) or was hidden/closed (false). While open, no push is sent. */
export const PresenceCommand = z.strictObject({ active: z.boolean() });
export type PresenceCommand = z.infer<typeof PresenceCommand>;

export const CreateRoomCommand = z.strictObject({ name: name(ROOM.nameMin, ROOM.nameMax) });
export type CreateRoomCommand = z.infer<typeof CreateRoomCommand>;

/** Accepts a typed code or a pasted invite link. */
export const JoinRoomCommand = z.strictObject({
  code: z
    .string()
    .max(300)
    .transform(normalizeInviteCode)
    .refine(isInviteCode, { message: 'invalid invite code' }),
});
export type JoinRoomCommand = z.infer<typeof JoinRoomCommand>;

export const JoinSeasonCommand = z.object({ kingdomName: name(KINGDOM_NAME_MIN, KINGDOM_NAME_MAX) });
export type JoinSeasonCommand = z.infer<typeof JoinSeasonCommand>;

/** v2 build commands (step 4). A site or slot is addressed by its region and its position in the card. */
export const BuildSiteCommand = z.strictObject({
  regionId: z.string().uuid(),
  position: z.number().int().min(0).max(4),
});
export type BuildSiteCommand = z.infer<typeof BuildSiteCommand>;
export const BuildSlotCommand = z.strictObject({
  regionId: z.string().uuid(),
  position: z.number().int().min(0).max(3),
  building: z.enum(SLOT_BUILDINGS),
});
export type BuildSlotCommand = z.infer<typeof BuildSlotCommand>;
export const DemolishSlotCommand = z.strictObject({
  regionId: z.string().uuid(),
  position: z.number().int().min(0).max(3),
});
export type DemolishSlotCommand = z.infer<typeof DemolishSlotCommand>;
export const UpgradeCommand = z.strictObject({
  regionId: z.string().uuid(),
  target: z.enum(['site', 'slot']),
  position: z.number().int().min(0).max(4),
});
export type UpgradeCommand = z.infer<typeof UpgradeCommand>;

export const TrainCommand = z.object({
  unit: z.string().min(1).max(40),
  count: z.number().int().min(1).max(10_000),
});
export type TrainCommand = z.infer<typeof TrainCommand>;

/** Gold market: buy or sell `quantity` bundles of one resource (rules in `market/market.ts`). */
export const MarketTradeCommand = z.strictObject({
  resource: z.enum(MARKET_RESOURCES),
  side: z.enum(['buy', 'sell']),
  quantity: z.number().int().min(1).max(MARKET.maxQuantity),
  /** Buying: the total shown on the button. The server refuses if the price has risen above it since. */
  maxGold: z.number().int().min(0).optional(),
});
export type MarketTradeCommand = z.infer<typeof MarketTradeCommand>;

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

// Older clients can still send the former orders object. Only the stance is read.
export const RegionFieldCommand = z.object({
  stance: z.enum(FIELD_STANCES),
});
export type RegionFieldCommand = z.infer<typeof RegionFieldCommand>;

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
  'expedition_changed',
  'not_found',
  'profile_required',
  'season_closed',
  'season_over',
  'season_not_ended',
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
  'demolish_under_attack',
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
  'garrison_full',
  'army_too_big',
  'ambush_not_allowed',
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
  'agreement_unavailable',
  'agreement_terms',
  'agreement_funds',
  'defensive_alliance_limit',
  'full_alliance_limit',
  'pact_unavailable',
  'pact_hostilities',
  'pact_partner_cannot_pay',
  'pact_confirmation_required',
  'trade_limit',
  'trade_unavailable',
  'trade_maker_cannot_pay',
  'scout_border_only',
  'scout_cooldown',
  'shield_already_active',
  'shield_spent',
  'shield_armies_marching',
  'shield_inactive',
  'own_shield_active',
  'target_shield_active',
  'market_storage_full',
  'market_bad_quantity',
  'market_price_changed',
  'landmark_sealed',
  'beast_gone',
  'beast_wait',
  'era_peace',
  'landmark_power_unavailable',
  'market_not_enough_gold',
  'market_not_enough_resource',
  'market_resource_full',
  'market_gold_full',
  'caravan_after_season',
  'army_not_marching',
  'drop_not_on_route',
  'drop_not_yours',
  'order_finished',
  'trade_receiver_full',
  'pact_renewal_unavailable',
  'room_not_found',
  'room_full',
  'season_already_started',
  'room_too_small',
  'room_season_running',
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
  'site_not_built',
  'slot_taken',
  'building_once_per_region',
  'region_not_found',
  'not_your_region',
  'no_barracks',
  'unit_locked',
  'batch_too_big',
  'no_road',
  'bad_units',
  'campaign_unavailable',
  'aid_requires_alliance',
  'aid_taken',
  'aid_too_late',
  'aid_pact_with_target',
  'aid_target',
  'aid_unavailable',
  'not_enough_troops',
  'too_many_moves',
  'formation_too_many_squads',
  'formation_board_full',
  'formation_bad_cell',
  'formation_bad_size',
  'formation_not_enough_troops',
  'formation_bad_piece',
  'formation_bad_placement',
  'not_combat_v5',
  'not_combat_v6',
  'upgrade_in_progress',
  'formation_empty',
  'template_limit',
  'template_name_taken',
  'own_region_target',
  'neutral_occupy_only',
  'capital_raid_only',
  'raid_action_required',
  'burn_target_required',
  'burn_target_missing',
  'too_many_armies',
  'attack_template_not_found',
  'army_not_returning',
  'army_already_sent',
  'army_not_recallable',
  'clash_pending',
  'bad_days',
  'bad_speed',
  'bad_truce',
  'bad_combat_v2',
  'bad_combat_v3',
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

/** v2 training and garrison commands (step 7). */
export const TrainBatchCommand = z.strictObject({
  regionId: z.string().uuid(),
  unit: z.enum(ALL_STORED_UNITS),
  count: z.number().int().min(1).max(500),
});
export type TrainBatchCommand = z.infer<typeof TrainBatchCommand>;

/** Combat V6: raise a unit type's kingdom-wide level by one. */
export const UpgradeUnitCommand = z.strictObject({ unit: z.enum(V6_UNITS) });
export type UpgradeUnitCommand = z.infer<typeof UpgradeUnitCommand>;

/** Any stored unit id; the server refuses the ids that do not belong to the season's ruleset. */
const ArmyCountsCommand = z.record(z.enum(ALL_STORED_UNITS), z.number().int().min(0).max(2147483647));
export const MoveTroopsCommand = z.strictObject({
  fromRegionId: z.string().uuid(),
  toRegionId: z.string().uuid(),
  units: ArmyCountsCommand,
});
export type MoveTroopsCommand = z.infer<typeof MoveTroopsCommand>;
export const MoveArmyCommand = z.strictObject({ targetRegionId: z.string().uuid() });
export const SplitArmyCommand = z.strictObject({ units: ArmyCountsCommand });
export const MergeArmyCommand = z.strictObject({ sourceArmyId: z.string().uuid() });
export const RenameArmyCommand = z.strictObject({ name: z.string().max(256) });

/** Select troops from any owned region to march against a target. */
export const StartMarchCommand = z.strictObject({
  campaignId: z.string().uuid().optional(),
  fromRegionId: z.string().uuid(),
  targetRegionId: z.string().uuid(),
  /** The pact displayed in the march sheet, or null if the preview found none. */
  previewPactId: z.string().uuid().nullable().optional(),
  units: z.record(z.enum(ALL_STORED_UNITS), z.number().int().min(0).max(100000)),
  goal: z.enum(['occupy', 'raid']),
  /** Raid only: loot the stockpile, or burn one building down a level. */
  raidAction: z.enum(['loot', 'burn']).optional(),
  /** Burn only: which site or slot (position in the region card). */
  burnTarget: z
    .strictObject({ type: z.enum(['site', 'slot']), position: z.number().int().min(0).max(4) })
    .optional(),
  /** The attack formation: an attack template, or up to 8 squads (<= 100 soldiers) in own deploy frame. */
  formation: z
    .union([
      z.strictObject({ templateId: z.string().uuid() }),
      z.strictObject({ squads: z.array(FormationSquadRanksSchema).max(FORMATION_V6.maxSquads) }),
    ])
    .optional(),
  /** Seasons with a battle kit: the buff and the paid preparation. Left out = the first buff and no preparation. */
  kit: MarchKitSchema.optional(),
});
export type StartMarchCommand = z.infer<typeof StartMarchCommand>;
export const AttackArmyCommand = StartMarchCommand.omit({ fromRegionId: true, units: true }).extend({
  redirect: z.literal(true).optional(),
});
export type AttackArmyCommand = z.infer<typeof AttackArmyCommand>;

/** Before sending: the road and the arrival time for these units (nothing is written). */
export const PreviewMarchCommand = StartMarchCommand.pick({
  fromRegionId: true,
  targetRegionId: true,
  units: true,
});
export const PreviewArmyAttackCommand = AttackArmyCommand.pick({ targetRegionId: true, redirect: true });
export type PreviewMarchCommand = z.infer<typeof PreviewMarchCommand>;

/** The castle's holder picks the day's power (landmark seasons). */
export const CastlePowerCommand = z.object({ power: z.enum(CASTLE_POWERS) });
