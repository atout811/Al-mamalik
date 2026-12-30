import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import {
  cairoDayKey,
  inboxText,
  nextJournalAt,
  toLocal,
  type InboxItemView,
  type InboxView,
  type JournalData,
  type SeasonMapView,
} from '@mamalik/shared';
import { buildApp } from './app.ts';
import type { TokenVerifier } from './auth.ts';
import { processDueEvents } from './services/events.ts';
import { addInbox } from './services/inbox.ts';
import { completeJournal, scheduleJournal } from './services/journal.ts';
import { seedStandingArmy } from './test/fixtures.ts';
import { createTestDb, type TestDb } from './test/testDb.ts';

const T0 = Date.UTC(2026, 11, 1, 10); // 12:00 Cairo
const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const [A, B, C] = [1, 2, 3].map(id) as [string, string, string];
const verifier: TokenVerifier = async (token) => ({ id: token.slice(5) });
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

let db: TestDb;
let app: FastifyInstance;
let clock = T0;
let roomId = '';
let kA = '';
let kB = '';
/** An own region of A that borders `target`, and the target (neutral at first). */
let home = '';
let target = '';

beforeEach(async () => {
  clock = T0;
  db = await createTestDb();
  app = buildApp({ db, verifyToken: verifier, now: () => clock, mapSeed: () => 'test-8' });
  for (const [who, name] of [
    [A, 'كريم'],
    [B, 'منى'],
    [C, 'سيف'],
  ] as const) {
    await db.addAuthUser(who);
    await app.inject({ method: 'PUT', url: '/me', headers: as(who), payload: { displayName: name } });
  }
  const room = (
    await app.inject({ method: 'POST', url: '/rooms', headers: as(A), payload: { name: 'الشلة' } })
  ).json().room as { id: string; inviteCode: string };
  roomId = room.id;
  for (const who of [B, C])
    await app.inject({
      method: 'POST',
      url: '/rooms/join',
      headers: as(who),
      payload: { code: room.inviteCode },
    });
  // These rules are written against the base numbers: 21 days, pace 1, the older clock.
  await app.inject({
    method: 'POST',
    url: `/rooms/${roomId}/settings`,
    headers: as(A),
    payload: { days: 21, speed: 1 },
  });
  await app.inject({ method: 'POST', url: `/rooms/${roomId}/start`, headers: as(A) });
  const map = await getMap();
  kA = map.myKingdomId ?? '';
  kB = (await getMap(B)).myKingdomId ?? '';
  const [pair] = await db.query<{ mine: string; other: string }>(
    `select m.id as mine, o.id as other from regions m
       join region_adjacency a on m.id in (a.region_a, a.region_b)
       join regions o on o.id = case when a.region_a = m.id then a.region_b else a.region_a end
     where m.owner_kingdom_id = $1 and o.owner_kingdom_id is null order by m.map_x, m.map_y, o.map_x, o.map_y limit 1`,
    [kA],
  );
  if (!pair) throw new Error('no neutral neighbour in the fixture map');
  home = pair.mine;
  target = pair.other;
});
afterEach(() => db.close());

