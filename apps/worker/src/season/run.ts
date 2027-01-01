/**
 * Headless bot season (7, 14 or 21 days play the real season; any other length plays base numbers): `pnpm playtest:season [--players 6] [--seed 1] [--days 21] [--out dir]`.
 * In-process PGlite + the real Fastify app (inject), a fake clock stepped one hour at a time. No ports.
 */
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createTestDb } from '../../../server/src/test/testDb.ts';
import { buildApp } from '../../../server/src/app.ts';
import { processDueEvents } from '../../../server/src/services/events.ts';
import {
  islandsMapMaker,
  kingdomsMapMaker,
  districtsMapMaker,
  seasonMapMaker,
} from '../../../server/src/services/seasonMap.ts';
import { setPresence } from '../../../server/src/services/push.ts';
import { setBattleSeedSource } from '../../../server/src/services/battles.ts';
import {
  ASSAULT_VERSION,
  DEN_VERSION,
  ECONOMY_START,
  MAX_SEASON_PLAYERS,
  ROOM,
  toLocal,
  type SeasonMapView,
} from '@mamalik/shared';
import { PERSONALITIES, getMap, hashSeed, mulberry32, visit, type Bot, type Ctx } from './bots.ts';
import { printPowers, printQuests, quests } from './quests.ts';
import { renderV6, v6DayRow, type V6Day } from './reportV6.ts';
import { checkInvariants, collectStats, renderReport, type DayRow } from './report.ts';

const arg = (name: string, d: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? (process.argv[i + 1] ?? d) : d;
};
const players = Math.min(MAX_SEASON_PLAYERS, Math.max(3, Number(arg('players', '6'))));
const seed = arg('seed', '1');
const days = Number(arg('days', String(ROOM.seasonDays)));
const dailyClash = process.argv.includes('--daily-clash');
/** The castle and towers trial (2026-12-22) instead of the old key sites. */
const landmarks = process.argv.includes('--landmarks');
/** The land, pact and castle eras (2026-12-23) instead of the older table. */
const eras = process.argv.includes('--eras');
/** Buffs, paid traps and preparations (2026-12-23). */
const battleKit = process.argv.includes('--kit');
/** With --kit: targets, newer cues, the side ambush and the scout in words (2026-12-23). */
const battlePlan = process.argv.includes('--plan');
const warRules = process.argv.includes('--war');
const activeEconomy = process.argv.includes('--active');
/** Battles over land led by hand (2026-12-31): the bots that come in time lead theirs, the rest attack alone. */
const byHand = process.argv.includes('--assault');
/** With --assault: free land is held by dens stormed in turns (2026-12-31). */
const dens = process.argv.includes('--den');
/** The scorpion and the rukh on their evenings, fought in turns (2027-01-01). */
const beasts = process.argv.includes('--beasts');
/** With --assault: corridors that end in a power for the kingdom (2027-01-01). */
const powers = process.argv.includes('--powers');
/** Every kingdom starts with the first soldiers in its capital (2027-01-01). */
const startSoldiers = process.argv.includes('--soldiers');
/** With --assault: each character keeps two skills of its own (2027-01-01). */
const skills = process.argv.includes('--skills');
/** Bots that look in every hour from 09:00 to 23:00 Cairo, the way the real friends play, instead of 2 or 3 visits. */
const keen = process.argv.includes('--keen');
/** All seasons run Tactical Ranks (up to 100v100, sim_version 15). */
const combatV6 = true;
const outDir = arg('out', fileURLToPath(new URL('../../../../.playtest/season-report', import.meta.url)));
const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 11, 5, 7); // 09:00 Cairo

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const t0 = Date.now();
const db = await createTestDb();
let clock = T0;
const master = mulberry32(hashSeed(seed));
let seedCounter = 0;
// March battles fire in the worker and draw their own seed: make those reproducible too.
setBattleSeedSource(() => `${seed}-battle-${seedCounter++}`);
const app = buildApp({
  db,
  verifyToken: async (token) => ({ id: token.slice(5) }),
  now: () => clock,
  dailyClash,
  landmarks,
  eras,
  battleKit,
  battlePlan,
  warRules,
  activeEconomy,
  assault: byHand,
  den: dens,
  beasts,
  powers,
  startSoldiers,
  skills,
  makeMap:
    {
      kingdoms: kingdomsMapMaker,
      islands: islandsMapMaker,
      districts: districtsMapMaker,
    }[arg('map', 'round')] ?? seasonMapMaker,
  mapSeed: () => `${seed}-map`,
  newSeed: () => `${seed}-battle-${seedCounter++}`,
});
const as = (who: string) => ({ authorization: `Bearer user:${who}` });

