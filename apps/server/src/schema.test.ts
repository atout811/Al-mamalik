import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { processDueEvents } from './services/events.ts';
import { seedActiveSeason, testInviteCode, type SeededSeason } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const STARTS = Date.UTC(2026, 11, 2, 10);
const P1 = '11111111-1111-4111-8111-111111111111';
const P2 = '22222222-2222-4222-8222-222222222222';

let db: TestDb;
let seeded: SeededSeason;

/** Runs `sql` in its own transaction: true if Postgres rejected it. */
async function rejects(sql: string, params: unknown[] = []): Promise<boolean> {
  try {
    await db.transaction((tx) => tx.query(sql, params));
    return false;
  } catch {
    return true;
  }
}

function kingdom(i: number) {
  const k = seeded.kingdoms[i];
  if (!k) throw new Error(`no kingdom ${i}`);
  return k;
}

function only<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error('no row');
  return row;
}

beforeEach(async () => {
  db = await createTestDb();
  for (const [id, name] of [
    [P1, 'هشام'],
    [P2, 'عمر'],
  ] as const) {
    await db.addAuthUser(id);
    await db.query('insert into players (id, display_name) values ($1, $2)', [id, name]);
  }
  seeded = await seedActiveSeason(
    db,
    [
      { id: P1, name: 'الشمال' },
      { id: P2, name: 'الجنوب' },
    ],
    STARTS,
  );
});
afterEach(() => db.close());

