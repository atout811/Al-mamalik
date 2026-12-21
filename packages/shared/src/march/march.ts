/**
 * Marches, warnings, loot, burn and occupation (GDD §3, §7, §8): pure rules for step 9. The server persists;
 * nothing here reads a clock or a random number.
 */
import { ALL_SIM_UNITS, type SimUnit } from '../config/battleSim.ts';
import { STOCK_RESOURCES, type StockAmounts, type StockCost } from '../config/economy.ts';
import { MARCH_RULES, type ArmySizeBucket } from '../config/march.ts';
import { GAME_TIME_ZONE, MIN_MARCH_HOURS } from '../config/season.ts';
import { MS_PER_HOUR, type UtcMillis } from '../resources/currentAmount.ts';
import {
  addAwake,
  addAwakeGameTime,
  awakeBetween,
  NORMAL_CLOCK,
  realHoursMs,
  realMs,
  type SeasonClock,
} from '../time/clock.ts';
import { afterNightTruce } from '../time/truce.ts';
import { toLocal } from '../time/zoned.ts';
import type { SimCounts, StoredCounts } from '../training/training.ts';
import { ALL_STORED_UNITS, type StoredUnitId } from '../config/v6Units.ts';
import { marchProgress, type MarchEdge } from '../army/march.ts';

/**
 * The four V6-only ids march and carry like the old unit of the same role (PROPOSED, step 3 of the V6 plan):
 * shieldbearer = swordsman, halberdier = spearman, sapper = archer, hakim = healer.
 */
const V6_ONLY_LIKE = {
  shieldbearer: 'swordsman',
  halberdier: 'spearman',
  sapper: 'archer',
  hakim: 'healer',
} as const;
const likeSim = (u: StoredUnitId): SimUnit =>
  u in V6_ONLY_LIKE ? V6_ONLY_LIKE[u as keyof typeof V6_ONLY_LIKE] : (u as SimUnit);

/** Soldiers in a roster of any stored ids (the V6-only ids count too). */
export const armyTotal = (units: StoredCounts): number =>
  ALL_STORED_UNITS.reduce((n, u) => n + (units[u] ?? 0), 0);

/** Stable tie break by unit catalogue order; never exposes the exact counts. */
export function dominantArmyUnit(units: SimCounts): SimUnit | null {
  let best: SimUnit | null = null;
  for (const u of ALL_SIM_UNITS) if ((units[u] ?? 0) > (best ? (units[best] ?? 0) : 0)) best = u;
  return best;
}

/** Pace of the slowest unit in the army; null for an empty one. */
export function armyMarchSpeed(units: StoredCounts): number | null {
  let slowest: number | null = null;
  for (const u of ALL_STORED_UNITS) {
    if ((units[u] ?? 0) <= 0) continue;
    const s = MARCH_RULES.unitSpeed[likeSim(u)];
    if (slowest === null || s < slowest) slowest = s;
  }
  return slowest;
}

/** Hours on the road for a route of `routeHours` (speed 1): slowest unit sets the pace, never under 3 h. */
export function armyMarchHours(routeHours: number, units: StoredCounts): number {
  const speed = armyMarchSpeed(units);
  if (speed === null) throw new RangeError('armyMarchHours: empty army');
  return Math.max(MIN_MARCH_HOURS, routeHours / speed);
}

export interface MarchTimes {
  readonly travelHours: number;
  /** Real ms on the road, any wait for the truce left out. */
  readonly walkMs: number;
  readonly arrivesAt: UtcMillis;
  /** When the defender is told: immediately at departure. */
  readonly warnAt: UtcMillis;
}

/**
 * The clock stops during the night truce (01:00–09:00 Cairo): an army still walking at 01:00 waits and goes on
 * at 09:00, and one that would arrive in the truce arrives at 09:00. So arrival never lands in the truce.
 *
 * Paced seasons: nobody halts. `againstPlayer` keeps the 3 real hours of warning whatever the pace, and an attack
 * that would land in the night truce (02:00–09:00) is fought at 09:00. Bandit land only has the scaled minimum.
 */
