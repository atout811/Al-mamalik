/**
 * v2 economy (GDD §4–§6): what each site makes, what building costs, the one lazy stockpile per kingdom
 * and the build queue rules. Pure functions over config in `config/economy.ts`; the server persists.
 */
import {
  BUILD_LANES,
  BUILD_REFUND,
  SITE_BUILDINGS,
  SITE_BUILD_MINUTES,
  SITE_COST_GROWTH,
  SITE_LEVEL_OUTPUT,
  SITE_MAX_LEVEL,
  SITE_UPGRADE_GOLD_SHARE,
  SLOT_BUILDINGS,
  SLOT_BUILDING_DEFS,
  SLOT_PRODUCERS,
  SLOT_PRODUCER_STARS,
  STOCKPILE,
  STOCK_RESOURCES,
  SUPPLY_CUT_OFF_FACTOR,
  type SlotBuilding,
  type SlotProducer,
  type StockAmounts,
  type StockCost,
  type StockResource,
} from '../config/economy.ts';
import { ACTIVE_ECONOMY } from '../config/activeEconomy.ts';
import type { MapSiteKind } from '../config/mapgen.ts';
import type { DailyDecree } from '../config/decrees.ts';
import { decreeMultiplier } from '../season/decree.ts';
import { currentAmount, settle, type ResourceState, type UtcMillis } from '../resources/currentAmount.ts';
import { stabilizingFactor } from '../march/march.ts';
import { suppliedRegions } from '../map/visibility.ts';

const MS_PER_MINUTE = 60_000;

export const zeroStock = (): Record<StockResource, number> => ({
  food: 0,
  wood: 0,
  stone: 0,
  iron: 0,
  gold: 0,
});

const round5 = (n: number) => Math.round(n / 5) * 5;

export const isSlotBuilding = (b: unknown): b is SlotBuilding => SLOT_BUILDINGS.includes(b as SlotBuilding);
export const isSlotProducer = (b: unknown): b is SlotProducer => SLOT_PRODUCERS.includes(b as SlotProducer);

// ----------------------------------------------------------------------------------------------
// Production and costs
// ----------------------------------------------------------------------------------------------

/** Output per hour of one site's building at `level` (0 = nothing built). Before supply is applied. */
export function siteOutputPerHour(kind: MapSiteKind, stars: number, level: number): number {
  const mult = SITE_LEVEL_OUTPUT[Math.min(level, SITE_MAX_LEVEL)] ?? 0;
  return SITE_BUILDINGS[kind].perStar * stars * mult;
}

/** Output per hour of a resource building standing in a free slot; 0 for any other slot building. */
export const slotOutputPerHour = (building: string | null, level: number): number =>
  isSlotProducer(building) ? siteOutputPerHour(building, SLOT_PRODUCER_STARS, level) : 0;

/** Cost of raising a site's building to `level` (1 = first build). */
export function siteBuildCost(kind: MapSiteKind, level: number): StockCost {
  const growth = SITE_COST_GROWTH ** (level - 1);
  const cost: Partial<Record<StockResource, number>> = Object.fromEntries(
    Object.entries(SITE_BUILDINGS[kind].baseCost).map(([r, n]) => [r, round5(n * growth)]),
  );
  if (level >= 2 && SITE_UPGRADE_GOLD_SHARE > 0) {
    for (const resource of ['wood', 'stone'] as const) {
      const material = cost[resource] ?? 0;
      const wages = round5(material * SITE_UPGRADE_GOLD_SHARE);
      if (wages > 0) {
        cost[resource] = material - wages;
        cost.gold = (cost.gold ?? 0) + wages;
      }
    }
  }
  return cost;
}

export const siteBuildMs = (level: number): number => (SITE_BUILD_MINUTES[level] ?? 0) * MS_PER_MINUTE;

export const slotMaxLevel = (b: SlotBuilding): number => SLOT_BUILDING_DEFS[b].costs.length;

export const slotBuildCost = (b: SlotBuilding, level: number): StockCost =>
  SLOT_BUILDING_DEFS[b].costs[level - 1] ?? {};

export const slotBuildMs = (b: SlotBuilding, level: number): number =>
  (SLOT_BUILDING_DEFS[b].minutes[level - 1] ?? 0) * MS_PER_MINUTE;

