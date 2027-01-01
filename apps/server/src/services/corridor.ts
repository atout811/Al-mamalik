/**
 * Walking a corridor to one of the four powers (seasons with `config.powers`): five private fights in turns. The phone
 * plays them and sends what its player did; the server plays them again from that. A fight has no end of its own: nobody
 * waits for it, so whoever closed the game finds it where it was. No soldier dies.
 */
import {
  CORRIDOR,
  STOCK_RESOURCES,
  corridor,
  corridorSetup,
  corridorsOf,
  doorPrize,
  doorsFor,
  fixedHoursMs,
  ownsPower,
  prizeAt,
  scarcestOf,
  scorpion,
  seasonHasPowers,
  seasonIsActiveEconomy,
  stockAt,
  type CorridorEnd,
  type CorridorNow,
  type CorridorOpening,
  type CorridorOrdersCommand,
  type Door,
  type DoorKind,
  type OpenCorridorCommand,
  type PowerId,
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
import { readCorridors } from './powers.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { returnTries, spendTries, winTries } from './tries.ts';
import { readSkills } from './skills.ts';
import { readUnitLevels } from './unitLevels.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

interface FightRow {
  id: string;
  kingdom_id: string;
  power: PowerId;
  /** From 1, as the corridor counts the stages that were won. */
  stage: number;
  door: DoorKind | null;
  tries: number;
  pays: StockCost;
  status: 'open' | 'done';
  seed: string;
  setup: corridor.Setup;
  orders: corridor.Order[];
  result: CorridorEnd | null;
}

async function seasonOf(q: Queryable, kingdomId: string) {
  const [row] = await q.query<{ id: string; config: unknown; starts_at: Date | null; ends_at: Date | null }>(
    `select s.id, s.config, s.starts_at, s.ends_at from kingdoms k join seasons s on s.id = k.season_id where k.id = $1`,
    [kingdomId],
  );
  if (!row?.starts_at || !row.ends_at || !seasonHasPowers(row.config)) return null;
  return {
    id: row.id,
    startsAt: row.starts_at.getTime(),
    endsAt: row.ends_at.getTime(),
    /** Only with the camps is there anything to pay with, and anything to win but the power. */
    active: seasonIsActiveEconomy(row.config),
    walks: corridorsOf(row.config),
  };
}
/** When each stage opens: days of the season, from the hour it began. */
async function stagesOpenAt(q: Queryable, kingdomId: string, startsAt: number): Promise<number[]> {
  const day = fixedHoursMs(await kingdomClock(q, kingdomId), 24);
  return CORRIDOR.opensOn.map((d) => startsAt + (d - 1) * day);
}

const openFight = async (q: Queryable, kingdomId: string, lock = false): Promise<FightRow | undefined> =>
  (
    await q.query<FightRow>(
      `select * from corridor_fights where kingdom_id = $1 and status = 'open'${lock ? ' for update' : ''}`,
      [kingdomId],
    )
  )[0];

/** What a stage pays now: nothing where there are no camps. */
async function prizes(
  q: Queryable,
  kingdomId: string,
  season: { active: boolean; startsAt: number; endsAt: number },
  now: UtcMillis,
): Promise<(door: Door) => StockCost> {
  if (!season.active) return () => ({});
  const stock = await stockOf(q, kingdomId);
  const have = stockAt(stock, now);
  const scarcest = scarcestOf(
    Object.fromEntries(STOCK_RESOURCES.map((r) => [r, { amount: have[r], cap: stock[r].cap }])) as Parameters<
      typeof scarcestOf
    >[0],
  );
  const prize = prizeAt(season.startsAt, season.endsAt, now);
  return (door) => doorPrize(door, prize, scarcest);
}

export async function readCorridorNow(
  q: Queryable,
  kingdomId: string,
  now: UtcMillis,
): Promise<CorridorNow | undefined> {
  const season = await seasonOf(q, kingdomId);
  if (!season) return undefined;
  const open = await openFight(q, kingdomId);
  const levels = await readUnitLevels(q, kingdomId);
  const pays = await prizes(q, kingdomId, season, now);
  return {
    open: open ? { power: open.power, stage: open.stage - 1 } : null,
    walks: season.walks,
    opensAt: await stagesOpenAt(q, kingdomId, season.startsAt),
    doors: (await readCorridors(q, kingdomId))
      .filter((c) => season.walks.includes(c.power) && !ownsPower(c))
      .flatMap((c) =>
        doorsFor(kingdomId, c.power, c.stage, levels).map((d) => ({ ...d, power: c.power, prize: pays(d) })),
      ),
  };
}

const opening = (row: FightRow): CorridorOpening => ({
  fightId: row.id,
  power: row.power,
  stage: row.stage - 1,
  tries: row.tries,
  pays: row.pays,
  setup: row.setup,
  seed: assaultSeed(row.seed),
  orders: row.orders,
});

/** Goes into a stage: the tries are gone from now on. While a fight is open the same one is given again. */
export async function startCorridor(
  db: Db,
  kingdomId: string,
  cmd: OpenCorridorCommand,
  now: UtcMillis,
): Promise<CorridorOpening> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const season = await seasonOf(tx, kingdomId);
    if (!season || !season.walks.includes(cmd.power)) throw new ApiError(409, 'corridor_closed');
    await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
    const open = await openFight(tx, kingdomId, true);
    if (open?.setup.version === corridor.VERSION) return opening(open);
    // The rules have changed since he went in: nobody can play it on, so it never happened.
    if (open) {
      if (season.active) await returnTries(tx, kingdomId, open.tries, now);
      await tx.query("update corridor_fights set status = 'done', finished_at = $2 where id = $1", [
        open.id,
        iso(now),
      ]);
    }
    const here = (await readCorridors(tx, kingdomId)).find((c) => c.power === cmd.power);
    if (!here || ownsPower(here) || here.stage !== cmd.stage) throw new ApiError(409, 'corridor_changed');
    const last = cmd.stage === CORRIDOR.stages - 1;
    const opensAt = (await stagesOpenAt(tx, kingdomId, season.startsAt))[cmd.stage] ?? 0;
    if (now < opensAt) throw new ApiError(409, 'corridor_later');
    const levels = await readUnitLevels(tx, kingdomId);
    const door = doorsFor(kingdomId, cmd.power, cmd.stage, levels).find((d) => d.kind === cmd.door);
    if (!door) throw new ApiError(409, 'corridor_changed');
    let pays: StockCost = {};
    if (season.active) {
      await spendTries(tx, kingdomId, door.tries, now);
      pays = (await prizes(tx, kingdomId, season, now))(door);
    }
    const setup = corridorSetup(
      cmd.power,
      cmd.stage,
      door,
      cmd.army,
      levels,
      await readSkills(tx, kingdomId),
      last
        ? {
            // The same for the whole room, so that they can tell each other.
            coats: scorpion.coatsOf(assaultSeed(`${season.id}:${cmd.power}`) % 6),
            health: here.beastLeft ?? scorpion.DUEL.health,
          }
        : undefined,
    );
    const [row] = await tx.query<FightRow>(
      `insert into corridor_fights (season_id, kingdom_id, power, stage, door, tries, pays, seed, setup, opened_at)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10) returning *`,
      [
        season.id,
        kingdomId,
        cmd.power,
        cmd.stage + 1,
        door.kind,
        season.active ? door.tries : 0,
        JSON.stringify(pays),
        newSeed(),
        JSON.stringify(setup),
        iso(now),
      ],
    );
    if (!row) throw new Error('corridor fight was not written');
    return opening(row);
  });
}

