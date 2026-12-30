/**
 * Allied soldiers (owner decision 2026-12-23): up to 30 of an ally's soldiers beside a side of a battle, on top of its
 * own 100. In defence they stand in the ally's region until withdrawn; in attack they join one march and leave after it.
 */
import {
  AID,
  STOCK_RESOURCES,
  addAwake,
  addStock,
  armyPositionAt,
  awakeBetween,
  findRoute,
  fixedHoursMs,
  pathHours,
  type AidSide,
  type AidView,
  type BattleAlly,
  type CombatRanksSquadInput,
  type DispatchAidCommand,
  type InboxAidData,
  type RequestAidCommand,
  type TerrainId,
  type V6Unit,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { addToReserve, takeRegionTroops } from './armyRoster.ts';
import { connectedOwnRegions, placeWithCapitalOverflow } from './arrivalV6.ts';
import { lockStock, recomputeEconomy, writeStock } from './build.ts';
import { seasonClock, seasonIsCombatV6 } from './clock.ts';
import { addInbox } from './inbox.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { readUnitLevels } from './unitLevels.ts';

export interface AidRow {
  id: string;
  season_id: string;
  treaty_id: string;
  sender_id: string;
  recipient_id: string;
  target_region_id: string;
  side: AidSide;
  army_id: string | null;
  leg_id: string | null;
  unit: V6Unit;
  count: number;
  status: AidView['status'];
  path: string[] | null;
  departs_at: Date | null;
  arrives_at: Date | null;
  expires_at: Date | null;
  cargo: Record<string, number>;
}
const iso = (at: number) => new Date(at).toISOString();
export const AID_ARRIVAL = 'aid_arrival';
export const AID_RETURN = 'aid_return';
const PRESENT = "('marching','defending')";

function view(
  a: AidRow & { battle_at?: Date | null; region_name: string; region_owner: string | null },
): AidView {
  return {
    id: a.id,
    side: a.side,
    senderId: a.sender_id,
    recipientId: a.recipient_id,
    targetRegionId: a.target_region_id,
    regionName: a.region_name,
    againstId: a.side === 'attack' ? a.region_owner : null,
    armyId: a.army_id,
    unit: a.unit,
    count: a.count,
    status: a.status,
    arrivesAt: a.arrives_at?.getTime() ?? null,
    expiresAt: a.status === 'requested' ? (a.expires_at?.getTime() ?? null) : null,
    battleAt: a.battle_at?.getTime() ?? null,
    ...(a.status === 'marching' && a.path && a.departs_at
      ? { path: a.path, departsAt: a.departs_at.getTime() }
      : {}),
  };
}

export async function readAid(db: Queryable, kingdom: string, at: number): Promise<AidView[]> {
  return (
    await db.query<AidRow & { battle_at: Date | null; region_name: string; region_owner: string | null }>(
      `select x.*, a.arrives_at as battle_at, r.name as region_name, r.owner_kingdom_id as region_owner
       from allied_aid x join regions r on r.id = x.target_region_id
         left join armies a on x.side = 'attack' and x.status <> 'returning' and a.id = x.army_id
           and a.leg_id = x.leg_id and a.status = 'marching'
       where $1 in (x.sender_id, x.recipient_id) and (x.status <> 'requested' or x.expires_at > $2)
       order by coalesce(x.departs_at, x.expires_at), x.id`,
      [kingdom, iso(at)],
    )
  ).map(view);
}

/** Head count of the allied soldiers inside each marching army (its leg id), for the defender's warning. */
export async function attackAidByLeg(db: Queryable, season: string) {
  const rows = await db.query<{ leg_id: string; sender_id: string; count: number }>(
    `select leg_id, sender_id, count from allied_aid where season_id=$1 and side='attack' and status in ${PRESENT}`,
    [season],
  );
  return new Map(rows.map((r) => [r.leg_id, { kingdomId: r.sender_id, count: r.count }]));
}

async function notify(
  tx: Queryable,
  kingdom: string,
  title: string,
  target: string,
  expiresAt?: number,
  url = '/',
) {
  const [row] = await tx.query<{ player_id: string; name: string }>(
    'select k.player_id, r.name from kingdoms k cross join regions r where k.id = $1 and r.id = $2',
    [kingdom, target],
  );
  if (row)
    await enqueuePush(tx, row.player_id, {
      kind: 'aid',
      title,
      body: row.name,
      url,
      ...(expiresAt === undefined ? {} : { expiresAt }),
    });
}

async function namesOf(tx: Queryable, kingdom: string, region: string) {
  const [row] = await tx.query<{ kingdom: string; region: string }>(
    'select k.name as kingdom, r.name as region from kingdoms k cross join regions r where k.id=$1 and r.id=$2',
    [kingdom, region],
  );
  return row ?? { kingdom: '', region: '' };
}

async function schedule(tx: Queryable, a: AidRow, type: string, at: number) {
  await tx.query(
    `insert into scheduled_events (season_id,type,payload,fires_at,idempotency_key)
     values ($1,$2,$3,$4,$5) on conflict (idempotency_key) do nothing`,
    [
      a.season_id,
      type,
      JSON.stringify({ aidId: a.id, kingdomId: a.sender_id, otherKingdomId: a.recipient_id }),
      iso(at),
      `${type}:${a.id}:${at}`,
    ],
  );
}

async function alliance(tx: Queryable, season: string, sender: string, recipient: string, at: number) {
  const [treaty] = await tx.query<{ id: string; ends_at: Date }>(
    `select id, ends_at from treaties where season_id=$1 and status='active'
     and kind in ('defensive','full') and ends_at > $4 and
     ((proposer_id=$2 and recipient_id=$3) or (proposer_id=$3 and recipient_id=$2))`,
    [season, sender, recipient, iso(at)],
  );
  if (!treaty) throw new ApiError(409, 'aid_requires_alliance');
  return treaty;
}

async function roadMap(tx: Queryable, season: string) {
  const regions = await tx.query<{ id: string; terrain: TerrainId }>(
    'select id, terrain from regions where season_id=$1',
    [season],
  );
  const edges = await tx.query<{ a: string; b: string; crossesRiver: boolean }>(
    'select region_a as a, region_b as b, crosses_river as "crossesRiver" from region_adjacency where season_id=$1',
    [season],
  );
  return { regions, edges };
}

/** What the soldiers are asked to join: a region of the ally, or a march of the ally on another player's land. */
interface AidTarget {
  side: AidSide;
  recipient: string;
  regionId: string;
  regionName: string;
  army: {
    id: string;
    leg: string;
    battleAt: number;
    defender: string;
    path: string[];
    startFraction: number;
    departsAt: number;
  } | null;
}

async function readTarget(
  tx: Queryable,
  season: string,
  cmd: { targetRegionId?: string | undefined; armyId?: string | undefined },
): Promise<AidTarget> {
  if (cmd.targetRegionId) {
    const [r] = await tx.query<{ owner: string | null; name: string }>(
      'select owner_kingdom_id as owner, name from regions where id=$1 and season_id=$2 for update',
      [cmd.targetRegionId, season],
    );
    if (!r?.owner) throw new ApiError(409, 'aid_target');
    return {
      side: 'defence',
      recipient: r.owner,
      regionId: cmd.targetRegionId,
      regionName: r.name,
      army: null,
    };
  }
  const [a] = await tx.query<{
    id: string;
    kingdom_id: string;
    leg_id: string | null;
    target_region_id: string;
    arrives_at: Date;
    departs_at: Date;
    path: string[];
    start_fraction: number;
    owner: string | null;
    name: string;
  }>(
    `select a.id, a.kingdom_id, a.leg_id, a.target_region_id, a.arrives_at, a.departs_at, a.path, a.start_fraction,
        r.owner_kingdom_id as owner, r.name
     from armies a join regions r on r.id = a.target_region_id
     where a.id=$1 and a.season_id=$2 and a.status='marching' for update of a`,
    [cmd.armyId, season],
  );
  // Bandit land is taken alone; a march that lost its target will turn home by itself.
  if (!a?.leg_id || !a.owner || a.owner === a.kingdom_id) throw new ApiError(409, 'aid_target');
  return {
    side: 'attack',
    recipient: a.kingdom_id,
    regionId: a.target_region_id,
    regionName: a.name,
    army: {
      id: a.id,
      leg: a.leg_id,
      battleAt: a.arrives_at.getTime(),
      defender: a.owner,
      path: a.path,
      startFraction: a.start_fraction,
      departsAt: a.departs_at.getTime(),
    },
  };
}

/** The latest moment allied soldiers may leave to join this attack: the defender keeps time to call an ally too. */
async function joinDeadline(tx: Queryable, season: string, battleAt: number) {
  return battleAt - fixedHoursMs(await seasonClock(tx, season), AID.joinBeforeHours);
}

async function requireFree(tx: Queryable, t: AidTarget) {
  const [taken] = await tx.query(
    t.army
      ? `select 1 from allied_aid where leg_id=$1 and side='attack' and status in ${PRESENT}`
      : `select 1 from allied_aid where target_region_id=$1 and side='defence' and status in ${PRESENT}`,
    [t.army ? t.army.leg : t.regionId],
  );
  if (taken) throw new ApiError(409, 'aid_taken');
}

/** An ally cannot march on someone it has a pact with, nor from behind its own absence shield. */
async function requireMayAttack(tx: Queryable, season: string, sender: string, t: AidTarget, at: number) {
  if (!t.army) return;
  if (t.army.defender === sender) throw new ApiError(409, 'aid_target');
  if (at > (await joinDeadline(tx, season, t.army.battleAt))) throw new ApiError(409, 'aid_too_late');
  const [pact] = await tx.query(
    `select 1 from treaties where season_id=$1 and status='active' and ends_at > $4
       and ((proposer_id=$2 and recipient_id=$3) or (proposer_id=$3 and recipient_id=$2))`,
    [season, sender, t.army.defender, iso(at)],
  );
  if (pact) throw new ApiError(409, 'aid_pact_with_target');
}

export async function requestAid(
  db: Db,
  recipient: string,
  cmd: RequestAidCommand,
  at: number,
): Promise<AidView> {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, recipient, at);
    const t = await readTarget(tx, season, cmd);
    if (t.recipient !== recipient) throw new ApiError(409, 'aid_target');
    const treaty = await alliance(tx, season, cmd.allyId, recipient, at);
    await requireFree(tx, t);
    await requireMayAttack(tx, season, cmd.allyId, t, at);
    const lapse = at + fixedHoursMs(await seasonClock(tx, season), AID.requestHours);
    const expiresAt = t.army ? Math.min(lapse, await joinDeadline(tx, season, t.army.battleAt)) : lapse;
    // Asking the same ally for the same thing again replaces the older request.
    const [prior] = await tx.query<{ unit: string; count: number; open: boolean }>(
      `delete from allied_aid where status='requested' and sender_id=$1 and recipient_id=$2 and side=$3
         and target_region_id=$4 and leg_id is not distinct from $5 returning unit, count, expires_at > $6 as open`,
      [cmd.allyId, recipient, t.side, t.regionId, t.army?.leg ?? null, iso(at)],
    );
    const [row] = await tx.query<AidRow>(
      `insert into allied_aid (season_id,treaty_id,sender_id,recipient_id,target_region_id,unit,count,status,side,army_id,leg_id,expires_at)
       values ($1,$2,$3,$4,$5,$6,$7,'requested',$8,$9,$10,$11) returning *`,
      [
        season,
        treaty.id,
        cmd.allyId,
        recipient,
        t.regionId,
        cmd.unit,
        cmd.count,
        t.side,
        t.army?.id ?? null,
        t.army?.leg ?? null,
        iso(expiresAt),
      ],
    );
    if (!row) throw new Error('aid request insert failed');
    // The same words again would only ring the ally's phone twice.
    if (!(prior?.open && prior.unit === cmd.unit && prior.count === cmd.count))
      await notify(
        tx,
        cmd.allyId,
        t.army ? 'حليفك عايز جنودك معاه في هجوم' : 'حليفك بيطلب جنود يدافعوا معاه',
        t.regionId,
        expiresAt,
      );
    return view({ ...row, region_name: t.regionName, region_owner: t.army?.defender ?? t.recipient });
  });
}

