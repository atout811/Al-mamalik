import type {
  assault,
  AssaultEnd,
  CampEnd,
  CampOpening,
  CampOrdersCommand,
  OpenCampCommand,
  SendExpeditionCommand,
  AssaultOpening,
  AssaultStartCommand,
  DenOpening,
  WaitingOrdersCommand,
  DefencePlansView,
  MessagePage,
  MessageThreadsView,
  PrivateMessage,
  SendMessageCommand,
  BookOfKingsView,
  CastlePower,
  BeastFinishCommand,
  BeastOpening,
  BeastStartCommand,
  CorridorEnd,
  CorridorOpening,
  CorridorOrdersCommand,
  OpenCorridorCommand,
  RegionKit,
  RegionKitCommand,
  NextSeasonVotes,
  PushLevel,
  MarchDrag,
  MarchLeg,
  ApiErrorCode,
  RefusalDetails,
  PactAction,
  ProposePactCommand,
  RequestAidCommand,
  ProposeAgreementCommand,
  RespondAgreementCommand,
  DispatchAidCommand,
  ScoutReport,
  FormationTemplateViewRanks,
} from '@mamalik/shared';
import { supabase } from './supabase.ts';
import { PLAYTEST_CLIENT, playtestToken } from './playtest.ts';

const BASE = PLAYTEST_CLIENT ? '/api' : ((import.meta.env['VITE_API_URL'] as string | undefined) ?? '/api');

export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode | 'internal' | 'network',
    readonly details?: RefusalDetails,
  ) {
    super(code);
  }
}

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
  const json = (await res.json().catch(() => ({}))) as { error?: ApiErrorCode; details?: RefusalDetails };
  if (!res.ok) throw new ApiRequestError(res.status, json.error ?? 'internal', json.details);
  return json as T;
}

/**
 * Tells the server whether the game is on screen, so it holds back push notifications meanwhile.
 * Silent: skipped when logged out, never throws, and survives the page closing (keepalive).
 */
async function reportPresence(active: boolean): Promise<void> {
  const token = playtestToken ?? (await supabase?.auth.getSession())?.data.session?.access_token;
  if (!token) return;
  await fetch(`${BASE}/presence`, {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ active }),
    keepalive: true,
  }).catch(() => undefined);
}

export const getPlaytestClock = () =>
  request<{ gameNow: number; speed: number; paused: boolean }>('GET', '/dev/clock');

export interface Me {
  player: { id: string; displayName: string } | null;
  email: string | null;
  kingdoms: { id: string; seasonId: string; name: string }[];
}

export type RoomSeasonStatus = 'lobby' | 'active' | 'ended';

export interface RoomSummary {
  id: string;
  name: string;
  isOwner: boolean;
  memberCount: number;
  season: { number: number; status: RoomSeasonStatus } | null;
}

export interface RoomLobby {
  id: string;
  name: string;
  inviteCode: string;
  isOwner: boolean;
  members: { playerId: string; name: string; color: number; role: 'owner' | 'member'; isMe: boolean }[];
  season: {
    id: string;
    number: number;
    status: RoomSeasonStatus;
    startsAt: number | null;
    endsAt: number | null;
    myKingdomId: string | null;
    /** Absent from an older server: a normal season. */
    settings?: { days: number; speed: number; truce: boolean; paced?: true };
    /** Combat V2 test ruleset (cohesion). Absent: the normal rules. */
    combatV2?: true;
    /** Combat V3 ruleset (heavy cavalry, abilities, synergies). Absent: not V3. */
    combatV3?: true;
    /** Combat V4 ruleset (continuous combat, open reserves). */
    combatV4?: true;
    combatV5?: true;
    combatV6?: true;
  } | null;
  minPlayers: number;
  maxMembers: number;
}

export interface InvitePreview {
  name: string;
  ownerName: string;
  memberCount: number;
  maxMembers: number;
  started: boolean;
  alreadyMember: boolean;
}

