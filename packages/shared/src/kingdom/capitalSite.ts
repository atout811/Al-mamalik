/**
 * Capital site (M5 step 3, Stronghold style): deposits on the capital map, where production buildings may
 * stand, and how much they make there. Pure functions; the server validates with them and the client
 * previews with them. Rates stay lazy: the placement factor is folded into `rate_per_hour`.
 */
import { BUILDINGS, PRODUCTION_GROWTH, type BuildingId } from '../config/buildings.ts';
import {
  CAPITAL_SITE,
  DEPOSITS,
  DEPOSIT_KINDS,
  INNER_SITES,
  OUTER_KINDS,
  OUTER_SITES,
  PLACED_BUILDINGS,
  type DepositKind,
  type PlacedBuildingDef,
  type Rect,
} from '../config/capitalSite.ts';
import type { ResourceId } from '../config/resources.ts';
import { createRng } from '../random.ts';
import { damageFactor } from '../raids/raids.ts';
import { CITY } from '../config/capitalCity.ts';
import { BUILDING_SLOTS, GRID } from './capitalGrid.ts';
import {
  enclosedCells,
  granaryNearFarm,
  isEnclosed,
  keyOf,
  neighbourChips,
  rectCells,
  roadLinked,
  wallCells,
  type NeighbourSpot,
  type PlacementChip,
} from './capitalCity.ts';

export interface Deposit extends Rect {
  readonly kind: DepositKind;
  /** Outside the walls: richer output, but exposed (M5 step 8 raids). */
  readonly outer: boolean;
}

export interface Spot {
  readonly col: number;
  readonly row: number;
}

export type PlacedType = 'farm' | 'woodcutter' | 'quarry' | 'mine';

export const isPlacedType = (t: string): t is PlacedType => t in PLACED_BUILDINGS;
const defOf = (t: PlacedType): PlacedBuildingDef => PLACED_BUILDINGS[t] as PlacedBuildingDef;
export const placedSize = (t: PlacedType): number => defOf(t).size;
export const placedDeposit = (t: PlacedType): DepositKind => defOf(t).deposit;

/** Deposits of one kingdom, from its seed (the kingdom id). Same seed, same deposits, always. */
export function generateDeposits(seed: string): Deposit[] {
  const rng = createRng(`deposits:${seed}`);
  const inner = rng.shuffle([...INNER_SITES]);
  const outer = rng.shuffle([...OUTER_SITES]);
  /** Takes the first site that is big enough and leaves the building a legal spot. */
  const take = (sites: Rect[], kind: DepositKind, outerFlag: boolean): Deposit | undefined => {
    const def = DEPOSITS[kind];
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      if (!s) continue;
      if (!outerFlag && (s.w < def.minW || s.h < def.minH)) continue;
      const d = crop(kind, s, outerFlag);
      if (kind !== 'water' && !hasSpot(kind, d)) continue;
      sites.splice(i, 1);
      return d;
    }
    return undefined;
  };
  const out: Deposit[] = [];
  const crop = (kind: DepositKind, s: Rect, outerFlag: boolean): Deposit => ({
    kind,
    outer: outerFlag,
    col: s.col,
    row: s.row,
    w: Math.min(DEPOSITS[kind].w, s.w),
    h: Math.min(DEPOSITS[kind].h, s.h),
  });
  for (const kind of DEPOSIT_KINDS) {
    const d = take(inner, kind, false);
    if (d) out.push(d);
    if (OUTER_KINDS.includes(kind)) {
      const o = take(outer, kind, true);
      if (o) out.push(o);
    }
  }
  return out;
}