export function planMarchTimes(
  departAt: UtcMillis,
  routeHours: number,
  units: SimCounts,
  clock: SeasonClock = NORMAL_CLOCK,
  durationMultiplier = 1,
  againstPlayer = false,
): MarchTimes {
  const floor = clock.paced && againstPlayer ? MIN_MARCH_HOURS * clock.speed : MIN_MARCH_HOURS;
  const travelHours = Math.max(floor, armyMarchHours(routeHours, units) * durationMultiplier);
  const walkMs = realMs(clock, Math.round(travelHours * MS_PER_HOUR));
  if (clock.paced) {
    const lands = departAt + Math.round(walkMs);
    const arrivesAt = clock.truce && againstPlayer ? afterNightTruce(lands) : lands;
    return { travelHours, walkMs, arrivesAt, warnAt: departAt };
  }
  const arrivesAt = addAwakeGameTime(clock, departAt, Math.round(travelHours * MS_PER_HOUR));
  // An arrival exactly at 01:00 is still inside the truce: push it to 09:00.
  const settled = addAwake(clock, arrivesAt, 0);
  return { travelHours, walkMs, arrivesAt: settled, warnAt: departAt };
}

/** The unit types that set the army's pace, and when the rest would arrive without them. */
export interface MarchDrag {
  readonly units: readonly SimUnit[];
  readonly arrivesAt: UtcMillis;
}

/**
 * Null when nothing slower than a foot soldier is in the army (foot soldiers never count as a drag, even beside
 * cavalry), or when leaving the slow units home would not bring it sooner.
 */
export function marchDrag(
  departAt: UtcMillis,
  routeHours: number,
  units: SimCounts,
  clock: SeasonClock = NORMAL_CLOCK,
  durationMultiplier = 1,
  againstPlayer = false,
): MarchDrag | null {
  const pace = armyMarchSpeed(units);
  if (pace === null || pace >= 1) return null;
  const slow = ALL_SIM_UNITS.filter((u) => (units[u] ?? 0) > 0 && MARCH_RULES.unitSpeed[u] === pace);
  const rest: SimCounts = Object.fromEntries(
    ALL_SIM_UNITS.filter((u) => (units[u] ?? 0) > 0 && !slow.includes(u)).map((u) => [u, units[u]]),
  );
  if (armyTotal(rest) <= 0) return null;
  const arrive = (army: SimCounts) =>
    planMarchTimes(departAt, routeHours, army, clock, durationMultiplier, againstPlayer).arrivesAt;
  const arrivesAt = arrive(rest);
  return arrivesAt < arrive(units) ? { units: slow, arrivesAt } : null;
}

/** One road of a march: the region it enters, whether it crosses a river, and how long the army walks it. */
export interface MarchLeg {
  readonly regionId: string;
  readonly river: boolean;
  /** Real milliseconds on this road, truce stops excluded. Absent when the arrival is a fixed clash hour. */
  readonly ms?: number;
}

/**
 * The whole walk shared over its roads by their length, so the parts always add up to the total (the 3 h
 * minimum and the decree included). `startFraction` = how far into the first road the army already stands.
 */
export function marchLegs(
  path: readonly string[],
  cum: readonly number[],
  edges: readonly MarchEdge[],
  walkMs: number | null,
  startFraction = 0,
): MarchLeg[] {
  const offset = startFraction * (cum[1] ?? 0);
  const total = (cum.at(-1) ?? 0) - offset;
  return path.slice(1).map((regionId, i) => {
    const from = path[i];
    const river = edges.some(
      (e) => e.crossesRiver && ((e.a === from && e.b === regionId) || (e.b === from && e.a === regionId)),
    );
    const hours = (cum[i + 1] ?? 0) - (i === 0 ? offset : (cum[i] ?? 0));
    return { regionId, river, ...(walkMs !== null && total > 0 ? { ms: (walkMs * hours) / total } : {}) };
  });
}

/** Where an army is on its path: between `from` and `to`, `progress` of the way (0..1). */
export interface ArmyPosition {
  readonly from: string;
  readonly to: string;
  readonly progress: number;
}

