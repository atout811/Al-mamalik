/**
 * Combat V6 calls for the formation editor. Same URLs as the older rulesets; the bodies are single fighters
 * (`{unit, x, y}` in the side's own deploy frame). The fetch helper repeats `v5api`'s (bearer token, JSON, the
 * server's `error` code on failure).
 */
import type {
  ArmyFormationViewV6,
  FormationFighterV6,
  FormationTemplateViewV6,
  KingdomEconomyView,
  RegionFormationViewV6,
  V6Unit,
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
  mine: { regionId?: string; armyId?: string; fighters?: readonly FormationFighterV6[] };
  against: { comp?: Record<string, number>; scoutedRegionId?: string };
  terrain?: string;
  seeds?: number;
}

export const v6api = {
  regionFormation: (roomId: string, regionId: string) =>
    request<{ formation: RegionFormationViewV6 }>('GET', `/rooms/${roomId}/regions/${regionId}/formation`),
  saveFormation: (roomId: string, regionId: string, fighters: readonly FormationFighterV6[]) =>
    request<{ formation: RegionFormationViewV6 }>('PUT', `/rooms/${roomId}/regions/${regionId}/formation`, {
      fighters,
    }),
  linkFormation: (roomId: string, regionId: string, templateId: string | null) =>
    request<{ formation: RegionFormationViewV6 }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation/template`,
      { templateId },
    ),
  armyFormation: (roomId: string, armyId: string) =>
    request<{ formation: ArmyFormationViewV6 }>('GET', `/rooms/${roomId}/armies/${armyId}/formation`),
  saveArmyFormation: (roomId: string, armyId: string, fighters: readonly FormationFighterV6[]) =>
    request<{ formation: ArmyFormationViewV6 }>('PUT', `/rooms/${roomId}/armies/${armyId}/formation`, {
      fighters,
    }),
  templates: (roomId: string) =>
    request<{ templates: FormationTemplateViewV6[] }>('GET', `/rooms/${roomId}/formation-templates`),
  createTemplate: (
    roomId: string,
    body: {
      name: string;
      fighters: readonly FormationFighterV6[];
      kind?: 'defence' | 'attack';
      isDefault?: boolean;
    },
  ) =>
    request<{ id: string; templates: FormationTemplateViewV6[] }>(
      'POST',
      `/rooms/${roomId}/formation-templates`,
      body,
    ),
  updateTemplate: (
    roomId: string,
    templateId: string,
    body: { name?: string; isDefault?: boolean; fighters?: readonly FormationFighterV6[] },
  ) =>
    request<{ templates: FormationTemplateViewV6[] }>(
      'PATCH',
      `/rooms/${roomId}/formation-templates/${templateId}`,
      body,
    ),
  deleteTemplate: (roomId: string, templateId: string) =>
    request<{ templates: FormationTemplateViewV6[] }>(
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
  /** Read-only: win % of my SAVED formation (or an unsaved attack draft sent inline) over a few throwaway seeds. */
  preview: (roomId: string, body: PreviewV6Body) =>
    request<{ preview: PreviewV6Answer }>('POST', `/rooms/${roomId}/preview-v6`, body),
};