// ----------------------------------------------------------------------------------------------
// Kingdom production, supply and cap
// ----------------------------------------------------------------------------------------------

export interface EconomyRegionInput {
  readonly id: string;
  readonly ownerId: string | null;
  readonly sites: readonly { kind: MapSiteKind; stars: number; level: number }[];
  readonly slots: readonly { building: string | null; level: number }[];
  /** After an occupation: half output until then (GDD §8). */
  readonly stabilizingUntil?: UtcMillis | null;
}

export interface EconomyInput {
  readonly kingdomId: string;
  readonly capitalId: string | null;
  readonly regions: readonly EconomyRegionInput[];
  readonly roads: readonly (readonly [string, string])[];
  /** The moment the production is read at; needed for `stabilizingUntil` to count. */
  readonly now?: UtcMillis;
  readonly decree?: DailyDecree | null;
  /** Pace of a paced season: production is stored this much faster, and the cap must still hold 12 real hours. */
  readonly capPace?: number;
  /** Resources come from playing: buildings give less, the storehouse holds more hours of it. */
  readonly active?: boolean;
}

export interface RegionEconomy {
  /** Still stabilizing after an occupation (half output). */
  readonly stabilizing: boolean;
  /** Connected to the capital through own land (GDD §4). */
  readonly supplied: boolean;
  /** Per hour, after the supply factor. */
  readonly production: StockAmounts;
}

export interface KingdomEconomy {
  readonly regions: ReadonlyMap<string, RegionEconomy>;
  readonly ratePerHour: StockAmounts;
  readonly cap: StockAmounts;
  /** Sum of storehouse levels across the kingdom. */
  readonly storehouseLevels: number;
}

/** How long the storehouse waits for its owner in this season. */
export const stockpileOf = (active: boolean): Readonly<Record<keyof typeof STOCKPILE, number>> =>
  active ? ACTIVE_ECONOMY.stockpile : STOCKPILE;

/** Stockpile cap for one resource: `hours` of production (`ratePerHour` in real hours for a paced season), never under the floor (both raised by storehouses). */
export function stockCap(ratePerHour: number, storehouseLevels: number, active = false): number {
  const { hours: base, storehouseHoursPerLevel, minCap, storehouseFloorPerLevel } = stockpileOf(active);
  const hours = base + storehouseHoursPerLevel * storehouseLevels;
  const floor = minCap + storehouseFloorPerLevel * storehouseLevels;
  return Math.max(floor, ratePerHour * hours);
}

/** Production of every owned region, the kingdom total and the stockpile cap. */
export function kingdomEconomy(input: EconomyInput): KingdomEconomy {
  const supplied = suppliedRegions(
    {
      regions: input.regions.map((r) => ({ id: r.id, ownerKingdomId: r.ownerId })),
      edges: input.roads.map(([a, b]) => ({ a, b })),
      myKingdomId: input.kingdomId,
    },
    input.capitalId,
  );
  const total = zeroStock();
  const regions = new Map<string, RegionEconomy>();
  let storehouseLevels = 0;
  for (const r of input.regions) {
    if (r.ownerId !== input.kingdomId) continue;
    const isSupplied = supplied.has(r.id);
    const calm = input.now === undefined ? 1 : stabilizingFactor(r.stabilizingUntil, input.now);
    const factor = (isSupplied ? 1 : SUPPLY_CUT_OFF_FACTOR) * calm;
    const production = zeroStock();
    for (const s of r.sites) {
      production[SITE_BUILDINGS[s.kind].resource] += siteOutputPerHour(s.kind, s.stars, s.level) * factor;
    }
    for (const s of r.slots) {
      if (s.building === 'storehouse') storehouseLevels += s.level;
      if (isSlotProducer(s.building))
        production[SITE_BUILDINGS[s.building].resource] += slotOutputPerHour(s.building, s.level) * factor;
    }
    for (const k of STOCK_RESOURCES) {
      production[k] *= decreeMultiplier(input.decree, k) * (input.active ? ACTIVE_ECONOMY.production : 1);
      total[k] += production[k];
    }
    regions.set(r.id, { supplied: isSupplied, stabilizing: calm < 1, production });
  }
  const cap = zeroStock();
  for (const k of STOCK_RESOURCES)
    cap[k] = stockCap(total[k] * (input.capPace ?? 1), storehouseLevels, input.active);
  return { regions, ratePerHour: total, cap, storehouseLevels };
}