const spotMemo = new Map<string, boolean>();
/** Does a building of this kind have at least one legal spot beside this patch (ignoring other patches)? */
function hasSpot(kind: DepositKind, d: Deposit): boolean {
  const key = `${kind}:${d.col},${d.row},${d.w},${d.h}`;
  const known = spotMemo.get(key);
  if (known !== undefined) return known;
  const type = (Object.keys(PLACED_BUILDINGS) as PlacedType[]).find((t) => defOf(t).deposit === kind);
  let ok = false;
  if (type) {
    const ctx = { deposits: [d], others: [], builtTypes: new Set<string>() };
    for (let row = 0; row < GRID && !ok; row++) {
      for (let col = 0; col < GRID && !ok; col++) ok = checkPlacement(type, { col, row }, ctx).ok;
    }
  }
  spotMemo.set(key, ok);
  return ok;
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.col < b.col + b.w && b.col < a.col + a.w && a.row < b.row + b.h && b.row < a.row + a.h;

/** Empty cells between two rectangles in the larger direction; 0 when they touch or overlap. */
export function gapBetween(a: Rect, b: Rect): number {
  const dx = Math.max(0, Math.max(a.col, b.col) - Math.min(a.col + a.w, b.col + b.w));
  const dy = Math.max(0, Math.max(a.row, b.row) - Math.min(a.row + a.h, b.row + b.h));
  return Math.max(dx, dy);
}

const footprint = (spot: Spot, size: number): Rect => ({ col: spot.col, row: spot.row, w: size, h: size });
const centreOf = (r: Rect): [number, number] => [r.col + r.w / 2, r.row + r.h / 2];

/**
 * True when the footprint centre lies outside the walls. With `enclosed` (the area the player's drawn walls
 * close) that decides; without it the old fixed box applies (only previews and old data use that).
 */
export function isOutsideWalls(r: Rect, enclosed?: ReadonlySet<string> | null): boolean {
  if (enclosed) return !isEnclosed(r, enclosed);
  const { minCol, minRow, maxCol, maxRow } = CAPITAL_SITE.walls;
  const [cx, cy] = centreOf(r);
  return cx < minCol || cy < minRow || cx >= maxCol || cy >= maxRow;
}

/** Outside-walls flag of a capital building: placed ones by position, fixed ones by their slot. */
export function outsideWallsFlag(
  type: string,
  spot?: Spot | null,
  enclosed?: ReadonlySet<string> | null,
): boolean {
  if (isPlacedType(type)) return spot ? isOutsideWalls(footprint(spot, defOf(type).size), enclosed) : false;
  const slot = BUILDING_SLOTS[type];
  if (!slot) return false;
  const at = spot ?? slot;
  return isOutsideWalls({ col: at.col, row: at.row, w: slot.size, h: slot.size }, enclosed);
}

export interface FlaggedBuilding {
  readonly type: string;
  readonly outsideWalls?: boolean | undefined;
}

/**
 * Hook for M5 step 8: production buildings a raider could burn or plunder. Today it only lists them;
 * nothing consumes it yet.
 */
export function exposedBuildings<T extends FlaggedBuilding>(buildings: readonly T[]): T[] {
  return buildings.filter((b) => isPlacedType(b.type) && b.outsideWalls === true);
}

export interface OutputFactors {
  readonly gap: number;
  readonly deposit: number;
  readonly haulCells: number;
  readonly haul: number;
  readonly stockpileBuilt: boolean;
  readonly outside: boolean;
  readonly water: boolean;
  /** A road runs from here to the stockpile (M6 batch B). */
  readonly road: boolean;
  /** A granary stands next to this farm. */
  readonly granaryNear: boolean;
  /** Product of everything: 1 = full output. */
  readonly total: number;
  /** Rounded percentage for display. */
  readonly percent: number;
  /** Footprint centre and the stockpile centre, in cells, for drawing the route. */
  readonly route: { from: [number, number]; to: [number, number] };
  /** The deposit patch that feeds it. */
  readonly depositRect: Deposit;
}

/** The city around a building: where things stand now, which tiles are road or wall (M6 batch B). */
export interface CityContext {
  /** Rectangles of every other building (replaces the default slots once buildings can move). */
  readonly occupied?: readonly Rect[];
  readonly roads?: ReadonlySet<string>;
  readonly walls?: ReadonlySet<string>;
  /** The area the drawn walls enclose; null/absent = the old fixed box. */
  readonly enclosed?: ReadonlySet<string> | null;
  /** Where the stockpiles stand now. */
  readonly stock?: { readonly granary?: Rect; readonly storehouse?: Rect };
}

const stockpileRect = (kind: 'granary' | 'storehouse', city?: CityContext): Rect => {
  const moved = city?.stock?.[kind];
  if (moved) return moved;
  const s = BUILDING_SLOTS[kind];
  if (!s) throw new Error(`no slot for ${kind}`);
  return { col: s.col, row: s.row, w: s.size, h: s.size };
};

/** Nearest deposit of the kind, or undefined when there is none. */
export function nearestDeposit(deposits: readonly Deposit[], kind: DepositKind, r: Rect) {
  let best: { d: Deposit; gap: number } | undefined;
  for (const d of deposits) {
    if (d.kind !== kind) continue;
    const gap = gapBetween(r, d);
    if (!best || gap < best.gap) best = { d, gap };
  }
  return best;
}

/** What a production building makes at this spot, as a share of its full rate. */
export function outputFactors(
  type: PlacedType,
  spot: Spot,
  deposits: readonly Deposit[],
  /** Types of the capital's finished buildings (for "is the stockpile built"). */
  builtTypes: ReadonlySet<string>,
  city?: CityContext,
): OutputFactors | null {
  const def = defOf(type);
  const fp = footprint(spot, def.size);
  const near = nearestDeposit(deposits, def.deposit, fp);
  if (!near) return null;
  const c = CAPITAL_SITE;
  const deposit = Math.max(c.depositFloor, 1 - c.depositFalloffPerGap * near.gap);
  const [fx, fy] = centreOf(fp);
  const stock = stockpileRect(def.stockpile, city);
  const [sx, sy] = centreOf(stock);
  const haulCells = Math.hypot(fx - sx, fy - sy);
  const road = !!city?.roads && roadLinked(city.roads, fp, stock);
  const walked = road ? haulCells * CITY.roads.haulDistanceFactor : haulCells;
  const haul = Math.max(c.haulFloor, 1 - c.haulFalloffPerCell * Math.max(0, walked - c.haulFreeCells));
  const stockpileBuilt = builtTypes.has(def.stockpile);
  const outside = isOutsideWalls(fp, city?.enclosed);
  const water =
    type === 'farm' && deposits.some((d) => d.kind === 'water' && gapBetween(fp, d) <= c.waterNearCells);
  const granaryNear = type === 'farm' && granaryNearFarm(stockpileRect('granary', city), fp);
  const total =
    deposit *
    haul *
    (stockpileBuilt ? 1 : c.noStockpileFactor) *
    (outside ? c.outsideWallsBonus : 1) *
    (water ? c.waterBonus : 1) *
    (road ? CITY.roads.linkedBonus : 1) *
    (granaryNear ? CITY.neighbours.granaryFarmBonus : 1);
  return {
    gap: near.gap,
    deposit,
    haulCells,
    haul,
    stockpileBuilt,
    outside,
    water,
    road,
    granaryNear,
    total,
    percent: Math.round(total * 100),
    route: { from: [fx, fy], to: [sx, sy] },
    depositRect: near.d,
  };
}

export type PlacementError =
  'out_of_bounds' | 'blocked_by_building' | 'on_water' | 'no_deposit_near' | 'on_road' | 'on_wall';

export type PlacementCheck =
  | { readonly ok: true; readonly factors: OutputFactors }
  | { readonly ok: false; readonly error: PlacementError };

/** The fixed slots of every non-placed building, whether built or not (their ground is reserved). */
const FIXED: readonly Rect[] = Object.values(BUILDING_SLOTS).map((s) => ({
  col: s.col,
  row: s.row,
  w: s.size,
  h: s.size,
}));

export interface PlacementContext extends CityContext {
  readonly deposits: readonly Deposit[];
  /** Other placed buildings (built or queued); the one being placed is not in here. */
  readonly others: readonly { readonly type: PlacedType; readonly col: number; readonly row: number }[];
  readonly builtTypes: ReadonlySet<string>;
}

/** Checks a spot for a placed building. Pure. */
export function checkPlacement(type: PlacedType, spot: Spot, ctx: PlacementContext): PlacementCheck {
  const size = defOf(type).size;
  const fp = footprint(spot, size);
  if (
    !Number.isInteger(spot.col) ||
    !Number.isInteger(spot.row) ||
    fp.col < 0 ||
    fp.row < 0 ||
    fp.col + size > GRID ||
    fp.row + size > GRID
  ) {
    return { ok: false, error: 'out_of_bounds' };
  }
  if ((ctx.occupied ?? FIXED).some((f) => overlaps(f, fp)))
    return { ok: false, error: 'blocked_by_building' };
  const cells = rectCells(fp);
  if (ctx.walls && cells.some((k) => ctx.walls?.has(k))) return { ok: false, error: 'on_wall' };
  if (ctx.roads && cells.some((k) => ctx.roads?.has(k))) return { ok: false, error: 'on_road' };
  if (ctx.others.some((o) => o.type !== type && overlaps(footprint(o, defOf(o.type).size), fp))) {
    return { ok: false, error: 'blocked_by_building' };
  }
  if (ctx.deposits.some((d) => d.kind === 'water' && overlaps(d, fp)))
    return { ok: false, error: 'on_water' };
  const factors = outputFactors(type, spot, ctx.deposits, ctx.builtTypes, ctx);
  if (!factors || factors.gap > CAPITAL_SITE.maxDepositGap) return { ok: false, error: 'no_deposit_near' };
  return { ok: true, factors };
}

/**
 * A sensible spot when none is given (old clients, bots, a kingdom that predates placement): the best
 * legal spot inside the walls, else the best outside. `near` pulls toward a tapped cell.
 */
export function defaultSpot(type: PlacedType, ctx: PlacementContext, near?: Spot): Spot | null {
  let best: { spot: Spot; score: number } | undefined;
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const check = checkPlacement(type, { col, row }, ctx);
      if (!check.ok) continue;
      const f = check.factors;
      const score =
        (f.outside ? 0 : 10) + f.total - (near ? Math.hypot(col - near.col, row - near.row) * 0.5 : 0);
      if (!best || score > best.score + 1e-9) best = { spot: { col, row }, score };
    }
  }
  return best?.spot ?? null;
}

