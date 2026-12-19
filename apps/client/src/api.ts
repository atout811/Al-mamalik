import type {
  BookOfKingsView,
  NextSeasonVotes,
  AttackPlanV2,
  AttackGoal,
  BattleLog,
  BanditLootEffect,
  SiegeLog,
  MarchDrag,
  MarchLeg,
  ApiErrorCode,
  BattleEstimate,
  RefusalDetails,
  TroopRange,
  FortEdit,
  FortKind,
  FortPiece,
  GarrisonCommand,
  DefenceRuleId,
  KingdomResources,
  UnitCounts,
  TerrainId,
  ResourceId,
  SiteKind,
  ScoreRow,
  LateGameView,
  ScoutSnapshot,
  RegionFieldOrders,
  Completion,
  ResourceBreakdown,
  Cargo,
  PoliticsView,
  RegionOwner,
  PactAction,
  ProposePactCommand,
  RequestAidCommand,
  ProposeAgreementCommand,
  ProposeCampaignCommand,
  RespondAgreementCommand,
  DispatchAidCommand,
  ScoutReport,
  RebellionCommand,
  VisibleDefence,
} from '@mamalik/shared';
import type {
  FormationCell,
  FormationTemplateView,
  FortPieceCell,
  RegionFormationView,
  TemplateCell,
} from '@mamalik/shared';
import { supabase } from './supabase.ts';
import { DEMO, demoApi } from './demo.ts';
import { PLAYTEST_CLIENT, playtestToken } from './playtest.ts';

const BASE = PLAYTEST_CLIENT ? '/api' : ((import.meta.env['VITE_API_URL'] as string | undefined) ?? '/api');

/** What a share link shows: the report fields only. `log` is a v2 SiegeLog or an M1 BattleLog. */
export interface SharedBattleView {
  regionName: string;
  attackerName: string;
  defenderName: string | null;
  result: 'attacker_won' | 'defender_won';
  captured: boolean;
  foughtAt: number;
  log: BattleLog | SiegeLog;
}

/** The link people paste: the API's /s/:token preview page, which redirects to the app. */
export const shareUrl = (token: string): string => {
  const base = BASE.startsWith('http') ? BASE : `${location.origin}${BASE}`;
  return `${base.replace(/\/+$/, '')}/s/${token}`;
};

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
    /** Combat V2 test ruleset (cohesion, catapult). Absent: the normal rules. */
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
  DummyId,
  KingdomEconomyView,
  MarketTradeCommand,
  MarketView,
  SeasonMapView,
  SimSquadInput,
  SimTerrain,
  SimCounts,
  SimUnit,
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

/** A battle running now that this kingdom may watch: its own, or a pact partner's (M5 step 7). */
export interface LiveBattleView {
  id: string;
  regionId: string;
  regionName: string;
  role: 'attacker' | 'defender' | 'ally';
  attackerName: string;
  defenderName: string | null;
  capital: boolean;
  startedAt: number;
  endsAt: number;
}

/** The log of a battle up to the game clock; the whole log and the result once it is over. */
export interface LiveBattleReply {
  battle: LiveBattleView & { done: boolean };
  tick: number;
  log: SiegeLog;
  result?: 'attacker_won' | 'defender_won';
  serverNow: number;
}

export interface KingdomView {
  id: string;
  name: string;
  season: { id: string; name: string; status: string; startsAt: number; endsAt: number };
  capitalRegionId: string | null;
  resources: KingdomResources;
  resourceBreakdown: ResourceBreakdown;
  results: Completion[];

