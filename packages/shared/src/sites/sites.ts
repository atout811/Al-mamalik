/**
 * World resource sites: where they are (from the region id, so nothing is stored), what staffing costs and
 * makes, and what a raid takes. Pure functions. Output joins the lazy rates; nothing ticks.
 */
import { SITES, SITE_DEFS, SITE_RAID, SITE_TERRAIN, type SiteKind } from '../config/sites.ts';
import type { ResourceCost, ResourceId } from '../config/resources.ts';
import type { TerrainId } from '../config/terrain.ts';
import { createRng } from '../random.ts';
import { damageFactor } from '../raids/raids.ts';

export interface Site {
  /** Stable inside a region, e.g. `forest-0`. */
  readonly key: string;
  readonly kind: SiteKind;
  /** Offset from the region centre as a share of its radius, -1..1, for drawing. */
  readonly dx: number;
  readonly dy: number;
}

export interface SiteStaffing {
  readonly regionId: string;
  readonly siteKey: string;
  readonly workers: number;
  readonly tools: boolean;
  /** UTC ms until which a raid keeps the site idle, or null. */
  readonly idleUntil: number | null;
  /** 0 sound, 1 damaged, 2 burned (M5 step 8): lowers output until repaired. */
  readonly damage?: number | null;
}

/** The sites of a region, from its id and terrain. Capitals and the Great Citadel have none. */
export function generateSites(
  regionId: string,
  terrain: TerrainId,
  hasIron: boolean,
  isCapital: boolean,
): Site[] {
  const rule = SITE_TERRAIN[terrain];
  if (!rule || isCapital) return [];
  const rng = createRng(`sites:${regionId}`);
  const count = rng.int(rule.count[0], rule.count[1]);
  const kinds: SiteKind[] = [];
  // Mountains with iron always show a mine, so the "iron mountain" flag means something on the map.
  if (terrain === 'mountain' && hasIron) kinds.push('mine');
  while (kinds.length < count) kinds.push(rng.pick(rule.pool));
  const used = new Map<SiteKind, number>();
  const [rMin, rMax] = SITES.drawRadius;
  // Spread the sites round a circle, starting at a seeded angle, so they never sit on top of each other.
  const start = rng.next() * Math.PI * 2;
  return kinds.map((kind, i) => {
    const n = used.get(kind) ?? 0;
    used.set(kind, n + 1);
    const angle = start + (i * Math.PI * 2) / kinds.length;
    const radius = rMin + rng.next() * (rMax - rMin);
    return { key: `${kind}-${n}`, kind, dx: Math.cos(angle) * radius, dy: Math.sin(angle) * radius };
  });
}

/** Output per hour of one site. A crew of 0, or a raided (idle) site, makes nothing. */
export function siteRatePerHour(
  kind: SiteKind,
  staff: {
    readonly workers: number;
    readonly tools: boolean;
    readonly idleUntil?: number | null;
    readonly damage?: number | null;
  },
  at?: number,
): number {
  if (staff.idleUntil != null && at !== undefined && staff.idleUntil > at) return 0;
  const def = SITE_DEFS[kind];
  const crew = Math.max(0, Math.min(def.maxWorkers, Math.floor(staff.workers)));
  return (
    def.fullRatePerHour *
    (crew / def.maxWorkers) *
    (staff.tools ? SITES.toolsBoost : 1) *
    damageFactor(staff.damage)
  );
}

/** Price of the tools. The first site you ever staff costs half (rule 4: a small kingdom can start). */
export function toolsCost(kind: SiteKind, firstSite: boolean): ResourceCost {
  const share = firstSite ? SITES.firstSiteToolsShare : 1;
  const out: Partial<Record<ResourceId, number>> = {};
  for (const [r, n] of Object.entries(SITE_DEFS[kind].tools) as [ResourceId, number][]) {
    out[r] = Math.ceil((n * share) / 5) * 5;
  }
  return out;
}

/** Extra rates from staffed sites in the regions the kingdom owns. */
export function sitesRates(
  regions: readonly { id: string; terrain: TerrainId; hasIron: boolean; isCapital?: boolean }[],
  staffing: readonly SiteStaffing[],
  at: number,
): Partial<Record<ResourceId, number>> {
  const out: Partial<Record<ResourceId, number>> = {};
  for (const region of regions) {
    const sites = generateSites(region.id, region.terrain, region.hasIron, region.isCapital === true);
    for (const s of staffing) {
      if (s.regionId !== region.id) continue;
      const site = sites.find((x) => x.key === s.siteKey);
      if (!site) continue;
      const rate = siteRatePerHour(site.kind, s, at);
      const resource = SITE_DEFS[site.kind].resource;
      if (rate > 0) out[resource] = (out[resource] ?? 0) + rate;
    }
  }
  return out;
}

export type StaffRefusal = 'bad_site' | 'too_many_workers' | 'not_enough_people';

/** Can the crew of a site change to `workers`? `headroom` is the spare people (see recruitHeadroom). */
export function checkStaffing(
  kind: SiteKind | undefined,
  currentWorkers: number,
  workers: number,
  headroom: number,
): StaffRefusal | null {
  if (!kind) return 'bad_site';
  if (workers < 0 || workers > SITE_DEFS[kind].maxWorkers) return 'too_many_workers';
  if (workers - currentWorkers > headroom) return 'not_enough_people';
  return null;
}

export interface RaidOutcome {
  readonly resource: ResourceId;
  /** What the attacker carries off. */
  readonly stolen: number;
  readonly idleUntil: number;
}

/** A raid that won: what is taken from the owner's stock and how long the site stands idle. Null when there is nothing to hit. */
export function raidEffect(
  kind: SiteKind,
  staff: Pick<SiteStaffing, 'workers' | 'tools' | 'idleUntil' | 'damage'>,
  ownerStock: number,
  at: number,
): RaidOutcome | null {
  const rate = siteRatePerHour(kind, staff, at);
  if (rate <= 0) return null;
  const stolen = Math.max(0, Math.min(ownerStock, rate * SITE_RAID.stealHours));
  return {
    resource: SITE_DEFS[kind].resource,
    stolen: Math.round(stolen * 100) / 100,
    idleUntil: at + SITE_RAID.idleHours * 3_600_000,
  };
}