/** Rate of a placed production building: the level-1 rate grown by level, times the placement factor. */
export function placedProduction(
  type: PlacedType,
  level: number,
  factors: Pick<OutputFactors, 'total'>,
): { resource: ResourceId; ratePerHour: number } {
  const rule = BUILDINGS[type as BuildingId].production?.[0];
  if (!rule) throw new Error(`${type} has no production rule`);
  return {
    resource: rule.resource,
    ratePerHour: rule.ratePerHourAtLevel1 * PRODUCTION_GROWTH ** (level - 1) * factors.total,
  };
}

export interface CapitalSiteBuilding {
  readonly type: string;
  readonly level: number;
  readonly col?: number | null | undefined;
  readonly row?: number | null | undefined;
  /** 0 sound, 1 damaged, 2 burned (M5 step 8). */
  readonly damage?: number | null | undefined;
}

/** Resolves each placed capital building to its spot (stored, else the default layout). */
export function resolveSpots(
  seed: string,
  buildings: readonly CapitalSiteBuilding[],
  queued: readonly { type: string; col?: number | null | undefined; row?: number | null | undefined }[] = [],
): Map<PlacedType, Spot> {
  const deposits = generateDeposits(seed);
  const builtTypes = new Set(buildings.map((b) => b.type));
  const spots = new Map<PlacedType, Spot>();
  for (const b of [...buildings, ...queued]) {
    if (isPlacedType(b.type) && b.col != null && b.row != null && !spots.has(b.type)) {
      spots.set(b.type, { col: b.col, row: b.row });
    }
  }
  for (const b of buildings) {
    if (!isPlacedType(b.type) || spots.has(b.type)) continue;
    const others = [...spots].map(([type, s]) => ({ type, ...s }));
    const s = defaultSpot(b.type, { deposits, others, builtTypes });
    if (s) spots.set(b.type, s);
  }
  return spots;
}

