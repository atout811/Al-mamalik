import {
  generateSites,
  MS_PER_HOUR,
  RESOURCES,
  checkStaffing,
  raidEffect,
  recruitHeadroom,
  SITE_DEFS,
  SITE_RAID,
  toolsCost,
  type ResourceId,
  type SiteStaffing,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError, resourceRefusal } from '../errors.ts';
import { lockKingdom } from './build.ts';
import { processDueEvents } from './events.ts';
import { refreshEconomy } from './army.ts';
import { militaryPopulation, settlePeople } from './popularity.ts';
import { enqueuePush } from './push.ts';
import { changeStock, settledStock } from './politicsSupport.ts';
import type { KingdomRow } from './kingdoms.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

/** Every staffed or equipped site of one kingdom. */
export async function loadStaffing(tx: Queryable, kingdomId: string): Promise<SiteStaffing[]> {
  const rows = await tx.query<{
    region_id: string;
    site_key: string;
    workers: number;
    tools: boolean;
    idle_until: Date | null;
    damage: number;
  }>(
    'select region_id, site_key, workers, tools, idle_until, damage from site_staffing where kingdom_id = $1',
    [kingdomId],
  );
  return rows.map((r) => ({
    regionId: r.region_id,
    siteKey: r.site_key,
    workers: r.workers,
    tools: r.tools,
    idleUntil: r.idle_until ? r.idle_until.getTime() : null,
    damage: r.damage,
  }));
}

/** People working world sites. They come out of the headcount, like soldiers. */
export async function siteWorkers(tx: Queryable, kingdomId: string): Promise<number> {
  const [row] = await tx.query<{ total: string | number | null }>(
    'select sum(workers) as total from site_staffing where kingdom_id = $1',
    [kingdomId],
  );
  return Number(row?.total ?? 0);
}

export interface StaffInput {
  readonly userId: string;
  readonly kingdomId: string;
  readonly regionId: string;
  readonly siteKey: string;
  readonly workers: number;
  readonly tools?: boolean | undefined;
  readonly now: UtcMillis;
}

/**
 * Sets the crew of one site (0 sends everyone home) and optionally buys its tools. Workers come out of
 * the people: the change must fit in `recruitHeadroom`. Output joins the rates through `refreshEconomy`.
 */
export async function staffSite(db: Db, input: StaffInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now)
      throw new ApiError(409, 'season_closed');
    if (kingdom.starts_at.getTime() > input.now) throw new ApiError(409, 'season_not_started');

    const [region] = await tx.query<{
      id: string;
      terrain: TerrainId;
      has_iron: boolean;
      owner_kingdom_id: string | null;
    }>(
      'select id, terrain, has_iron, owner_kingdom_id from regions where id = $1 and season_id = $2 for update',
      [input.regionId, kingdom.season_id],
    );
    if (!region) throw new ApiError(404, 'not_found');
    if (region.owner_kingdom_id !== kingdom.id) throw new ApiError(403, 'site_not_yours');
    const site = generateSites(
      region.id,
      region.terrain,
      region.has_iron,
      kingdom.capital_region_id === region.id,
    ).find((s) => s.key === input.siteKey);
    if (!site) throw new ApiError(404, 'site_not_found');

    const all = await loadStaffing(tx, kingdom.id);
    const current = all.find((s) => s.regionId === region.id && s.siteKey === site.key);
    const { state } = await settlePeople(tx, kingdom, input.now);
    const headroom = recruitHeadroom(state.population, await militaryPopulation(tx, kingdom.id));
    const refusal = checkStaffing(site.kind, current?.workers ?? 0, input.workers, headroom);
    if (refusal === 'too_many_workers') throw new ApiError(409, 'site_crew_too_big');
    if (refusal === 'not_enough_people') throw new ApiError(409, 'not_enough_population');
    if (refusal) throw new ApiError(404, 'site_not_found');

    const buying = input.tools === true && !current?.tools;
    if (buying) {
      // Rule 4: the first site a kingdom ever equips gets cheap tools.
      const first = !all.some((s) => s.tools);
      const cost = toolsCost(site.kind, first);
      const stock = settledStock(kingdom, input.now);
      const missing = resourceRefusal(stock.amounts, cost);
      if (missing) throw missing;
      await changeStock(
        tx,
        kingdom,
        stock,
        Object.fromEntries(Object.entries(cost).map(([r, n]) => [r, -(n ?? 0)])),
      );
    }
    await tx.query(
      `insert into site_staffing (region_id, site_key, kingdom_id, workers, tools, updated_at)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (region_id, site_key) do update
         set workers = excluded.workers, tools = excluded.tools,
             kingdom_id = excluded.kingdom_id, updated_at = excluded.updated_at`,
      [region.id, site.key, kingdom.id, input.workers, buying || (current?.tools ?? false), iso(input.now)],
    );
    const fresh = await lockKingdom(tx, kingdom.id);
    if (fresh) await refreshEconomy(tx, fresh, input.now);
  });
}

/** Rows follow the region: the new owner starts with nothing (the old crew walks home). */
export async function clearStaffing(tx: Queryable, regionId: string): Promise<void> {
  await tx.query('delete from site_staffing where region_id = $1', [regionId]);
}

/** Refuses a raid march whose site is missing, empty or already idle. */
export async function checkRaidTarget(
  tx: Queryable,
  region: { id: string; terrain: TerrainId; has_iron: boolean },
  siteKey: string,
  at: UtcMillis,
): Promise<void> {
  const site = generateSites(region.id, region.terrain, region.has_iron, false).find(
    (s) => s.key === siteKey,
  );
  if (!site) throw new ApiError(409, 'raid_no_site');
  const [staff] = await tx.query<{ workers: number; idle_until: Date | null }>(
    'select workers, idle_until from site_staffing where region_id = $1 and site_key = $2',
    [region.id, siteKey],
  );
  if (!staff || staff.workers <= 0) throw new ApiError(409, 'raid_site_empty');
  if (staff.idle_until && staff.idle_until.getTime() > at) throw new ApiError(409, 'raid_site_idle');
}

