/**
 * One command plays a whole season round:
 *   pnpm playtest:round --scripted 4 --llm bot5 --days 21
 * Scripted bots play through the HTTP API; named LLM seats wait for an outside agent (the bot CLI).
 * Without LLM seats the clock is paused and jumps from one due thing to the next, so a season takes minutes.
 * With LLM seats the clock runs at --speed and skips ahead whenever no seat has acted for --idle seconds.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { MAX_SEASON_PLAYERS, MIN_SEASON_PLAYERS, MS_PER_HOUR, seasonLengthForPlayers } from '@mamalik/shared';
import type { ClockView } from './clock.ts';
import { client } from './http.ts';
import { Camera } from './media.ts';
import type { Snapshot } from './routes.ts';
import { PERSONAS, ScriptedBot, type Persona } from './scripted.ts';
import { isIdle, planJump } from './skip.ts';
import { buildSummary, type SummaryInput } from './summary.ts';

const { values } = parseArgs({
  options: {
    players: { type: 'string' },
    scripted: { type: 'string' },
    llm: { type: 'string', multiple: true },
    days: { type: 'string' },
    speed: { type: 'string', default: '1800' },
    idle: { type: 'string', default: '20' },
    out: { type: 'string' },
    shots: { type: 'string' },
    'no-media': { type: 'boolean' },
    /** Start the local season with the Combat V6 ruleset. */
    'combat-v6': { type: 'boolean' },
    'max-battles': { type: 'string', default: '10' },
  },
});

const here = dirname(fileURLToPath(import.meta.url));
const workspace = resolve(here, '../../../..');
const D = 24 * MS_PER_HOUR;
const apiPort = Number(process.env.PLAYTEST_API_PORT ?? 3100);
const clientPort = Number(process.env.PLAYTEST_CLIENT_PORT ?? 5180);
const BASE = `http://127.0.0.1:${apiPort}`;
const CLIENT = `http://127.0.0.1:${clientPort}`;
const llmSeats = values.llm ?? [];
const scriptedCount = Number(
  values.scripted ?? (values.players ? Number(values.players) - llmSeats.length : 4),
);
const speed = Number(values.speed);
const idleMs = Number(values.idle) * 1000;
const players = scriptedCount + llmSeats.length;
const days = Math.min(
  Number(values.days ?? seasonLengthForPlayers(players)),
  seasonLengthForPlayers(players),
);
if (!Number.isInteger(scriptedCount) || scriptedCount < 0)
  throw new Error('--scripted must be a whole number');
if (values.players && Number(values.players) !== players)
  throw new Error('--players must match scripted and LLM seats');
if (players < MIN_SEASON_PLAYERS || players > MAX_SEASON_PLAYERS)
  throw new Error(`Total seats must be ${MIN_SEASON_PLAYERS}–${MAX_SEASON_PLAYERS}, got ${players}`);
if (!Number.isFinite(days) || days < 1) throw new Error('--days must be at least 1');
for (const seat of llmSeats)
  if (!/^bot\d+$/.test(seat) || Number(seat.slice(3)) > players)
    throw new Error(`--llm ${seat}: seats are bot1…bot${players}`);

