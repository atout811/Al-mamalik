import {
  regionField,
  REGION_FIELD,
  roadEntrySide,
  validateRegionFieldOrders,
  type ApproachSide,
  type FortifiedRegion,
  type RegionFieldCommand,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockKingdom } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits } from './kingdoms.ts';

export function fortRegions(tx: Queryable, seasonId: string): Promise<FortifiedRegion[]> {
  return tx.query<FortifiedRegion>(
    `select r.id, r.terrain, r.owner_kingdom_id as "ownerKingdomId",
            coalesce(k.capital_region_id = r.id, false) as "isCapital", coalesce(b.level, 0) as "fortLevel"
     from regions r left join kingdoms k on k.id = r.owner_kingdom_id
     left join buildings b on b.region_id = r.id and b.kingdom_id = r.owner_kingdom_id and b.type = 'fort'
     where r.season_id = $1`,
    [seasonId],
  );
}

export async function fieldEntrySide(
  tx: Queryable,
  from: string | null | undefined,
  to: string,
): Promise<ApproachSide> {
  if (!from) return 'S';
  const points = await tx.query<{ id: string; x: number; y: number }>(
    `select id, map_x as x, map_y as y from regions where id in ($1, $2)`,
    [from, to],
  );
  const source = points.find((p) => p.id === from);
  const target = points.find((p) => p.id === to);
  return source && target ? roadEntrySide(source, target) : 'S';
}

export async function setRegionField(
  db: Db,
  input: { userId: string; kingdomId: string; regionId: string; orders: RegionFieldCommand; now: UtcMillis },
): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    const [region] = await tx.query<{ owner_kingdom_id: string | null; terrain: TerrainId }>(
      'select owner_kingdom_id, terrain from regions where id = $1 and season_id = $2 for update',
      [input.regionId, kingdom.season_id],
    );
    if (region?.owner_kingdom_id !== kingdom.id) throw new ApiError(404, 'not_found');
    if (input.regionId === kingdom.capital_region_id) throw new ApiError(409, 'wrong_location');
    if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now) {
      throw new ApiError(409, 'season_closed');
    }
    if (kingdom.starts_at.getTime() > input.now) throw new ApiError(409, 'season_not_started');
    const [army] = await tx.query<{ units: Record<string, number> }>(
      `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
      [kingdom.id, input.regionId],
    );
    const error = validateRegionFieldOrders(region.terrain, cleanUnits(army?.units ?? {}), input.orders);
    if (error === 'field_bad_position')
      throw new ApiError(409, error, {
        need: regionField(region.terrain)
          .filter((p) => p.id !== 'camp')
          .map((p) => p.id),
        have: Object.keys(input.orders.placements),
      });
    if (error === 'field_bad_stance')
      throw new ApiError(409, error, { need: REGION_FIELD.ambushTerrain, have: region.terrain });
    if (error) throw new ApiError(409, error);
    await tx.query('update regions set field_orders = $2::jsonb where id = $1', [
      input.regionId,
      JSON.stringify(input.orders),
    ]);
  });
}