describe('schema v2', () => {
  it('applies every migration from an empty DB and has exactly the v2 tables', async () => {
    const rows = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' order by 1",
    );
    expect(rows.map((r) => r.table_name)).toEqual([
      'agreement_shipments',
      'allied_aid',
      'armies',
      'army_units',
      'assaults',
      'battle_shares',
      'battles',
      'beast_fights',
      'build_queue',
      'camp_fights',
      'campaigns',
      'chests',
      'chronicle_entries',
      'corridor_fights',
      'diplomatic_agreements',
      'expeditions',
      'formation_templates',
      'formations',
      'garrison_moves',
      'garrisons',
      'inbox_items',
      'kingdom_corridors',
      'kingdom_skills',
      'kingdom_tries',
      'kingdom_unit_levels',
      'kingdoms',
      'market_counters',
      'next_season_votes',
      'players',
      'private_messages',
      'protection_clashes',
      'push_outbox',
      'push_subscriptions',
      'raid_takings',
      'region_adjacency',
      'region_sightings',
      'region_sites',
      'region_slots',
      'regions',
      'room_members',
      'rooms',
      'scheduled_events',
      'score_events',
      'scouting_reports',
      'season_beasts',
      'season_landmarks',
      'seasons',
      'shared_scouts',
      'training_queue',
      'treaties',
      'unit_upgrades',
    ]);
    const noRls = await db.query<{ relname: string }>(
      `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`,
    );
    expect(noRls).toEqual([]);
  });

  it('rooms: invite codes are unique and well-formed; one owner; one open season', async () => {
    const code = testInviteCode();
    await db.query('insert into rooms (name, created_by, invite_code) values ($1, $2, $3)', ['ب', P2, code]);
    expect(
      await rejects('insert into rooms (name, created_by, invite_code) values ($1, $2, $3)', ['ج', P2, code]),
    ).toBe(true);
    expect(
      await rejects('insert into rooms (name, created_by, invite_code) values ($1, $2, $3)', [
        'ج',
        P2,
        'abc1',
      ]),
    ).toBe(true);
    expect(
      await rejects("insert into room_members (room_id, player_id, role) values ($1, $2, 'owner')", [
        seeded.roomId,
        P2,
      ]),
    ).toBe(true);
    // Lobby seasons need no dates; only one non-ended season per room.
    expect(
      await rejects("insert into seasons (room_id, number, status) values ($1, 2, 'lobby')", [seeded.roomId]),
    ).toBe(true);
    await db.query("update seasons set status = 'ended' where id = $1", [seeded.seasonId]);
    await db.query("insert into seasons (room_id, number, status) values ($1, 2, 'lobby')", [seeded.roomId]);
    expect(
      await rejects("insert into seasons (room_id, number, status) values ($1, 3, 'active')", [
        seeded.roomId,
      ]),
    ).toBe(true);
  });

  it('region sites: stars 1–3, known kinds, level ≥ 0', async () => {
    const region = seeded.neutralRegionId;
    const site = (kind: string, stars: number, level = 0, position = 0) =>
      rejects(
        'insert into region_sites (region_id, position, kind, stars, level) values ($1, $2, $3, $4, $5)',
        [region, position, kind, stars, level],
      );
    expect(await site('farmland', 0)).toBe(true);
    expect(await site('farmland', 4)).toBe(true);
    expect(await site('horses', 2)).toBe(true);
    expect(await site('gold_vein', 3, -1)).toBe(true);
    expect(await site('gold_vein', 3, 0, 0)).toBe(false);
    expect(await site('forest', 1, 0, 0)).toBe(true); // same position twice
  });

  it('region slots: empty means level 0; one fort per region', async () => {
    const region = kingdom(0).capitalRegionId;
    const slot = (position: number, building: string | null, level: number) =>
      rejects('insert into region_slots (region_id, position, building, level) values ($1, $2, $3, $4)', [
        region,
        position,
        building,
        level,
      ]);
    expect(await slot(0, null, 1)).toBe(true);
    expect(await slot(0, 'barracks', 0)).toBe(true);
    expect(await slot(0, 'castle', 1)).toBe(true);
    expect(await slot(0, null, 0)).toBe(false);
    expect(await slot(1, 'fort', 1)).toBe(false);
    expect(await slot(2, 'fort', 1)).toBe(true);
    expect(await slot(4, 'barracks', 1)).toBe(true);
  });

  it('formations: one per region or army, ≤ 48 squads, legacy and V5 coordinates', async () => {
    const kingdomId = kingdom(0).id;
    const region = kingdom(0).capitalRegionId;
    const formation = (cells: unknown, regionId: string | null = region) =>
      rejects('insert into formations (kingdom_id, region_id, cells) values ($1, $2, $3::jsonb)', [
        kingdomId,
        regionId,
        JSON.stringify(cells),
      ]);
    const squad = (col: number | null, row: number | null, unit = 'spearman', size = 20) => ({
      unit,
      size,
      col,
      row,
    });
    expect(await formation([squad(3, 0)])).toBe(true);
    expect(await formation([squad(0, 5)])).toBe(true);
    expect(await formation([squad(0, 0, 'dragon')])).toBe(true);
    expect(await formation([squad(0, 0, 'archer', 0)])).toBe(true);
    expect(await formation([{ unit: 'archer', col: 0, row: 0 }])).toBe(true);
    const fineCells = Array.from({ length: 48 }, (_, i) => ({
      unit: 'archer',
      size: 3,
      x: i % 12,
      y: Math.floor(i / 12),
    }));
    expect(await formation([...fineCells, { unit: 'archer', size: 3, x: 0, y: 4 }])).toBe(true);
    expect(await formation(fineCells, kingdom(1).capitalRegionId)).toBe(false);
    expect(await formation([], null)).toBe(true); // neither region nor army
    // A reserve squad has no position; cavalry is allowed by the Combat V3 unit check.
    expect(
      await formation([
        squad(0, 0),
        squad(1, 1, 'cavalry', 10),
        squad(2, 4, 'healer', 5),
        squad(null, null, 'levy', 40),
      ]),
    ).toBe(false);
    expect(await formation([])).toBe(true); // second formation for the same region
  });

  it('formation templates: at most 5 per kingdom, one default, ratios in (0, 1]', async () => {
    const kingdomId = kingdom(0).id;
    const template = (slot: number, name: string, cells: unknown = [], isDefault = false) =>
      rejects(
        `insert into formation_templates (kingdom_id, slot, name, kind, is_default, cells)
         values ($1, $2, $3, 'defence', $4, $5::jsonb)`,
        [kingdomId, slot, name, isDefault, JSON.stringify(cells)],
      );
    for (const slot of [1, 2, 3, 4, 5]) expect(await template(slot, `قالب ${slot}`)).toBe(false);
    expect(await template(6, 'زيادة')).toBe(true);
    await db.query('delete from formation_templates where kingdom_id = $1', [kingdomId]);
    expect(await template(1, 'حدود', [{ unit: 'spearman', share: 0.5, col: 1, row: 2 }], true)).toBe(false);
    expect(await template(2, 'داخلي', [], true)).toBe(true);
    expect(await template(2, 'داخلي', [{ unit: 'spearman', share: 1.5, col: 1, row: 2 }])).toBe(true);
    expect(await template(2, 'داخلي', [{ unit: 'spearman', share: 0.5, col: 1 }])).toBe(true);
  });

  it('Combat V6: the four new unit ids are storable; unit levels and upgrades keep their invariants', async () => {
    const [k1] = [kingdom(0)];
    for (const unit of ['shieldbearer', 'halberdier', 'sapper', 'hakim'])
      expect(
        await rejects('insert into garrisons (region_id, unit_type, count) values ($1, $2, 3)', [
          seeded.neutralRegionId,
          unit,
        ]),
      ).toBe(false);
    expect(
      await rejects("insert into garrisons (region_id, unit_type, count) values ($1, 'wizard', 3)", [
        seeded.neutralRegionId,
      ]),
    ).toBe(true);
    const level = (unit: string, lvl: number) =>
      rejects('insert into kingdom_unit_levels (kingdom_id, unit_type, level) values ($1, $2, $3)', [
        k1.id,
        unit,
        lvl,
      ]);
    expect(await level('levy', 2)).toBe(true);
    expect(await level('archer', 0)).toBe(true);
    expect(await level('archer', 5)).toBe(true);
    expect(await level('archer', 4)).toBe(false);
    expect(await level('archer', 3)).toBe(true); // one row per kingdom and type
    const upgrade = (from: number, to: number, status = 'in_progress') =>
      rejects(
        `insert into unit_upgrades (kingdom_id, unit_type, from_level, to_level, status, completes_at)
         values ($1, 'hakim', $2, $3, $4, now())`,
        [k1.id, from, to, status],
      );
    expect(await upgrade(1, 3)).toBe(true);
    expect(await upgrade(4, 5)).toBe(true);
    expect(await upgrade(1, 2)).toBe(false);
    expect(await upgrade(2, 3)).toBe(true); // one upgrade at a time per kingdom
    expect(await upgrade(2, 3, 'done')).toBe(false);
  });

  it('armies, garrisons and battles keep their invariants', async () => {
    const [k1, k2] = [kingdom(0), kingdom(1)];
    const army = (goal: string, raid: string | null, from: string, to: string) =>
      rejects(
        `insert into armies (season_id, kingdom_id, goal, raid_action, origin_region_id, target_region_id, path,
           departs_at, arrives_at)
         values ($1, $2, $3, $4, $5, $6, '[]', $7, $8)`,
        [
          seeded.seasonId,
          k1.id,
          goal,
          raid,
          from,
          to,
          new Date(STARTS).toISOString(),
          new Date(STARTS + 3 * 3_600_000).toISOString(),
        ],
      );
    expect(await army('raid', null, k1.capitalRegionId, k2.capitalRegionId)).toBe(true);
    expect(await army('occupy', 'loot', k1.capitalRegionId, k2.capitalRegionId)).toBe(true);
    expect(await army('occupy', null, k1.capitalRegionId, k1.capitalRegionId)).toBe(true);
    expect(await army('raid', 'burn', k1.capitalRegionId, k2.capitalRegionId)).toBe(false);

    expect(
      await rejects("insert into garrisons (region_id, unit_type, count) values ($1, 'archer', -1)", [
        seeded.neutralRegionId,
      ]),
    ).toBe(true);
    expect(
      await rejects("insert into garrisons (region_id, unit_type, count) values ($1, 'archer', 30)", [
        seeded.neutralRegionId,
      ]),
    ).toBe(false);

    const battle = (kind: string, region: string | null, goal: string | null) =>
      rejects(
        `insert into battles (season_id, kind, region_id, attacker_kingdom_id, goal, result, seed, sim_version, log,
           fought_at)
         values ($1, $2, $3, $4, $5, 'defender', 'seed', 1, '{}', now())`,
        [seeded.seasonId, kind, region, k1.id, goal],
      );
    expect(await battle('march', null, 'raid')).toBe(true);
    expect(await battle('march', seeded.neutralRegionId, null)).toBe(true);
    expect(await battle('march', seeded.neutralRegionId, 'occupy')).toBe(false);
    expect(await battle('training', null, null)).toBe(false);
  });

  it('build queue targets exactly one site or slot', async () => {
    const region = kingdom(0).capitalRegionId;
    const site = only(
      await db.query<{ id: string }>(
        "insert into region_sites (region_id, position, kind, stars) values ($1, 0, 'farmland', 2) returning id",
        [region],
      ),
    );
    const slot = only(
      await db.query<{ id: string }>(
        'insert into region_slots (region_id, position) values ($1, 0) returning id',
        [region],
      ),
    );
    const build = (siteId: string | null, slotId: string | null, building: string | null) =>
      rejects(
        `insert into build_queue (kingdom_id, site_id, slot_id, building, target_level, position)
         values ($1, $2, $3, $4, 1, 1)`,
        [kingdom(0).id, siteId, slotId, building],
      );
    expect(await build(site.id, slot.id, 'barracks')).toBe(true);
    expect(await build(null, null, null)).toBe(true);
    expect(await build(null, slot.id, null)).toBe(true);
    expect(await build(site.id, null, 'barracks')).toBe(true);
    expect(await build(site.id, null, null)).toBe(false);
    expect(await build(null, slot.id, 'barracks')).toBe(false);
    expect(await build(site.id, null, null)).toBe(true); // already queued
  });

  it('deleting a season removes its whole world', async () => {
    await db.query('delete from seasons where id = $1', [seeded.seasonId]);
    for (const table of ['kingdoms', 'regions', 'region_adjacency', 'battles', 'scheduled_events']) {
      const [row] = await db.query<{ n: number }>(`select count(*)::int as n from ${table}`);
      expect(row?.n, table).toBe(0);
    }
    const [members] = await db.query<{ n: number }>('select count(*)::int as n from room_members');
    expect(members?.n).toBe(2);
  });
});

describe('events', () => {
  it('fails an event type no step has registered yet, then gives up after 5 tries', async () => {
    await db.query(
      `insert into scheduled_events (season_id, type, fires_at, idempotency_key) values ($1, 'march_arrive', $2, 'k')`,
      [seeded.seasonId, new Date(STARTS).toISOString()],
    );
    for (let i = 0; i < 5; i++) expect(await processDueEvents(db, STARTS + 1000)).toBe(0);
    const [event] = await db.query<{ status: string; last_error: string }>(
      'select status, last_error from scheduled_events',
    );
    expect(event).toEqual({ status: 'failed', last_error: 'no handler for event type "march_arrive"' });
  });
});
