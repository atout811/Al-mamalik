/**
 * What the server sends for a running season's map (GET /rooms/:id/map), with fog of war applied (GDD §4):
 * - visible: your regions and their neighbours, as they are now;
 * - remembered: seen before, as they were then (`seenAt`);
 * - unseen: position only, under cloud.
 * Sites, stars and owner are public for any seen region; building levels and garrisons only for your own.
 * Every capital's place and owner is public (the far zoom is the politics view).
 */
import type { AssaultView } from '../season/assault.ts';
import type { DenView } from '../season/den.ts';
import type { CorridorNow } from '../season/corridors.ts';
import type { SkillPicks } from '../season/skills.ts';
import type { CorridorView } from '../season/powers.ts';
import type { EraPlan } from '../season/eras.ts';
import type { MarchKit } from '../season/battleKit.ts';
import type { MapDistricts, MapIslands } from './mapgenV2.ts';
import type { LandmarksView } from '../season/landmarks.ts';
import type { MapSiteKind, MapTerrain, Richness } from '../config/mapgen.ts';
import type { SimUnit as V2Unit } from '../config/battleSim.ts';
import type { SlotBuilding, StockAmounts, StockCost } from '../config/economy.ts';
import type { ChestView } from '../season/activeEconomy.ts';
import type { ExpeditionView } from '../season/expedition.ts';
import type { CampsView } from '../season/camps.ts';

import type { AgreementView } from '../agreements.ts';
import type { AidView } from '../aid.ts';
import type { DailyDecree } from '../config/decrees.ts';
import type { PublicPact, ScoutReport } from '../season/politics.ts';
import type { FinalStanding, NextSeasonVotes } from '../season/finalStandings.ts';

import type { BeastEventView } from '../season/beastEvent.ts';
import type { ScoreV6View } from '../season/scoreV6.ts';

export type MapFog = 'visible' | 'remembered' | 'unseen';

export interface MapViewSite {
  kind: MapSiteKind;
  stars: 1 | 2 | 3;
  /** Building level, own regions only. */
  level?: number;
  /** Output per hour after supply, own regions only. */
  ratePerHour?: number;
  /** The same one level up, under the same conditions; absent at the top level. */
  nextRatePerHour?: number;
}

export interface MapViewSlot {
  building: string | null;
  level: number;
  /** Resource buildings only: output per real hour now (supply, stabilizing and the decree applied). */
  ratePerHour?: number;
  /** The same one level up, under the same conditions; absent at the top level. */
  nextRatePerHour?: number;
}

export interface MapViewRegion {
  id: string;
  /** 0..1 drawing position. */
  x: number;
  y: number;
  fog: MapFog;
  /** When a remembered region was last seen (UTC ms). */
  seenAt: number | null;
  isCapital: boolean;
  /** Null while unseen (except a capital's owner, which is public) or on neutral land. */
  ownerId: string | null;
  name: string | null;
  terrain: MapTerrain | null;
  richness: Richness | null;
  sites: MapViewSite[] | null;
  /** Number of free building slots (geography, public once seen). */
  slotCount: number | null;
  /** Own regions only. */
  slots: MapViewSlot[] | null;
  garrison: Partial<Record<V2Unit, number>> | null;
  /** Own regions only: connected to the capital (cut off = half output) and output per hour. */
  economy: { supplied: boolean; production: StockAmounts } | null;
  /** Neutral land only this kingdom may take (its two starting lands). Public. */
  reservedFor?: string;
  /** Free land in sight, in seasons with dens: what holds it against this kingdom today. */
  den?: DenView;
  /** Own regions only, with `season.warRules`: soldiers do not walk in from inside on their own. */
  refillOff?: true;
  /** Own regions only: after an occupation the region makes half until this moment (UTC ms). */
  stabilizingUntil: number | null;
  /** Visible regions only: the latest building burned here within MARCH_RULES.smokeHours (it smokes on the map). */
  scout?: ScoutReport;
  sharedScout?: ScoutReport;
  burned?: { at: number; target: 'site' | 'slot'; position: number } | null;
}