/**
 * `cum` = cumulative hours at each path node (`pathHours`, starts with 0). `startFraction` is how far into the
 * first leg the army starts (a recalled army turns around mid-road). `elapsed` is the 0..1 share of the
 * (truce-free) trip done.
 */
export function armyPosition(
  path: readonly string[],
  cum: readonly number[],
  startFraction: number,
  elapsed: number,
): ArmyPosition {
  const first = path[0] ?? '';
  if (path.length < 2) return { from: first, to: first, progress: 0 };
  const total = cum[cum.length - 1] ?? 0;
  const leg0 = (cum[1] ?? 0) - (cum[0] ?? 0);
  const offset = startFraction * leg0;
  const covered = Math.min(total, offset + Math.min(1, Math.max(0, elapsed)) * (total - offset));
  for (let i = 0; i < path.length - 1; i++) {
    const end = cum[i + 1] ?? total;
    const start = cum[i] ?? 0;
    if (covered <= end || i === path.length - 2) {
      const len = end - start;
      return {
        from: path[i] as string,
        to: path[i + 1] as string,
        progress: len > 0 ? Math.min(1, Math.max(0, (covered - start) / len)) : 1,
      };
    }
  }
  return { from: first, to: first, progress: 0 };
}

/** The army's position at `now`, from its stored path and times. */
export function armyPositionAt(
  a: { path: readonly string[]; startFraction: number; departsAt: UtcMillis; arrivesAt: UtcMillis },
  cum: readonly number[],
  now: UtcMillis,
  clock: SeasonClock = NORMAL_CLOCK,
): ArmyPosition {
  return armyPosition(a.path, cum, a.startFraction, marchProgress(a.departsAt, a.arrivesAt, now, clock));
}

/**
 * When the army reaches the far end of the leg it is on (`pos.to`), truce-aware. The map walks the marker
 * there between reloads. Never after `arrivesAt`.
 */
export function legEndsAt(
  a: { path: readonly string[]; startFraction: number; departsAt: UtcMillis; arrivesAt: UtcMillis },
  cum: readonly number[],
  pos: ArmyPosition,
  clock: SeasonClock = NORMAL_CLOCK,
): UtcMillis {
  let i = 0;
  while (i < a.path.length - 1 && !(a.path[i] === pos.from && a.path[i + 1] === pos.to)) i++;
  const total = cum[cum.length - 1] ?? 0;
  const offset = a.startFraction * ((cum[1] ?? 0) - (cum[0] ?? 0));
  const end = cum[i + 1] ?? total;
  const share = total - offset > 0 ? Math.min(1, Math.max(0, (end - offset) / (total - offset))) : 1;
  const duration = awakeBetween(clock, a.departsAt, a.arrivesAt);
  return Math.min(a.arrivesAt, addAwake(clock, a.departsAt, Math.round(share * duration)));
}

export interface RecallPlan {
  /** The way home, starting at the node ahead of the army (the far end of its current leg). */
  readonly path: string[];
  /** How far into the first leg of `path` the army already is. */
  readonly startFraction: number;
  readonly arrivesAt: UtcMillis;
}

/**
 * Turning around: the army retraces what it walked, and needs as long to get back as it walked. `walkMs` is the
 * whole way's walking time when the trip also waits for the night truce, so the wait is not walked back.
 */
export function recallPlan(
  a: { path: readonly string[]; startFraction: number; departsAt: UtcMillis; arrivesAt: UtcMillis },
  cum: readonly number[],
  now: UtcMillis,
  clock: SeasonClock = NORMAL_CLOCK,
  walkMs?: number,
): RecallPlan {
  const pos = armyPositionAt(a, cum, now, clock);
  const i = a.path.indexOf(pos.from);
  const trip = a.arrivesAt - a.departsAt;
  const share = walkMs !== undefined && trip > walkMs ? walkMs / trip : 1;
  const walked = Math.round(Math.max(0, awakeBetween(clock, a.departsAt, now)) * share);
  const minMs = MARCH_RULES.recallMinMinutes * 60_000;
  const arrivesAt = addAwake(clock, now, Math.max(minMs, walked));
  if (pos.progress <= 0.001) {
    const path = a.path.slice(0, i + 1).reverse();
    return path.length >= 2
      ? { path, startFraction: 0, arrivesAt }
      : { path: [a.path[0] as string, a.path[0] as string], startFraction: 0, arrivesAt };
  }
  return { path: a.path.slice(0, i + 2).reverse(), startFraction: 1 - pos.progress, arrivesAt };
}

