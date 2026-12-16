import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  isInviteCode,
  MAPGEN,
  NEW_SEASON_SETTINGS,
  pacedSettings,
  ROOM,
  seasonEndFor,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';
import { processDueEvents } from './services/events.ts';

const NOW = Date.UTC(2026, 11, 1, 12);
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C, D] = [1, 2, 3, 4].map(id) as [string, string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock: number;

async function player(who: string, name: string) {
  await db.addAuthUser(who);
  await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: name } });
}

beforeEach(async () => {
  db = await createTestDb();
  clock = NOW;
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-8' });
  await player(A, 'كريم');
  await player(B, 'منى');
  await player(C, 'سيف');
});
afterEach(() => db.close());

const create = (who: string, name = 'الشلة') =>
  app.inject({ method: 'POST', url: '/rooms', headers: as(who), payload: { name } });
const join = (who: string, code: string) =>
  app.inject({ method: 'POST', url: '/rooms/join', headers: as(who), payload: { code } });
const lobby = (who: string, roomId: string) =>
  app.inject({ method: 'GET', url: `/rooms/${roomId}`, headers: as(who) });
const start = (who: string, roomId: string) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(who) });
const leave = (who: string, roomId: string) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/leave`, headers: as(who) });

type Lobby = {
  id: string;
  inviteCode: string;
  isOwner: boolean;
  members: { name: string; color: number; role: string; isMe: boolean }[];
  season: { status: string; number: number; myKingdomId: string | null; endsAt: number | null } | null;
};

async function roomOfThree(): Promise<Lobby> {
  const room = (await create(A)).json().room as Lobby;
  await join(B, room.inviteCode);
  await join(C, room.inviteCode);
  return room;
}

describe('rooms', () => {
  it('ends a legacy fast season once, freezes it, and opens the next lobby for the owner', async () => {
    const room = await roomOfThree();
    const post = (path: string, who = A, payload?: object) =>
      app.inject({
        method: 'POST',
        url: `/rooms/${room.id}/${path}`,
        headers: as(who),
        ...(payload ? { payload } : {}),
      });
    const get = (path: string, who = A) =>
      app.inject({ method: 'GET', url: `/rooms/${room.id}/${path}`, headers: as(who) });
    const settings = { days: 1, speed: 4, truce: false };
    expect((await post('settings', A, settings)).statusCode).toBe(200);
    expect((await post('seasons')).json().error).toBe('season_not_ended');
    const season = (await start(A, room.id)).json().room.season as {
      id: string;
      endsAt: number;
      myKingdomId: string;
    };
    expect(await db.query("select fires_at from scheduled_events where type = 'season_end'")).toEqual([
      { fires_at: new Date(season.endsAt) },
    ]);
    expect(await db.query("select id from scheduled_events where type = 'daily_journal'")).toEqual([]);
    await db.query("delete from scheduled_events where type = 'season_end'");
    await db.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'daily_journal', jsonb_build_object('seasonId', $1::uuid), $2, 'legacy:journal')`,
      [season.id, new Date(season.endsAt + 3_600_000).toISOString()],
    );
    await db.query(
      'update kingdoms set wood_amount = 0, wood_rate_per_hour = 1, wood_cap = 100, resources_updated_at = $2 where id = $1',
      [season.myKingdomId, new Date(season.endsAt - 3_600_000).toISOString()],
    );
    const [captured] = await db.query<{ id: string; owner_kingdom_id: string }>(
      `select r.id, r.owner_kingdom_id from regions r join kingdoms k on k.id = r.owner_kingdom_id
       where k.season_id = $1 and k.player_id = $2 and r.id <> k.capital_region_id limit 1`,
      [season.id, B],
    );
    if (!captured) throw new Error('missing region for second kingdom');
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [
      season.myKingdomId,
      captured.id,
    ]);
    await db.query(
      `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id,
        goal, result, effect, seed, sim_version, log, fought_at)
       values ($1, $2, $3, $4, 'occupy', 'attacker', '{"occupied":true}', 'test', 2, '{}', $5)`,
      [
        season.id,
        captured.id,
        season.myKingdomId,
        captured.owner_kingdom_id,
        new Date(season.endsAt + 3_600_000).toISOString(),
      ],
    );

    clock = season.endsAt;
    for (const path of ['build/site', 'train', 'shield', 'training'])
      expect((await post(path)).json().error).toBe('season_over');
    expect((await post('formation-templates', A, { name: 'دفاع', cells: [] })).json().error).toBe(
      'season_over',
    );
    const units = { levy: 1, swordsman: 0, archer: 0, spearman: 0, healer: 0 };
    expect(
      (await post('armies', A, { fromRegionId: A, targetRegionId: B, goal: 'occupy', units })).json().error,
    ).toBe('season_over');
    await processDueEvents(db, clock);
    await processDueEvents(db, clock + 12 * 3_600_000);
    expect((await lobby(A, room.id)).json().room.season.status).toBe('ended');
    const map = (await get('map')).json().map as SeasonMapView;
    expect(map.finalStandings).toHaveLength(3);
    expect(map.finalStandings?.map(({ regions, battlesWon }) => [regions, battlesWon])).toEqual([
      [3, 0],
      [3, 0],
      [3, 0],
    ]);
    expect(map.finalStandings?.[0]?.titles).toEqual(['king']);
    expect(map.economy?.stock.wood).toEqual({ amount: 1, ratePerHour: 0, cap: 100 });
    const { journals } = (await get('journals')).json();
    expect(journals).toHaveLength(1);
    expect(journals[0].finalStandings).toEqual(map.finalStandings);
    expect((await get('inbox', B)).json().inbox.items[0].kind).toBe('season_end');
    expect(await db.query("select id from push_outbox where title = 'الموسم خلص'")).toHaveLength(3);
    expect(await db.query("select id from scheduled_events where status = 'pending'")).toEqual([]);
    expect(
      await db.query("select status from scheduled_events where idempotency_key = 'legacy:journal'"),
    ).toEqual([{ status: 'cancelled' }]);
    expect((await post('seasons', B)).statusCode).toBe(403);
    expect((await post('seasons')).json().room.season).toMatchObject({
      status: 'lobby',
      number: 2,
      settings,
    });
    expect((await post('seasons')).json().error).toBe('season_not_ended');
  });

  it('tells the season story, gives the fox title, takes next-season votes and keeps the Book of Kings', async () => {
    const room = await roomOfThree();
    const post = (path: string, who = A) =>
      app.inject({ method: 'POST', url: `/rooms/${room.id}/${path}`, headers: as(who) });
    const get = (path: string, who = A) =>
      app.inject({ method: 'GET', url: `/rooms/${room.id}/${path}`, headers: as(who) });
    await app.inject({
      method: 'POST',
      url: `/rooms/${room.id}/settings`,
      headers: as(A),
      payload: { days: 1, speed: 4, truce: false },
    });
    const season = (await start(A, room.id)).json().room.season as {
      id: string;
      endsAt: number;
      myKingdomId: string;
    };
    expect((await post('next-vote', B)).json().error).toBe('season_not_ended');
    const [victim] = await db.query<{ kingdom: string; region: string }>(
      `select k.id as kingdom, r.id as region from kingdoms k join regions r on r.owner_kingdom_id = k.id
       where k.season_id = $1 and k.player_id = $2 and r.id <> k.capital_region_id limit 1`,
      [season.id, B],
    );
    if (!victim) throw new Error('missing region for second kingdom');
    const at = (h: number) => new Date(season.endsAt - h * 3_600_000).toISOString();
    // A betrays a pact with B, then wins the first battle against B and takes the region.
    await db.query(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, status, proposal_ends_at,
         betrayed_at, betrayer_id) values ($1, $2, $3, 24, 'betrayed', $4, $4, $2)`,
      [season.id, season.myKingdomId, victim.kingdom, at(3)],
    );
    await db.query('update regions set owner_kingdom_id = $1 where id = $2', [
      season.myKingdomId,
      victim.region,
    ]);
    await db.query(
      `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id,
        goal, result, effect, seed, sim_version, log, fought_at)
       values ($1, $2, $3, $4, 'occupy', 'attacker', '{"occupied":true}', 'test', 2,
         '{"summary":{"attacker":{"lost":{"levy":4}},"defender":{"lost":{"levy":9}}}}', $5)`,
      [season.id, victim.region, season.myKingdomId, victim.kingdom, at(2)],
    );
    clock = season.endsAt;
    await processDueEvents(db, clock);
    const map = (await get('map', B)).json().map as SeasonMapView;
    const [me] = await db.query<{ name: string }>('select name from kingdoms where id = $1', [
      season.myKingdomId,
    ]);
    const [them] = await db.query<{ name: string }>('select name from kingdoms where id = $1', [
      victim.kingdom,
    ]);
    const mine = map.finalStandings?.find((r) => r.name === me?.name);
    expect(mine?.titles).toContain('fox');
    expect(map.finalStory).toEqual(
      expect.arrayContaining([
        expect.stringContaining('ملك الموسم'),
        `⚔️ ${me?.name} احتل ١ إقليم`,
        expect.stringContaining(`${me?.name} ضد ${them?.name}`),
        expect.stringMatching(new RegExp(`🗡️ يوم .+: ${me?.name} نقض العهد مع ${them?.name}`)),
      ]),
    );
    expect(map.nextSeason).toEqual({ ready: [], members: 3, mine: false });

    const vote = (await post('next-vote', B)).json().votes;
    expect(vote).toEqual({ ready: [them?.name], members: 3, mine: true });
    expect((await post('next-vote', B)).json().votes.ready).toHaveLength(1);
    expect(
      await db.query("select 1 from push_outbox where player_id = $1 and title = 'موسم جديد؟'", [A]),
    ).toHaveLength(1);
    expect((await get('map', A)).json().map.nextSeason).toMatchObject({ mine: false, ready: [them?.name] });

    const book = (await get('history', C)).json().book;
    expect(book.seasons).toHaveLength(1);
    expect(book.seasons[0]).toMatchObject({ number: 1, story: map.finalStory });
    expect(book.seasons[0].standings).toEqual(map.finalStandings);
    await player(D, 'غريب');
    expect((await get('history', D)).statusCode).toBe(404);
  });

  it('create makes you the owner with a valid code and a lobby season', async () => {
    const res = await create(A, '  أصحاب الجامعة ');
    expect(res.statusCode).toBe(200);
    const room = res.json().room as Lobby;
    expect(isInviteCode(room.inviteCode)).toBe(true);
    expect(room.isOwner).toBe(true);
    expect(room.members).toEqual([{ playerId: A, name: 'كريم', color: 0, role: 'owner', isMe: true }]);
    expect(room.season).toMatchObject({ number: 1, status: 'lobby', myKingdomId: null });
  });

  it('validates the name, the login and the profile', async () => {
    expect((await create(A, '   ')).statusCode).toBe(400);
    expect((await app.inject({ method: 'POST', url: '/rooms', payload: { name: 'x' } })).statusCode).toBe(
      401,
    );
    await db.addAuthUser(D);
    const res = await create(D);
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('profile_required');
  });

  it('join by code (any case, or the whole link), and joining twice just opens the room', async () => {
    const room = (await create(A)).json().room as Lobby;
    const byCode = await join(B, room.inviteCode.toLowerCase());
    expect(byCode.statusCode).toBe(200);
    const byLink = await join(C, `https://game.example/?join=${room.inviteCode}`);
    expect(byLink.json().room.members.map((m: { name: string }) => m.name)).toEqual(['كريم', 'منى', 'سيف']);
    expect((await join(B, room.inviteCode)).statusCode).toBe(200);
    const view = (await lobby(C, room.id)).json().room as Lobby;
    expect(view.members.map((m) => m.color)).toEqual([0, 1, 2]);
    expect(view.members.find((m) => m.isMe)?.name).toBe('سيف');
    expect(view.isOwner).toBe(false);
  });

  it('bad or unknown codes are room_not_found', async () => {
    for (const code of ['ZZZZZZ', 'abc', 'O0O0O0', '']) {
      const res = await join(B, code);
      expect(res.statusCode).toBe(404);
      expect(res.json().error).toBe('room_not_found');
    }
  });

  it('invite preview shows the room before joining', async () => {
    const room = (await create(A)).json().room as Lobby;
    const res = await app.inject({
      method: 'GET',
      url: `/rooms/invite/${room.inviteCode}`,
      headers: as(B),
    });
    expect(res.json().invite).toEqual({
      name: 'الشلة',
      ownerName: 'كريم',
      memberCount: 1,
      maxMembers: ROOM.maxMembers,
      started: false,
      alreadyMember: false,
    });
    expect(
      (await app.inject({ method: 'GET', url: '/rooms/invite/NOPE22', headers: as(B) })).json().error,
    ).toBe('room_not_found');
  });

  it('a full room refuses new members', async () => {
    const room = (await create(A)).json().room as Lobby;
    for (let i = 10; i < 10 + ROOM.maxMembers - 1; i++) {
      await player(id(i), `p${i}`);
      expect((await join(id(i), room.inviteCode)).statusCode).toBe(200);
    }
    const res = await join(B, room.inviteCode);
    expect(res.statusCode).toBe(409);
    expect(res.json().error).toBe('room_full');
  });

  it('lobby and list are private to members', async () => {
    const room = (await create(A)).json().room as Lobby;
    expect((await lobby(B, room.id)).statusCode).toBe(404);
    await create(B, 'غرفة تانية');
    const list = await app.inject({ method: 'GET', url: '/rooms', headers: as(B) });
    expect(list.json().rooms).toEqual([
      expect.objectContaining({ name: 'غرفة تانية', isOwner: true, memberCount: 1 }),
    ]);
  });

  it('only the owner starts, and only with enough players', async () => {
    const room = (await create(A)).json().room as Lobby;
    await join(B, room.inviteCode);
    const small = await start(A, room.id);
    expect(small.statusCode).toBe(409);
    expect(small.json().error).toBe('room_too_small');
    await join(C, room.inviteCode);
    expect((await start(B, room.id)).statusCode).toBe(403);
  });

  it('starting makes a map, a kingdom and capital per member, and closes the door', async () => {
    const room = await roomOfThree();
    const res = await start(A, room.id);
    expect(res.statusCode).toBe(200);
    const view = res.json().room as Lobby;
    expect(view.season?.status).toBe('active');
    expect(view.season?.endsAt).toBe(seasonEndFor(NEW_SEASON_SETTINGS, NOW));
    expect(view.season?.myKingdomId).toBeTruthy();

    const map = (await app.inject({ method: 'GET', url: `/rooms/${room.id}/map`, headers: as(B) })).json()
      .map as {
      myKingdomId: string;
      kingdoms: { id: string; name: string; color: number; capitalRegionId: string }[];
      regions: { id: string; ownerId: string | null }[];
      roads: unknown[];
    };
    expect(map.kingdoms.map((k) => [k.name, k.color])).toEqual([
      ['كريم', 0],
      ['منى', 1],
      ['سيف', 2],
    ]);
    for (const k of map.kingdoms)
      expect(map.regions.find((r) => r.id === k.capitalRegionId)?.ownerId).toBe(k.id);
    expect(map.regions.length).toBeGreaterThan(3);
    expect(map.roads.length).toBeGreaterThan(0);
    expect(map.myKingdomId).toBe(map.kingdoms[1]?.id);

    await player(D, 'لينا');
    const late = await join(D, room.inviteCode);
    expect(late.statusCode).toBe(409);
    expect(late.json().error).toBe('season_already_started');
    expect((await start(A, room.id)).json().error).toBe('season_already_started');
    expect((await leave(B, room.id)).json().error).toBe('room_season_running');
    // Already a member: the link still opens the room.
    expect((await join(B, room.inviteCode)).statusCode).toBe(200);
  });

  it('starting writes the mapgen-v2 map and serves it through fog of war', async () => {
    const room = await roomOfThree();
    await start(A, room.id);
    const map = (await app.inject({ method: 'GET', url: `/rooms/${room.id}/map`, headers: as(A) })).json()
      .map as SeasonMapView;
    expect(map.regions).toHaveLength(3 * MAPGEN.regionsPerPlayer + 1);
    const me = map.kingdoms.find((k) => k.id === map.myKingdomId);
    expect(me?.regionCount).toBe(3);
    const mine = map.regions.filter((r) => r.ownerId === me?.id);
    expect(mine).toHaveLength(3);
    for (const r of mine) {
      expect(r.fog).toBe('visible');
      expect(r.slots).not.toBeNull();
      // Day one (step 4): the capital's sites start built, the rest are empty.
      expect(r.sites?.every((s) => s.level === (r.isCapital ? 1 : 0))).toBe(true);
    }
    expect(mine.find((r) => r.isCapital)?.slotCount).toBeGreaterThanOrEqual(3);
    // Neighbours are seen (sites, stars, owner) but not their buildings or troops.
    const seen = map.regions.filter((r) => r.fog === 'visible' && r.ownerId !== me?.id);
    expect(seen.length).toBeGreaterThan(0);
    for (const r of seen) {
      expect(r.sites?.length).toBeGreaterThan(0);
      expect(r.sites?.every((s) => s.level === undefined)).toBe(true);
      expect(r.slots).toBeNull();
      expect(r.garrison).toBeNull();
    }
    // Land not seen yet is only a position, except that every capital and its owner are public.
    const unseen = map.regions.filter((r) => r.fog === 'unseen');
    expect(unseen.length).toBeGreaterThan(0);
    for (const r of unseen) {
      expect(r.name).toBeNull();
      expect(r.sites).toBeNull();
      if (!r.isCapital) expect(r.ownerId).toBeNull();
    }
    for (const k of map.kingdoms)
      expect(map.regions.find((r) => r.id === k.capitalRegionId)?.ownerId).toBe(k.id);
    // Bandits hold every neutral region; sightings were recorded for what each kingdom sees.
    const [neutral] = await db.query<{ n: string }>(
      `select count(*) as n from regions r where r.owner_kingdom_id is null
         and not exists (select 1 from garrisons g where g.region_id = r.id and g.count > 0)`,
    );
    expect(Number(neutral?.n)).toBe(0);
    const [sightings] = await db.query<{ n: string }>(
      'select count(*) as n from region_sightings where kingdom_id = $1',
      [me?.id],
    );
    expect(Number(sightings?.n)).toBe(mine.length + seen.length);
  });

  it('the map is refused before the season starts', async () => {
    const room = (await create(A)).json().room as Lobby;
    const res = await app.inject({ method: 'GET', url: `/rooms/${room.id}/map`, headers: as(A) });
    expect(res.json().error).toBe('season_not_started');
  });

  it('leaving: members go, the owner hands over, rejoining works', async () => {
    const room = await roomOfThree();
    expect((await leave(A, room.id)).statusCode).toBe(204);
    expect((await lobby(A, room.id)).statusCode).toBe(404);
    const view = (await lobby(B, room.id)).json().room as Lobby;
    expect(view.isOwner).toBe(true);
    expect(view.members.map((m) => [m.name, m.role])).toEqual([
      ['منى', 'owner'],
      ['سيف', 'member'],
    ]);
    expect((await join(A, room.inviteCode)).json().room.isOwner).toBe(false);
    expect((await leave(D, room.id)).statusCode).toBe(404);
  });
  it('the owner sets a fast test season in the lobby (length, speed, truce)', async () => {
    const room = await roomOfThree();
    const set = (who: string, payload: object) =>
      app.inject({ method: 'POST', url: `/rooms/${room.id}/settings`, headers: as(who), payload });
    expect((await lobby(A, room.id)).json().room.season.settings).toEqual(NEW_SEASON_SETTINGS);
    expect((await set(A, { days: 14 })).json().room.season.settings).toEqual(pacedSettings(14));
    expect((await set(A, { combatV5: true })).json().room.season.settings).toEqual(pacedSettings(14));
    expect((await set(B, { days: 7 })).statusCode).toBe(403);
    expect((await set(A, { days: 30 })).json().error).toBe('bad_days');
    expect((await set(A, { speed: 3 })).json().error).toBe('bad_speed');
    expect((await set(A, { truce: 'no' })).json().error).toBe('bad_truce');
    const ok = await set(A, { days: 7, speed: 8, truce: false });
    expect(ok.json().room.season.settings).toEqual({ days: 7, speed: 8, truce: false });

    const started = (await start(A, room.id)).json().room as Lobby;
    expect(started.season?.endsAt).toBe(NOW + 21 * 3_600_000);
    expect((await set(A, { days: 3 })).json().error).toBe('season_already_started');
    const map = (await app.inject({ method: 'GET', url: `/rooms/${room.id}/map`, headers: as(A) })).json()
      .map as SeasonMapView;
    // Rates run 8× in real time; the cap stays in units.
    const food = map.economy?.stock.food;
    const own = map.regions.filter((r) => r.economy);
    const produced = own.reduce((n, r) => n + (r.economy?.production.food ?? 0), 0);
    expect(food?.ratePerHour).toBeCloseTo(produced, 6);
    expect(produced).toBeGreaterThan(0);
    expect(map.season.clock).toEqual({ speed: 8, truce: false });
    const [journal] = await db.query<{ fires_at: Date }>(
      "select fires_at from scheduled_events where type = 'daily_journal' and status = 'pending'",
    );
    expect(journal?.fires_at.getTime()).toBe(NOW + 3 * 3_600_000);
  });

  it('returns finalStandings immediately when getSeasonMap crosses season.ends_at and skips redundant season refresh before end', async () => {
    const room = await roomOfThree();
    await app.inject({
      method: 'POST',
      url: `/rooms/${room.id}/settings`,
      headers: as(A),
      payload: { days: 7, speed: 8, truce: false },
    });
    const season = (await start(A, room.id)).json().room.season as { id: string; endsAt: number };

    let seasonLookups = 0;
    const origQuery = db.query.bind(db);
    db.query = (async <T>(sql: string, params?: readonly unknown[]) => {
      if (sql.includes('from seasons where room_id = $1')) seasonLookups += 1;
      return origQuery<T>(sql, params);
    }) as typeof db.query;

    const getMap = async (who = A) =>
      (await app.inject({ method: 'GET', url: `/rooms/${room.id}/map`, headers: as(who) })).json()
        .map as SeasonMapView;

    // Active season, 0 due events: only 1 currentSeason query.
    seasonLookups = 0;
    clock = NOW + 1_000;
    const early = await getMap();
    expect(seasonLookups).toBe(1);
    expect(early.finalStandings).toBeUndefined();

    // Active season, due daily_journal runs (handled > 0) before ends_at: still only 1 currentSeason query.
    const [journalEvent] = await origQuery<{ fires_at: Date }>(
      "select fires_at from scheduled_events where season_id = $1 and type = 'daily_journal' and status = 'pending'",
      [season.id],
    );
    expect(journalEvent).toBeDefined();
    if (!journalEvent) throw new Error('missing pending daily_journal');
    seasonLookups = 0;
    clock = journalEvent.fires_at.getTime();
    expect(clock).toBeLessThan(season.endsAt);
    const mid = await getMap();
    expect(seasonLookups).toBe(1);
    expect(mid.finalStandings).toBeUndefined();
    expect(await origQuery("select id from chronicle_entries where kind = 'daily'")).toHaveLength(1);

    // Crossing season.ends_at directly in getSeasonMap (no manual processDueEvents): refreshes season & returns finalStandings immediately.
    seasonLookups = 0;
    clock = season.endsAt;
    const ended = await getMap();
    expect(seasonLookups).toBe(2);
    expect(ended.finalStandings).toHaveLength(3);
    expect(ended.finalStandings?.[0]?.titles).toEqual(['king']);
    expect((await lobby(A, room.id)).json().room.season.status).toBe('ended');

    // Subsequent map read once already ended: 1 currentSeason query, finalStandings still returned.
    seasonLookups = 0;
    clock = season.endsAt + 60_000;
    const after = await getMap(B);
    expect(seasonLookups).toBe(1);
    expect(after.finalStandings).toEqual(ended.finalStandings);
  });
});
