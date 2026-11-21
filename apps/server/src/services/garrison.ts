import {
  DEFAULT_DEFENCE_RULE,
  isDefenceRule,
  resolveGarrison,
  validateGarrison,
  type FortPiece,
  type DefenceGarrison,
  type GarrisonCommand,
  type GarrisonOrders,
  type PostCell,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockKingdom } from './build.ts';
import { cleanUnits } from './kingdoms.ts';

/** Units standing in the capital right now. */
async function capitalStationed(db: Queryable, kingdomId: string, capitalRegionId: string | null) {
  if (!capitalRegionId) return {};
  const [row] = await db.query<{ units: Record<string, number> }>(
    `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
    [kingdomId, capitalRegionId],
  );
  return cleanUnits(row?.units ?? {});
}

/**
 * The garrison as battle sim v2 reads it: saved orders clamped to the troops really in the capital,
 * the rest in the reserve. A kingdom that never saved orders gets everything in the reserve.
 */
export async function loadGarrison(db: Queryable, kingdomId: string): Promise<DefenceGarrison> {
  const [k] = await db.query<{ capital_region_id: string | null }>(
    'select capital_region_id from kingdoms where id = $1',
    [kingdomId],
  );
  const stationed = await capitalStationed(db, kingdomId, k?.capital_region_id ?? null);
  const [g] = await db.query<{
    wall: Record<string, number>;
    gate: Record<string, number>;
    rule: string;
    posts: PostCell[] | null;
    reserve_at: PostCell | null;
  }>('select wall, gate, rule, posts, reserve_at from garrisons where kingdom_id = $1', [kingdomId]);
  const orders: GarrisonOrders = {
    wall: cleanUnits(g?.wall ?? {}),
    gate: cleanUnits(g?.gate ?? {}),
    rule: g && isDefenceRule(g.rule) ? g.rule : DEFAULT_DEFENCE_RULE,
    ...(g?.posts?.length ? { posts: g.posts } : {}),
    ...(g?.reserve_at ? { reserveAt: g.reserve_at } : {}),
  };
  return resolveGarrison(stationed, orders);
}

export interface GarrisonView {
  wall: DefenceGarrison['wall'];
  gate: DefenceGarrison['gate'];
  reserve: DefenceGarrison['reserve'];
  rule: DefenceGarrison['rule'];
  posts: readonly PostCell[];
  reserveAt: PostCell | null;
}

export async function getGarrisonView(db: Queryable, kingdomId: string): Promise<GarrisonView> {
  const { wall, gate, reserve, rule, posts, reserveAt } = await loadGarrison(db, kingdomId);
  return { wall, gate, reserve, rule, posts: posts ?? [], reserveAt: reserveAt ?? null };
}

export async function setGarrison(
  db: Db,
  input: { userId: string; kingdomId: string; orders: GarrisonCommand; now: UtcMillis },
): Promise<void> {
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now) {
      throw new ApiError(409, 'season_closed');
    }
    const stationed = await capitalStationed(tx, kingdom.id, kingdom.capital_region_id);
    const pieces = await tx.query<FortPiece>(
      'select kind, col, row from fortifications where kingdom_id = $1',
      [kingdom.id],
    );
    const check = validateGarrison({ ...input.orders, stationed, pieces });
    if (!check.ok) throw new ApiError(409, check.error);
    await tx.query(
      `insert into garrisons (kingdom_id, wall, gate, rule, posts, reserve_at, updated_at)
       values ($1, $2::jsonb, $3::jsonb, $4, $5::jsonb, $6::jsonb, $7)
       on conflict (kingdom_id) do update set wall = excluded.wall, gate = excluded.gate,
         rule = excluded.rule, posts = excluded.posts, reserve_at = excluded.reserve_at,
         updated_at = excluded.updated_at`,
      [
        kingdom.id,
        JSON.stringify(check.orders.wall),
        JSON.stringify(check.orders.gate),
        check.orders.rule,
        JSON.stringify(check.orders.posts ?? []),
        check.orders.reserveAt ? JSON.stringify(check.orders.reserveAt) : null,
        new Date(input.now).toISOString(),
      ],
    );
  });
}