  regions: {
    id: string;
    name: string;
    terrain: TerrainId;
    hasIron: boolean;
    fieldOrders: RegionFieldOrders | null;
    exposed?: boolean;
  }[];
  buildings: {
    regionId: string;
    type: string;
    level: number;
    /** Capital production buildings: top-left cell (null: the default layout). */
    col?: number | null;
    row?: number | null;
    /** Outside the walls: more output, but a raid can reach it (M5 step 8). */
    outsideWalls?: boolean;
    /** 0 sound, 1 damaged, 2 burned: lowers output until repaired. */
    damage?: number;
    repairUntil?: number | null;
  }[];
  militaryPopulation: number;
  armies: {
    id: string;
    status: 'stationed' | 'marching';
    regionId: string | null;
    units: Partial<Record<string, number>>;
    targetRegionId: string | null;
    departsAt: number | null;
    arrivesAt: number | null;
    returning?: boolean;
    returnStartFraction?: number;
    /** Region ids walked, while marching. */
    path: string[] | null;
  }[];
  training: {
    id: string;
    buildingType: string;
    unit: string;
    count: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    startedAt: number | null;
    completesAt: number | null;
  }[];
  liveBattles: LiveBattleView[];
  battles: {
    id: string;
    regionName: string;
    role: 'attacker' | 'defender';
    opponentName: string | null;
    result: 'attacker_won' | 'defender_won';
    captured: boolean;
    outcome?: 'captured' | 'vassalised' | 'rebellion' | 'liberated' | null;
    foughtAt: number;
    log: BattleLog | SiegeLog;
    goal?: AttackGoal;
    effect?: GoalEffect | null;
  }[];
  incoming: { armyId: string; fromKingdomName: string; targetRegionId: string; arrivesAt: number }[];
  fort: {
    pieces: { kind: FortKind; col: number; row: number; hp: number; repairUntil?: number | null }[];
    order: { id: string; place: FortPiece[]; startedAt: number; completesAt: number } | null;
  };

  /** Capital garrison split (reserve = the stationed troops not on the wall or at the gate). */
  garrison: {
    wall: UnitCounts;
    gate: UnitCounts;
    reserve: UnitCounts;
    rule: DefenceRuleId;
    posts?: { col: number; row: number }[];
    reserveAt?: { col: number; row: number } | null;
  };
  /** Active pacts with their end time. */
  pacts: {
    id: string;
    withKingdomId: string;
    withName: string;
    endsAt: number;
    durationHours: number;
    noticeBy: string | null;
    renewalBy: string | null;
  }[];
  /** Set while this kingdom is somebody's vassal (its capital fell). */
  vassalage: {
    overlordId: string;
    overlordName: string;
    since: number;
    rebellionAt: number | null;
    fightAt: number | null;
  } | null;
  furyUntil: number | null;
  standingDefence: boolean;
  protectedUntil: number | null;
  bonuses?: { catchUp: boolean; leader: boolean; buildTimeFactor: number; trainCostFactor: number };
  vassals: { id: string; name: string }[];
  queue: {
    id: string;
    regionId: string;
    type: string;
    targetLevel: number;
    status: 'queued' | 'in_progress';
    position: number | null;
    startedAt: number | null;
    completesAt: number | null;
    col?: number | null;
    row?: number | null;
  }[];
}

/** A world resource site with its public staffing (M5 step 5). */
export interface MapSite {
  key: string;
  kind: SiteKind;
  /** Offset from the region centre, as a share of its radius. */
  dx: number;
  dy: number;
  workers: number;
  tools: boolean;
  /** Idle after a raid until this time. */
  idleUntil: number | null;
  /** Output per hour right now (0 when empty or idle). */
  ratePerHour: number;
  /** 0 sound, 1 damaged, 2 burned (M5 step 8). */
  damage?: number;
  repairUntil?: number | null;
}

export interface MapRegion {
  id: string;
  name: string;
  terrain: TerrainId;
  x: number;
  y: number;
  ownerKingdomId: string | null;
  ownerName: string | null;
  oathbreakerUntil?: number | null;
  occupiedById?: string | null;
  occupiedByName?: string | null;
  protectedUntil?: number | null;
  isCapital: boolean;
  hasIron: boolean;
  sites?: MapSite[];
  banditTroops: number;
  banditRange?: TroopRange;
  fortLevel?: number;
  defence?: number;
}

export interface MapView {
  seasonId: string;
  myKingdomId: string;
  regions: MapRegion[];
  edges: { a: string; b: string; crossesRiver: boolean }[];
  scores: ScoreRow[];
  lateGame?: LateGameView;
  rules?: { fullAllianceCap: number; ruinsEventsPerDay: number };
  season: { startsAt: number; endsAt: number; mapWedges?: number; startPlayers?: number };
}