async function planAid(tx: Queryable, season: string, sender: string, cmd: DispatchAidCommand, at: number) {
  const t = await readTarget(tx, season, cmd);
  if (t.recipient === sender) throw new ApiError(409, 'aid_target');
  const treaty = await alliance(tx, season, sender, t.recipient, at);
  const [source] = await tx.query(
    'select id from regions where id=$1 and owner_kingdom_id=$2 and season_id=$3 for update',
    [cmd.fromRegionId, sender, season],
  );
  if (!source) throw new ApiError(409, 'aid_target');
  await requireFree(tx, t);
  await requireMayAttack(tx, season, sender, t, at);
  if (t.army) {
    // Soldiers join an attack only when its leader asked for them.
    const [asked] = await tx.query(
      `select 1 from allied_aid where status='requested' and side='attack' and leg_id=$1 and sender_id=$2 and expires_at > $3`,
      [t.army.leg, sender, iso(at)],
    );
    if (!asked) throw new ApiError(409, 'aid_unavailable');
    const [shield] = await tx.query('select 1 from kingdoms where id=$1 and shield_until > $2', [
      sender,
      iso(at),
    ]);
    if (shield) throw new ApiError(409, 'own_shield_active');
  }
  const clock = await seasonClock(tx, season);
  const arrivesAt = addAwake(clock, at, fixedHoursMs(clock, AID.travelHours));
  const { regions, edges } = await roadMap(tx, season);
  // They walk across any land: the marker heads for the region, or for where the army will be when they catch it.
  const to = t.army
    ? armyPositionAt(
        {
          path: t.army.path,
          startFraction: t.army.startFraction,
          departsAt: t.army.departsAt,
          arrivesAt: t.army.battleAt,
        },
        pathHours(regions, edges, t.army.path),
        arrivesAt,
        clock,
      ).to
    : t.regionId;
  const path = findRoute(regions, edges, cmd.fromRegionId, to)?.path ?? [cmd.fromRegionId, to];
  return { target: t, treatyId: treaty.id, preview: { path: [...path], arrivesAt } };
}

