/**
 * Combat V6 arrival helpers (step 4): losses from the sim, region protection, and placing fighters into
 * barracks that hold at most 150 (`FORMATION_V6.garrisonMax`). The orchestration is `completeArrival` in march.ts.
 */
import {
  FORMATION_V6,
  SCORE_V6,
  V6_UNITS,
  isV6Unit,
  type SimCounts,
  type UtcMillis,
  type V6Unit,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { addToReserve } from './armyRoster.ts';
import { regionLoadV6 } from './formationsV6.ts';
import { kingdomHasWarRules } from './warRules.ts';

/** One real hour after any battle on a region (GDD §8 Combat V6, decision 2026-12-18): nothing new fights there. */
export const PROTECTION_MS = 3_600_000;

const iso = (t: UtcMillis) => new Date(t).toISOString();
const sum = (c: SimCounts) => Object.values(c).reduce((n, v) => n + (v ?? 0), 0);

/** The region is closed to new battles until this moment (null = open). */
export async function protectedUntil(q: Queryable, regionId: string): Promise<UtcMillis | null> {
  const [r] = await q.query<{ protected_until: Date | null }>(
    'select protected_until from regions where id = $1',
    [regionId],
  );
  return r?.protected_until ? r.protected_until.getTime() : null;
}

/**
 * The region is part of its owner's protected core (capital + the 2 starting regions): an attacker can win the battle
 * and loot, never occupy. The capital counts even where the flag was never written (older seasons).
 */
export async function isCoreRegion(q: Queryable, regionId: string): Promise<boolean> {
  const [r] = await q.query<{ core: boolean }>(
    `select (r.owner_kingdom_id is not null and (r.core_of_kingdom_id = r.owner_kingdom_id
              or exists(select 1 from kingdoms c where c.capital_region_id = r.id))) as core
     from regions r where r.id = $1`,
    [regionId],
  );
  return r?.core === true;
}

/** A starting land still neutral (`MAP-02`): only the kingdom it is reserved for may march on it, all season. */
export async function assertNotReserved(q: Queryable, kingdomId: string, regionId: string): Promise<void> {
  const [r] = await q.query(
    `select 1 from regions where id = $1 and owner_kingdom_id is null
       and core_of_kingdom_id is not null and core_of_kingdom_id <> $2`,
    [regionId, kingdomId],
  );
  if (r) throw new ApiError(409, 'region_reserved');
}

/** Opens a new protection hour on the region (each new battle opens a new hour). */
export async function protectRegion(q: Queryable, regionId: string, at: UtcMillis): Promise<UtcMillis> {
  const until = at + PROTECTION_MS;
  await q.query('update regions set protected_until = $2 where id = $1', [regionId, iso(until)]);
  return until;
}

/** What a battle cost one side. */
export interface SideLosses {
  readonly byType: Readonly<Record<V6Unit, { readonly lost: number }>>;
}

/** Fighters left after the sim: what the side had minus what `byType` says it lost (extras the sim never saw stay). */
export function afterSimV6(have: SimCounts, side: SideLosses): SimCounts {
  const left: SimCounts = {};
  for (const [unit, n] of Object.entries(have)) {
    const lost = isV6Unit(unit) ? side.byType[unit].lost : 0;
    const rest = Math.max(0, (n ?? 0) - lost);
    if (rest > 0) left[unit as keyof SimCounts] = rest;
  }
  return left;
}

/**
 * Regions the kingdom owns that are connected to `from` through its own land, nearest first (BFS by roads;
 * `from` itself is not listed). A region cut off from the kingdom's land by other owners has no such neighbour.
 */
export async function connectedOwnRegions(
  q: Queryable,
  seasonId: string,
  kingdomId: string,
  from: string,
): Promise<string[]> {
  const owned = new Set(
    (
      await q.query<{ id: string }>('select id from regions where season_id = $1 and owner_kingdom_id = $2', [
        seasonId,
        kingdomId,
      ])
    ).map((r) => r.id),
  );
  const roads = await q.query<{ a: string; b: string }>(
    'select region_a as a, region_b as b from region_adjacency where season_id = $1',
    [seasonId],
  );
  const next = new Map<string, string[]>();
  for (const { a, b } of roads) {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }
  const seen = new Set<string>([from]);
  const order: string[] = [];
  for (let queue = [from]; queue.length;) {
    const step: string[] = [];
    for (const r of queue.flatMap((x) => [...(next.get(x) ?? [])].sort())) {
      if (seen.has(r) || !owned.has(r)) continue;
      seen.add(r);
      order.push(r);
      step.push(r);
    }
    queue = step;
  }
  return order;
}

/**
 * Puts fighters into the first of `regions` that has room, then the next, up to 18 per barracks (the load counts
 * fighters, queued training and troops walking in). Returns what did not fit. Writes the garrisons.
 */
export async function placeUnderCap(
  tx: Queryable,
  regions: readonly string[],
  units: SimCounts,
  at: UtcMillis,
): Promise<{ placed: Record<string, SimCounts>; left: SimCounts }> {
  const left: SimCounts = { ...units };
  const placed: Record<string, SimCounts> = {};
  for (const region of regions) {
    if (!sum(left)) break;
    let room = FORMATION_V6.garrisonMax - (await regionLoadV6(tx, region));
    const put: SimCounts = {};
    for (const unit of [...V6_UNITS, ...(Object.keys(left) as (keyof SimCounts)[])]) {
      const have = left[unit as keyof SimCounts] ?? 0;
      const take = Math.min(have, Math.max(0, room));
      if (take <= 0) continue;
      put[unit as keyof SimCounts] = (put[unit as keyof SimCounts] ?? 0) + take;
      left[unit as keyof SimCounts] = have - take;
      room -= take;
    }
    if (sum(put)) {
      await addToReserve(tx, region, put, at);
      placed[region] = put;
    }
  }
  for (const k of Object.keys(left) as (keyof SimCounts)[]) if (!left[k]) Reflect.deleteProperty(left, k);
  return { placed, left };
}

function mergeCounts(a: SimCounts | undefined, b: SimCounts): SimCounts {
  const out: SimCounts = { ...(a ?? {}) };
  for (const [u, n] of Object.entries(b)) {
    if (!n) continue;
    out[u as keyof SimCounts] = (out[u as keyof SimCounts] ?? 0) + n;
  }
  return out;
}

/**
 * Places fighters into `preferred`, then any other owned regions of `kingdomId`, each up to
 * `FORMATION_V6.garrisonMax` (150). If every owned region is full, only the kingdom's capital may
 * hold overflow above 150 (owner decision 2026-12-27), so normal regions never exceed 150 and no
 * troops are lost. With the war rules nobody walks into a besieged region, so those are skipped.
 */
export async function placeWithCapitalOverflow(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  preferred: readonly string[],
  units: SimCounts,
  at: UtcMillis,
): Promise<{ placed: Record<string, SimCounts>; left: SimCounts }> {
  const first = await placeUnderCap(tx, preferred, units, at);
  const placed: Record<string, SimCounts> = { ...first.placed };
  let left: SimCounts = first.left;
  if (!sum(left)) return { placed, left };

  const [capRow] = await tx.query<{ capital_region_id: string | null }>(
    'select capital_region_id from kingdoms where id = $1',
    [kingdomId],
  );
  const capitalId = capRow?.capital_region_id ?? null;
  const tried = new Set(preferred);
  const owned = (
    await tx.query<{ id: string }>(
      'select id from regions where season_id = $1 and owner_kingdom_id = $2 order by id',
      [seasonId, kingdomId],
    )
  ).map((r) => r.id);
  const reachable =
    capitalId && (await kingdomHasWarRules(tx, kingdomId))
      ? new Set(await connectedOwnRegions(tx, seasonId, kingdomId, capitalId))
      : null;
  const other = owned.filter((id) => !tried.has(id) && id !== capitalId && (reachable?.has(id) ?? true));
  const tail = [
    ...other,
    ...(capitalId && owned.includes(capitalId) && !tried.has(capitalId) ? [capitalId] : []),
  ];

  if (tail.length) {
    const second = await placeUnderCap(tx, tail, left, at);
    for (const [r, c] of Object.entries(second.placed)) {
      placed[r] = mergeCounts(placed[r], c);
    }
    left = second.left;
  }

  if (sum(left) && capitalId && owned.includes(capitalId)) {
    await addToReserve(tx, capitalId, left, at);
    placed[capitalId] = mergeCounts(placed[capitalId], left);
    left = {};
  }

  return { placed, left };
}

/** The core loot shield of a kingdom (null = open): after its core was looted, no core region can be looted until then. */
export async function coreLootShieldUntil(q: Queryable, kingdomId: string): Promise<UtcMillis | null> {
  const [r] = await q.query<{ core_loot_shield_until: Date | null }>(
    'select core_loot_shield_until from kingdoms where id = $1',
    [kingdomId],
  );
  return r?.core_loot_shield_until ? r.core_loot_shield_until.getTime() : null;
}

/** Starts the 4 h shield (SCORE_V6.coreLootShieldHours) from a core loot at `at`. */
export async function startCoreLootShield(q: Queryable, kingdomId: string, at: UtcMillis): Promise<void> {
  await q.query('update kingdoms set core_loot_shield_until = $2 where id = $1', [
    kingdomId,
    iso(at + SCORE_V6.coreLootShieldHours * 3_600_000),
  ]);
}