const bots: Bot[] = [];
for (let i = 0; i < players; i++) {
  const playerId = id(i + 1);
  await db.addAuthUser(playerId);
  await app.inject({
    method: 'PUT',
    url: '/me',
    headers: as(playerId),
    payload: { displayName: `bot${i + 1}` },
  });
  const personality = PERSONALITIES[i % PERSONALITIES.length] ?? 'builder';
  const first = 9 + Math.floor(master() * 6);
  bots.push({
    index: i,
    playerId,
    personality,
    rng: mulberry32(hashSeed(`${seed}-bot-${i}`)),
    kingdomId: '',
    // Two or three visits a day between 09:00 and 23:00 Cairo.
    visitHours: keen
      ? Array.from({ length: 15 }, (_, h) => 9 + h)
      : [first, first + 5 + Math.floor(master() * 3), 22 - Math.floor(master() * 2)],
    stats: { calls: 0, refused: {}, marches: 0, moves: 0, recalls: 0 },
  });
}
const owner = bots[0];
if (!owner) throw new Error('no bots');
const room = (
  await app.inject({
    method: 'POST',
    url: '/rooms',
    headers: as(owner.playerId),
    payload: { name: 'bots' },
  })
).json().room as { id: string; inviteCode: string };
for (const b of bots.slice(1))
  await app.inject({
    method: 'POST',
    url: '/rooms/join',
    headers: as(b.playerId),
    payload: { code: room.inviteCode },
  });
const settings = await app.inject({
  method: 'POST',
  url: `/rooms/${room.id}/settings`,
  headers: as(owner.playerId),
  payload: { days, combatV6: true },
});
if (settings.statusCode !== 200) throw new Error(`season settings failed: ${settings.body}`);
const start = await app.inject({
  method: 'POST',
  url: `/rooms/${room.id}/start`,
  headers: as(owner.playerId),
});
if (start.statusCode !== 200) throw new Error(`start failed: ${start.body}`);
const ctx: Ctx = { app, roomId: room.id, now: () => clock, combatV6 };
for (const b of bots) b.kingdomId = (await getMap(ctx, b)).myKingdomId ?? '';
const seasonRows = await db.query<{ id: string; ends_at: Date }>(
  'select id, ends_at from seasons where room_id = $1',
  [room.id],
);
const seasonId = seasonRows[0]?.id ?? '';

const dayRows: DayRow[] = [];
const violations: string[] = [];
const given = startSoldiers ? ECONOMY_START.soldiers * bots.length : 0;
/** A 7, 14 or 21 day season ends at 22:00 on its last day, so its last day is a short one. */
const hours = Math.ceil(((seasonRows[0]?.ends_at.getTime() ?? T0 + days * 24 * HOUR) - T0) / HOUR);
const v6Days: V6Day[] = [];
let lastBattleCheck = '1970-01-01T00:00:00Z';
const battleFacts = new Map<string, { fort: number }>();
for (let h = 1; h <= hours; h++) {
  clock = T0 + h * HOUR;
  await processDueEvents(db, clock, {});
  const hour = toLocal(clock).hour;
  for (const b of bots) {
    // A real person misses a visit now and then (20%).
    if (h < hours && b.visitHours.includes(hour) && b.rng() > 0.2) {
      // Her health counts who had the game open.
      if (beasts) await setPresence(db, b.playerId, true, new Date(clock));
      if (activeEconomy || skills || powers) await quests(ctx, b);
      await visit(ctx, b);
    }
  }
  await processDueEvents(db, clock, {});
  // Fort level at battle time, for the fort win-rate (the slot may later be burned or captured).
  const fresh = await db.query<{ id: string; fort: number | null; created_at: Date }>(
    `select b.id, b.created_at,
        (select coalesce(max(s.level), 0) from region_slots s where s.region_id = b.region_id and s.building = 'fort') as fort
     from battles b where b.kind = 'march' and b.created_at > $1`,
    [lastBattleCheck],
  );
  for (const f of fresh) {
    if (!battleFacts.has(f.id)) battleFacts.set(f.id, { fort: f.fort ?? 0 });
    if (f.created_at.toISOString() > lastBattleCheck) lastBattleCheck = f.created_at.toISOString();
  }
  if (h % 24 === 0 || h === hours) {
    const day = Math.ceil(h / 24);
    const maps: SeasonMapView[] = [];
    for (const b of bots) maps.push(await getMap(ctx, b));
    const row = await collectStats(db, seasonId, day, clock, bots, maps);
    dayRows.push(row);
    if (combatV6) v6Days.push(await v6DayRow(db, seasonId, day, clock));
    violations.push(...(await checkInvariants(db, seasonId, day, clock, bots, maps, given)));
  }
}
if (dailyClash) {
  const battles = await db.query<{ fought_at: Date }>(
    `select fought_at from battles where season_id = $1 and kind = 'march'`,
    [seasonId],
  );
  for (const b of battles)
    if (toLocal(b.fought_at.getTime()).hour !== 21)
      violations.push(`battle outside Cairo clash: ${b.fought_at.toISOString()}`);
  const journals = await db.query<{ published_at: Date; data: { battleTotal: number } }>(
    `select published_at, data from chronicle_entries where season_id = $1 and kind = 'daily'`,
    [seasonId],
  );
  for (const j of journals) {
    const expected = battles.filter((b) => b.fought_at.getTime() === j.published_at.getTime()).length;
    if (j.data.battleTotal !== expected)
      violations.push(
        `clash journal mismatch ${j.published_at.toISOString()}: ${j.data.battleTotal} vs ${expected}`,
      );
  }
  console.log(`Daily clash checks: ${battles.length} battles, ${journals.length} journals`);
}
const simVersions = await db.query<{ v: number; n: number }>(
  `select sim_version as v, count(*)::int as n from battles where season_id = $1 and kind = 'march' group by 1 order by 1`,
  [seasonId],
);
console.log(
  `March battles by sim_version: ${simVersions.map((r) => `v${r.v} x${r.n}`).join(', ') || 'none'}`,
);
// A walk into land nobody guards is still a fight of the ranks.
if (
  simVersions.some(
    (r) => r.v !== 15 && !(byHand && r.v === ASSAULT_VERSION) && !(dens && r.v === DEN_VERSION),
  )
)
  violations.push(`a season fought a battle of another version: ${simVersions.map((r) => r.v).join(', ')}`);
