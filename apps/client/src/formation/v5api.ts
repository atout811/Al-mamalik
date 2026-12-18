/**
 * Combat V5 calls: formations on the fine-cell arena, the arena itself, and the lobby's ruleset switch. They
 * share the shapes of the V4 routes (same URLs), only the bodies differ, so they live here and `api.ts` stays
 * untouched. The fetch helper repeats `api.ts`'s: bearer token (Supabase or playtest), JSON in and out, the
 * server's `error` code on failure.
 */
import type {
  ArmyFormationViewV5,
  FormationCellV5,
  FormationTemplateViewV5,
  FortPieceCellV5,
  RegionFormationViewV5,
  SimV5Arena,
  TemplateCellV5,
} from '@mamalik/shared';
import { ApiRequestError, type RoomLobby } from '../api.ts';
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

export type RoomRulesPatch = {
  days?: number;
  speed?: number;
  truce?: boolean;
  combatV2?: boolean;
  combatV3?: boolean;
  combatV4?: boolean;
  combatV5?: boolean;
  combatV6?: boolean;
};

export const v5api = {
  /** Lobby settings including the V4 / V5 rulesets (the server makes the rulesets exclusive). */
  roomSettings: (roomId: string, body: RoomRulesPatch) =>
    request<{ room: RoomLobby }>('POST', `/rooms/${roomId}/settings`, body),

  regionFormation: (roomId: string, regionId: string) =>
    request<{ formation: RegionFormationViewV5 }>('GET', `/rooms/${roomId}/regions/${regionId}/formation`),
  saveFormation: (
    roomId: string,
    regionId: string,
    body: { cells: readonly FormationCellV5[]; fortPieces: readonly FortPieceCellV5[] },
  ) =>
    request<{ formation: RegionFormationViewV5 }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation`,
      body,
    ),
  linkFormation: (
    roomId: string,
    regionId: string,
    body: { templateId: string | null; fortPieces?: readonly FortPieceCellV5[] },
  ) =>
    request<{ formation: RegionFormationViewV5 }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation/template`,
      body,
    ),
  /** The arena a battle in this region is fought on (mine, or one I have seen). */
  regionArena: (roomId: string, regionId: string) =>
    request<{ regionId: string; arena: SimV5Arena }>('GET', `/rooms/${roomId}/regions/${regionId}/arena`),

  armyFormation: (roomId: string, armyId: string) =>
    request<{ formation: ArmyFormationViewV5 }>('GET', `/rooms/${roomId}/armies/${armyId}/formation`),
  saveArmyFormation: (roomId: string, armyId: string, cells: readonly FormationCellV5[]) =>
    request<{ formation: ArmyFormationViewV5 }>('PUT', `/rooms/${roomId}/armies/${armyId}/formation`, {
      cells,
    }),

  templates: (roomId: string) =>
    request<{ templates: FormationTemplateViewV5[] }>('GET', `/rooms/${roomId}/formation-templates`),
  createTemplate: (
    roomId: string,
    body: {
      name: string;
      cells: readonly TemplateCellV5[];
      isDefault?: boolean;
      kind?: 'defence' | 'attack';
    },
  ) =>
    request<{ id: string; templates: FormationTemplateViewV5[] }>(
      'POST',
      `/rooms/${roomId}/formation-templates`,
      body,
    ),
  updateTemplate: (
    roomId: string,
    templateId: string,
    body: { name?: string; isDefault?: boolean; cells?: readonly TemplateCellV5[] },
  ) =>
    request<{ templates: FormationTemplateViewV5[] }>(
      'PATCH',
      `/rooms/${roomId}/formation-templates/${templateId}`,
      body,
    ),
  deleteTemplate: (roomId: string, templateId: string) =>
    request<{ templates: FormationTemplateViewV5[] }>(
      'DELETE',
      `/rooms/${roomId}/formation-templates/${templateId}`,
    ),
};
