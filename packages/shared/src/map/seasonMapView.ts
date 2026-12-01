/**
 * What the server sends for a running season's map (GET /rooms/:id/map), with fog of war applied (GDD §4):
 * - visible: your regions and their neighbours, as they are now;
 * - remembered: seen before, as they were then (`seenAt`);
 * - unseen: position only, under cloud.
 * Sites, stars and owner are public for any seen region; building levels and garrisons only for your own.
 * Every capital's place and owner is public (the far zoom is the politics view).
 */
import type { MapSiteKind, MapTerrain, Richness, V2Unit } from '../config/mapgen.ts';

export type MapFog = 'visible' | 'remembered' | 'unseen';

export interface MapViewSite {
  kind: MapSiteKind;
  stars: 1 | 2 | 3;
  /** Building level, own regions only. */
  level?: number;
}

export interface MapViewSlot {
  building: string | null;
  level: number;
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
}

export interface MapViewKingdom {
  id: string;
  name: string;
  /** Index into the 12 player colours. */
  color: number;
  capitalRegionId: string | null;
  /** How many regions it holds (public: the far zoom shows it). */
  regionCount: number;
}

export interface SeasonMapView {
  season: { id: string; number: number; startsAt: number; endsAt: number };
  myKingdomId: string | null;
  kingdoms: MapViewKingdom[];
  regions: MapViewRegion[];
  /** Roads with at least one seen end. */
  roads: [string, string][];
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