if (byHand) await printAssaults();
if (dens) await printDens();
if (beasts) await printBeasts();
if (activeEconomy) await printQuests(db, seasonId, days);
if (powers || skills) await printPowers(db, seasonId);
const stats = await renderReport({
  db,
  seasonId,
  bots,
  dayRows,
  violations,
  battleFacts,
  players,
  seed,
  days,
  outDir,
  wallMs: Date.now() - t0,
});
console.log(stats);
if (combatV6) console.log(await renderV6(db, seasonId, seed, days, players, v6Days, clock, outDir));
await printIslands();
await printDistricts();
mkdirSync(outDir, { recursive: true });
writeFileSync(`${outDir}/.done`, new Date().toISOString());
await db.close();
process.exit(violations.length ? 1 : 0);

/** Who won the battles over land, led by a bot or left to the army, against players and against guards. */
async function printAssaults() {
  const rows = await db.query<{ led: boolean; guards: boolean; n: number; won: number; secs: number }>(
    `select a.opened_at is not null as led, b.defender_kingdom_id is null as guards, count(*)::int as n,
       count(*) filter (where b.result = 'attacker')::int as won,
       round(avg((b.log->'summary'->>'ms')::numeric / 1000))::int as secs
     from battles b join assaults a on a.battle_id = b.id
     where b.season_id = $1 and b.sim_version = $2 group by 1, 2 order by 1, 2`,
    [seasonId, ASSAULT_VERSION],
  );
  const left = await db.query<{ status: string; n: number }>(
    'select status, count(*)::int as n from assaults where season_id = $1 group by 1 order by 1',
    [seasonId],
  );
  console.log(`assaults: ${JSON.stringify({ battles: rows, status: left })}`);
}

/** The dens: how large they were and who won, by who led and by the lands the kingdom had taken. */
async function printDens() {
  const rows = await db.query<Record<string, unknown>>(
    `select a.opened_at is not null as led, (b.log->'setup'->>'size')::int / 25 * 25 as "from",
       count(*)::int as n, count(*) filter (where b.result = 'attacker')::int as won,
       round(avg((b.log->'setup'->>'size')::int))::int as den,
       round(avg((select sum((t->>'men')::int) from jsonb_array_elements(b.log->'setup'->'troops') t)))::int as army,
       round(avg((b.log->'summary'->>'left')::int))::int as "left",
       round(avg((b.log->'summary'->>'turns')::int))::int as turns
     from battles b join assaults a on a.battle_id = b.id
     where b.season_id = $1 and b.sim_version = $2 group by 1, 2 order by 1, 2`,
    [seasonId, DEN_VERSION],
  );
  console.log('dens:');
  console.table(rows);
}