export async function dispatchAid(
  db: Db,
  sender: string,
  cmd: DispatchAidCommand,
  at: number,
): Promise<AidView> {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, sender, at);
    const { target: t, treatyId, preview } = await planAid(tx, season, sender, cmd, at);
    await takeRegionTroops(tx, sender, cmd.fromRegionId, { [cmd.unit]: cmd.count }, at);
    const [row] = await tx.query<AidRow>(
      `insert into allied_aid (season_id,treaty_id,sender_id,recipient_id,target_region_id,unit,count,status,side,army_id,leg_id,path,departs_at,arrives_at)
       values ($1,$2,$3,$4,$5,$6,$7,'marching',$8,$9,$10,$11,$12,$13) returning *`,
      [
        season,
        treatyId,
        sender,
        t.recipient,
        t.regionId,
        cmd.unit,
        cmd.count,
        t.side,
        t.army?.id ?? null,
        t.army?.leg ?? null,
        preview.path,
        iso(at),
        iso(preview.arrivesAt),
      ],
    );
    if (!row) throw new Error('aid dispatch insert failed');
    // One ally per side of a battle: the other open requests for this place are answered.
    await tx.query(
      `delete from allied_aid where status='requested' and side=$1 and target_region_id=$2 and leg_id is not distinct from $3`,
      [t.side, t.regionId, t.army?.leg ?? null],
    );
    await schedule(tx, row, AID_ARRIVAL, preview.arrivesAt);
    await recomputeEconomy(tx, sender, at);
    const who = await namesOf(tx, sender, t.regionId);
    await notify(tx, t.recipient, `جنود ${who.kingdom} في الطريق ليك`, t.regionId, preview.arrivesAt);
    if (t.army)
      await notify(
        tx,
        t.army.defender,
        `${who.kingdom} بعت ${cmd.count} جندي مع الهجوم عليك`,
        t.regionId,
        t.army.battleAt,
      );
    return view({ ...row, region_name: t.regionName, region_owner: t.army?.defender ?? t.recipient });
  });
}