/** One day of the room's journal (`GET /rooms/:id/journals`): the data it was made from, and its text. */
export interface JournalEntry extends JournalData {
  id: string;
  day: string;
  publishedAt: number;
  /** The WhatsApp text as the server wrote it. The client rebuilds it with its own link base to copy. */
  text: string;
}

export interface RebellionPreview {
  estimate: BattleEstimate;
  firesAt: number;
  serverNow: number;
  occupierName: string;
}

type KingdomReply = { kingdom: KingdomView; serverNow: number };

/** Troops left in an own region on the road. */
export interface AidPreview {
  path: string[];
  arrivesAt: number;
  clashAt: number;
  returnsAt: number;
}

export interface MarchDrop {
  regionId: string;
  units: Record<string, number>;
}

/** What a won plunder or burn did (M5 step 8), as stored on the battle. */
export type GoalEffect =
  | BanditLootEffect
  | { goal: 'plunder'; taken: Partial<Record<ResourceId, number>>; total: number }
  | { goal: 'burn'; kind: 'building' | 'site'; target: string; level: number; nothing?: true };

/** The goal's expected effect in the march preview. */
export interface GoalPreview {
  goal: AttackGoal;
  plunder?: { taken: Partial<Record<ResourceId, number>>; total: number };
  burn?: { target: string; kind: 'building' | 'site'; targets: string[] };
  blocked: string | null;
}

/** What a march is for (the attack goal), with the burn target when it is a burn. */
export interface MarchGoal {
  goal: AttackGoal;
  burnTarget?: string;
}

export type RepairTarget =
  | { kind: 'building'; type: string }
  | { kind: 'site'; regionId: string; siteKey: string }
  | { kind: 'fort'; col: number; row: number };

/** What a raid on one site would take (the march preview, M5 step 5). */
export interface RaidPreview {
  siteKey: string;
  kind: SiteKind;
  resource: ResourceId;
  workers: number;
  stolen: number;
  idleHours: number;
  blocked: 'not_foreign' | 'no_site' | 'empty' | 'idle' | null;
}

/** What the server tells the march sheet before the order is sent. */
export interface MarchPreview {
  raid?: RaidPreview;
  goal?: GoalPreview;
  estimate: BattleEstimate;
  winShare: number | null;
  enoughUnits?: UnitCounts | null;
  warGoals: AttackGoal[];
  warBreaksPact: boolean;
  breakPactId?: string;
  pactEndsAt?: number;
  vsLeader: boolean;
  leaderBountyMultiplier: number;
  targetRegionId: string;
  target: {
    regionId: string;
    name: string;
    isCapital: boolean;
    owner: RegionOwner;
    occupiedByName?: string | null;
    protectedUntil?: number | null;
  };
  arrivesAt: number;
  travelHours: number;
  truceDelayHours: number;
  capitalWarningDelayHours: number;
  upkeep: {
    atHome: Record<string, number>;
    whileAway: Record<string, number>;
    abroad: boolean;
    surcharge: Record<string, number> | null;
    delta: Record<string, number>;
    foodRunsOutAt: number | null;
    warnings: { resource: string; before: number; after: number; newlyNegative: boolean }[];
  };
  leftBehind: {
    regionId: string;
    name: string;
    units: Record<string, number>;
    count: number;
    exposed: boolean;
    enemyBorder: boolean;
  };
  drops: { regionId: string; name: string; units: Record<string, number>; count: number }[];
}

let roomsInFlight: Promise<{ rooms: RoomSummary[] }> | null = null;

