/**
 * v2 test fixtures: a room with an active season, one kingdom per player, each with a capital, plus one
 * neutral region next to the first capital. Plain inserts, no game services (steps 2–4 add those).
 */
import { createArmy, setArmyUnits } from '../services/armyRoster.ts';
import type { SimCounts, UtcMillis } from '@mamalik/shared';
import type { Queryable } from '../db.ts';

export interface SeededSeason {
  roomId: string;
  seasonId: string;
  /** Same order as the players passed in. */
  kingdoms: { id: string; playerId: string; capitalRegionId: string }[];
  neutralRegionId: string;
}

function one<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error('insert returned no row');
  return row;
}

let codes = 0;
/** A valid, unique invite code (6 chars from the allowed alphabet). */
export function testInviteCode(): string {
  const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let n = codes++;
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[n % alphabet.length];
    n = Math.floor(n / alphabet.length);
  }
  return code;
}

/** Players must already exist in `players`. */
export async function seedActiveSeason(
  db: Queryable,
  players: readonly { id: string; name: string }[],
  startsAt: UtcMillis,
): Promise<SeededSeason> {
  const owner = players[0];
  if (!owner) throw new Error('seedActiveSeason needs at least one player');
  const room = one(
    await db.query<{ id: string }>(
      'insert into rooms (name, created_by, invite_code) values ($1, $2, $3) returning id',
      ['الشلة', owner.id, testInviteCode()],
    ),
  );
  const roomId = room.id;
  for (const [i, p] of players.entries()) {
    await db.query('insert into room_members (room_id, player_id, role) values ($1, $2, $3)', [
      roomId,
      p.id,
      i === 0 ? 'owner' : 'member',
    ]);
  }
  const season = one(
    await db.query<{ id: string }>(
      `insert into seasons (room_id, number, status, starts_at, ends_at, map_seed)
     values ($1, 1, 'active', $2, $3, 'seed') returning id`,
      [roomId, new Date(startsAt).toISOString(), new Date(startsAt + 21 * 86_400_000).toISOString()],
    ),
  );
  const seasonId = season.id;

  const kingdoms: SeededSeason['kingdoms'] = [];
  for (const [i, p] of players.entries()) {
    const k = one(
      await db.query<{ id: string }>(
        `insert into kingdoms (season_id, player_id, name, color, pick_order) values ($1, $2, $3, $4, $5)
       returning id`,
        [seasonId, p.id, p.name, i, i + 1],
      ),
    );
    const r = one(
      await db.query<{ id: string }>(
        `insert into regions (season_id, name, terrain, richness, owner_kingdom_id, start_slot, map_x, map_y)
       values ($1, $2, 'plains', 'normal', $3, $4, $5, 0.5) returning id`,
        [seasonId, `عاصمة ${i + 1}`, k.id, i + 1, (i + 1) / (players.length + 2)],
      ),
    );
    await db.query('update kingdoms set capital_region_id = $2 where id = $1', [k.id, r.id]);
    kingdoms.push({ id: k.id, playerId: p.id, capitalRegionId: r.id });
  }
  const neutral = one(
    await db.query<{ id: string }>(
      `insert into regions (season_id, name, terrain, richness, map_x, map_y)
     values ($1, 'أرض محايدة', 'forest', 'rich', 0.9, 0.9) returning id`,
      [seasonId],
    ),
  );
  const first = kingdoms[0];
  if (!first) throw new Error('no kingdoms');
  const [a, b] = [first.capitalRegionId, neutral.id].sort();
  await db.query('insert into region_adjacency (season_id, region_a, region_b) values ($1, $2, $3)', [
    seasonId,
    a,
    b,
  ]);
  return { roomId, seasonId, kingdoms, neutralRegionId: neutral.id };
}

/** Put an attacking test force in an owned region, reusing a standing army if present. */
export async function seedStandingArmy(db: Queryable, kingdomId: string, regionId: string, units: SimCounts) {
  const [army] = await db.query<{ id: string }>(
    "select id from armies where status = 'standing' and kingdom_id = $1 and region_id = $2 order by created_order",
    [kingdomId, regionId],
  );
  if (!army) return createArmy(db, kingdomId, regionId, units);
  await setArmyUnits(db, army.id, units);
  return army.id;
}
