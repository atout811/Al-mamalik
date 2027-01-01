/**
 * Pure logic behind the free armies on the map (docs/GDD.md §7–8 "الجيوش (v2.1)", docs/visual-language.md: Army
 * banner, Ring menu): which of my armies stand where, which buttons the ring offers per state, which own
 * regions a move can reach and how long it takes, and the split rule. Nothing here decides an outcome; the
 * rules come from `@mamalik/shared` (`freeArmies.ts`) and the server answers every order.
 */
import {
  eraPeaceUntil,
  armyTotal,
  ownLandMoveMs,
  ownLandPath,
  redirectRoute,
  splitArmyCounts,
  type MapArmyView,
  type SeasonClock,
  type SeasonMapView,
  type SimCounts,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { seasonByHand } from './seasonClock.ts';
import { gameNow } from './gameClock.ts';
import { marchTargets } from './marchView.ts';

export type ArmyState = MapArmyView['status'];

export const unitsOf = (a: Pick<MapArmyView, 'units'>): SimCounts => a.units ?? {};
export const headCount = (a: Pick<MapArmyView, 'units'>): number => armyTotal(unitsOf(a));

/** My armies, in the order the server sends them (oldest first). */
export const ownArmies = (map: Pick<SeasonMapView, 'armies'>): MapArmyView[] =>
  map.armies.filter((a) => a.mine);

/** My armies standing still in a region (they get a banner on the map). */
export const standingArmies = (map: Pick<SeasonMapView, 'armies'>): MapArmyView[] =>
  ownArmies(map).filter((a) => a.status === 'idle' && !!a.regionId);

/** Other armies of mine standing in the same region as `a` (merge partners). */
export const mergePartners = (map: Pick<SeasonMapView, 'armies'>, a: MapArmyView): MapArmyView[] =>
  standingArmies(map).filter((b) => b.id !== a.id && b.regionId === a.regionId);

export type ArmyRingId = 'move' | 'attack' | 'split' | 'merge' | 'formation';

export type ArmyRingOption = {
  id: ArmyRingId;
  /** 12 px label under the round button. */
  label: string;
  /** Why the button is off; a tap says it as a toast. */
  blocked?: string;
};

/** Own regions reachable from `fromRegionId` over own land (never itself). */
export function regionMoveTargets(map: SeasonMapView, fromRegionId: string): string[] {
  const owned = new Set(
    map.regions.filter((r) => r.ownerId !== null && r.ownerId === map.myKingdomId).map((r) => r.id),
  );
  if (!owned.has(fromRegionId)) return [];
  const roads = map.roads.map(([x, y]) => ({ a: x, b: y }));
  return [...owned].filter((id) => ownLandPath(owned, roads, fromRegionId, id)).sort();
}

/** Own regions an idle army can walk to over own land (never its own region). */
export function moveTargets(map: SeasonMapView, a: MapArmyView): string[] {
  if (!a.regionId) return [];
  return regionMoveTargets(map, a.regionId);
}

export function redirectTargets(map: SeasonMapView, army: MapArmyView, hostileOnly = false): string[] {
  if (!map.myKingdomId || !army.mine || army.status !== 'returning') return [];
  const owned = new Set(map.regions.filter((r) => r.ownerId === map.myKingdomId).map((r) => r.id));
  const peace = eraPeaceUntil(map.season?.eraPlan, gameNow()) !== null;
  const roads = map.roads.map(([a, b]) => ({ a, b, crossesRiver: false }));
  const regions = map.regions.map((r) => ({ id: r.id, terrain: r.terrain ?? ('plains' as const) }));
  return map.regions
    .filter(
      (r) => r.fog !== 'unseen' && (owned.has(r.id) ? !hostileOnly && r.id !== army.targetRegionId : true),
    )
    .filter((r) => !peace || !r.ownerId || owned.has(r.id))
    .filter((r) => redirectRoute(regions, roads, owned, army, r.id))
    .map((r) => r.id);
}

export type MovePreview = { path: string[]; ms: number; arrivesAt: number } | null;

/** How long moving `units` between two own regions takes (1 game hour per road at slowest unit speed). */
export function regionMovePreview(
  map: SeasonMapView,
  fromRegionId: string,
  targetId: string,
  units: SimCounts,
  clock: SeasonClock,
  now: number,
): MovePreview {
  const owned = new Set(
    map.regions.filter((r) => r.ownerId !== null && r.ownerId === map.myKingdomId).map((r) => r.id),
  );
  const path = ownLandPath(
    owned,
    map.roads.map(([x, y]) => ({ a: x, b: y })),
    fromRegionId,
    targetId,
  );
  if (!path) return null;
  const ms = ownLandMoveMs(path.length - 1, units, clock);
  return ms ? { path, ms, arrivesAt: now + ms } : null;
}

/**
 * How long a move takes: the same shared rule the server runs (one game hour per road at the slowest unit's
 * speed, no night truce, no warning), so the chip matches what the server will do.
 */
export function movePreview(
  map: SeasonMapView,
  a: MapArmyView,
  targetId: string,
  clock: SeasonClock,
  now: number,
): MovePreview {
  if (!a.regionId) return null;
  return regionMovePreview(map, a.regionId, targetId, unitsOf(a), clock, now);
}

/**
 * The ring's buttons for a tapped banner, in reading order. Only a standing army takes orders; the merge
 * button exists only when another army of mine stands in the same region.
 */
export function armyRingOptions(map: SeasonMapView, a: MapArmyView): ArmyRingOption[] {
  if (a.mine !== true || a.status !== 'idle' || !a.regionId) return [];
  const empty = headCount(a) <= 0;
  const emptyText = 'الجيش فاضي: درّب جنود في ثكنة الإقليم الأول';
  const out: ArmyRingOption[] = [];
  out.push({
    id: 'move',
    label: 'تحريك',
    ...(empty
      ? { blocked: emptyText }
      : moveTargets(map, a).length === 0
        ? { blocked: 'مفيش إقليم تاني من أرضك على طريق من هنا' }
        : {}),
  });
  out.push({
    id: 'attack',
    label: 'هجوم',
    ...(empty
      ? { blocked: emptyText }
      : marchTargets(map, a.regionId).length === 0
        ? { blocked: 'مفيش أرض على طريق من هنا تقدر تهجم عليها' }
        : {}),
  });
  const split = splitBlocker(map, a);
  out.push({ id: 'split', label: 'تقسيم', ...(split ? { blocked: split } : {}) });
  if (mergePartners(map, a).length) out.push({ id: 'merge', label: 'دمج' });
  // Where each squad stands is settled inside a battle led by hand, not before it.
  if (!seasonByHand())
    out.push({ id: 'formation', label: 'تشكيلة', ...(empty ? { blocked: emptyText } : {}) });
  return out;
}

/** Why an army cannot be split right now (too small), or null. */
export function splitBlocker(_map: Pick<SeasonMapView, 'armies'>, a: MapArmyView): string | null {
  if (headCount(a) < 2) return 'الجيش محتاج جنديين على الأقل عشان يتقسم';
  return null;
}

/** What the sheet's confirm says when the chosen amounts cannot be split, or null when they can. */
export function splitProblem(a: MapArmyView, detached: SimCounts): string | null {
  if (armyTotal(detached) <= 0) return 'اختار الجنود اللي هيروحوا في الجيش الجديد';
  return splitArmyCounts(unitsOf(a), detached) ? null : 'سيب جنود في الجيش الأصلي كمان';
}

/** A fair first guess for the split sheet: half of every unit type that has more than one soldier. */
export function halfSplit(units: SimCounts): SimCounts {
  const out: SimCounts = {};
  for (const [u, n] of Object.entries(units) as [keyof SimCounts, number][]) {
    const half = Math.floor(n / 2);
    if (half > 0) out[u] = half;
  }
  if (armyTotal(out) === 0) {
    const first = (Object.entries(units) as [keyof SimCounts, number][]).find(([, n]) => n >= 1);
    if (first && armyTotal(units) >= 2) out[first[0]] = 1;
  }
  return out;
}

/** The armies the "جيوشي" button walks through: standing ones first by region, then the ones on the road. */
export function cycleOrder(map: Pick<SeasonMapView, 'armies'>): MapArmyView[] {
  return ownArmies(map);
}

/** The next army after `currentId` in the cycle (the first when none or unknown), or null with no armies. */
export function nextArmy(map: Pick<SeasonMapView, 'armies'>, currentId: string | null): MapArmyView | null {
  const list = cycleOrder(map);
  if (!list.length) return null;
  const i = list.findIndex((a) => a.id === currentId);
  return list[(i + 1) % list.length] ?? null;
}

/** name and head count: the name/count chip text. */
export const armyChipText = (a: Pick<MapArmyView, 'name' | 'units'>): string =>
  `${a.name ?? 'جيش'} · ${arDigits(headCount(a))}`;

/** The small state icon of the banner chip. */
export type StateIcon = 'idle' | 'moving' | 'fighting' | 'returning';
export const stateIcon = (s: ArmyState): StateIcon =>
  s === 'idle' ? 'idle' : s === 'fighting' ? 'fighting' : s === 'returning' ? 'returning' : 'moving';

/**
 * Where on a region the banner of the army with index `i` among the region's standing armies stands, as an
 * offset from the region centre (world units): left and right of the house, the third just below it. The
 * reserve spot (waiting soldiers) is the middle bottom.
 */
export const BANNER_SPOTS: readonly (readonly [number, number])[] = [
  [-30, 16],
  [30, 16],
  [0, 22],
];
export const RESERVE_SPOT: readonly [number, number] = [0, 12];
export const bannerOffset = (i: number): readonly [number, number] =>
  BANNER_SPOTS[Math.min(Math.max(0, i), BANNER_SPOTS.length - 1)] as readonly [number, number];
