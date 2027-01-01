/**
 * The battles that wait for a hand, through the server: opening one, keeping what the player did, fighting it again from
 * his orders alone, and what an army does by itself. The client never says who won. An assault is on land a kingdom
 * prepared (or a landmark's guards), a den is bandits on free land; they differ only in `rulesOf`.
 */
import {
  ASSAULT_SEASON,
  ASSAULT_VERSION,
  DEN_SEASON,
  DefencePlanSchema,
  assault,
  den,
  isNightTruce,
  type AssaultEnd,
  type AssaultOpening,
  type AssaultStartCommand,
  type AssaultView,
  type DefencePlanCommand,
  type DefencePlansView,
  type DenOpening,
  type DenView,
  type PowerId,
  type UtcMillis,
  type WaitingOrdersCommand,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { FIRST_PLAN, assaultSeed, kingdomHasAssault, readSetup, type Fought } from './assaultHold.ts';
import { newSeed } from './battles.ts';
import { seasonClock } from './clock.ts';
import { foughtDen, readDenSetup } from './den.ts';
import { completeArrival } from './march.ts';
import { assertOwnsPower, takePower } from './powers.ts';
import { lockCommandSeason } from './seasonCommand.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

/** Of an assault or of a den: only `rulesOf` its row looks inside. */
type Setup = assault.Setup | den.Setup;
type Orders = readonly assault.Order[] | readonly den.Order[];

interface AssaultRow {
  id: string;
  season_id: string;
  region_id: string;
  army_id: string;
  attacker_kingdom_id: string;
  defender_kingdom_id: string | null;
  /** With `den` when bandits hold the land from one. */
  arrival: Record<string, unknown> & { den?: DenView };
  status: 'waiting' | 'open' | 'done';
  due_at: Date;
  opened_at: Date | null;
  seed: string | null;
  setup: Setup | null;
  orders: Orders;
  battle_id: string | null;
}

const lockAssault = async (tx: Queryable, id: string): Promise<AssaultRow | undefined> =>
  (await tx.query<AssaultRow>('select * from assaults where id = $1 for update', [id]))[0];

async function mine(tx: Queryable, kingdomId: string, id: string): Promise<AssaultRow> {
  const row = await lockAssault(tx, id);
  if (!row || row.attacker_kingdom_id !== kingdomId) throw new ApiError(404, 'not_found');
  return row;
}

/** How one kind of battle is set up, played by its orders and played by the army alone. */
interface Rules {
  readonly openMs: number;
  /** Both sides as they stand, with the power its owner takes along. */
  setup(tx: Queryable, at: UtcMillis, power?: PowerId | null): Promise<Setup>;
  /** What a phone sent, or a bad request. */
  read(orders: readonly unknown[]): Orders;
  goesOn(before: Orders, now: Orders): boolean;
  fight(setup: Setup, seed: string, orders: Orders): Fought;
  alone(setup: Setup, seed: string): Orders;
}
function rulesOf(row: AssaultRow): Rules {
  const view = row.arrival.den;
  if (view)
    return {
      openMs: DEN_SEASON.openMs,
      setup: async (tx, at, power = null) => ({
        ...(await readDenSetup(tx, row.army_id, view, at)),
        ...(power ? { power } : {}),
      }),
      read: (orders) => den.OrdersSchema.parse(orders),
      goesOn: (before, now) => den.goesOn(before as den.Order[], now as den.Order[]),
      fight: (setup, seed, orders) =>
        foughtDen(setup as den.Setup, seed, assaultSeed(seed), orders as den.Order[]),
      alone: (setup, seed) => den.alone(setup as den.Setup, assaultSeed(seed)).orders,
    };
  return {
    openMs: ASSAULT_SEASON.openMs,
    setup: async (tx, at, power = null) => {
      const setup = await readSetup(tx, row.army_id, row.region_id, at);
      return power ? { ...setup, attack: { ...setup.attack, power } } : setup;
    },
    read: (orders) => assault.OrdersSchema.parse(orders),
    goesOn: (before, now) => assault.goesOn(before as assault.Order[], now as assault.Order[]),
    fight: (setup, seed, orders) =>
      foughtAssault(setup as assault.Setup, seed, orders as readonly assault.Order[]),
    alone: (setup, seed) => assault.lead(setup as assault.Setup, assaultSeed(seed), assault.ALONE).orders,
  };
}

function foughtAssault(setup: assault.Setup, seed: string, orders: readonly assault.Order[]): Fought {
  const b = assault.replay(setup, assaultSeed(seed), orders);
  const outcome = assault.outcome(b);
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
  return { seed, setup, outcome, log };
}

/** What the battle came to, given to the arrival that was waiting for it. */
async function settle(
  tx: Queryable,
  row: AssaultRow,
  setup: Setup,
  seed: string,
  orders: Orders,
  at: UtcMillis,
): Promise<AssaultEnd> {
  const fought = rulesOf(row).fight(setup, seed, orders);
  await tx.query(
    "update assaults set status = 'done', finished_at = $2, orders = $3::jsonb, seed = $4, setup = $5::jsonb where id = $1",
    [row.id, iso(at), JSON.stringify(orders), seed, JSON.stringify(setup)],
  );
  const battleId = await completeArrival(tx, row.arrival, at, undefined, fought);
  await tx.query('update assaults set battle_id = $2 where id = $1', [row.id, battleId]);
  // Not when its own event is what runs now: that one is marked done by the worker.
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where status = 'pending' and type = 'assault_due' and payload->>'assaultId' = $1 and fires_at > $2`,
    [row.id, iso(at)],
  );
  return { battleId, won: fought.outcome.won };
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
    await settle(tx, row, row.setup, row.seed, row.orders, firesAt);
    return;
  }
  const rules = rulesOf(row);
  const seed = newSeed();
  const setup = await rules.setup(tx, firesAt);
  // Written down as if its owner had led it, so it is told like any other battle.
  await settle(tx, row, setup, seed, rules.alone(setup, seed), firesAt);
}

/** Opens the battle, once. Asked again, it gives the same battle and what was already done in it. */
export async function startAssault(
  db: Db,
  kingdomId: string,
  { assaultId, power }: AssaultStartCommand,
  at: UtcMillis,
): Promise<AssaultOpening | DenOpening> {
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
      const rules = rulesOf(row);
      row.setup = await rules.setup(tx, at, await takePower(tx, kingdomId, power, at));
      const due = (closesAt = at + rules.openMs);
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
      ...(row.arrival.den ? { den: true } : {}),
    } as AssaultOpening | DenOpening;
  });
}

function assertGoesOn(row: AssaultRow, orders: Orders): void {
  if (!rulesOf(row).goesOn(row.orders, orders)) throw new ApiError(409, 'assault_changed');
}

/** Keeps what the player did so far, so a closed game or a dead phone does not give him the battle back. */
export async function saveAssault(
  db: Db,
  kingdomId: string,
  cmd: WaitingOrdersCommand,
  at: UtcMillis,
): Promise<{ saved: number }> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const row = await mine(tx, kingdomId, cmd.assaultId);
    if (row.status !== 'open' || row.due_at.getTime() <= at) throw new ApiError(409, 'assault_over');
    const rules = rulesOf(row);
    const orders = rules.read(cmd.orders);
    // An older message that came late: what is kept already goes further.
    if (rules.goesOn(orders, row.orders)) return { saved: row.orders.length };
    assertGoesOn(row, orders);
    await tx.query('update assaults set orders = $2::jsonb where id = $1', [row.id, JSON.stringify(orders)]);
    return { saved: orders.length };
  });
}

/** The battle is over on the phone: the server fights it again and settles the war. */
export async function finishAssault(
  db: Db,
  kingdomId: string,
  cmd: WaitingOrdersCommand,
  at: UtcMillis,
): Promise<AssaultEnd> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, at);
    const row = await mine(tx, kingdomId, cmd.assaultId);
    // Sent twice (a weak connection), or the time ran out first: the answer that counted.
    if (row.status === 'done') return endOf(tx, row.battle_id);
    if (row.status !== 'open' || !row.setup || !row.seed) throw new ApiError(409, 'assault_over');
    const orders = rulesOf(row).read(cmd.orders);
    assertGoesOn(row, orders);
    return settle(tx, row, row.setup, row.seed, orders, at);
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
      ...(r.arrival.den ? { den: r.arrival.den } : {}),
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
    if (cmd.plan?.power) await assertOwnsPower(tx, kingdomId, cmd.plan.power.id);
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