/**
 * The sender takes the soldiers back (even just before the battle) or refuses a request; the ally is told. The ally can
 * drop its own request or send the soldiers home.
 */
export async function withdrawAid(db: Db, kingdom: string, aidId: string, at: number): Promise<void> {
  await db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdom, at);
    const [row] = await tx.query<AidRow>(
      'select * from allied_aid where id=$1 and $2 in (sender_id, recipient_id) for update',
      [aidId, kingdom],
    );
    if (!row) throw new ApiError(404, 'not_found');
    if (row.status === 'returning') throw new ApiError(409, 'aid_unavailable');
    const asked = row.status === 'requested';
    if (asked) await tx.query('delete from allied_aid where id=$1', [row.id]);
    else await returnAid(tx, row, at);
    const other = kingdom === row.sender_id ? row.recipient_id : row.sender_id;
    if (asked && kingdom === row.recipient_id) return;
    const who = await namesOf(tx, kingdom, row.target_region_id);
    const data: InboxAidData = {
      event: asked ? 'declined' : kingdom === row.sender_id ? 'withdrawn' : 'sent_home',
      allyName: who.kingdom,
      regionName: who.region,
      side: row.side,
      count: row.count,
    };
    await addInbox(tx, other, 'aid', `${data.event}:${row.id}`, data, at);
    await notify(
      tx,
      other,
      asked
        ? `${who.kingdom} رفض يبعت جنود`
        : kingdom === row.sender_id
          ? `${who.kingdom} سحب جنوده منك`
          : `${who.kingdom} رجّعلك جنودك`,
      row.target_region_id,
    );
  });
}

