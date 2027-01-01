/**
 * Tactical Ranks formation & unit-level API calls. Same URLs as earlier rulesets; payloads carry
 * Tactical Ranks squads (`RanksFormationSquad[]` in the side's own 400×540 deploy frame).
 */
import type {
  ArmyFormationViewRanks,
  FormationTemplateViewRanks,
  KingdomEconomyView,
  PickSkillCommand,
  RanksFormationSquad,
  RegionFormationViewRanks,
  SkillPicks,
  V6Unit,
  MarchKit,
} from '@mamalik/shared';
import { ApiRequestError } from '../api.ts';
import { PLAYTEST_CLIENT, playtestToken } from '../playtest.ts';
import { supabase } from '../supabase.ts';

const BASE = PLAYTEST_CLIENT ? '/api' : ((import.meta.env['VITE_API_URL'] as string | undefined) ?? '/api');

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = playtestToken ?? (await supabase?.auth.getSession())?.data.session?.access_token;
  const headers: Record<string, string> = {};
  if (token) headers['authorization'] = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiRequestError(0, 'network');
  }
  const json = (await res.json().catch(() => ({}))) as {
    error?: ConstructorParameters<typeof ApiRequestError>[1];
    details?: ConstructorParameters<typeof ApiRequestError>[2];
  };
  if (!res.ok) throw new ApiRequestError(res.status, json.error ?? 'internal', json.details);
  return json as T;
}

export interface PreviewV6Answer {
  readonly games: number;
  readonly winPct: number;
  readonly terrain: string;
  readonly enemyEstimated: boolean;
  readonly avgSurvivors: { readonly mine: number; readonly enemy: number };
}

export interface PreviewV6Body {
  mine: { regionId?: string; armyId?: string; squads?: readonly RanksFormationSquad[] };
  against: { comp?: Record<string, number>; scoutedRegionId?: string };
  terrain?: string;
  kit?: MarchKit;
  seeds?: number;
}

export const v6api = {
  regionFormation: (roomId: string, regionId: string) =>
    request<{ formation: RegionFormationViewRanks }>('GET', `/rooms/${roomId}/regions/${regionId}/formation`),
  saveFormation: (roomId: string, regionId: string, squads: readonly RanksFormationSquad[]) =>
    request<{ formation: RegionFormationViewRanks }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation`,
      {
        squads,
      },
    ),
  linkFormation: (roomId: string, regionId: string, templateId: string | null) =>
    request<{ formation: RegionFormationViewRanks }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation/template`,
      { templateId },
    ),
  armyFormation: (roomId: string, armyId: string) =>
    request<{ formation: ArmyFormationViewRanks }>('GET', `/rooms/${roomId}/armies/${armyId}/formation`),
  saveArmyFormation: (roomId: string, armyId: string, squads: readonly RanksFormationSquad[]) =>
    request<{ formation: ArmyFormationViewRanks }>('PUT', `/rooms/${roomId}/armies/${armyId}/formation`, {
      squads,
    }),
  templates: (roomId: string) =>
    request<{ templates: FormationTemplateViewRanks[] }>('GET', `/rooms/${roomId}/formation-templates`),
  createTemplate: (
    roomId: string,
    body: {
      name: string;
      squads: readonly RanksFormationSquad[];
      kind?: 'defence' | 'attack';
      isDefault?: boolean;
    },
  ) =>
    request<{ id: string; templates: FormationTemplateViewRanks[] }>(
      'POST',
      `/rooms/${roomId}/formation-templates`,
      body,
    ),
  updateTemplate: (
    roomId: string,
    templateId: string,
    body: { name?: string; isDefault?: boolean; squads?: readonly RanksFormationSquad[] },
  ) =>
    request<{ templates: FormationTemplateViewRanks[] }>(
      'PATCH',
      `/rooms/${roomId}/formation-templates/${templateId}`,
      body,
    ),
  deleteTemplate: (roomId: string, templateId: string) =>
    request<{ templates: FormationTemplateViewRanks[] }>(
      'DELETE',
      `/rooms/${roomId}/formation-templates/${templateId}`,
    ),
  /** Kingdom-wide unit levels (1 to 4); a type missing from the answer is level 1. */
  levels: (roomId: string) =>
    request<{
      levels: Partial<Record<V6Unit, number>>;
      upgrade?: { unit: string; toLevel: number; completesAt: string } | null;
    }>('GET', `/rooms/${roomId}/units/levels`),
  /** Starts the next level of one type (one upgrade runs at a time per kingdom). */
  upgrade: (roomId: string, unit: V6Unit) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>('POST', `/rooms/${roomId}/units/upgrade`, {
      unit,
    }),
  /** One of a character's two skills, for the rest of the season. */
  skill: (roomId: string, body: PickSkillCommand) =>
    request<{ skills: SkillPicks[] }>('POST', `/rooms/${roomId}/units/skill`, body),
  /** Read-only: win % of my SAVED formation (or an unsaved attack draft sent inline) over throwaway seeds. */
  preview: (roomId: string, body: PreviewV6Body) =>
    request<{ preview: PreviewV6Answer }>('POST', `/rooms/${roomId}/preview-v6`, body),
};