const log = (text: string) => console.log(`[round ${new Date().toISOString().slice(11, 19)}] ${text}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const admin = client(undefined, true);
const clockApi = client(undefined, true);

async function portFree(port: number): Promise<boolean> {
  return new Promise((ok) => {
    const probe = createServer();
    probe.once('error', () => ok(false));
    probe.listen(port, '127.0.0.1', () => probe.close(() => ok(true)));
  });
}

async function nextRoundDir(): Promise<string> {
  const root = join(workspace, 'docs', 'playtest');
  const taken = (await readdir(root).catch(() => [])).map((n) => /^round(\d+)$/.exec(n)?.[1]).filter(Boolean);
  return join(root, `round${Math.max(0, ...taken.map(Number)) + 1}`);
}

function killTree(child: ChildProcess) {
  if (!child.pid || child.exitCode !== null) return;
  if (process.platform === 'win32')
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  else child.kill('SIGTERM');
}

async function waitFor(url: string, what: string, ms = 90_000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (r.status < 500) return;
    } catch {
      // not up yet
    }
    await sleep(500);
  }
  throw new Error(`${what} did not start within ${ms / 1000}s`);
}

const personaOrder: Persona['id'][] = ['builder', 'raider', 'turtle', 'twice-a-day'];

async function main() {
  for (const port of [apiPort, clientPort])
    if (!(await portFree(port))) throw new Error(`Port ${port} is in use. Stop whatever holds it first.`);
  const lock = join(workspace, '.playtest', 'running.lock');
  if (existsSync(lock))
    throw new Error('.playtest/running.lock exists: another playtest is running or crashed.');

  const out = values.out ? resolve(workspace, values.out) : await nextRoundDir();
  const media = join(out, 'media');
  await rm(media, { recursive: true, force: true });
  await mkdir(media, { recursive: true });
  const started = Date.now();

  // Scripted bots take every seat that is not an LLM seat, in order.
  const names = Array.from({ length: players }, (_, i) => `bot${i + 1}`);
  const bots = names
    .filter((n) => !llmSeats.includes(n))
    .map((n, i) => new ScriptedBot(n, PERSONAS[personaOrder[i % personaOrder.length] ?? 'builder']));
  const personaOf = (name: string) =>
    bots.find((b) => b.name === name)?.persona.id ?? (llmSeats.includes(name) ? 'LLM agent' : '?');

  const children: ChildProcess[] = [];
  let camera: Camera | undefined;
  const server = spawn(
    'pnpm',
    [
      '--filter',
      '@mamalik/worker',
      'playtest:start',
      '--reset',
      '--players',
      String(players),
      '--speed',
      String(speed),
      ...(values['combat-v6'] ? ['--combat-v6'] : []),
    ],
    { cwd: workspace, shell: true, env: { ...process.env, PLAYTEST: '1' }, stdio: 'ignore' },
  );
  children.push(server);
  const clientProc = spawn('pnpm', ['--filter', '@mamalik/client', 'playtest'], {
    cwd: workspace,
    shell: true,
    stdio: 'ignore',
  });
  children.push(clientProc);

  const cleanup = async () => {
    await camera?.close();
    await admin('/dev/shutdown', 'POST').catch(() => undefined);
    const until = Date.now() + 15_000;
    while (server.exitCode === null && Date.now() < until) await sleep(250);
    for (const c of children) killTree(c);
    await sleep(500);
    await unlink(lock).catch(() => undefined);
  };
  process.once('SIGINT', () => void cleanup().finally(() => process.exit(130)));

  try {
    log(`starting server and client (${players} seats: ${scriptedCount} scripted, ${llmSeats.length} LLM)`);
    await waitFor(`${BASE}/health`, 'Playtest server');
    await waitFor(`${CLIENT}/`, 'Playtest client');
    const hybrid = llmSeats.length > 0;
    await clockApi('/dev/clock', 'POST', hybrid ? { speed, paused: false } : { paused: true });

    const snap0 = await admin<Snapshot>('/dev/snapshot');
    const startsAt = snap0.season.startsAt;
    const endsAt = Math.min(snap0.season.endsAt, startsAt + days * D);
    const checkpointDays = [1, 7, 14, 21].filter((d) => d <= days);
    if (!checkpointDays.includes(days)) checkpointDays.push(days);
    const checkpoints = checkpointDays.map((d) => ({
      day: d,
      at: Math.min(endsAt - 60_000, startsAt + d * D - 2 * MS_PER_HOUR),
    }));
    const shotSeat = values.shots ?? bots[0]?.name ?? names[0] ?? 'bot1';
    const withMedia = !values['no-media'];
    if (withMedia) camera = await Camera.open();
    const shots: SummaryInput['shots'] = [];
    const territoryAtCheckpoints: Record<number, Record<string, number>> = {};
    const series: SummaryInput['series'] = Object.fromEntries(names.map((n) => [n, []]));

    const sample = async () => {
      const snap = await admin<Snapshot>('/dev/snapshot');
      for (const k of snap.kingdoms) series[k.name]?.push({ at: snap.clock.gameNow, points: k.score });
    };
    const capture = async (day: number) => {
      if (!camera) return;
      log(`media: day ${day} map and capital of ${shotSeat}`);
      await clockApi('/dev/clock', 'POST', { paused: true });
      for (const view of ['map', 'capital'] as const) {
        const file = `${view}-day${day}.png`;
        try {
          await camera.shot(
            `${CLIENT}/?playtest=${shotSeat}${view === 'capital' ? '&view=capital' : ''}`,
            join(media, file),
          );
          shots.push({
            src: `media/${file}`,
            caption: `${view === 'map' ? 'World map' : 'Capital'}, day ${day} (${shotSeat})`,
          });
        } catch (err) {
          log(`screenshot ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (hybrid) await clockApi('/dev/clock', 'POST', { paused: false });
    };

    for (const b of bots) b.nextVisit = startsAt + 5 * 60_000 * (bots.indexOf(b) + 1);
    let cp = 0;
    let nextSample = startsAt;
    let spins = 0;
    let steps = 0;
    log(
      `season runs ${days} days; ${hybrid ? `clock ${speed}x with idle skip after ${idleMs / 1000}s` : 'clock jumps between events'}`,
    );

    for (;;) {
      const { gameNow } = await clockApi<ClockView>('/dev/clock');
      if (gameNow >= endsAt) break;
      if (gameNow >= nextSample) {
        await sample();
        nextSample += 12 * MS_PER_HOUR;
        const day = Math.floor((gameNow - startsAt) / D) + 1;
        if (steps++ % 4 === 0) log(`game day ${day}, ${Math.round((Date.now() - started) / 1000)}s elapsed`);
      }
      for (const b of bots)
        if (b.nextVisit <= gameNow) {
          b.nextVisit = await b.visit(gameNow).catch((err: unknown) => {
            log(`${b.name} visit failed: ${err instanceof Error ? err.message : String(err)}`);
            return gameNow + 6 * MS_PER_HOUR;
          });
        }
      const due = checkpoints[cp];
      if (due && gameNow >= due.at) {
        const snapshot = await admin<Snapshot>('/dev/snapshot');
        territoryAtCheckpoints[due.day] = Object.fromEntries(
          snapshot.kingdoms.map((k) => [k.name, k.regions.length]),
        );
        log(
          `day ${due.day} regions: ${snapshot.kingdoms.map((k) => `${k.name} (${personaOf(k.name)}) ${k.regions.length}`).join(', ')}`,
        );
        await capture(due.day);
        cp += 1;
        continue;
      }

      let canJump = true;
      if (hybrid) {
        const { lastSeatActivity, realNow } = await admin<{ lastSeatActivity: number; realNow: number }>(
          '/dev/activity',
        );
        canJump = isIdle(realNow, lastSeatActivity, idleMs);
        if (!canJump) await sleep(300);
      }
      if (!canJump) continue;
      const { at } = await admin<{ at: number | null }>('/dev/next-event');
      const target = planJump({
        gameNow,
        nextEventAt: at,
        wakes: bots.map((b) => b.nextVisit),
        stops: [due?.at ?? endsAt, endsAt, nextSample],
      });
      if (target === null) {
        // Something is due right now: a tick processes it. If it will not clear, nudge past it.
        spins += 1;
        await clockApi('/dev/clock', 'POST', { advanceHours: spins > 3 ? 1 / 60 : 0 });
        if (spins > 3) spins = 0;
        await sleep(20);
        continue;
      }
      spins = 0;
      await clockApi('/dev/clock', 'POST', { advanceHours: (target - gameNow) / MS_PER_HOUR });
    }

    await clockApi('/dev/clock', 'POST', { paused: true });
    await sample();
    const final = await admin<Snapshot>('/dev/snapshot');
    const { battles } = await admin<{
      battles: {
        id: string;
        region: string;
        attacker: string;
        defender: string | null;
        result: string;
        at: number;
        siege: boolean;
      }[];
    }>('/dev/battles');
    log(`season over: ${battles.length} battles`);

    const maxBattles = Number(values['max-battles']);
    const pick = [...battles.filter((b) => b.siege), ...battles.filter((b) => !b.siege)]
      .slice(0, maxBattles)
      .sort((a, b) => a.at - b.at);
    const summaryBattles: SummaryInput['battles'] = battles.map((b, i) => ({ n: i + 1, ...b }));
    if (camera)
      for (const b of pick) {
        const n = battles.indexOf(b) + 1;
        try {
          const { token } = await client(b.attacker, true)<{ token: string }>(
            `/battles/${b.id}/share`,
            'POST',
          );
          const file = `battle-${String(n).padStart(2, '0')}.webm`;
          await camera.video(`${CLIENT}/?share=${token}`, join(media, file), 10);
          const row = summaryBattles[n - 1];
          if (row) row.video = `media/${file}`;
          log(`media: recorded battle ${n}`);
        } catch (err) {
          log(`battle ${n} recording failed: ${err instanceof Error ? err.message : String(err)}`);
        }
      }

    const notes: Record<string, string[]> = {};
    for (const b of bots) {
      const counts = new Map<string, number>();
      for (const note of b.notes) counts.set(note.text, (counts.get(note.text) ?? 0) + 1);
      notes[`${b.name} (${b.persona.id})`] = [...counts].map(([t, n]) => (n > 1 ? `${t} ×${n}` : t));
    }
    for (const seat of llmSeats)
      notes[`${seat} (LLM agent)`] = [
        'Write this seat’s diary in the round folder; the runner cannot see its reasoning.',
      ];

    const html = buildSummary({
      title: `Playtest ${out.split(/[\\/]/).pop() ?? ''}`,
      startsAt,
      endsAt,
      runMinutes: Math.round((Date.now() - started) / 6000) / 10,
      table: final.kingdoms.map((k) => ({
        rank: k.rank,
        name: k.name,
        persona: personaOf(k.name),
        points: k.score,
        regions: k.regions.length,
      })),
      series,
      battles: summaryBattles,
      notes,
      shots,
    });
    await writeFile(join(out, 'summary.html'), html);
    await writeFile(
      join(out, 'summary.json'),
      JSON.stringify(
        { series, battles: summaryBattles, territoryAtCheckpoints, final: final.kingdoms },
        null,
        1,
      ),
    );

    let bytes = 0;
    for (const f of await readdir(media)) bytes += (await stat(join(media, f))).size;
    log(
      `done in ${Math.round((Date.now() - started) / 1000)}s; media ${(bytes / 1e6).toFixed(1)} MB; ${join(out, 'summary.html')}`,
    );
  } finally {
    await cleanup();
  }
}

await main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
