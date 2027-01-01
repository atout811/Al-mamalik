import { randomUUID } from 'node:crypto';
import { mkdir, open, realpath, rm, unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { BEAST, CORRIDOR, MAX_SEASON_PLAYERS, MIN_SEASON_PLAYERS, POWER_IDS } from '@mamalik/shared';
import { buildApp } from '../../../server/src/app.ts';
import { supabaseVerifier } from '../../../server/src/auth.ts';
import { placeBeast } from '../../../server/src/services/beastEvent.ts';
import { createRoom, joinRoom, setSeasonSettings, startSeason } from '../../../server/src/services/rooms.ts';
import {
  islandsMapMaker,
  kingdomsMapMaker,
  districtsMapMaker,
} from '../../../server/src/services/seasonMap.ts';
import { createTestDb } from '../../../server/src/test/testDb.ts';
import { tick } from '../tick.ts';
import { playtestVerifier } from './auth.ts';
import { createClock, type ClockState } from './clock.ts';
import { pollDelay } from './skip.ts';
import { registerPlaytestRoutes } from './routes.ts';
import { preparePlaytestTables, saveClock } from './storage.ts';

if (process.env.PLAYTEST !== '1' || process.env.NODE_ENV === 'production') {
  throw new Error('Playtest requires PLAYTEST=1 in a development process');
}

const { values } = parseArgs({
  options: {
    players: { type: 'string' },
    speed: { type: 'string' },
    reset: { type: 'boolean' },
    /** Seed the new season with the opt-in Combat V2 ruleset (M2 cohesion). */
    'combat-v2': { type: 'boolean' },
    /** Seed the new season with the Combat V3 ruleset (cavalry, abilities, synergies). */
    'combat-v3': { type: 'boolean' },
    /** Seed the new season with the Combat V4 ruleset (continuous tactical combat). */
    'combat-v4': { type: 'boolean' },
    /** Seed the new season with the Combat V5 ruleset (free-form warfare, sim_version 8). */
    'combat-v5': { type: 'boolean' },
    /** Seed the new season with the Combat V6 ruleset (12 single fighters, sim_version 10). */
    'combat-v6': { type: 'boolean' },
    'daily-clash': { type: 'boolean' },
    /** Prototype map: `kingdoms`, `islands` or `districts`. Default: the round map. */
    map: { type: 'string' },
    landmarks: { type: 'boolean' },
    eras: { type: 'boolean' },
    kit: { type: 'boolean' },
    /** With --kit: targets, newer cues, the side ambush and the scout in words. */
    plan: { type: 'boolean' },
    war: { type: 'boolean' },
    /** Battles over land led by hand: an army waits an hour at the border. */
    assault: { type: 'boolean' },
    /** With --assault: free land is held by dens stormed in turns. */
    den: { type: 'boolean' },
    /** With --assault: corridors that end in a power for the kingdom. */
    powers: { type: 'boolean' },
    /** Every kingdom starts with the first soldiers in its capital. */
    soldiers: { type: 'boolean' },
    /** With --assault: each character keeps two skills of its own, two of four. */
    skills: { type: 'boolean' },
    /** With --powers: every kingdom has all four from the start, to see them in battles. */
    'all-powers': { type: 'boolean' },
    /** Resources come from playing: the camps, the chest, half of the production. */
    active: { type: 'boolean' },
    /** A monster, with --landmarks: the storm rises this many minutes after the season starts. */
    beast: { type: 'string' },
    /** With --beast: the rukh comes instead of the scorpion. */
    rukh: { type: 'boolean' },
    /** With --landmarks: the monsters come on their own days. */
    beasts: { type: 'boolean' },
    'starts-at': { type: 'string' },
  },
});
const apiPort = Number(process.env.PLAYTEST_API_PORT ?? 3100);
const clientPort = Number(process.env.PLAYTEST_CLIENT_PORT ?? 5180);
const apiUrl = `http://127.0.0.1:${apiPort}`;
const clientUrl = `http://127.0.0.1:${clientPort}`;
const requestedSpeed = values.speed ?? process.env.PLAYTEST_SPEED;
const speed = Number(requestedSpeed ?? 360);
const players = Number(values.players ?? 6);
const requestedStart = values['starts-at'] === undefined ? undefined : Date.parse(values['starts-at']);
if (requestedStart !== undefined && !Number.isFinite(requestedStart)) throw new Error('Invalid --starts-at');
if (!Number.isInteger(players) || players < MIN_SEASON_PLAYERS || players > MAX_SEASON_PLAYERS) {
  throw new Error(`--players must be ${MIN_SEASON_PLAYERS}–${MAX_SEASON_PLAYERS}`);
}
if (!Number.isFinite(speed) || speed <= 0) throw new Error('Speed must be a positive finite number');

const workspace = await realpath(fileURLToPath(new URL('../../../../', import.meta.url)));
// PLAYTEST_DIR lets a second run (another session, other ports) keep its own DB: .playtest or .playtest-<name>.
const dirName = process.env.PLAYTEST_DIR ?? '.playtest';
if (!/^\.playtest(-[a-z0-9]+)?$/.test(dirName))
  throw new Error('PLAYTEST_DIR must be .playtest or .playtest-<name>');
const root = join(workspace, dirName);
const dbPath = join(root, 'db');
const lockPath = join(root, 'running.lock');
await mkdir(root, { recursive: true });
if ((await realpath(root)) !== root) throw new Error('Expected .playtest to be a directory in this worktree');
const lock = await open(lockPath, 'wx').catch((err: NodeJS.ErrnoException) => {
  if (err.code !== 'EEXIST') throw err;
  throw new Error(
    'Playtest DB is locked. If the runner crashed, confirm it stopped before removing .playtest/running.lock.',
  );
});
let db: Awaited<ReturnType<typeof createTestDb>> | undefined;
let app: ReturnType<typeof buildApp> | undefined;
let timer: NodeJS.Timeout | undefined;
let running: Promise<void> | undefined;
let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  try {
    await app?.close();
    await running;
  } finally {
    try {
      await db?.close();
    } finally {
      await lock.close();
      await unlink(lockPath);
    }
  }
}

