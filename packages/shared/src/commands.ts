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

export const JoinSeasonCommand = z.object({ kingdomName: name(KINGDOM_NAME_MIN, KINGDOM_NAME_MAX) });
export type JoinSeasonCommand = z.infer<typeof JoinSeasonCommand>;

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
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];