async function valid(tx: Queryable, row: AidRow, at: number) {
  const [still] = await tx.query(
    `select 1 from treaties t where t.id=$1 and t.status='active' and t.kind in ('defensive','full') and t.ends_at > $2
       and case when $3 = 'defence'
         then exists (select 1 from regions r where r.id=$4 and r.owner_kingdom_id=$5)
         else exists (select 1 from armies a where a.id=$6 and a.leg_id=$7 and a.status in ('marching','fighting')) end`,
    [row.treaty_id, iso(at), row.side, row.target_region_id, row.recipient_id, row.army_id, row.leg_id],
  );
  return Boolean(still);
}

/** Walks the soldiers home: back the way they came if still on the road, else the full half hour. */
async function returnAid(tx: Queryable, row: AidRow, at: number, cargo: Record<string, number> = {}) {
  const clock = await seasonClock(tx, row.season_id);
  const ms =
    row.status === 'marching' && row.departs_at && row.arrives_at && row.arrives_at.getTime() > at
      ? awakeBetween(clock, row.departs_at.getTime(), at)
      : fixedHoursMs(clock, AID.travelHours);
  const arrivesAt = addAwake(clock, at, ms);
  await tx.query("update allied_aid set status='returning', arrives_at=$2, cargo=$3::jsonb where id=$1", [
    row.id,
    iso(arrivesAt),
    JSON.stringify(cargo),
  ]);
  await schedule(tx, row, AID_RETURN, arrivesAt);
}