export interface MapViewKingdom {
  id: string;
  name: string;
  /** Index into the 12 player colours. */
  color: number;
  capitalRegionId: string | null;
  /** How many regions it holds (public: the far zoom shows it). */
  regionCount: number;
  shieldUntil?: number | null;
  betrayalUntil?: number | null;
}

export interface SeasonMapView {
  finalStandings?: readonly FinalStanding[];
  /** Set with `finalStandings`: the season story and who is ready for the next season. */
  finalStory?: readonly string[];
  nextSeason?: NextSeasonVotes;
  season: {
    id: string;
    number: number;
    startsAt: number;
    endsAt: number;
    /** Speed and truce switch of a test season (time/clock.ts). Absent = a normal season. */
    clock?: { speed: number; truce: boolean; paced?: true };
    /** New-season daily clash cadence; absent for legacy travel schedules. */
    dailyClash?: boolean;
    arabianDawn?: boolean;
    /** When the war and the castle open; absent in seasons from before the 2026-12-23 eras. */
    eraPlan?: EraPlan;
    /** Buffs, paid traps and preparations (seasons started since that decision, 2026-12-23). */
    battleKit?: true;
    /** Targets, the newer cues, the side ambush and the scout's report in words. */
    battlePlan?: true;
    /** Slower training, returning wounded, one army per target, the siege and the refill from inside (2026-12-29). */
    warRules?: true;
    /** Battles are played by hand on land its owner prepared; the old battle kit is not used (2026-12-31). */
    assault?: true;
    /** With `assault`: free land is taken by storming the den that holds it, in turns. */
    den?: true;
    /** Resources come from playing: buildings give half, prizes that do not fit wait in chests (2027-01-01). */
    activeEconomy?: true;
    /** Corridors that end in a power for the kingdom (`config.powers`). */
    powers?: true;
    /** Each character keeps two skills of its own (`config.skills`). */
    skills?: true;
    /** Prototype "kingdoms and passes" map: headlands and bays; `walls` = touching regions split by mountains. */
    kingdomsMap?: {
      walls: [string, string][];
      islands?: MapIslands<string>;
      districts?: MapDistricts<string>;
    };
  };
  myKingdomId: string | null;
  shieldHoursLeft?: number;
  agreements?: readonly AgreementView[];
  aid?: readonly AidView[];
  pacts?: readonly PublicPact[];
  decree?: DailyDecree | null;
  kingdoms: MapViewKingdom[];
  regions: MapViewRegion[];
  /** Roads with at least one seen end. */
  roads: [string, string][];
  /** Your stockpile and build queue; null for a member without a kingdom. */
  economy: KingdomEconomyView | null;
  /** Prizes that wait for room in the storehouse (seasons with `activeEconomy`). */
  chests?: readonly ChestView[];
  expedition?: ExpeditionView;
  /** Fights for resources and the tries they cost (seasons with `activeEconomy`). */
  camps?: CampsView;
  /** Armies you may see: yours, warned ones heading to your land, and any on a road next to your land. */
  armies: MapArmyView[];
  /** Armies heading for your regions that you have been warned about (GDD §3). */
  warnings: MapWarningView[];
  /** Armies that stand at a border, yours and those at yours. */
  assaults?: readonly AssaultView[];
  /** How far this kingdom has come to each of the four powers (seasons with `config.powers`). */
  corridors?: readonly CorridorView[];
  corridorNow?: CorridorNow | undefined;
  /** The skills this kingdom picked for its characters (seasons with `config.skills`). */
  skills?: readonly SkillPicks[];
  /** Your standing by the journal's score (same `JOURNAL_SCORE`); null without a kingdom. */
  rank?: { rank: number; points: number; total: number } | null;
  /** Combat V6 seasons: the score breakdown, today's objectives and the leaderboard. */
  scoreV6?: ScoreV6View | null;
  /** Landmark seasons only: the castle and the towers, public to everyone. */
  landmarks?: LandmarksView;
  /** The scorpion event, from its sandstorm on. */
  beast?: BeastEventView;
}

export type ArmySizeBucketView = 'small' | 'medium' | 'large';