/** What the player has drawn: road tiles and built wall pieces (M6 batch B). */
export interface CityInput {
  readonly roads?: readonly Spot[];
  readonly walls?: readonly { readonly kind: string; readonly col: number; readonly row: number }[];
}

export interface CityLayout extends CityContext {
  readonly seed: string;
  readonly deposits: readonly Deposit[];
  /** Where each capital building that exists (built or ordered) stands: its stored spot, else its default slot. */
  readonly rects: ReadonlyMap<string, Rect>;
  readonly builtTypes: ReadonlySet<string>;
  readonly roads: ReadonlySet<string>;
  readonly walls: ReadonlySet<string>;
  readonly enclosed: ReadonlySet<string>;
}

const slotRect = (type: string): Rect | undefined => {
  const s = BUILDING_SLOTS[type];
  return s ? { col: s.col, row: s.row, w: s.size, h: s.size } : undefined;
};

/** Size of any capital building in cells (square). */
export const buildingSize = (type: string): number | undefined =>
  isPlacedType(type) ? defOf(type).size : BUILDING_SLOTS[type]?.size;

/** Everything about the capital that placement and output depend on, from stored rows. Pure. */
export function buildCity(
  seed: string,
  buildings: readonly CapitalSiteBuilding[],
  queued: readonly { type: string; col?: number | null | undefined; row?: number | null | undefined }[] = [],
  city: CityInput = {},
): CityLayout {
  const deposits = generateDeposits(seed);
  const builtTypes = new Set(buildings.filter((b) => b.level > 0).map((b) => b.type));
  const rects = new Map<string, Rect>();
  // Only what exists (built or ordered) takes up ground. A building nobody has made yet reserves nothing,
  // so the player can lay the city out freely; its default slot is only where the ghost first appears.
  const ordered = new Set(queued.map((q) => q.type));
  for (const type of Object.keys(BUILDING_SLOTS)) {
    const exists = buildings.some((b) => b.type === type && b.level > 0) || ordered.has(type);
    if (!exists) continue;
    const own = [...buildings, ...queued].find((b) => b.type === type && b.col != null && b.row != null);
    const size = buildingSize(type) as number;
    rects.set(
      type,
      own ? { col: own.col as number, row: own.row as number, w: size, h: size } : (slotRect(type) as Rect),
    );
  }
  for (const [type, spot] of resolveSpots(seed, buildings, queued)) {
    const size = defOf(type).size;
    rects.set(type, { col: spot.col, row: spot.row, w: size, h: size });
  }
  const roads = new Set((city.roads ?? []).map((r) => keyOf(r.col, r.row)));
  const walls = wallCells(city.walls ?? []);
  const enclosed = enclosedCells(walls);
  const stock = { granary: rects.get('granary'), storehouse: rects.get('storehouse') } as {
    granary?: Rect;
    storehouse?: Rect;
  };
  return { seed, deposits, rects, builtTypes, roads, walls, enclosed, stock };
}