/** Step-2 placeholder map of a running season (step 3 replaces it). */
import type {
  BattleReplayView,
  InboxView,
  JournalData,
  KingdomEconomyView,
  MarketTradeCommand,
  MarketView,
  SeasonMapView,
  SimCounts,
  StoredUnitId,
  StartMarchCommand,
  AttackArmyCommand,
  SlotBuilding,
} from '@mamalik/shared';

/** One row of `GET /rooms/:id/battles`. */
export interface BattleListItem {
  id: string;
  kind: 'march' | 'training';
  regionName: string | null;
  role: 'attacker' | 'defender';
  opponentName: string | null;
  won: boolean;
  foughtAt: number;
}
export type { SeasonMapView };

export interface SeasonSummary {
  id: string;
  name: string;
  status: 'pending' | 'active' | 'ended';
  startsAt: number;
  endsAt: number;
  maxPlayers: number;
  playerCount: number;
  myKingdomId: string | null;
  myKingdomName: string | null;
  joinOpen: boolean;
}

export interface JournalEntry extends JournalData {
  id: string;
  day: string;
  publishedAt: number;
  /** The WhatsApp text as the server wrote it. The client rebuilds it with its own link base to copy. */
  text: string;
}

export function shareUrl(token: string): string {
  const origin = typeof location !== 'undefined' ? location.origin : '';
  return `${origin}/?share=${encodeURIComponent(token)}`;
}

let roomsInFlight: Promise<{ rooms: RoomSummary[] }> | null = null;