export interface RaidResult {
  readonly kind: string;
  readonly resource: ResourceId;
  readonly stolen: number;
}

/**
 * The raid's effect, once the attacker has won the fight at the region: the attacker carries off a few
 * hours of the site's output (never more than the owner holds) and the site is idle for a while. The
 * owner's economy restarts it with a scheduled rebalance. Returns null when there was nothing to hit.
 */
export async function applyRaid(
  tx: Queryable,
  attacker: KingdomRow,
  owner: KingdomRow,
  regionId: string,
  siteKey: string,
  at: UtcMillis,
): Promise<RaidResult | null> {
  const [staff] = await tx.query<{
    workers: number;
    tools: boolean;
    idle_until: Date | null;
    damage: number;
  }>(
    'select workers, tools, idle_until, damage from site_staffing where region_id = $1 and site_key = $2 and kingdom_id = $3',
    [regionId, siteKey, owner.id],
  );
  const [region] = await tx.query<{ id: string; terrain: TerrainId; has_iron: boolean }>(
    'select id, terrain, has_iron from regions where id = $1',
    [regionId],
  );
  if (!staff || !region) return null;
  const site = generateSites(region.id, region.terrain, region.has_iron, false).find(
    (s) => s.key === siteKey,
  );
  if (!site) return null;
  const ownerFresh = (await lockKingdom(tx, owner.id)) ?? owner;
  const ownerStock = settledStock(ownerFresh, at);
  const effect = raidEffect(
    site.kind,
    {
      workers: staff.workers,
      tools: staff.tools,
      idleUntil: staff.idle_until?.getTime() ?? null,
      damage: staff.damage,
    },
    ownerStock.amounts[SITE_DEFS[site.kind].resource],
    at,
  );
  if (!effect) return null;
  await changeStock(tx, ownerFresh, ownerStock, { [effect.resource]: -effect.stolen });
  const attackerFresh = (await lockKingdom(tx, attacker.id)) ?? attacker;
  const attackerStock = settledStock(attackerFresh, at);
  const room = Math.max(
    0,
    attackerStock.resources[effect.resource].cap - attackerStock.amounts[effect.resource],
  );
  const gained = Math.min(room, effect.stolen);
  if (gained > 0) await changeStock(tx, attackerFresh, attackerStock, { [effect.resource]: gained });
  await tx.query(
    'update site_staffing set idle_until = $3, raided_at = $4 where region_id = $1 and site_key = $2',
    [regionId, siteKey, iso(effect.idleUntil), iso(at)],
  );
  const stamp = iso(effect.idleUntil);
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'economy_rebalance', $2::jsonb, $3, $4)
     on conflict (idempotency_key) do nothing`,
    [
      owner.season_id,
      JSON.stringify({ kingdomId: owner.id }),
      stamp,
      `site_resume:${regionId}:${siteKey}:${stamp}`,
    ],
  );
  const resourceName = RESOURCES.find((r) => r.id === effect.resource)?.nameAr ?? '';
  await enqueuePush(tx, owner.player_id, {
    title: 'غارة على موقعك',
    body: `${attacker.name} نهب ${SITE_DEFS[site.kind].nameAr} عندك وخد ${Math.round(effect.stolen)} ${resourceName}. الموقع هيرجع يشتغل بعد ${Math.round((effect.idleUntil - at) / MS_PER_HOUR)} ساعات.`,
    url: '/',
  });
  return { kind: site.kind, resource: effect.resource, stolen: effect.stolen };
}

export interface RaidPreview {
  siteKey: string;
  kind: string;
  resource: ResourceId;
  workers: number;
  /** What a win would carry off at most (the owner may hold less), and how long the site would stand idle. */
  stolen: number;
  idleHours: number;
  blocked: 'not_foreign' | 'no_site' | 'empty' | 'idle' | null;
}

/** What a raid on one site would take, for the march preview. Never throws: `blocked` says why not. */
export async function previewRaid(
  db: Queryable,
  region: { id: string; terrain: TerrainId; hasIron: boolean; foreign: boolean; isCapital: boolean },
  siteKey: string,
  at: UtcMillis,
): Promise<RaidPreview> {
  const site = generateSites(region.id, region.terrain, region.hasIron, region.isCapital).find(
    (s) => s.key === siteKey,
  );
  const [staff] = await db.query<{
    workers: number;
    tools: boolean;
    idle_until: Date | null;
    damage: number;
  }>('select workers, tools, idle_until, damage from site_staffing where region_id = $1 and site_key = $2', [
    region.id,
    siteKey,
  ]);
  const kind = site?.kind ?? 'forest';
  const effect = staff
    ? raidEffect(
        kind,
        {
          workers: staff.workers,
          tools: staff.tools,
          idleUntil: staff.idle_until?.getTime() ?? null,
          damage: staff.damage,
        },
        Number.POSITIVE_INFINITY,
        at,
      )
    : null;
  const idle = !!staff?.idle_until && staff.idle_until.getTime() > at;
  return {
    siteKey,
    kind,
    resource: SITE_DEFS[kind].resource,
    workers: staff?.workers ?? 0,
    stolen: effect?.stolen ?? 0,
    idleHours: SITE_RAID.idleHours,
    blocked:
      !region.foreign || region.isCapital
        ? 'not_foreign'
        : !site
          ? 'no_site'
          : idle
            ? 'idle'
            : !staff || staff.workers <= 0
              ? 'empty'
              : null,
  };
}