// ----------------------------------------------------------------------------------------------
// Stockpile (lazy, CLAUDE.md rule 2)
// ----------------------------------------------------------------------------------------------

export type Stockpile = Readonly<Record<StockResource, ResourceState>>;

export function stockAt(stock: Stockpile, now: UtcMillis): StockAmounts {
  const out = zeroStock();
  for (const k of STOCK_RESOURCES) out[k] = currentAmount(stock[k], now);
  return out;
}

/** Resources the stock at `now` cannot cover. */
export function stockShortfall(stock: Stockpile, cost: StockCost, now: UtcMillis): StockResource[] {
  const have = stockAt(stock, now);
  return STOCK_RESOURCES.filter((k) => (cost[k] ?? 0) > have[k] + 1e-9);
}

/** Settle, then take `cost`. Throws if the stock cannot cover it (check `stockShortfall` first). */
export function spendStock(stock: Stockpile, cost: StockCost, now: UtcMillis): Stockpile {
  const missing = stockShortfall(stock, cost, now);
  if (missing.length) throw new RangeError(`spendStock: not enough ${missing.join(', ')}`);
  return mapStock(stock, now, (s, k) => ({ ...s, amount: Math.max(0, s.amount - (cost[k] ?? 0)) }));
}

/** Settle, then add `gain` (a refund may go over the cap; production then waits, see `currentAmount`). */
export function addStock(stock: Stockpile, gain: StockCost, now: UtcMillis): Stockpile {
  return mapStock(stock, now, (s, k) => ({ ...s, amount: s.amount + (gain[k] ?? 0) }));
}

/** Settle at the old rate and cap, then switch to the new ones. Call whenever production inputs change. */
export function retuneStock(
  stock: Stockpile,
  rate: StockAmounts,
  cap: StockAmounts,
  now: UtcMillis,
): Stockpile {
  // A smaller cap (land or storehouse lost) trims what is stored; otherwise preserve over-cap loot/refunds.
  return mapStock(stock, now, (s, k) => ({
    ...s,
    amount: cap[k] < s.cap ? Math.min(s.amount, cap[k]) : s.amount,
    ratePerHour: rate[k],
    cap: cap[k],
  }));
}

/** Settle at the season cutoff, then stop both production and upkeep. */
export function freezeStock(stock: Stockpile, end: UtcMillis): Stockpile {
  return mapStock(stock, end, (settled) => ({ ...settled, ratePerHour: 0 }));
}

function mapStock(
  stock: Stockpile,
  now: UtcMillis,
  fn: (settled: ResourceState, k: StockResource) => ResourceState,
): Stockpile {
  const out = {} as Record<StockResource, ResourceState>;
  for (const k of STOCK_RESOURCES) out[k] = fn(settle(stock[k], now), k);
  return out;
}

// ----------------------------------------------------------------------------------------------
// Build queue (GDD §6)
// ----------------------------------------------------------------------------------------------

export type BuildLane = 'main' | 'capital';
export type BuildCommandKind = 'build_site' | 'build_slot' | 'upgrade';

export type BuildRefusal =
  | 'site_not_yours'
  | 'site_not_found'
  | 'site_not_built'
  | 'slot_taken'
  | 'building_unavailable'
  | 'building_once_per_region'
  | 'max_level'
  | 'already_building'
  | 'queue_full';

export interface LaneLoad {
  readonly active: number;
  readonly queued: number;
}

export interface BuildRequest {
  readonly command: BuildCommandKind;
  /** The region holds this kingdom's land. */
  readonly regionOwned: boolean;
  readonly isCapital: boolean;
  /** What is being built on. Null when the site/slot position does not exist. */
  readonly target:
    | { readonly kind: 'site'; readonly siteKind: MapSiteKind; readonly level: number }
    | { readonly kind: 'slot'; readonly building: string | null; readonly level: number }
    | null;
  /** For build_slot: what to put in the empty slot. */
  readonly building?: string;
  /** Buildings already standing or being built in the region's other slots. */
  readonly otherSlotBuildings: readonly string[];
  /** This site/slot already has a waiting or running order. */
  readonly targetBusy: boolean;
  readonly lanes: Readonly<Record<BuildLane, LaneLoad>>;
}