try {
  await lock.writeFile(`${process.pid}\n`);
  // A fixed child of this worktree, never a caller-supplied path.
  const resolvedDb = await realpath(dbPath).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
    return dbPath;
  });
  if (resolvedDb !== dbPath) throw new Error('Expected .playtest/db to be a directory in this worktree');
  if (values.reset) await rm(dbPath, { recursive: true, force: true });
  const localDb = await createTestDb(dbPath);
  db = localDb;
  await preparePlaytestTables(db);
  const [saved] = await db.query<{
    id: string;
    starts_at: Date;
    clock: ClockState | null;
    players: number;
  }>(
    `select s.id, s.starts_at, (select count(*)::int from kingdoms k where k.season_id = s.id) as players, p.clock from seasons s
     left join local_db.playtest p on p.season_id = s.id
     -- Lobby seasons have no start yet (and would sort first in desc order); resume a started one.
     where s.starts_at is not null order by s.starts_at desc limit 1`,
  );
  if (saved && values.players && saved.players !== players) {
    throw new Error(`This run has ${saved.players} players. Use --reset to change the roster.`);
  }
  const realOrigin = Date.now();
  const startsAt = saved?.starts_at.getTime() ?? requestedStart ?? realOrigin;
  const initial = saved?.clock ?? { realOrigin, gameOrigin: startsAt, speed, paused: false };
  const clock = createClock(initial);
  const verify = playtestVerifier(db, supabaseVerifier({ supabaseUrl: apiUrl, jwtSecret: randomUUID() }));
  const names = Array.from({ length: saved?.players ?? players }, (_, i) => `bot${i + 1}`);
  // The bots go through the real room flow: bot1 creates the room, the others join by code, bot1 starts.
  let seasonId = saved?.id;
  if (!seasonId) {
    const ids: string[] = [];
    for (const name of names) ids.push((await verify(`playtest:${name}`)).id);
    const [owner, ...rest] = ids;
    if (!owner) throw new Error('no players');
    const room = await createRoom(localDb, owner, 'شلة التجربة');
    for (const id of rest) await joinRoom(localDb, id, room.inviteCode);
    await setSeasonSettings(localDb, owner, room.id, { combatV6: true });
    const started = await startSeason(
      localDb,
      owner,
      room.id,
      startsAt,
      {
        kingdoms: kingdomsMapMaker,
        islands: islandsMapMaker,
        districts: districtsMapMaker,
      }[values.map ?? ''],
      undefined,
      values['daily-clash'] ?? false,
      values.landmarks ?? false,
      values.eras ?? false,
      values.kit ?? false,
      values.plan ?? false,
      values.war ?? false,
      values.assault ?? false,
      values.den ?? false,
      values.active ?? false,
      values.beasts ?? false,
      values.powers ?? false,
      values.soldiers ?? false,
      values.skills ?? false,
    );
    seasonId = started.season?.id;
    if (!seasonId) throw new Error('season did not start');
    if (values['all-powers'])
      await localDb.query(
        `insert into kingdom_corridors (kingdom_id, power, stage, won_at)
         select k.id, p, $2, $3 from kingdoms k, unnest($4::text[]) p where k.season_id = $1`,
        [seasonId, CORRIDOR.stages, new Date(startsAt).toISOString(), [...POWER_IDS]],
      );
    if (values.beast !== undefined) {
      const minutes = Number(values.beast);
      if (!Number.isFinite(minutes) || minutes < 0) throw new Error('--beast must be minutes');
      const omenAt = startsAt + minutes * 60_000;
      await placeBeast(localDb, seasonId, {
        kind: values.rukh ? 'rukh' : 'scorpion',
        omenAt,
        opensAt: omenAt + BEAST.omenHours * 3_600_000,
      });
    }
    console.log(`Room ${room.name} · code ${room.inviteCode}`);
  }
  if (saved && requestedSpeed !== undefined) clock.apply(clock.next({ speed }));
  const anchor = clock.next({});
  await saveClock(db, seasonId, anchor);
  clock.apply(anchor);

  app = buildApp({
    db,
    verifyToken: verify,
    now: clock.now,
    appUrl: clientUrl,
    dailyClash: values['daily-clash'] ?? false,
  });
  registerPlaytestRoutes(app, db, clock, verify, seasonId, () => stop());
  await app.listen({ host: '127.0.0.1', port: apiPort });
  console.log(`Playtest season ${seasonId}${saved ? ' (resumed)' : ''}\nAPI ${apiUrl}`);
  for (const name of names) console.log(`  ${name}  ${clientUrl}/?playtest=${name}`);

  async function poll() {
    try {
      await tick(localDb, clock.now(), null);
    } catch (err) {
      console.error('Playtest tick failed', err);
    }
    if (stopping) return;
    // Wake when the next event is due in real time instead of a fixed second later, so fast clocks fire events
    // in order and on time. Overdue events are all processed in fires_at order by each tick.
    let delay = 1000;
    try {
      const [next] = await localDb.query<{ at: Date | null }>(
        "select min(fires_at) as at from scheduled_events where status = 'pending'",
      );
      const view = clock.view();
      delay = pollDelay(next?.at ? new Date(next.at).getTime() : null, view.gameNow, view.speed, view.paused);
    } catch {
      // keep the default delay
    }
    timer = setTimeout(() => {
      running = poll();
    }, delay);
  }
  const stop = () =>
    void shutdown().catch((err: unknown) => {
      console.error(err);
      process.exitCode = 1;
    });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  running = poll();
} catch (err) {
  await shutdown();
  throw err;
}
