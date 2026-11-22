/**
 * Admin CLI: open a season lobby.
 *
 *   pnpm --filter @mamalik/server season:create --name "موسم تجريبي" --players 5 \
 *     --starts 2026-11-23T07:00:00Z [--seed my-seed]
 */
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { MAX_SEASON_PLAYERS, MIN_SEASON_PLAYERS } from '@mamalik/shared';
import { createPgDb } from '../db.ts';
import { createSeason } from '../services/seasons.ts';

const { values } = parseArgs({
  options: {
    name: { type: 'string' },
    players: { type: 'string' },
    starts: { type: 'string' },
    seed: { type: 'string' },
  },
});

function fail(msg: string): never {
  console.error(msg);
  process.exit(1);
}

const name = values.name?.trim() || fail('--name is required');
const players = Number(values.players ?? MAX_SEASON_PLAYERS);
if (!Number.isInteger(players) || players < MIN_SEASON_PLAYERS || players > MAX_SEASON_PLAYERS) {
  fail(`--players must be ${MIN_SEASON_PLAYERS}–${MAX_SEASON_PLAYERS}`);
}
const startsAt = Date.parse(values.starts ?? '');
if (Number.isNaN(startsAt)) fail('--starts must be an ISO time, e.g. 2026-11-23T07:00:00Z');
const seed = values.seed ?? randomUUID();
const url = process.env['DATABASE_URL'] || fail('DATABASE_URL is not set');

const db = createPgDb(url);
try {
  const { seasonId } = await createSeason(db, { name, seatsMax: players, startsAt, seed });
  console.log(`Season created: ${seasonId}\n  players: ${players}\n  seed: ${seed}`);
} finally {
  await db.close();
}