export interface MapArmyView {
  id: string;
  kingdomId: string;
  /** Owner's player colour. */
  color: number;
  mine: boolean;
  status: 'idle' | 'moving' | 'marching' | 'fighting' | 'returning';
  name?: string;
  regionId?: string | null;
  /** The road segment the army is on, and how far along it (0..1). */
  from: string;
  to: string;
  progress: number;
  /** UTC ms when the army reaches `to` (the end of this leg); the map walks it there between reloads. */
  legEndsAt: number;
  size: ArmySizeBucketView;
  /** Where the march ends; own armies and warned incoming ones. */
  targetRegionId: string | null;
  /** UTC ms of arrival; own armies and warned incoming ones. */
  arrivesAt: number | null;
  /** Own armies only. */
  goal?: 'occupy' | 'raid';
  raidAction?: 'loot' | 'burn' | null;
  units?: Partial<Record<V2Unit, number>>;
  cargo?: Record<string, number>;
  /** What it carries to the battle; own armies in a season with a battle kit. */
  kit?: MarchKit;
}

export interface MapWarningView {
  armyId: string;
  regionId: string;
  attackerKingdomId: string;
  warnedAt: number;
  arrivesAt: number;
  size: ArmySizeBucketView;
  /** Rounded head count. */
  approxSize: number;
  /** Main unit type, disclosed by the daily-clash warning even without a watchtower. */
  dominantUnit?: V2Unit | null;
  /** Only with a watchtower of level 2 or more in the target region. */
  units: Partial<Record<V2Unit, number>> | null;
  /** An ally's soldiers joined this attack: they come on top of the army. */
  ally?: { kingdomId: string; count: number };
}

export interface BuildQueueEntryView {
  id: string;
  regionId: string;
  target: 'site' | 'slot';
  /** Site or slot position in the region card. */
  position: number;
  /** Slot building, or the site's kind for a site. */
  building: SlotBuilding | MapSiteKind;
  targetLevel: number;
  lane: 'main' | 'capital';
  status: 'queued' | 'in_progress';
  /** Order among waiting entries in its lane (1 = next); null while running. */
  queuePosition: number | null;
  /** UTC ms; null while waiting. */
  startedAt: number | null;
  completesAt: number | null;
  durationMs: number;
  costPaid: StockCost;
}

/** Owner-only economy: the one stockpile (lazy: amount at `updatedAt` + rate × elapsed, up to cap) and the queue. */
export interface KingdomEconomyView {
  updatedAt: number;
  productionEndsAt?: number | null;
  stock: Record<keyof StockAmounts, { amount: number; ratePerHour: number; cap: number }>;
  queue: BuildQueueEntryView[];
  lanes: Record<'main' | 'capital', { active: number; queued: number; maxActive: number; maxQueued: number }>;
  /** Soldiers' food and gold per hour, already inside each stock's `ratePerHour` (which is production − upkeep). */
  upkeep: { food: number; gold: number };
  /** Barracks batches, running first. */
  training: TrainingEntryView[];
  /** Troops walking between own regions: in neither garrison. */
  moves: GarrisonMoveView[];
  /** Places in a region that wait for its soldiers on the expedition. */
  reserved?: Readonly<Record<string, number>>;
}

export interface TrainingEntryView {
  id: string;
  regionId: string;
  unit: V2Unit;
  count: number;
  status: 'queued' | 'in_progress';
  /** Order among waiting batches in its barracks (1 = next); null while running. */
  queuePosition: number | null;
  startedAt: number | null;
  completesAt: number | null;
  durationMs: number;
  costPaid: StockCost;
}

export interface GarrisonMoveView {
  id: string;
  fromRegionId: string;
  toRegionId: string;
  units: Partial<Record<V2Unit, number>>;
  departsAt: number;
  arrivesAt: number;
}

/** What a kingdom remembers of a region it saw (stored in `region_sightings.snapshot`). */
export interface RegionSnapshotV2 {
  ownerId: string | null;
  name: string;
  terrain: MapTerrain;
  richness: Richness;
  sites: { kind: MapSiteKind; stars: 1 | 2 | 3 }[];
  slotCount: number;
}