const realApi = {
  beastStart: (roomId: string, body: BeastStartCommand) =>
    request<BeastOpening>('POST', `/rooms/${roomId}/beast/start`, body),
  beastFinish: (roomId: string, body: BeastFinishCommand) =>
    request<{ damage: number; left: number; slain: boolean }>('POST', `/rooms/${roomId}/beast/finish`, body),
  startCorridor: (roomId: string, body: OpenCorridorCommand) =>
    request<CorridorOpening>('POST', `/rooms/${roomId}/corridors/start`, body),
  saveCorridor: (roomId: string, body: CorridorOrdersCommand) =>
    request<{ saved: number }>('POST', `/rooms/${roomId}/corridors/orders`, body),
  finishCorridor: (roomId: string, body: CorridorOrdersCommand) =>
    request<CorridorEnd>('POST', `/rooms/${roomId}/corridors/finish`, body),
  startAssault: (roomId: string, body: AssaultStartCommand) =>
    request<AssaultOpening | DenOpening>('POST', `/rooms/${roomId}/assaults/start`, body),
  saveAssault: (roomId: string, body: WaitingOrdersCommand) =>
    request<{ saved: number }>('POST', `/rooms/${roomId}/assaults/orders`, body),
  finishAssault: (roomId: string, body: WaitingOrdersCommand) =>
    request<AssaultEnd>('POST', `/rooms/${roomId}/assaults/finish`, body),
  startCamp: (roomId: string, body: OpenCampCommand) =>
    request<CampOpening>('POST', `/rooms/${roomId}/camps/start`, body),
  saveCamp: (roomId: string, body: CampOrdersCommand) =>
    request<{ saved: number }>('POST', `/rooms/${roomId}/camps/orders`, body),
  sendExpedition: (roomId: string, body: SendExpeditionCommand) =>
    request<unknown>('POST', `/rooms/${roomId}/expedition`, body),
  finishCamp: (roomId: string, body: CampOrdersCommand) =>
    request<CampEnd>('POST', `/rooms/${roomId}/camps/finish`, body),
  openChest: (roomId: string, chestId: string) =>
    request<unknown>('POST', `/rooms/${roomId}/chests/${chestId}/open`, {}),
  defence: (roomId: string) => request<DefencePlansView>('GET', `/rooms/${roomId}/defence`),
  saveDefence: (roomId: string, body: { regionId: string | null; plan: assault.Plan | null }) =>
    request<DefencePlansView>('PUT', `/rooms/${roomId}/defence`, body),
  regionKit: (roomId: string, body: RegionKitCommand) =>
    request<{ kit: RegionKit }>('POST', `/rooms/${roomId}/region-kit`, body),
  me: () => request<Me>('GET', '/me'),
  rooms: () => {
    if (!roomsInFlight) {
      roomsInFlight = request<{ rooms: RoomSummary[] }>('GET', '/rooms').finally(() => {
        roomsInFlight = null;
      });
    }
    return roomsInFlight;
  },
  room: (roomId: string) => request<{ room: RoomLobby }>('GET', `/rooms/${roomId}`),
  createRoom: (name: string) => request<{ room: RoomLobby }>('POST', '/rooms', { name }),
  invitePreview: (code: string) =>
    request<{ invite: InvitePreview }>('GET', `/rooms/invite/${encodeURIComponent(code)}`),
  joinRoom: (code: string) => request<{ room: RoomLobby }>('POST', '/rooms/join', { code }),
  leaveRoom: (roomId: string) => request<unknown>('POST', `/rooms/${roomId}/leave`),
  startRoomSeason: (roomId: string) => request<{ room: RoomLobby }>('POST', `/rooms/${roomId}/start`),
  openNextSeason: (roomId: string) => request<{ room: RoomLobby }>('POST', `/rooms/${roomId}/seasons`),
  bookOfKings: (roomId: string) => request<{ book: BookOfKingsView }>('GET', `/rooms/${roomId}/history`),
  voteNextSeason: (roomId: string) =>
    request<{ votes: NextSeasonVotes }>('POST', `/rooms/${roomId}/next-vote`),
  roomSettings: (
    roomId: string,
    body: { days?: number; speed?: number; truce?: boolean; combatV6?: boolean },
  ) => request<{ room: RoomLobby }>('POST', `/rooms/${roomId}/settings`, body),
  roomMap: (roomId: string) =>
    request<{ map: SeasonMapView; serverNow: number }>('GET', `/rooms/${roomId}/map`),
  buildSite: (roomId: string, body: { regionId: string; position: number }) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>('POST', `/rooms/${roomId}/build/site`, body),
  buildSlot: (roomId: string, body: { regionId: string; position: number; building: SlotBuilding }) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>('POST', `/rooms/${roomId}/build/slot`, body),
  upgradeBuild: (roomId: string, body: { regionId: string; target: 'site' | 'slot'; position: number }) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>(
      'POST',
      `/rooms/${roomId}/build/upgrade`,
      body,
    ),
  demolishSlot: (roomId: string, body: { regionId: string; position: number }) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>(
      'POST',
      `/rooms/${roomId}/build/demolish`,
      body,
    ),
  cancelRoomBuild: (roomId: string, entryId: string) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>(
      'POST',
      `/rooms/${roomId}/build/${entryId}/cancel`,
    ),
  market: (roomId: string) =>
    request<{ market: MarketView; economy: KingdomEconomyView; serverNow: number }>(
      'GET',
      `/rooms/${roomId}/market`,
    ),
  marketTrade: (roomId: string, body: MarketTradeCommand) =>
    request<{ market: MarketView; economy: KingdomEconomyView; serverNow: number }>(
      'POST',
      `/rooms/${roomId}/market/trade`,
      body,
    ),
  trainUnits: (roomId: string, body: { regionId: string; unit: StoredUnitId; count: number }) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>('POST', `/rooms/${roomId}/train`, body),
  cancelTrain: (roomId: string, entryId: string) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>(
      'POST',
      `/rooms/${roomId}/train/${entryId}/cancel`,
    ),
  /** Move chosen troops between connected owned regions. */
  moveTroops: (roomId: string, body: { fromRegionId: string; toRegionId: string; units: SimCounts }) =>
    request<{
      economy: KingdomEconomyView;
      serverNow: number;
      move?: { armyId: string; path: string[]; departsAt: number; arrivesAt: number };
    }>('POST', `/rooms/${roomId}/troops/move`, body),
  /** Soldiers walk in from inside on their own, or not. */
  setRefill: (roomId: string, regionId: string, on: boolean) =>
    request<{ on: boolean }>('POST', `/rooms/${roomId}/regions/${regionId}/refill`, { on }),
  /** Free armies (v2.1): orders for one standing army. */
  moveArmy: (roomId: string, armyId: string, targetRegionId: string) =>
    request<{ armyId: string; path: string[]; departsAt: number; arrivesAt: number }>(
      'POST',
      `/rooms/${roomId}/armies/${armyId}/move`,
      { targetRegionId },
    ),
  splitArmy: (roomId: string, armyId: string, units: SimCounts) =>
    request<{ armyId: string }>('POST', `/rooms/${roomId}/armies/${armyId}/split`, { units }),
  mergeArmies: (roomId: string, armyId: string, sourceArmyId: string) =>
    request<{ armyId: string }>('POST', `/rooms/${roomId}/armies/${armyId}/merge`, { sourceArmyId }),
  renameArmy: (roomId: string, armyId: string, name: string) =>
    request<{ armyId: string; name: string }>('POST', `/rooms/${roomId}/armies/${armyId}/rename`, { name }),
  previewReturnRedirect: (roomId: string, armyId: string, targetRegionId: string) =>
    request<{ path: string[]; arrivesAt: number }>(
      'POST',
      `/rooms/${roomId}/armies/${armyId}/redirect/preview`,
      { targetRegionId },
    ),
  redirectReturn: (roomId: string, armyId: string, targetRegionId: string) =>
    request<{ economy: KingdomEconomyView; serverNow: number; move?: { path: string[]; arrivesAt: number } }>(
      'POST',
      `/rooms/${roomId}/armies/${armyId}/redirect`,
      { targetRegionId },
    ),
  previewArmyAttack: (roomId: string, armyId: string, targetRegionId: string, redirect?: true) =>
    request<{
      preview: {
        path: string[];
        arrivesAt: number;
        truceHours: number;
        slow?: MarchDrag;
        legs?: MarchLeg[];
        pactPartner?: string;
        pactId?: string;
        targetIsCore?: true;
      };
    }>('POST', `/rooms/${roomId}/armies/${armyId}/attack/preview`, { targetRegionId, redirect }),
  armyAttack: (roomId: string, armyId: string, body: AttackArmyCommand) =>
    request<{ economy: KingdomEconomyView; serverNow: number; army?: { armyId: string; arrivesAt: number } }>(
      'POST',
      `/rooms/${roomId}/armies/${armyId}/attack`,
      body,
    ),
  previewMarch: (roomId: string, body: { fromRegionId: string; targetRegionId: string; units: SimCounts }) =>
    request<{
      preview: {
        path: string[];
        arrivesAt: number;
        truceHours: number;
        slow?: MarchDrag;
        legs?: MarchLeg[];
        pactPartner?: string;
        pactId?: string;
        targetIsCore?: true;
      };
    }>('POST', `/rooms/${roomId}/armies/preview`, body),
  startMarch: (roomId: string, body: StartMarchCommand) =>
    request<{ economy: KingdomEconomyView; serverNow: number; army?: { armyId: string; arrivesAt: number } }>(
      'POST',
      `/rooms/${roomId}/armies`,
      body,
    ),
  recallArmy: (roomId: string, armyId: string) =>
    request<{ economy: KingdomEconomyView; serverNow: number; arrivesAt?: number }>(
      'POST',
      `/rooms/${roomId}/armies/${armyId}/recall`,
    ),
  formationTemplates: (roomId: string) =>
    request<{ templates: FormationTemplateViewRanks[] }>('GET', `/rooms/${roomId}/formation-templates`),
  saveProfile: (displayName: string) => request<{ player: Me['player'] }>('PUT', '/me', { displayName }),
  pushKey: () => request<{ publicKey: string | null }>('GET', '/push/key'),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<unknown>('PUT', '/push/subscription', sub),
  pushUnsubscribe: (endpoint: string) => request<unknown>('DELETE', '/push/subscription', { endpoint }),
  pushLevel: () => request<{ level: PushLevel }>('GET', '/push/level'),
  setPushLevel: (level: PushLevel) => request<unknown>('PUT', '/push/level', { level }),
  presence: reportPresence,
  seasons: () =>
    request<{ seasons: SeasonSummary[]; serverNow: number; seasonAdmin: boolean }>('GET', '/seasons'),
  startSeason: (seasonId: string) => request<{ result: string }>('POST', `/admin/seasons/${seasonId}/start`),
  join: (seasonId: string, kingdomName: string) =>
    request<{ kingdomId: string; pending: boolean }>('POST', `/seasons/${seasonId}/join`, { kingdomName }),
  roomJournals: (roomId: string) =>
    request<{ journals: JournalEntry[]; serverNow: number }>('GET', `/rooms/${roomId}/journals`),
  roomInbox: (roomId: string) => request<{ inbox: InboxView }>('GET', `/rooms/${roomId}/inbox`),
  messageThreads: (roomId: string) =>
    request<{ messages: MessageThreadsView }>('GET', `/rooms/${roomId}/messages`),
  messagePage: (roomId: string, kingdomId: string, before?: number) =>
    request<{ page: MessagePage }>(
      'GET',
      `/rooms/${roomId}/messages/${kingdomId}${before ? `?before=${before}` : ''}`,
    ),
  sendMessage: (roomId: string, kingdomId: string, command: SendMessageCommand) =>
    request<{ message: PrivateMessage }>('POST', `/rooms/${roomId}/messages/${kingdomId}`, command),
  readMessages: (roomId: string, kingdomId: string, upTo: number) =>
    request<{ messages: MessageThreadsView }>('POST', `/rooms/${roomId}/messages/${kingdomId}/read`, {
      upTo,
    }),
  changeShield: (roomId: string, action: 'activate' | 'end') =>
    request('POST', `/rooms/${roomId}/shield`, { action }),
  chooseCastlePower: (roomId: string, power: CastlePower) =>
    request<{ economy: KingdomEconomyView; serverNow: number }>('POST', `/rooms/${roomId}/landmarks/power`, {
      power,
    }),
  sendRoomScout: (roomId: string, regionId: string) =>
    request<{ report: ScoutReport }>('POST', `/rooms/${roomId}/scout`, { regionId }),
  offerRoomPact: (roomId: string, body: ProposePactCommand) =>
    request('POST', `/rooms/${roomId}/pacts`, body),
  proposeRoomAgreement: (roomId: string, body: ProposeAgreementCommand) =>
    request('POST', '/rooms/' + roomId + '/agreements', body),
  respondToRoomAgreement: (roomId: string, agreementId: string, body: RespondAgreementCommand) =>
    request('POST', '/rooms/' + roomId + '/agreements/' + agreementId, body),
  shareRoomScout: (roomId: string, regionId: string, recipientId: string) =>
    request('POST', '/rooms/' + roomId + '/scout/share', { regionId, recipientId }),
  requestRoomAid: (id: string, body: RequestAidCommand) =>
    request('POST', '/rooms/' + id + '/aid/request', body),
  dispatchRoomAid: (id: string, body: DispatchAidCommand) =>
    request('POST', '/rooms/' + id + '/aid/dispatch', body),
  withdrawRoomAid: (roomId: string, aidId: string) =>
    request('POST', `/rooms/${roomId}/aid/${aidId}/withdraw`, {}),
  actOnRoomPact: (roomId: string, pactId: string, action: PactAction) =>
    request('POST', `/rooms/${roomId}/pacts/${pactId}`, { action }),
  markInboxSeen: (roomId: string, ids?: string[]) =>
    request<{ inbox: InboxView }>('POST', `/rooms/${roomId}/inbox/seen`, ids ? { ids } : {}),
  replay: (battleId: string) => request<{ battle: BattleReplayView }>('GET', `/battles/${battleId}`),
  sharedReplay: (token: string) => request<{ battle: BattleReplayView }>('GET', `/shared/${token}`),
  roomBattles: (roomId: string) => request<{ battles: BattleListItem[] }>('GET', `/rooms/${roomId}/battles`),
  shareBattle: (battleId: string) => request<{ token: string }>('POST', `/battles/${battleId}/share`),
  unshareBattle: (battleId: string) => request<unknown>('DELETE', `/battles/${battleId}/share`),
};

export const api = realApi;