/** Rectangles of every building except `type` (the thing being placed or moved). */
export const occupiedExcept = (layout: CityLayout, type: string): Rect[] =>
  [...layout.rects].filter(([t]) => t !== type).map(([, r]) => r);

/** The neighbour spots (for popularity and chips): finished buildings count as built. */
export function neighbourSpots(layout: CityLayout): NeighbourSpot[] {
  return [...layout.rects].map(([type, rect]) => ({ type, rect, built: layout.builtTypes.has(type) }));
}

/** Rates of every placed capital building, with the default layout filling in missing spots. */
export function capitalProductionRates(
  seed: string,
  buildings: readonly CapitalSiteBuilding[],
  city?: CityInput,
) {
  const layout = buildCity(seed, buildings, [], city);
  const spots = resolveSpots(seed, buildings);
  const out: {
    type: PlacedType;
    level: number;
    resource: ResourceId;
    ratePerHour: number;
    /** What it would make undamaged. */
    undamagedRate: number;
    factors: OutputFactors;
    spot: Spot;
  }[] = [];
  for (const b of buildings) {
    if (!isPlacedType(b.type)) continue;
    const spot = spots.get(b.type);
    const factors = spot && outputFactors(b.type, spot, layout.deposits, layout.builtTypes, layout);
    if (!spot || !factors) continue;
    const made = placedProduction(b.type, b.level, factors);
    out.push({
      type: b.type,
      level: b.level,
      ...made,
      ratePerHour: made.ratePerHour * damageFactor(b.damage),
      undamagedRate: made.ratePerHour,
      factors,
      spot,
    });
  }
  return out;
}

/** Can a building of any kind stand here? Placed types also need their deposit; the rest only need free ground. */
export type SpotCheck =
  | { readonly ok: true; readonly factors: OutputFactors | null; readonly inside: boolean }
  | { readonly ok: false; readonly error: PlacementError };

const groundError = (layout: CityLayout, fp: Rect): PlacementError =>
  layout.deposits.some((d) => d.kind === 'water' && overlaps(d, fp)) ? 'on_water' : 'blocked_by_building';