/** Time to walk back after a battle: as long as the way out took, without its wait for the truce (`walkMs`). */
export function returnArrival(
  departsAt: UtcMillis,
  arrivesAt: UtcMillis,
  now: UtcMillis,
  clock: SeasonClock = NORMAL_CLOCK,
  walkMs = Infinity,
): UtcMillis {
  const out = Math.min(walkMs, awakeBetween(clock, departsAt, arrivesAt));
  return addAwake(clock, now, Math.max(60_000, Math.round(out)));
}

// ----------------------------------------------------------------------------------------------
// Goals and outcomes
// ----------------------------------------------------------------------------------------------

export type MarchGoalRefusal =
  | 'own_region_target'
  | 'neutral_occupy_only'
  | 'capital_raid_only'
  | 'raid_action_required'
  | 'burn_target_required';

export interface MarchGoalRequest {
  readonly goal: 'occupy' | 'raid';
  readonly raidAction?: 'loot' | 'burn' | undefined;
  readonly hasBurnTarget: boolean;
  readonly targetOwnerId: string | null;
  readonly targetIsCapital: boolean;
  readonly myKingdomId: string;
}

/** Capitals can only be raided in this loop; neutral land can only be occupied (GDD §4, §8). */
export function planMarchGoal(r: MarchGoalRequest): MarchGoalRefusal | null {
  if (r.targetOwnerId === r.myKingdomId) return 'own_region_target';
  if (r.targetOwnerId === null) return r.goal === 'occupy' ? null : 'neutral_occupy_only';
  if (r.targetIsCapital && r.goal !== 'raid') return 'capital_raid_only';
  if (r.goal === 'raid') {
    if (!r.raidAction) return 'raid_action_required';
    if (r.raidAction === 'burn' && !r.hasBurnTarget) return 'burn_target_required';
  }
  return null;
}

export const carryCapacity = (units: StoredCounts, combatV6 = false): number => {
  const table = combatV6 ? MARCH_RULES.carryPerUnitRanks : MARCH_RULES.carryPerUnit;
  return Math.floor(ALL_STORED_UNITS.reduce((n, u) => n + (units[u] ?? 0) * table[likeSim(u)], 0));
};

/**
 * Raid loot (GDD §8): 20% of each resource in the defender's stockpile, and no more than the army can carry
 * in total. When the army carries less than that, every resource is scaled down by the same share.
 */
export function lootPlan(stock: StockAmounts, capacity: number): StockCost {
  const want: Record<string, number> = {};
  let total = 0;
  for (const r of STOCK_RESOURCES) {
    const n = Math.floor(Math.max(0, stock[r]) * MARCH_RULES.lootShare);
    if (n > 0) {
      want[r] = n;
      total += n;
    }
  }
  const scale = total > capacity ? Math.max(0, capacity) / total : 1;
  const out: Record<string, number> = {};
  for (const [r, n] of Object.entries(want)) {
    const take = Math.floor(n * scale);
    if (take > 0) out[r] = take;
  }
  return out;
}

/** Burn and occupation both take a building down one level (never below 0). */
export const droppedLevel = (level: number): number => Math.max(0, level - 1);

export const stabilizingUntil = (at: UtcMillis, clock: SeasonClock = NORMAL_CLOCK): UtcMillis =>
  at + realHoursMs(clock, MARCH_RULES.stabilizingHours);

/** Output factor of a region right after an occupation. */
export const stabilizingFactor = (until: UtcMillis | null | undefined, now: UtcMillis): number =>
  until != null && until > now ? MARCH_RULES.stabilizingFactor : 1;

