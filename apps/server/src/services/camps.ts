/**
 * The camps of a season with `config.activeEconomy`: private fights in turns that pay in resources. The phone plays them
 * by the den's rules and sends what its player did; the server plays them again from that and pays. No soldier dies.
 */
import {
  CAMPS,
  DEN_VERSION,
  STOCK_RESOURCES,
  campResult,
  campSetup,
  campsFor,
  den,
  fixedHoursMs,
  beastPrizeAt,
  prizeAt,
  scarcestOf,
  seasonIsActiveEconomy,
  shareOf,
  stockAt,
  type CampEnd,
  type CampKind,
  type CampGoal,
  type CampOffer,
  type CampOpening,
  type CampOrdersCommand,
  type OpenCampCommand,
  type CampsView,
  type StockCost,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { assaultSeed } from './assaultHold.ts';
import { newSeed } from './battles.ts';
import { stockOf } from './build.ts';
import { payPrize } from './chests.ts';
import { kingdomClock } from './clock.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { readTries, spendTries, winTries } from './tries.ts';
import { readSkills } from './skills.ts';
import { readUnitLevels } from './unitLevels.ts';

export const CAMP_EVENT = 'camp_due';
const iso = (t: UtcMillis) => new Date(t).toISOString();

interface FightRow {
  id: string;
  kingdom_id: string;
  slot: number;
  kind: CampKind;
  goal: CampGoal;
  tries: number;
  pays: StockCost;
  status: 'open' | 'won' | 'lost';
  seed: string;
  setup: den.Setup & { version: number };
  orders: den.Order[];
  due_at: Date;
  result: CampEnd | null;
}

async function seasonOf(q: Queryable, kingdomId: string) {
  const [row] = await q.query<{ id: string; config: unknown; starts_at: Date | null; ends_at: Date | null }>(
    `select s.id, s.config, s.starts_at, s.ends_at from kingdoms k join seasons s on s.id = k.season_id where k.id = $1`,
    [kingdomId],
  );
  if (!row?.starts_at || !row.ends_at || !seasonIsActiveEconomy(row.config)) return null;
  return { id: row.id, startsAt: row.starts_at.getTime(), endsAt: row.ends_at.getTime() };
}

/** In this coin only where resources come from playing; undefined: the beast's own numbers. */
export async function beastPrize(q: Queryable, seasonId: string, at: UtcMillis) {
  const [s] = await q.query<{ config: unknown; starts_at: Date | null; ends_at: Date | null }>(
    'select config, starts_at, ends_at from seasons where id = $1',
    [seasonId],
  );
  if (!s?.starts_at || !s.ends_at || !seasonIsActiveEconomy(s.config)) return undefined;
  return beastPrizeAt(s.starts_at.getTime(), s.ends_at.getTime(), at);
}

async function offers(
  q: Queryable,
  kingdomId: string,
  season: { startsAt: number; endsAt: number },
  now: UtcMillis,
): Promise<CampOffer[]> {
  const rows = await q.query<{ slot: number; n: number; last: Date }>(
    `select slot, count(*)::int as n, max(finished_at) as last from camp_fights
     where kingdom_id = $1 and status = 'won' group by slot`,
    [kingdomId],
  );
  const day = fixedHoursMs(await kingdomClock(q, kingdomId), 24);
  const strong = rows.find((r) => CAMPS.slots[r.slot] === 'strong')?.last.getTime();
  // Days of the season, from the hour it began.
  const back =
    strong === undefined ? null : season.startsAt + (Math.floor((strong - season.startsAt) / day) + 1) * day;
  const stock = await stockOf(q, kingdomId);
  const have = stockAt(stock, now);
  return campsFor({
    kingdomId,
    won: CAMPS.slots.map((_, slot) => rows.find((r) => r.slot === slot)?.n ?? 0),
    scarcest: scarcestOf(
      Object.fromEntries(
        STOCK_RESOURCES.map((r) => [r, { amount: have[r], cap: stock[r].cap }]),
      ) as Parameters<typeof scarcestOf>[0],
    ),
    prize: prizeAt(season.startsAt, season.endsAt, now),
    strongBackAt: back !== null && back > now ? back : null,
  });
}

export async function readCamps(
  q: Queryable,
  kingdomId: string,
  now: UtcMillis,
): Promise<CampsView | undefined> {
  const season = await seasonOf(q, kingdomId);
  if (!season) return undefined;
  const [open] = await q.query<{ id: string; slot: number; due_at: Date }>(
    "select id, slot, due_at from camp_fights where kingdom_id = $1 and status = 'open' and due_at > $2",
    [kingdomId, iso(now)],
  );
  return {
    tries: await readTries(q, kingdomId, await kingdomClock(q, kingdomId), now),
    camps: await offers(q, kingdomId, season, now),
    open: open ? { fightId: open.id, slot: open.slot, closesAt: open.due_at.getTime() } : null,
  };
}

const opening = (row: FightRow): CampOpening => ({
  fightId: row.id,
  slot: row.slot,
  kind: row.kind,
  goal: row.goal,
  pays: row.pays,
  setup: row.setup,
  seed: assaultSeed(row.seed),
  orders: row.orders,
  closesAt: row.due_at.getTime(),
});

async function openFight(tx: Queryable, kingdomId: string): Promise<FightRow | undefined> {
  const [row] = await tx.query<FightRow>(
    "select * from camp_fights where kingdom_id = $1 and status = 'open' for update",
    [kingdomId],
  );
  return row;
}

/** Goes into a camp: the tries are gone from now on. While a fight is open the same one is given again. */
export async function startCamp(
  db: Db,
  kingdomId: string,
  cmd: OpenCampCommand,
  now: UtcMillis,
): Promise<CampOpening> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const season = await seasonOf(tx, kingdomId);
    if (!season) throw new ApiError(409, 'not_active_economy');
    await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
    const open = await openFight(tx, kingdomId);
    if (open && open.due_at.getTime() > now) return opening(open);
    if (open) await settle(tx, open, open.orders, open.due_at.getTime());
    const offer = (await offers(tx, kingdomId, season, now))[cmd.slot];
    if (!offer || offer.goal !== cmd.goal || offer.backAt !== null) throw new ApiError(409, 'camp_gone');
    await spendTries(tx, kingdomId, offer.tries, now);
    const levels = await readUnitLevels(tx, kingdomId);
    const skills = await readSkills(tx, kingdomId);
    const due = Math.min(now + CAMPS.openMs, season.endsAt - 1000);
    const [row] = await tx.query<FightRow>(
      `insert into camp_fights (kingdom_id, slot, kind, goal, tries, pays, seed, setup, opened_at, due_at)
       values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8::jsonb, $9, $10) returning *`,
      [
        kingdomId,
        offer.slot,
        offer.kind,
        offer.goal,
        offer.tries,
        JSON.stringify(offer.pays),
        newSeed(),
        JSON.stringify({
          ...campSetup(offer.goal, offer.kind, cmd.army, levels, skills),
          version: DEN_VERSION,
        }),
        iso(now),
        iso(due),
      ],
    );
    if (!row) throw new Error('camp was not written');
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3, $4, $5) on conflict (idempotency_key) do nothing`,
      [season.id, CAMP_EVENT, JSON.stringify({ fightId: row.id, kingdomId }), iso(due), `camp:${row.id}`],
    );
    return opening(row);
  });
}

/** Plays it again from what the player did, and pays. */
async function settle(
  tx: Queryable,
  row: FightRow,
  orders: readonly den.Order[],
  at: UtcMillis,
): Promise<CampEnd> {
  const { won, share } = campResult(row.setup, assaultSeed(row.seed), orders);
  const paid = shareOf(row.pays, share);
  await payPrize(tx, row.kingdom_id, paid, `camp:${row.id}`, at);
  const season = await seasonOf(tx, row.kingdom_id);
  const chests =
    won && season
      ? await winTries(tx, row.kingdom_id, row.tries, prizeAt(season.startsAt, season.endsAt, at), at)
      : 0;
  const end: CampEnd = { won, paid, chests };
  await tx.query(
    'update camp_fights set status = $2, orders = $3::jsonb, finished_at = $4, result = $5::jsonb where id = $1',
    [row.id, won ? 'won' : 'lost', JSON.stringify(orders), iso(at), JSON.stringify(end)],
  );
  return end;
}

async function mine(tx: Queryable, kingdomId: string, fightId: string): Promise<FightRow> {
  const [row] = await tx.query<FightRow>(
    'select * from camp_fights where id = $1 and kingdom_id = $2 for update',
    [fightId, kingdomId],
  );
  if (!row) throw new ApiError(404, 'not_found');
  return row;
}

/** Keeps what was done so far: a closed game gives nobody his fight back. */
export async function saveCamp(
  db: Db,
  kingdomId: string,
  cmd: CampOrdersCommand,
  now: UtcMillis,
): Promise<{ saved: number }> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const row = await mine(tx, kingdomId, cmd.fightId);
    if (row.status !== 'open' || row.due_at.getTime() <= now) throw new ApiError(409, 'camp_over');
    // An older message that came late: what is kept already goes further.
    if (den.goesOn(cmd.orders, row.orders)) return { saved: row.orders.length };
    if (!den.goesOn(row.orders, cmd.orders)) throw new ApiError(409, 'assault_changed');
    await tx.query('update camp_fights set orders = $2::jsonb where id = $1', [
      row.id,
      JSON.stringify(cmd.orders),
    ]);
    return { saved: cmd.orders.length };
  });
}

export async function finishCamp(
  db: Db,
  kingdomId: string,
  cmd: CampOrdersCommand,
  now: UtcMillis,
): Promise<CampEnd> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const row = await mine(tx, kingdomId, cmd.fightId);
    // Sent twice, or the time ran out first: the answer that counted.
    if (row.result) return row.result;
    if (row.due_at.getTime() <= now) return settle(tx, row, row.orders, row.due_at.getTime());
    if (!den.goesOn(row.orders, cmd.orders)) throw new ApiError(409, 'assault_changed');
    return settle(tx, row, cmd.orders, now);
  });
}

/** Worker handler: he left his fight. What he did counts, and nobody goes on for him. Safe to run twice. */
export async function completeCamp(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const [row] = await tx.query<FightRow>(
    "select * from camp_fights where id = $1 and status = 'open' for update",
    [payload.fightId],
  );
  if (row && row.due_at.getTime() <= firesAt) await settle(tx, row, row.orders, firesAt);
}