export function checkSpot(type: string, spot: Spot, layout: CityLayout): SpotCheck {
  const occupied = occupiedExcept(layout, type);
  if (isPlacedType(type)) {
    const ctx: PlacementContext = { ...layout, occupied, others: [], builtTypes: layout.builtTypes };
    const r = checkPlacement(type, spot, ctx);
    return r.ok ? { ok: true, factors: r.factors, inside: !r.factors.outside } : r;
  }
  const size = BUILDING_SLOTS[type]?.size;
  if (!size) return { ok: false, error: 'out_of_bounds' };
  const fp = footprint(spot, size);
  if (
    !Number.isInteger(spot.col) ||
    !Number.isInteger(spot.row) ||
    fp.col < 0 ||
    fp.row < 0 ||
    fp.col + size > GRID ||
    fp.row + size > GRID
  ) {
    return { ok: false, error: 'out_of_bounds' };
  }
  if (occupied.some((o) => overlaps(o, fp))) return { ok: false, error: 'blocked_by_building' };
  if (layout.deposits.some((d) => overlaps(d, fp))) return { ok: false, error: groundError(layout, fp) };
  const cells = rectCells(fp);
  if (cells.some((k) => layout.walls.has(k))) return { ok: false, error: 'on_wall' };
  if (cells.some((k) => layout.roads.has(k))) return { ok: false, error: 'on_road' };
  return { ok: true, factors: null, inside: isEnclosed(fp, layout.enclosed) };
}

/** A sensible start for the ghost: the building's own slot if it is free, else the nearest legal spot. */
export function suggestSpot(type: string, layout: CityLayout, near?: Spot): Spot | null {
  if (isPlacedType(type)) {
    return defaultSpot(type, { ...layout, occupied: occupiedExcept(layout, type), others: [] }, near);
  }
  const home = BUILDING_SLOTS[type];
  if (home && checkSpot(type, home, layout).ok) return { col: home.col, row: home.row };
  const target = near ?? (home ? { col: home.col, row: home.row } : { col: 10, row: 10 });
  let best: { spot: Spot; d: number } | undefined;
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      if (!checkSpot(type, { col, row }, layout).ok) continue;
      const d = Math.hypot(col - target.col, row - target.row);
      if (!best || d < best.d) best = { spot: { col, row }, d };
    }
  }
  return best?.spot ?? null;
}

export interface PlacementReport {
  readonly ok: boolean;
  readonly error: PlacementError | null;
  /** Expected output as a percentage of the full rate (production buildings only). */
  readonly percent: number | null;
  readonly inside: boolean;
  readonly chips: PlacementChip[];
  readonly factors: OutputFactors | null;
}

/** Everything the ghost shows: green or red, the output %, and one chip for each rule that applies. */
export function describePlacement(type: string, spot: Spot, layout: CityLayout): PlacementReport {
  const check = checkSpot(type, spot, layout);
  if (!check.ok)
    return { ok: false, error: check.error, percent: null, inside: false, chips: [], factors: null };
  const rect = footprint(spot, buildingSize(type) as number);
  const chips: PlacementChip[] = [];
  const f = check.factors;
  if (f) {
    chips.push(
      f.gap === 0
        ? { id: 'deposit', tone: 'good', textAr: 'فوق الخامة: كامل' }
        : {
            id: 'deposit',
            tone: 'bad',
            textAr: `بعيد عن الخامة ${f.gap} خانة: ${Math.round(f.deposit * 100)}%`,
          },
    );
    if (!f.stockpileBuilt) {
      chips.push({ id: 'stock', tone: 'bad', textAr: 'المخزن لسه ما اتبناش: إنتاج أقل 15%' });
    } else if (f.haul < 1) {
      chips.push({ id: 'stock', tone: 'bad', textAr: `بعيد عن المخزن: ${Math.round(f.haul * 100)}%` });
    }
    if (f.road)
      chips.push({
        id: 'road',
        tone: 'good',
        textAr: `على طريق: إنتاج أكتر ${Math.round((CITY.roads.linkedBonus - 1) * 100)}%`,
      });
    if (f.water) chips.push({ id: 'water', tone: 'good', textAr: 'جنب الميّة: إنتاج أكتر 15%' });
    if (f.granaryNear) {
      const pct = Math.round((CITY.neighbours.granaryFarmBonus - 1) * 100);
      chips.push({ id: 'granary', tone: 'good', textAr: `جنب الصومعة: النقل أسرع ${pct}%` });
    }
  }
  chips.push(...neighbourChips(type, rect, neighbourSpots(layout)));
  chips.push(
    check.inside
      ? { id: 'inside', tone: 'good', textAr: 'جوه السور: آمن' }
      : { id: 'outside', tone: 'bad', textAr: 'برّه السور: معرّض للحرق' },
  );
  return { ok: true, error: null, percent: f ? f.percent : null, inside: check.inside, chips, factors: f };
}