export function sizeBucket(total: number): ArmySizeBucket {
  if (total <= MARCH_RULES.sizeBuckets.small) return 'small';
  if (total <= MARCH_RULES.sizeBuckets.medium) return 'medium';
  return 'large';
}

/** What survives of a side after the sim: standing at the end plus routed (alive, off the field). */
export function survivorsOf(s: { remaining: SimCounts; fled: SimCounts }): SimCounts {
  const out: Partial<Record<SimUnit, number>> = {};
  for (const u of ALL_SIM_UNITS) {
    const n = (s.remaining[u] ?? 0) + (s.fled[u] ?? 0);
    if (n > 0) out[u] = n;
  }
  return out;
}

/** Counts after a fight: soldiers that did not fight stay, the ones that did become the survivors. */
export function afterFight(garrison: SimCounts, fought: SimCounts, survivors: SimCounts): SimCounts {
  const out: Partial<Record<SimUnit, number>> = {};
  for (const u of ALL_SIM_UNITS) {
    const n = Math.max(0, (garrison[u] ?? 0) - (fought[u] ?? 0)) + (survivors[u] ?? 0);
    if (n > 0) out[u] = n;
  }
  return out;
}

// ----------------------------------------------------------------------------------------------
// The warning (GDD §3)
// ----------------------------------------------------------------------------------------------

export const roundArmySize = (total: number): number =>
  Math.max(MARCH_RULES.warningRound, Math.round(total / MARCH_RULES.warningRound) * MARCH_RULES.warningRound);

const UNIT_PLURAL_AR: Readonly<Record<SimUnit, string>> = {
  levy: 'حشد',
  spearman: 'رماحة',
  swordsman: 'سيافة',
  archer: 'رماة',
  healer: 'حكماء',
  catapult: 'مجانيق',
  cavalry: 'فرسان',
};

/** Cairo wall-clock "HH:MM", with "النهارده" / "بكره" when the day is near. */
export function arrivalLabel(arrivesAt: UtcMillis, now: UtcMillis): string {
  const a = toLocal(arrivesAt, GAME_TIME_ZONE);
  const n = toLocal(now, GAME_TIME_ZONE);
  const dayA = Date.UTC(a.year, a.month - 1, a.day);
  const dayN = Date.UTC(n.year, n.month - 1, n.day);
  const diff = Math.round((dayA - dayN) / 86_400_000);
  const hh = String(a.hour).padStart(2, '0');
  const mm = String(a.minute).padStart(2, '0');
  const day = diff <= 0 ? 'النهارده' : diff === 1 ? 'بكره' : 'بعد ' + diff + ' أيام';
  return `${day} الساعة ${hh}:${mm} بتوقيت القاهرة`;
}

/**
 * The push body for a defender: the army's rough size and when it arrives. Unit types only when the region has a
 * watchtower of level 2 or more.
 */
export function warningMessage(p: {
  regionName: string;
  units: SimCounts;
  arrivesAt: UtcMillis;
  now: UtcMillis;
  watchtowerLevel: number;
  dailyClash?: boolean;
}): { title: string; body: string } {
  const size = roundArmySize(armyTotal(p.units));
  let body = `جيش حوالي ${size} جندي هيوصل ${p.regionName} ${arrivalLabel(p.arrivesAt, p.now)}`;
  if (p.watchtowerLevel >= MARCH_RULES.watchtowerDetailLevel) {
    const kinds = ALL_SIM_UNITS.filter((u) => (p.units[u] ?? 0) > 0).map((u) =>
      p.dailyClash ? `${p.units[u]} ${UNIT_PLURAL_AR[u]}` : UNIT_PLURAL_AR[u],
    );
    if (kinds.length) body += `. فيه ${kinds.join(' و')}`;
  } else if (p.dailyClash) {
    const dominant = dominantArmyUnit(p.units);
    if (dominant) body += `، أغلبهم ${UNIT_PLURAL_AR[dominant]}`;
  }
  return { title: 'جيش جاي عليك', body };
}
