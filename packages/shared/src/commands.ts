/**
 * Shapes of the commands the client sends (architecture rule 1). The server parses every request
 * body with these; the client uses them to validate forms before sending.
 */
import { z } from 'zod';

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
});
export type BuildCommand = z.infer<typeof BuildCommand>;

export const TrainCommand = z.object({
  unit: z.string().min(1).max(40),
  count: z.number().int().min(1).max(10_000),
});
export type TrainCommand = z.infer<typeof TrainCommand>;

export const MarchCommand = z.object({
  fromRegionId: z.string().uuid(),
  targetRegionId: z.string().uuid(),
  units: z.record(z.string().max(40), z.number().int().min(0).max(100_000)),
});
export type MarchCommand = z.infer<typeof MarchCommand>;

/** Error codes the API returns in `{ error }`. The client maps them to Arabic messages. */
export const API_ERRORS = [
  'unauthorized',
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
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];
