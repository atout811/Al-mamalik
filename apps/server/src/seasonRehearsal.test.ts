import { expect, it } from 'vitest';
import type { SeasonMapView } from '@mamalik/shared';
import { buildApp } from './app.ts';
import { processDueEvents } from './services/events.ts';
import { createTestDb } from './test/testDb.ts';

it('warns an offline defender, defers PvP through truce, resolves once and rolls the room over', async () => {
  const db = await createTestDb();
  const hour = 3_600_000;
  let now = Date.UTC(2026, 11, 1, 10);
  const app = buildApp({
    db,
    now: () => now,
    verifyToken: async (token) => ({ id: token.slice(5) }),
    mapSeed: () => 'test-v6-arrival',
  });
  const a = '00000001-0000-4000-8000-000000000000';
  const b = '00000002-0000-4000-8000-000000000000';
  const c = '00000003-0000-4000-8000-000000000000';
  const request = async (who: string, method: 'GET' | 'PUT' | 'POST', url: string, payload?: object) => {
    const res = await app.inject({
      method,
      url,
      headers: { authorization: 'Bearer user:' + who },
      ...(payload ? { payload } : {}),
    });
    expect(res.statusCode, res.body.slice(0, 300)).toBeLessThan(300);
    return res.json();
  };
  try {
    for (const [who, displayName] of [
      [a, 'كريم'],
      [b, 'منى'],
      [c, 'سيف'],
    ] as const) {
      await db.addAuthUser(who);
      await request(who, 'PUT', '/me', { displayName });
    }
    const { room } = await request(a, 'POST', '/rooms', { name: 'الشلة' });
    const path = '/rooms/' + room.id + '/';
    const map = async (who: string): Promise<SeasonMapView> => (await request(who, 'GET', path + 'map')).map;
    for (const who of [b, c]) await request(who, 'POST', '/rooms/join', { code: room.inviteCode });
    await request(a, 'POST', path + 'start', {});
    const old = await map(a);
    const defender = await map(b);
    // Put both armies on the same frontier without relying on a particular expansion route.
    const [pair] = await db.query<{ home: string; target: string }>(
      `select m.id as home, o.id as target from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
       where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null limit 1`,
      [old.myKingdomId],
    );
    if (!pair) throw new Error('missing neutral neighbour');
    await db.query('update regions set owner_kingdom_id=$1 where id=$2', [defender.myKingdomId, pair.target]);
    await db.query('delete from garrisons where region_id in ($1,$2)', [pair.home, pair.target]);
    await db.query(
      "insert into garrisons(region_id,unit_type,count) values ($1,'archer',8),($2,'shieldbearer',4)",
      [pair.home, pair.target],
    );
    // 03:00 Cairo, no further defender requests until after resolution.
    now = Date.UTC(2026, 11, 2, 1);
    const { army } = await request(a, 'POST', path + 'armies', {
      fromRegionId: pair.home,
      targetRegionId: pair.target,
      units: { archer: 8 },
      goal: 'raid',
      raidAction: 'loot',
    });
    expect(army.arrivesAt).toBe(Date.UTC(2026, 11, 2, 7));
    const warnings = () =>
      db.query("select id from push_outbox where player_id=$1 and title='جيش جاي عليك'", [b]);
    expect(await warnings()).toHaveLength(1);
    const fights = () => db.query<{ id: string }>("select id from battles where kind='march'");
    now = army.arrivesAt - 1;
    await processDueEvents(db, now, {});
    expect(await fights()).toHaveLength(0);
    now++;
    await processDueEvents(db, now, {});
    await processDueEvents(db, now, {});
    expect(await warnings()).toHaveLength(1);
    const battles = await fights();
    expect(battles).toHaveLength(1);
    expect(await db.query('select protected_until from regions where id=$1', [pair.target])).toEqual([
      { protected_until: new Date(now + hour) },
    ]);
    const url = '/battles/' + battles[0]?.id;
    const { battle } = await request(b, 'GET', url);
    expect(battle.log.summary).toBeDefined();
    expect(battle).not.toHaveProperty('seed');
    expect((await request(a, 'GET', url)).battle.log).toEqual(battle.log);
    now = old.season.endsAt;
    await processDueEvents(db, now, {});
    expect((await map(b)).finalStandings).toHaveLength(3);
    await request(b, 'POST', path + 'next-vote', {});
    await request(a, 'POST', path + 'seasons', {});
    await request(a, 'POST', path + 'start', {});
    const fresh = await map(b);
    expect(fresh.season.number).toBe(2);
    expect(fresh.myKingdomId).not.toBe(defender.myKingdomId);
    expect(fresh.warnings).toEqual([]);
    expect(fresh.finalStandings).toBeUndefined();
    expect((await request(b, 'GET', path + 'history')).book.seasons).toHaveLength(1);
  } finally {
    await app.close();
    await db.close();
  }
}, 60000);