/** Her visits: what the room took off her, in how many fights, and what the end brought. */
async function printBeasts() {
  const rows = await db.query<Record<string, unknown>>(
    `select b.kind, b.status, b.players, b.strength, b.health, b.health_left as "left",
       round(extract(epoch from (b.ended_at - b.opens_at)) / 3600)::int as hours,
       count(f.id)::int as fights, count(distinct f.kingdom_id)::int as fighters, round(avg(f.damage))::int as "each",
       (select sum(jsonb_array_length(o.value->'lost'))::int from jsonb_each(b.outcome) o) as lands
     from season_beasts b left join beast_fights f on f.beast_id = b.id and f.finished_at is not null
     where b.season_id = $1 group by b.id order by b.opens_at`,
    [seasonId],
  );
  console.log('monsters:');
  console.table(rows);
}

/** Districts map: how long free land lasts, when neighbours first fight, and where. */
async function printDistricts() {
  const view = await getMap(ctx, owner as Bot);
  const plan = view.season.kingdomsMap?.districts;
  if (!plan) return;
  const total = plan.regions.length;
  const landmarks = new Set([plan.castle, ...plan.towers]);
  const fights = await db.query<{ a: string; d: string; region_id: string; day: number; taken: boolean }>(
    `select b.attacker_kingdom_id as a, b.defender_kingdom_id as d, b.region_id,
       extract(epoch from (b.fought_at - s.starts_at))::float8 / 86400 as day,
       coalesce(b.effect->>'occupied' = 'true', false) as taken
     from battles b join seasons s on s.id = b.season_id
     where b.season_id = $1 and b.kind = 'march' and b.defender_kingdom_id is not null order by b.fought_at`,
    [seasonId],
  );
  const first = view.kingdoms.map((k) => fights.find((f) => f.a === k.id || f.d === k.id)?.day ?? days);
  const pairs = new Set(fights.map((f) => [f.a, f.d].sort().join('|')));
  const [guards] = await db.query<{ n: number; won: number }>(
    `select count(*)::int as n, count(*) filter (where result = 'attacker')::int as won from battles
     where season_id = $1 and kind = 'march' and defender_kingdom_id is null`,
    [seasonId],
  );
  const out = {
    seed,
    regions: total,
    againstGuards: guards?.n ?? 0,
    guardsBeaten: guards?.won ?? 0,
    freeByDay: dayRows.map((d) => total - d.kingdoms.reduce((n, k) => n + k.regions, 0)),
    landsAtEnd: dayRows.at(-1)?.kingdoms.map((k) => k.regions) ?? [],
    vsPlayers: fights.length,
    vsPlayersByDay: Array.from(
      { length: days },
      (_, i) => fights.filter((f) => Math.floor(f.day) === i).length,
    ),
    atLandmarks: fights.filter((f) => landmarks.has(f.region_id)).length,
    taken: fights.filter((f) => f.taken).length,
    rivals: pairs.size,
    firstFight: first.map((d) => Math.round(d * 10) / 10),
  };
  console.log(`districts: ${JSON.stringify(out)}`);
}

/** Islands map: who sat where (`e` = an end seat, beside a bridge) and how many battles crossed the sea. */
async function printIslands() {
  const view = await getMap(ctx, owner as Bot);
  const islands = view.season.kingdomsMap?.islands;
  if (!islands) return;
  const isleOf = (region: string | null) => islands.isles.findIndex((x) => x.regions.includes(region ?? ''));
  const home = new Map(view.kingdoms.map((k) => [k.id, k.capitalRegionId]));
  const seats = bots.map((b) => {
    const capital = home.get(b.kingdomId) ?? null;
    const isle = islands.isles[isleOf(capital)];
    const at = isle?.regions.indexOf(capital ?? '') ?? -1;
    return `bot${b.index + 1}:${isleOf(capital)}${at === 0 || at === (isle?.players ?? 0) - 1 ? 'e' : 'm'}`;
  });
  const fights = await db.query<{ a: string; d: string | null; region_id: string }>(
    `select attacker_kingdom_id as a, defender_kingdom_id as d, region_id from battles
     where season_id = $1 and kind = 'march' and attacker_kingdom_id is not null`,
    [seasonId],
  );
  const away = (f: { a: string; region_id: string }) =>
    isleOf(f.region_id) >= 0 && isleOf(f.region_id) !== isleOf(home.get(f.a) ?? null);
  const pvp = fights.filter((f) => f.d);
  const cross = pvp.filter((f) => isleOf(home.get(f.a) ?? null) !== isleOf(home.get(f.d ?? '') ?? null));
  console.log(`  battles between islands: ${cross.length} of ${pvp.length} vs players`);
  console.log(`  seats: ${seats.join(' ')}`);
  console.log(
    `  battles on another island: ${fights.filter(away).length}, vs players ${pvp.filter(away).length} of ${pvp.length}`,
  );
}
