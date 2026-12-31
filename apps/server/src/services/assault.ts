/**
 * The assault through the server: opening the battle, keeping what the player did, fighting it again from his orders
 * alone, and the attack an army makes by itself. The client never says who won.
 */
import {
  ASSAULT_SEASON,
  ASSAULT_VERSION,
  DefencePlanSchema,
  assault,
  isNightTruce,
  type AssaultEnd,
  type AssaultOpening,
  type AssaultOrdersCommand,
  type AssaultView,
  type DefencePlanCommand,
  type DefencePlansView,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { FIRST_PLAN, assaultSeed, kingdomHasAssault, readSetup } from './assaultHold.ts';
import { newSeed } from './battles.ts';
import { seasonClock } from './clock.ts';
import { completeArrival } from './march.ts';
import { lockCommandSeason } from './seasonCommand.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();
/** The way an army goes in when nobody leads it: everybody up the middle. */
const ALONE = assault.HABITS['all middle'] ?? { first: { x: 50, who: [] }, then: [50], gap: 0 };

interface AssaultRow {
  id: string;
  season_id: string;
  region_id: string;
  army_id: string;
  attacker_kingdom_id: string;
  defender_kingdom_id: string | null;
  arrival: Record<string, unknown>;
  status: 'waiting' | 'open' | 'done';
  due_at: Date;
  opened_at: Date | null;
  seed: string | null;
  setup: assault.Setup | null;
  orders: assault.Order[];
  battle_id: string | null;
}

const lockAssault = async (tx: Queryable, id: string): Promise<AssaultRow | undefined> =>
  (await tx.query<AssaultRow>('select * from assaults where id = $1 for update', [id]))[0];

async function mine(tx: Queryable, kingdomId: string, id: string): Promise<AssaultRow> {
  const row = await lockAssault(tx, id);
  if (!row || row.attacker_kingdom_id !== kingdomId) throw new ApiError(404, 'not_found');
  return row;
}

/** What the battle came to, given to the arrival that was waiting for it. */
async function settle(
  tx: Queryable,
  row: AssaultRow,
  seed: string,
  setup: assault.Setup,
  b: assault.Battle,
  orders: readonly assault.Order[],
  at: UtcMillis,
): Promise<string | null> {
  const outcome = assault.outcome(b);
  await tx.query(
    "update assaults set status = 'done', finished_at = $2, orders = $3::jsonb, seed = $4, setup = $5::jsonb where id = $1",
    [row.id, iso(at), JSON.stringify(orders), seed, JSON.stringify(setup)],
  );
  const log: assault.AssaultLog = {
    sim_version: ASSAULT_VERSION,
    assault: true,
    setup,
    seed: assaultSeed(seed),
    orders,
    summary: {
      winner: outcome.won ? 'attacker' : 'defender',
      attacker: { lost: outcome.lost.attacker },
      defender: { lost: outcome.lost.defender },
      ms: b.t,
    },
  };
  const battleId = await completeArrival(tx, row.arrival, at, undefined, { seed, setup, outcome, log });
  await tx.query('update assaults set battle_id = $2 where id = $1', [row.id, battleId]);
  // Not when its own event is what runs now: that one is marked done by the worker.
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where status = 'pending' and type = 'assault_due' and payload->>'assaultId' = $1 and fires_at > $2`,
    [row.id, iso(at)],
  );
  return battleId;
}

/** Worker handler: the wait is over, or the player left his battle. Safe to run twice. */
export async function completeAssault(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const id = typeof payload.assaultId === 'string' ? payload.assaultId : null;
  if (!id) throw new Error('assault_due: payload has no assaultId');
  const row = await lockAssault(tx, id);
  if (!row || row.status === 'done' || row.due_at.getTime() > firesAt) return;
  if (row.status === 'open' && row.setup && row.seed) {
    // What he did before he left counts, and nobody goes on for him.
    const b = assault.replay(row.setup, assaultSeed(row.seed), row.orders);
    await settle(tx, row, row.seed, row.setup, b, row.orders, firesAt);
    return;
  }
  const seed = newSeed();
  const setup = await readSetup(tx, row.army_id, row.region_id, firesAt);
  // Written down as if its owner had led it, so it is watched like any other battle.
  const { b, orders } = assault.lead(setup, assaultSeed(seed), ALONE);
  await settle(tx, row, seed, setup, b, orders, firesAt);
}

/** Opens the battle, once. Asked again, it gives the same battle and what was already done in it. */
export async function startAssault(
  db: Db,
  kingdomId: string,
  assaultId: string,
  at: UtcMillis,
): Promise<AssaultOpening> {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, at);
    const row = await mine(tx, kingdomId, assaultId);
    if (row.status === 'done' || row.due_at.getTime() <= at) throw new ApiError(409, 'assault_over');
    const [names] = await tx.query<{ region: string; owner_id: string | null; owner: string | null }>(
      `select r.name as region, r.owner_kingdom_id as owner_id, k.name as owner
       from regions r left join kingdoms k on k.id = r.owner_kingdom_id where r.id = $1`,
      [row.region_id],
    );
    let closesAt = row.due_at.getTime();
    if (row.status === 'waiting') {
      const clock = await seasonClock(tx, seasonId);
      if (clock.truce && row.defender_kingdom_id && isNightTruce(at))
        throw new ApiError(409, 'assault_truce');
      row.seed = newSeed();
      row.setup = await readSetup(tx, row.army_id, row.region_id, at);
      const due = (closesAt = at + ASSAULT_SEASON.openMs);
      await tx.query(
        `update assaults set status = 'open', opened_at = $2, due_at = $3, seed = $4, setup = $5::jsonb where id = $1`,
        [row.id, iso(at), iso(due), row.seed, JSON.stringify(row.setup)],
      );
      await tx.query(
        `update scheduled_events set fires_at = $2
         where status = 'pending' and type = 'assault_due' and payload->>'assaultId' = $1`,
        [row.id, iso(due)],
      );
    }
    if (!row.setup || !row.seed) throw new Error('assault: open without a setup');
    return {
      assaultId: row.id,
      regionId: row.region_id,
      regionName: names?.region ?? '',
      defenderName: names?.owner ?? null,
      setup: row.setup,
      seed: assaultSeed(row.seed),
      closesAt,
      orders: row.orders,
    };
  });
}

function assertGoesOn(row: AssaultRow, orders: readonly assault.Order[]): void {
  if (!assault.goesOn(row.orders, orders)) throw new ApiError(409, 'assault_changed');
}

/** Keeps what the player did so far, so a closed game or a dead phone does not give him the battle back. */
export async function saveAssault(
  db: Db,
  kingdomId: string,
  cmd: AssaultOrdersCommand,
  at: UtcMillis,
): Promise<{ saved: number }> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const row = await mine(tx, kingdomId, cmd.assaultId);
    if (row.status !== 'open' || row.due_at.getTime() <= at) throw new ApiError(409, 'assault_over');
    // An older message that came late: what is kept already goes further.
    if (assault.goesOn(cmd.orders, row.orders)) return { saved: row.orders.length };
    assertGoesOn(row, cmd.orders);
    await tx.query('update assaults set orders = $2::jsonb where id = $1', [
      row.id,
      JSON.stringify(cmd.orders),
    ]);
    return { saved: cmd.orders.length };
  });
}

/** The battle is over on the phone: the server fights it again and settles the war. */
export async function finishAssault(
  db: Db,
  kingdomId: string,
  cmd: AssaultOrdersCommand,
  at: UtcMillis,
): Promise<AssaultEnd> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const row = await mine(tx, kingdomId, cmd.assaultId);
    // Sent twice (a weak connection), or the time ran out first: the answer that counted.
    if (row.status === 'done') return endOf(tx, row.battle_id);
    if (row.status !== 'open' || !row.setup || !row.seed) throw new ApiError(409, 'assault_over');
    assertGoesOn(row, cmd.orders);
    const b = assault.replay(row.setup, assaultSeed(row.seed), cmd.orders);
    const battleId = await settle(tx, row, row.seed, row.setup, b, cmd.orders, at);
    return { battleId, won: b.won === true };
  });
}

async function endOf(tx: Queryable, battleId: string | null): Promise<AssaultEnd> {
  const [battle] = await tx.query<{ result: string }>('select result from battles where id = $1', [battleId]);
  return { battleId, won: battle?.result === 'attacker' };
}

/** Armies at a border that this kingdom sent, or that stand at its own. */
export async function readAssaults(q: Queryable, kingdomId: string): Promise<AssaultView[]> {
  const rows = await q.query<AssaultRow>(
    `select * from assaults where status <> 'done' and $1 in (attacker_kingdom_id, defender_kingdom_id) order by due_at`,
    [kingdomId],
  );
  return rows.map((r) => {
    const attacker = r.attacker_kingdom_id === kingdomId;
    return {
      id: r.id,
      armyId: r.army_id,
      regionId: r.region_id,
      role: attacker ? 'attacker' : 'defender',
      otherKingdomId: attacker ? r.defender_kingdom_id : r.attacker_kingdom_id,
      dueAt: r.due_at.getTime(),
      ...(attacker && r.status === 'open' ? { open: true as const } : {}),
    };
  });
}

const planFrom = (raw: unknown): assault.Plan | null => {
  const parsed = DefencePlanSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

export async function readDefencePlans(q: Queryable, kingdomId: string): Promise<DefencePlansView> {
  const [k] = await q.query<{ assault_plan: unknown }>('select assault_plan from kingdoms where id = $1', [
    kingdomId,
  ]);
  const own = planFrom(k?.assault_plan);
  const regions = await q.query<{ id: string; assault_plan: unknown }>(
    'select id, assault_plan from regions where owner_kingdom_id = $1 and assault_plan is not null order by id',
    [kingdomId],
  );
  return {
    kingdom: own ?? FIRST_PLAN,
    first: !own,
    regions: Object.fromEntries(
      regions.flatMap((r) => {
        const plan = planFrom(r.assault_plan);
        return plan ? [[r.id, plan]] : [];
      }),
    ),
  };
}

export async function saveDefencePlan(
  db: Db,
  kingdomId: string,
  cmd: DefencePlanCommand,
  at: UtcMillis,
): Promise<DefencePlansView> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    if (!(await kingdomHasAssault(tx, kingdomId))) throw new ApiError(409, 'unit_unavailable');
    const plan = cmd.plan ? JSON.stringify(cmd.plan) : null;
    if (cmd.regionId === null)
      await tx.query('update kingdoms set assault_plan = $2::jsonb where id = $1', [kingdomId, plan]);
    else {
      const done = await tx.query(
        'update regions set assault_plan = $3::jsonb where id = $1 and owner_kingdom_id = $2 returning id',
        [cmd.regionId, kingdomId, plan],
      );
      if (!done.length) throw new ApiError(403, 'not_your_region');
    }
    return readDefencePlans(tx, kingdomId);
  });
}