export async function completeAidArrival(tx: Queryable, payload: Record<string, unknown>, at: number) {
  const [row] = await tx.query<AidRow>("select * from allied_aid where id=$1 and status='marching'", [
    payload.aidId,
  ]);
  if (!row) return;
  if (await valid(tx, row, at))
    await tx.query("update allied_aid set status='defending' where id=$1", [row.id]);
  else await returnAid(tx, row, at);
}

export async function completeAidReturn(tx: Queryable, payload: Record<string, unknown>, at: number) {
  const [row] = await tx.query<AidRow>("select * from allied_aid where id=$1 and status='returning'", [
    payload.aidId,
  ]);
  if (!row) return;
  const [home] = await tx.query<{ id: string }>(
    `select id from regions where season_id=$1 and owner_kingdom_id=$2
     order by (id=$3) desc, id limit 1 for update`,
    [row.season_id, row.sender_id, row.path?.[0] ?? null],
  );
  if (home) {
    if (await seasonIsCombatV6(tx, row.season_id)) {
      const around = await connectedOwnRegions(tx, row.season_id, row.sender_id, home.id);
      await placeWithCapitalOverflow(
        tx,
        row.season_id,
        row.sender_id,
        [home.id, ...around],
        { [row.unit]: row.count },
        at,
      );
    } else {
      await addToReserve(tx, home.id, { [row.unit]: row.count }, at);
    }
  }
  const gain = Object.fromEntries(
    STOCK_RESOURCES.filter((r) => (row.cargo[r] ?? 0) > 0).map((r) => [r, row.cargo[r]]),
  );
  if (Object.keys(gain).length) {
    const stock = await lockStock(tx, row.sender_id);
    await writeStock(tx, row.sender_id, addStock(stock, gain, at));
  }
  await tx.query('delete from allied_aid where id=$1', [row.id]);
  await recomputeEconomy(tx, row.sender_id, at);
}

/** The allied soldiers present for this side of the battle. A lapsed alliance sends them home instead. */
export async function aidInBattle(
  tx: Queryable,
  side: AidSide,
  id: string | null,
  at: number,
): Promise<AidRow | null> {
  if (!id) return null;
  const [row] = await tx.query<AidRow>(
    side === 'attack'
      ? "select * from allied_aid where leg_id=$1 and side='attack' and status='defending'"
      : "select * from allied_aid where target_region_id=$1 and side='defence' and status='defending'",
    [id],
  );
  if (!row) return null;
  if (await valid(tx, row, at)) return row;
  await returnAid(tx, row, at);
  return null;
}

/** Their squad stands at the back centre, with the upgrades of the kingdom that sent them. */
export async function aidSquad(tx: Queryable, row: AidRow): Promise<CombatRanksSquadInput> {
  const levels = await readUnitLevels(tx, row.sender_id);
  return {
    unit: row.unit,
    count: row.count,
    rows: 3,
    level: levels[row.unit] ?? 1,
    x: 200,
    y: 505,
    order: 'attack',
    allied: true,
  };
}