const getMap = async (who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/map`, headers: as(who) })).json()
    .map as SeasonMapView;
const post = (path: string, payload: object = {}, who = A) =>
  app.inject({ method: 'POST', url: `/rooms/${roomId}/${path}`, headers: as(who), payload });
const run = () => processDueEvents(db, clock, {});

async function setGarrison(regionId: string, units: Record<string, number>) {
  if (regionId === home) {
    await seedStandingArmy(db, kA, home, units);
    return;
  }
  await db.query('delete from garrisons where region_id = $1', [regionId]);
  for (const [u, n] of Object.entries(units))
    await db.query('insert into garrisons (region_id, unit_type, count) values ($1, $2, $3)', [
      regionId,
      u,
      n,
    ]);
}
const strong = { shieldbearer: 4, swordsman: 4, archer: 4 };
const give = (to: string, region: string) =>
  db.query('update regions set owner_kingdom_id = $1 where id = $2', [to, region]);
const march = (extra: object = {}, units: Record<string, number> = strong) =>
  post('armies', { fromRegionId: home, targetRegionId: target, units, goal: 'occupy', ...extra });
const get = async (path: string, who = A) =>
  (await app.inject({ method: 'GET', url: `/rooms/${roomId}/${path}`, headers: as(who) })).json();
const journalCount = async () => (await db.query('select 1 from chronicle_entries')).length;

/** A wins against the bandits, then the 09:00 journal fires. */
async function winAndPublish() {
  await setGarrison(home, strong);
  await setGarrison(target, { archer: 2 });
  const started = (await march()).json().army as { arrivesAt: number };
  clock = started.arrivesAt;
  await run();
  clock = nextJournalAt(clock);
  await run();
}

describe('daily journal', () => {
  it('is scheduled at season start for the next 09:00 Cairo', async () => {
    const [ev] = await db.query<{ fires_at: Date; payload: { seasonId: string } }>(
      "select fires_at, payload from scheduled_events where type = 'daily_journal'",
    );
    expect(ev?.fires_at.getTime()).toBe(nextJournalAt(T0));
    expect(toLocal(ev?.fires_at.getTime() ?? 0).hour).toBe(9);
  });

  it('writes battles with replay links, region changes, score, hero and pushes every member', async () => {
    await winAndPublish();
    const [entry] = await db.query<{ day: string; body: string; data: JournalData }>(
      'select day, body, data from chronicle_entries',
    );
    expect(entry?.day).toBe(cairoDayKey(clock));
    const data = entry?.data as JournalData;
    expect(data.dayNumber).toBe(2);
    expect(data.battleTotal).toBe(1);
    expect(data.battles[0]).toMatchObject({
      attackerName: 'كريم',
      defenderName: null,
      attackerWon: true,
      occupied: true,
    });
    expect(data.battles[0]?.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(data.changes).toEqual([{ regionName: expect.any(String), fromName: null, toName: 'كريم' }]);
    expect(data.hero).toEqual({ name: 'كريم', count: 1 });
    expect(data.flop).toBeNull();
    expect(data.ranking[0]).toMatchObject({ name: 'كريم', rank: 1, battlesWon: 1, regions: 4 });
    expect(data.ranking[0]?.points).toBeGreaterThanOrEqual(120);
    // The share token really works for anyone.
    const shared = await app.inject({ method: 'GET', url: `/shared/${data.battles[0]?.token}` });
    expect(shared.statusCode).toBe(200);
    const api = (await get('journals')).journals[0];
    expect(api.text).toContain('📰 جرنال الممالك — اليوم ٢');
    expect(api.text).toContain('🏅 بطل اليوم: مملكة كريم');
    expect(api.battles).toHaveLength(1);
    const out = await db.query<{ player_id: string }>(
      "select player_id from push_outbox where title = 'جرنال الممالك طلع'",
    );
    expect(out.map((r) => r.player_id).sort()).toEqual([A, B, C].sort());
  });

  it('names the battlefield, and says a win on a protected core took loot or found it shielded', async () => {
    await db.query("update regions set terrain = 'forest' where id = $1", [target]);
    await winAndPublish();
    const first = (await get('journals')).journals[0];
    expect(first.battles[0].terrain).toBe('forest');
    expect(first.text).toContain('(غابة)');

    // The same fight on a capital, once looted and once inside the loot shield, in the next day's journal.
    const copy = (effect: object, after: number) =>
      db.query(
        `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, kind, goal, result,
           seed, sim_version, log, effect, fought_at)
         select season_id, region_id, attacker_kingdom_id, $1, kind, goal, result, seed, sim_version, log, $2::jsonb,
           $3 from battles order by fought_at limit 1`,
        [kB, JSON.stringify(effect), new Date(clock + after)],
      );
    await copy({ core: true }, 60_000);
    await copy({ core: true, lootShielded: true }, 120_000);
    clock = nextJournalAt(clock);
    await run();
    const texts = (await get('journals')).journals.map((j: { text: string }) => j.text).join('\n');
    expect(texts).toContain('في قلب مملكة منى وخدت الغنيمة');
    expect(texts).toContain('في قلب مملكة منى، والغنيمة محمية');
  });

  it('is idempotent per day and reschedules itself for the next day', async () => {
    await winAndPublish();
    expect(await journalCount()).toBe(1);
    const [season] = await db.query<{ id: string }>('select id from seasons');
    // A retried event for the same day writes nothing and pushes nothing.
    await db.transaction((tx) => completeJournal(tx, { seasonId: season?.id }, clock));
    expect(await journalCount()).toBe(1);
    expect(await db.query("select 1 from push_outbox where title = 'جرنال الممالك طلع'")).toHaveLength(3);
    // Scheduling the same day twice is one event; the next day is pending.
    await db.transaction((tx) => scheduleJournal(tx, season?.id ?? '', clock));
    const pending = await db.query<{ fires_at: Date }>(
      "select fires_at from scheduled_events where type = 'daily_journal' and status = 'pending'",
    );
    expect(pending).toHaveLength(1);
    expect(pending[0]?.fires_at.getTime()).toBe(nextJournalAt(clock));
    // The next day, with no battles, is a quiet entry.
    clock = nextJournalAt(clock);
    await run();
    const days = await db.query<{ data: JournalData }>(
      'select data from chronicle_entries order by published_at',
    );
    expect(days).toHaveLength(2);
    expect(days[1]?.data.battleTotal).toBe(0);
    expect(days[1]?.data.dayNumber).toBe(3);
  });

  it('lazily schedules a season that has no pending journal event', async () => {
    await db.query("delete from scheduled_events where type = 'daily_journal'");
    expect((await get('journals')).journals).toEqual([]);
    const [ev] = await db.query<{ fires_at: Date }>(
      "select fires_at from scheduled_events where type = 'daily_journal'",
    );
    expect(ev?.fires_at.getTime()).toBe(nextJournalAt(clock));
  });

  it('only the room reads the journals', async () => {
    await winAndPublish();
    const outsider = id(9);
    await db.addAuthUser(outsider);
    const res = await app.inject({ method: 'GET', url: `/rooms/${roomId}/journals`, headers: as(outsider) });
    expect(res.statusCode).toBe(404);
  });
});

describe('results inbox', () => {
  it('lists my battle with its effect, marks it seen, and the defender side is separate', async () => {
    await setGarrison(home, strong);
    await setGarrison(target, { archer: 2 });
    const started = (await march()).json().army as { arrivesAt: number };
    clock = started.arrivesAt;
    await run();
    const inbox = (await get('inbox')).inbox as InboxView;
    expect(inbox.unseen).toBe(1);
    expect(inbox.items[0]).toMatchObject({
      kind: 'battle',
      data: { role: 'attacker', won: true, regionChange: 'gained', opponentName: null },
    });
    expect(inboxText(inbox.items[0] as InboxItemView).title).toMatch(/^كسبت في/);
    expect(((await get('inbox', B)).inbox as InboxView).unseen).toBe(0);

    // Someone else's ids never touch my cards.
    const id0 = inbox.items[0]?.id ?? '';
    await post('inbox/seen', { ids: [id0] }, B);
    expect(((await get('inbox')).inbox as InboxView).unseen).toBe(1);
    // Mine do; a second tap is harmless; the list stays empty.
    const done = (await post('inbox/seen', { ids: [id0] })).json().inbox as InboxView;
    expect(done).toEqual({ items: [], unseen: 0 });
    expect(((await post('inbox/seen', {})).json().inbox as InboxView).unseen).toBe(0);
  });

  it('keeps the battle and then the army coming home with loot, until I tap "تمام" on all', async () => {
    await give(kB, target);
    await db.query('update kingdoms set food_amount = 500, food_cap = 5000 where id = $1', [kB]);
    await setGarrison(target, { archer: 2 });
    await setGarrison(home, { swordsman: 12 });
    const started = (await march({ goal: 'raid', raidAction: 'loot' }, { swordsman: 12 })).json().army as {
      arrivesAt: number;
    };
    clock = started.arrivesAt;
    await run();
    const first = (await get('inbox')).inbox as InboxView;
    expect(first.items.map((i) => i.kind)).toEqual(['battle']);
    expect(first.items[0]).toMatchObject({ data: { won: true, regionChange: null, opponentName: 'منى' } });
    const [back] = await db.query<{ arrives_at: Date }>(
      "select arrives_at from armies where status = 'returning'",
    );
    clock = back?.arrives_at.getTime() ?? 0;
    await run();
    const kinds = ((await get('inbox')).inbox as InboxView).items.map((i) => i.kind).sort();
    expect(kinds).toEqual(['battle', 'returned']);
    expect(((await post('inbox/seen', {})).json().inbox as InboxView).unseen).toBe(0);
  });

  it('shows an incoming army to the defender, and the battle card replaces it on arrival', async () => {
    await give(kB, target);
    await setGarrison(target, { archer: 2 });
    await setGarrison(home, strong);
    const started = (await march()).json().army as { arrivesAt: number; warnAt: number };
    clock = started.warnAt;
    await run();
    const warned = (await get('inbox', B)).inbox as InboxView;
    expect(warned.items.map((i) => i.kind)).toEqual(['warning']);
    expect(inboxText(warned.items[0] as InboxItemView).title).toContain('جيش كريم جاي');
    clock = started.arrivesAt;
    await run();
    const after = (await get('inbox', B)).inbox as InboxView;
    expect(after.items.map((i) => i.kind)).toEqual(['battle']);
    expect(after.items[0]).toMatchObject({ data: { role: 'defender' } });
  });

  it('a retried arrival event never doubles a card', async () => {
    await db.transaction((tx) => addInbox(tx, kA, 'battle', 'x', { a: 1 }, clock));
    await db.transaction((tx) => addInbox(tx, kA, 'battle', 'x', { a: 1 }, clock));
    expect(((await get('inbox')).inbox as InboxView).unseen).toBe(1);
  });
});