const realApi = {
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
    body: { days?: number; speed?: number; truce?: boolean; combatV2?: boolean; combatV3?: boolean },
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
    request<{ templates: FormationTemplateView[] }>('GET', `/rooms/${roomId}/formation-templates`),
  armyFormation: (roomId: string, armyId: string) =>
    request<{ formation: { armyId: string; units: SimCounts; cells: FormationCell[] } }>(
      'GET',
      `/rooms/${roomId}/armies/${armyId}/formation`,
    ),
  saveArmyFormation: (roomId: string, armyId: string, cells: readonly FormationCell[]) =>
    request<{ formation: { armyId: string; units: SimCounts; cells: FormationCell[] } }>(
      'PUT',
      `/rooms/${roomId}/armies/${armyId}/formation`,
      { cells },
    ),
  saveProfile: (displayName: string) => request<{ player: Me['player'] }>('PUT', '/me', { displayName }),
  pushKey: () => request<{ publicKey: string | null }>('GET', '/push/key'),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    request<unknown>('PUT', '/push/subscription', sub),
  pushUnsubscribe: (endpoint: string) => request<unknown>('DELETE', '/push/subscription', { endpoint }),
  presence: reportPresence,
  seasons: () =>
    request<{ seasons: SeasonSummary[]; serverNow: number; seasonAdmin: boolean }>('GET', '/seasons'),
  startSeason: (seasonId: string) => request<{ result: string }>('POST', `/admin/seasons/${seasonId}/start`),
  join: (seasonId: string, kingdomName: string) =>
    request<{ kingdomId: string; pending: boolean }>('POST', `/seasons/${seasonId}/join`, { kingdomName }),
  map: (seasonId: string) => request<{ map: MapView; serverNow: number }>('GET', `/seasons/${seasonId}/map`),
  roomJournals: (roomId: string) =>
    request<{ journals: JournalEntry[]; serverNow: number }>('GET', `/rooms/${roomId}/journals`),
  roomInbox: (roomId: string) => request<{ inbox: InboxView }>('GET', `/rooms/${roomId}/inbox`),
  changeShield: (roomId: string, action: 'activate' | 'end') =>
    request('POST', `/rooms/${roomId}/shield`, { action }),
  sendRoomScout: (roomId: string, regionId: string) =>
    request<{ report: ScoutReport }>('POST', `/rooms/${roomId}/scout`, { regionId }),
  offerRoomPact: (roomId: string, body: ProposePactCommand) =>
    request('POST', `/rooms/${roomId}/pacts`, body),
  proposeRoomCampaign: (roomId: string, body: ProposeCampaignCommand) =>
    request('POST', '/rooms/' + roomId + '/campaigns', body),
  respondToRoomCampaign: (roomId: string, campaignId: string, action: 'accept' | 'decline' | 'withdraw') =>
    request('POST', '/rooms/' + roomId + '/campaigns/' + campaignId, { action }),
  proposeRoomAgreement: (roomId: string, body: ProposeAgreementCommand) =>
    request('POST', '/rooms/' + roomId + '/agreements', body),
  respondToRoomAgreement: (roomId: string, agreementId: string, body: RespondAgreementCommand) =>
    request('POST', '/rooms/' + roomId + '/agreements/' + agreementId, body),
  shareRoomScout: (roomId: string, regionId: string, recipientId: string) =>
    request('POST', '/rooms/' + roomId + '/scout/share', { regionId, recipientId }),
  requestRoomAid: (id: string, body: RequestAidCommand) =>
    request('POST', '/rooms/' + id + '/aid/request', body),
  previewRoomAid: (roomId: string, body: DispatchAidCommand) =>
    request<{ preview: AidPreview }>('POST', '/rooms/' + roomId + '/aid/preview', body),
  dispatchRoomAid: (id: string, body: DispatchAidCommand) =>
    request('POST', '/rooms/' + id + '/aid/dispatch', body),
  actOnRoomPact: (roomId: string, pactId: string, action: PactAction) =>
    request('POST', `/rooms/${roomId}/pacts/${pactId}`, { action }),
  markInboxSeen: (roomId: string, ids?: string[]) =>
    request<{ inbox: InboxView }>('POST', `/rooms/${roomId}/inbox/seen`, ids ? { ids } : {}),
  replay: (battleId: string) => request<{ battle: BattleReplayView }>('GET', `/battles/${battleId}`),
  sharedReplay: (token: string) => request<{ battle: BattleReplayView }>('GET', `/shared/${token}`),
  roomBattles: (roomId: string) => request<{ battles: BattleListItem[] }>('GET', `/rooms/${roomId}/battles`),
  training: (roomId: string, body: { dummy: DummyId; terrain: SimTerrain; squads?: SimSquadInput[] }) =>
    request<{ battle: BattleReplayView }>('POST', `/rooms/${roomId}/training`, body),
  compareTraining: (
    roomId: string,
    body: { dummy: DummyId; terrain: SimTerrain; original: SimSquadInput[]; revised: SimSquadInput[] },
  ) =>
    request<{ original: BattleReplayView; revised: BattleReplayView }>(
      'POST',
      `/rooms/${roomId}/training/compare`,
      body,
    ),
  regionFormation: (roomId: string, regionId: string) =>
    request<{ formation: RegionFormationView }>('GET', `/rooms/${roomId}/regions/${regionId}/formation`),
  saveFormation: (
    roomId: string,
    regionId: string,
    body: { cells: readonly FormationCell[]; fortPieces: readonly FortPieceCell[] },
  ) =>
    request<{ formation: RegionFormationView }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation`,
      body,
    ),
  linkFormation: (
    roomId: string,
    regionId: string,
    body: { templateId: string | null; fortPieces?: readonly FortPieceCell[] },
  ) =>
    request<{ formation: RegionFormationView }>(
      'PUT',
      `/rooms/${roomId}/regions/${regionId}/formation/template`,
      body,
    ),
  createTemplate: (
    roomId: string,
    body: { name: string; cells: readonly TemplateCell[]; isDefault?: boolean; kind?: 'defence' | 'attack' },
  ) =>
    request<{ id: string; templates: FormationTemplateView[] }>(
      'POST',
      `/rooms/${roomId}/formation-templates`,
      body,
    ),
  updateTemplate: (
    roomId: string,
    templateId: string,
    body: { name?: string; isDefault?: boolean; cells?: readonly TemplateCell[] },
  ) =>
    request<{ templates: FormationTemplateView[] }>(
      'PATCH',
      `/rooms/${roomId}/formation-templates/${templateId}`,
      body,
    ),
  deleteTemplate: (roomId: string, templateId: string) =>
    request<{ templates: FormationTemplateView[] }>(
      'DELETE',
      `/rooms/${roomId}/formation-templates/${templateId}`,
    ),
  shareBattle: (battleId: string) => request<{ token: string }>('POST', `/battles/${battleId}/share`),
  unshareBattle: (battleId: string) => request<unknown>('DELETE', `/battles/${battleId}/share`),
  liveBattle: (battleId: string) => request<LiveBattleReply>('GET', `/battles/${battleId}/live`),
  shared: (token: string) => request<{ battle: SharedBattleView }>('GET', `/shared/${token}`),
  kingdom: (id: string) => request<KingdomReply>('GET', `/kingdoms/${id}`),
  politics: (id: string) => request<PoliticsView>('GET', `/kingdoms/${id}/politics`),
  proposePact: (id: string, recipientId: string, durationHours: number) =>
    request('POST', `/kingdoms/${id}/politics/treaties`, { recipientId, durationHours }),
  treatyAction: (id: string, treatyId: string, action: 'accept' | 'reject' | 'break' | 'renew') =>
    request('POST', `/kingdoms/${id}/politics/treaties/${treatyId}`, { action }),
  sendGift: (id: string, recipientId: string, cargo: Cargo) =>
    request<{ arrivesAt: number }>('POST', `/kingdoms/${id}/politics/gifts`, { recipientId, cargo }),
  offerTrade: (id: string, give: Cargo, want: Cargo) =>
    request('POST', `/kingdoms/${id}/politics/trades`, { give, want }),
  tradeAction: (id: string, offerId: string, action: 'accept' | 'cancel') =>
    request('POST', `/kingdoms/${id}/politics/trades/${offerId}`, { action }),
  build: (kingdomId: string, regionId: string, type: string) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/builds`, { regionId, type }),
  cancelBuild: (kingdomId: string, queueId: string) =>
    request<KingdomReply>('DELETE', `/kingdoms/${kingdomId}/builds/${queueId}`),
  fortify: (kingdomId: string, edit: FortEdit) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/fortifications`, edit),
  setGarrison: (kingdomId: string, orders: GarrisonCommand) =>
    request<KingdomReply>('PUT', `/kingdoms/${kingdomId}/garrison`, orders),
  setRegionField: (kingdomId: string, regionId: string, orders: RegionFieldOrders) =>
    request<KingdomReply>('PUT', `/kingdoms/${kingdomId}/regions/${regionId}/field`, orders),
  cancelFort: (kingdomId: string) =>
    request<KingdomReply>('DELETE', `/kingdoms/${kingdomId}/fortifications/order`),
  train: (kingdomId: string, unit: string, count: number) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/training`, { unit, count }),

  cancelTraining: (kingdomId: string, queueId: string) =>
    request<KingdomReply>('DELETE', `/kingdoms/${kingdomId}/training/${queueId}`),
  scout: (kingdomId: string, regionId: string) =>
    request<{ scout: ScoutSnapshot | null; visible: VisibleDefence }>(
      'GET',
      `/kingdoms/${kingdomId}/scout/${regionId}`,
    ),
  sendScout: (kingdomId: string, regionId: string) =>
    request<{ visible: VisibleDefence }>('POST', `/kingdoms/${kingdomId}/scout/${regionId}`),
  previewRebellion: (kingdomId: string, order: RebellionCommand) =>
    request<RebellionPreview>('POST', `/kingdoms/${kingdomId}/rebellion/preview`, order),
  rebel: (kingdomId: string, order: RebellionCommand) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/rebellion`, order),
  standingDefence: (kingdomId: string, enabled: boolean) =>
    request<KingdomReply>('PUT', `/kingdoms/${kingdomId}/standing-defence`, { enabled }),
  recall: (kingdomId: string, armyId: string) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/marches/${armyId}/recall`),
  /** Renew a pact: the first call asks, the partner's call (or a lapsed pact's) completes it. Returns the refreshed kingdom. */
  renewPact: async (kingdomId: string, treatyId: string): Promise<KingdomReply> => {
    await request('POST', `/kingdoms/${kingdomId}/politics/treaties/${treatyId}`, { action: 'renew' });
    return request<KingdomReply>('GET', `/kingdoms/${kingdomId}`);
  },
  dismiss: (kingdomId: string, regionId: string, units: Record<string, number>) =>
    request<KingdomReply & { dismissed: number }>('POST', `/kingdoms/${kingdomId}/dismissals`, {
      regionId,
      units,
    }),
  marchPreview: (
    kingdomId: string,
    fromRegionId: string,
    targetRegionId: string,
    units: Record<string, number>,
    plan?: AttackPlanV2,
    drops?: MarchDrop[],
    raidSite?: string,
    goal?: MarchGoal,
    findEnough = false,
  ) =>
    request<MarchPreview>('POST', `/kingdoms/${kingdomId}/marches/preview${findEnough ? '?enough=1' : ''}`, {
      fromRegionId,
      targetRegionId,
      units,
      ...(plan ? { plan } : {}),
      ...(drops?.length ? { drops } : {}),
      ...(raidSite ? { raidSite } : {}),
      ...(goal && goal.goal !== 'capture' ? goal : {}),
    }),
  march: (
    kingdomId: string,
    fromRegionId: string,
    targetRegionId: string,
    units: Record<string, number>,
    plan?: AttackPlanV2,
    breakPactId?: string,
    drops?: MarchDrop[],
    raidSite?: string,
    goal?: MarchGoal,
  ) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/marches`, {
      fromRegionId,
      targetRegionId,
      units,
      ...(plan ? { plan } : {}),
      ...(breakPactId ? { breakPactId } : {}),
      ...(drops?.length ? { drops } : {}),
      ...(raidSite ? { raidSite } : {}),
      ...(goal && goal.goal !== 'capture' ? goal : {}),
    }),
  /** Pay for and start a repair (stone + wood, then time). */
  repair: (kingdomId: string, target: RepairTarget) =>
    request<KingdomReply>('POST', `/kingdoms/${kingdomId}/repairs`, target),
  /** Set the crew of one world site (0 sends everyone home); `tools` buys its tools once. */
  staffSite: (kingdomId: string, regionId: string, siteKey: string, workers: number, tools?: boolean) =>
    request<KingdomReply>('PUT', `/kingdoms/${kingdomId}/sites`, {
      regionId,
      siteKey,
      workers,
      ...(tools ? { tools } : {}),
    }),
};

export const api: typeof realApi = DEMO ? (demoApi as unknown as typeof realApi) : realApi;