async function mine(tx: Queryable, kingdomId: string, fightId: string): Promise<FightRow> {
  const [row] = await tx.query<FightRow>(
    'select * from corridor_fights where id = $1 and kingdom_id = $2 for update',
    [fightId, kingdomId],
  );
  if (!row) throw new ApiError(404, 'not_found');
  return row;
}

/** Keeps what was done so far. */
export async function saveCorridor(
  db: Db,
  kingdomId: string,
  cmd: CorridorOrdersCommand,
  now: UtcMillis,
): Promise<{ saved: number }> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const row = await mine(tx, kingdomId, cmd.fightId);
    if (row.status !== 'open') throw new ApiError(409, 'camp_over');
    // An older message that came late: what is kept already goes further.
    if (corridor.goesOn(cmd.orders, row.orders)) return { saved: row.orders.length };
    if (!corridor.goesOn(row.orders, cmd.orders)) throw new ApiError(409, 'assault_changed');
    await tx.query('update corridor_fights set orders = $2::jsonb where id = $1', [
      row.id,
      JSON.stringify(cmd.orders),
    ]);
    return { saved: cmd.orders.length };
  });
}

/** Plays it again from what the player did: on to the next stage, or what she lost stays lost. Whoever stops half way lost. */
export async function finishCorridor(
  db: Db,
  kingdomId: string,
  cmd: CorridorOrdersCommand,
  now: UtcMillis,
): Promise<CorridorEnd> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
    const row = await mine(tx, kingdomId, cmd.fightId);
    // Sent twice: the answer that counted.
    if (row.result) return row.result;
    if (row.status !== 'open') throw new ApiError(409, 'camp_over');
    // Played by rules that are no longer these: going in again gives the tries back.
    if (row.setup.version !== corridor.VERSION) throw new ApiError(409, 'corridor_changed');
    if (!corridor.goesOn(row.orders, cmd.orders)) throw new ApiError(409, 'assault_changed');
    const season = await seasonOf(tx, kingdomId);
    const result = corridor.resultOf(corridor.replay(row.setup, assaultSeed(row.seed), cmd.orders));
    const { won, beastLeft } = result;
    if (won || beastLeft !== null)
      await tx.query(
        `insert into kingdom_corridors (kingdom_id, power, stage, beast_left, won_at) values ($1, $2, $3, $4, $5)
         on conflict (kingdom_id, power) do update
           set stage = excluded.stage, beast_left = excluded.beast_left, won_at = excluded.won_at`,
        [
          kingdomId,
          row.power,
          won ? row.stage : row.stage - 1,
          won ? null : beastLeft,
          won && row.stage === CORRIDOR.stages ? iso(now) : null,
        ],
      );
    let chests = 0;
    const back = won ? 0 : Math.max(0, row.tries - 1);
    if (season?.active && won) {
      await payPrize(tx, kingdomId, row.pays, `corridor:${row.id}`, now);
      const prize = prizeAt(season.startsAt, season.endsAt, now);
      chests = await winTries(tx, kingdomId, row.tries, prize, now);
    } else if (season?.active) await returnTries(tx, kingdomId, back, now);
    const here = (await readCorridors(tx, kingdomId)).find((c) => c.power === row.power);
    if (!here) throw new Error('corridor is gone');
    const end: CorridorEnd = { result, paid: won ? row.pays : {}, chests, back, now: here };
    await tx.query(
      `update corridor_fights set status = 'done', orders = $2::jsonb, finished_at = $3, result = $4::jsonb where id = $1`,
      [row.id, JSON.stringify(cmd.orders), iso(now), JSON.stringify(end)],
    );
    return end;
  });
}