export type RegionBuildPlan =
  | {
      readonly ok: true;
      readonly lane: BuildLane;
      readonly startsNow: boolean;
      readonly targetLevel: number;
      /** Slot building being built or upgraded; null for a site. */
      readonly building: SlotBuilding | null;
      readonly cost: StockCost;
      readonly durationMs: number;
    }
  | { readonly ok: false; readonly error: BuildRefusal };

const fail = (error: BuildRefusal): RegionBuildPlan => ({ ok: false, error });

/** Validates a build command and picks its lane. Paying is the caller's job (cost is paid on ordering). */
export function planRegionBuild(req: BuildRequest): RegionBuildPlan {
  if (!req.regionOwned) return fail('site_not_yours');
  const t = req.target;
  if (!t) return fail('site_not_found');
  if (req.targetBusy) return fail('already_building');

  let building: SlotBuilding | null = null;
  let targetLevel: number;
  let cost: StockCost;
  let durationMs: number;
  if (t.kind === 'site') {
    if (req.command === 'build_slot') return fail('site_not_found');
    if (req.command === 'build_site' && t.level > 0) return fail('already_building');
    if (req.command === 'upgrade' && t.level === 0) return fail('site_not_built');
    targetLevel = t.level + 1;
    if (targetLevel > SITE_MAX_LEVEL) return fail('max_level');
    cost = siteBuildCost(t.siteKind, targetLevel);
    durationMs = siteBuildMs(targetLevel);
  } else {
    if (req.command === 'build_site') return fail('site_not_found');
    if (req.command === 'build_slot') {
      if (t.building !== null) return fail('slot_taken');
      if (!isSlotBuilding(req.building)) return fail('building_unavailable');
      if (req.otherSlotBuildings.includes(req.building)) return fail('building_once_per_region');
      building = req.building;
    } else {
      if (!isSlotBuilding(t.building)) return fail('site_not_built');
      building = t.building;
    }
    targetLevel = t.level + 1;
    if (targetLevel > slotMaxLevel(building)) return fail('max_level');
    cost = slotBuildCost(building, targetLevel);
    durationMs = slotBuildMs(building, targetLevel);
  }

  const lane = pickLane(req.isCapital, req.lanes);
  if (!lane) return fail('queue_full');
  return { ok: true, lane: lane.lane, startsNow: lane.startsNow, targetLevel, building, cost, durationMs };
}

export type DemolishRefusal =
  'site_not_yours' | 'site_not_found' | 'site_not_built' | 'demolish_busy' | 'demolish_under_attack';

/**
 * Demolishing a slot building (owner decision 2026-12-16): at once, with no refund, and never while an enemy
 * army is on its way to the region. Null when it may go ahead.
 */
export function demolishRefusal(req: {
  readonly regionOwned: boolean;
  /** Null when the slot does not exist. */
  readonly slot: { readonly building: string | null } | null;
  /** The building has a waiting or running order, or its barracks is training. */
  readonly busy: boolean;
  readonly underAttack: boolean;
}): DemolishRefusal | null {
  if (!req.regionOwned) return 'site_not_yours';
  if (!req.slot) return 'site_not_found';
  if (req.slot.building === null) return 'site_not_built';
  if (req.underAttack) return 'demolish_under_attack';
  return req.busy ? 'demolish_busy' : null;
}

/** Capital builds use the capital lane first, then the main lane; others use the main lane. Running beats waiting. */
export function pickLane(
  isCapital: boolean,
  lanes: Readonly<Record<BuildLane, LaneLoad>>,
): { lane: BuildLane; startsNow: boolean } | null {
  const order: BuildLane[] = isCapital ? ['capital', 'main'] : ['main'];
  for (const lane of order)
    if (lanes[lane].active < BUILD_LANES[lane].active) return { lane, startsNow: true };
  for (const lane of order)
    if (lanes[lane].queued < BUILD_LANES[lane].queued) return { lane, startsNow: false };
  return null;
}

/** What a cancel gives back: all of a waiting order, half of a running one (rounded down). */
export function buildRefund(paid: StockCost, status: 'queued' | 'in_progress'): StockCost {
  const share = status === 'queued' ? BUILD_REFUND.queued : BUILD_REFUND.inProgress;
  return Object.fromEntries(Object.entries(paid).map(([k, n]) => [k, Math.floor((n ?? 0) * share)]));
}