/** After the battle: the dead are the sender's loss, the ally is told, and attackers (or a lost region) go home. */
export async function settleAid(
  tx: Queryable,
  row: AidRow,
  o: {
    left: number;
    goHome: boolean;
    won: boolean;
    battleId: string | null;
    loot?: Record<string, number>;
  },
  at: number,
): Promise<BattleAlly & { kingdomId: string }> {
  if (!o.left) await tx.query('delete from allied_aid where id=$1', [row.id]);
  else {
    await tx.query('update allied_aid set count=$2 where id=$1', [row.id, o.left]);
    if (o.goHome) await returnAid(tx, { ...row, count: o.left }, at, o.loot);
  }
  if (o.left !== row.count) await recomputeEconomy(tx, row.sender_id, at);
  const ally = await namesOf(tx, row.recipient_id, row.target_region_id);
  const data: InboxAidData = {
    event: 'battle',
    allyName: ally.kingdom,
    regionName: ally.region,
    side: row.side,
    count: row.count,
    left: o.left,
    won: o.won,
    battleId: o.battleId,
    ...(o.left && o.loot && Object.keys(o.loot).length ? { loot: o.loot } : {}),
  };
  await addInbox(tx, row.sender_id, 'aid', `battle:${o.battleId ?? row.leg_id ?? row.id}`, data, at);
  await notify(
    tx,
    row.sender_id,
    `جنودك ${o.won ? 'كسبوا' : 'خسروا'} مع ${ally.kingdom}`,
    row.target_region_id,
    undefined,
    o.battleId ? `/?battle=${o.battleId}` : '/',
  );
  return battleAlly(tx, row, o.left);
}

export async function battleAlly(tx: Queryable, row: AidRow, left: number) {
  const sender = await namesOf(tx, row.sender_id, row.target_region_id);
  return {
    kingdomId: row.sender_id,
    side: row.side === 'attack' ? ('attacker' as const) : ('defender' as const),
    name: sender.kingdom,
    unit: row.unit,
    count: row.count,
    left,
  };
}

export async function warnDefensiveAllies(
  tx: Queryable,
  season: string,
  defender: string,
  attacker: string,
  at: number,
  msg: { body: string },
  arrivesAt: number,
) {
  const allies = await tx.query<{ player_id: string }>(
    `select distinct k.player_id from treaties t join kingdoms k
      on k.id = case when t.proposer_id = $2 then t.recipient_id else t.proposer_id end
      where t.season_id=$1 and $2 in (t.proposer_id,t.recipient_id) and k.id <> $3
      and t.status='active' and t.kind in ('defensive','full') and t.ends_at > $4`,
    [season, defender, attacker, iso(at)],
  );
  for (const a of allies)
    await enqueuePush(tx, a.player_id, {
      kind: 'allyAttack',
      title: 'جيش جاي لأرض حليفك',
      body: msg.body,
      url: '/',
      expiresAt: arrivesAt,
    });
}

async function sendAllHome(tx: Queryable, where: string, params: unknown[], at: number) {
  const rows = await tx.query<AidRow>(
    `select * from allied_aid where ${where} and status in ${PRESENT} order by id for update`,
    params,
  );
  for (const row of rows) await returnAid(tx, row, at);
  await tx.query(`delete from allied_aid where ${where} and status='requested'`, params);
}

/** The region changed hands: whoever came to defend it leaves. */
export const recallAidAfterOccupation = (tx: Queryable, target: string, at: number) =>
  sendAllHome(tx, "side='defence' and target_region_id=$1", [target], at);

export const endTreatyAid = (tx: Queryable, treaty: string, at: number) =>
  sendAllHome(tx, 'treaty_id=$1', [treaty], at);

/** The march ended (fought, recalled or turned back): allied soldiers still with it walk home. */
export const endMarchAid = async (tx: Queryable, leg: string | null, at: number) => {
  if (leg) await sendAllHome(tx, "side='attack' and leg_id=$1", [leg], at);
};

/** Two kingdoms just signed a pact: soldiers of one leave any attack on the other. */
export const endAidAgainst = (tx: Queryable, season: string, a: string, b: string, at: number) =>
  sendAllHome(
    tx,
    `side='attack' and season_id=$1 and exists (select 1 from regions r where r.id = target_region_id
       and ((sender_id=$2 and r.owner_kingdom_id=$3) or (sender_id=$3 and r.owner_kingdom_id=$2)))`,
    [season, a, b],
    at,
  );
