import {
  addAwake,
  awakeBetween,
  findRoute,
  nextClashAt,
  pathHours,
  type AidPreview,
  planMarchTimes,
  type AidView,
  type DispatchAidCommand,
  type RequestAidCommand,
  type SimUnit,
  type TerrainId,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { addToReserve, regionTroops, takeRegionTroops } from './armyRoster.ts';
import {
  seasonBattleSim,
  seasonClashClock,
  seasonClock,
  seasonIsCombatV4,
  seasonIsCombatV5,
} from './clock.ts';
import { recomputeEconomy } from './build.ts';
import { passageOwners } from './passage.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';

interface AidRow {
  id: string;
  season_id: string;
  treaty_id: string;
  sender_id: string;
  recipient_id: string;
  target_region_id: string;
  unit: SimUnit;
  count: number;
  slot: number;
  status: AidView['status'];
  path: string[] | null;
  departs_at: Date | null;
  arrives_at: Date | null;
  clash_at: Date;
}
const iso = (at: number) => new Date(at).toISOString();
export const AID_ARRIVAL = 'aid_arrival';
export const AID_RETURN = 'aid_return';

function view(a: AidRow): AidView {
  return {
    id: a.id,
    senderId: a.sender_id,
    recipientId: a.recipient_id,
    targetRegionId: a.target_region_id,
    unit: a.unit,
    count: a.count,
    status: a.status,
    arrivesAt: a.arrives_at?.getTime() ?? null,
    clashAt: a.clash_at.getTime(),
    ...(a.status === 'marching' && a.path && a.departs_at
      ? { path: a.path, departsAt: a.departs_at.getTime() }
      : {}),
  };
}

export async function readAid(db: Queryable, kingdom: string, at: number): Promise<AidView[]> {
  return (
    await db.query<AidRow>(
      `select * from allied_aid where $1 in (sender_id, recipient_id)
      and (status <> 'requested' or clash_at > $2) order by clash_at, id`,
      [kingdom, iso(at)],
    )
  ).map(view);
}

async function notify(tx: Queryable, kingdom: string, title: string, target: string) {
  const [row] = await tx.query<{ player_id: string; name: string }>(
    'select k.player_id, r.name from kingdoms k cross join regions r where k.id = $1 and r.id = $2',
    [kingdom, target],
  );
  if (row) await enqueuePush(tx, row.player_id, { title, body: row.name, url: '/' });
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

async function requireSupportedUnit(tx: Queryable, season: string, unit: SimUnit) {
  if (unit !== 'catapult' && unit !== 'cavalry') return;
  if ((await seasonIsCombatV4(tx, season)) || (await seasonIsCombatV5(tx, season))) return;
  const cfg = await seasonBattleSim(tx, season);
  if (!(unit === 'catapult' ? cfg.experiment?.siege : cfg.cavalry))
    throw new ApiError(409, 'unit_unavailable');
}

async function roads(tx: Queryable, season: string, from: string, to: string, owners: string[]) {
  const regions = await tx.query<{ id: string; terrain: TerrainId }>(
    'select id, terrain from regions where season_id=$1 and (owner_kingdom_id=any($2::uuid[]) or id=$3)',
    [season, owners, from],
  );
  const edges = await tx.query<{ a: string; b: string; crossesRiver: boolean }>(
    'select region_a as a, region_b as b, crosses_river as "crossesRiver" from region_adjacency where season_id=$1',
    [season],
  );
  return findRoute(regions, edges, from, to);
}

export async function requestAid(
  db: Db,
  recipient: string,
  cmd: RequestAidCommand,
  at: number,
): Promise<AidView> {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, recipient, at);
    const clock = await seasonClashClock(tx, season);
    if (!clock) throw new ApiError(409, 'aid_requires_clash');
    await requireSupportedUnit(tx, season, cmd.unit);
    const treaty = await alliance(tx, season, cmd.allyId, recipient, at);
    const clashAt = nextClashAt(at, clock);
    if ((clock.endsAt && clock.endsAt <= clashAt) || treaty.ends_at.getTime() <= clashAt)
      throw new ApiError(409, 'aid_unavailable');
    const [target] = await tx.query(
      'select id from regions where id=$1 and owner_kingdom_id=$2 and season_id=$3',
      [cmd.targetRegionId, recipient, season],
    );
    if (!target) throw new ApiError(409, 'aid_target');
    const [prior] = await tx.query<AidRow>(
      "select * from allied_aid where target_region_id=$1 and clash_at=$2 and (status in ('marching','defending') or (status='requested' and sender_id=$3))",
      [cmd.targetRegionId, iso(clashAt), cmd.allyId],
    );
    if (prior) {
      if (prior.status === 'requested') {
        if (prior.count === cmd.count && prior.unit === cmd.unit) return view(prior);
        await tx.query('update allied_aid set count=$2,unit=$3 where id=$1', [prior.id, cmd.count, cmd.unit]);
        await notify(tx, cmd.allyId, 'حليفك عدّل طلب النجدة', cmd.targetRegionId);
        return view({ ...prior, count: cmd.count, unit: cmd.unit });
      }
      throw new ApiError(409, 'aid_unavailable');
    }
    const [row] = await tx.query<AidRow>(
      `insert into allied_aid (season_id,treaty_id,sender_id,recipient_id,target_region_id,unit,count,status,clash_at)
       values ($1,$2,$3,$4,$5,$6,$7,'requested',$8) returning *`,
      [season, treaty.id, cmd.allyId, recipient, cmd.targetRegionId, cmd.unit, cmd.count, iso(clashAt)],
    );
    if (!row) throw new Error('aid request insert failed');
    await notify(tx, cmd.allyId, 'حليفك بيطلب نجدة', cmd.targetRegionId);
    return view(row);
  });
}

async function planAid(tx: Queryable, season: string, sender: string, cmd: DispatchAidCommand, at: number) {
  const clash = await seasonClashClock(tx, season);
  if (!clash) throw new ApiError(409, 'aid_requires_clash');
  await requireSupportedUnit(tx, season, cmd.unit);
  const [target] = await tx.query<{ owner_kingdom_id: string | null }>(
    'select owner_kingdom_id from regions where id=$1 and season_id=$2 for update',
    [cmd.targetRegionId, season],
  );
  const recipient = target?.owner_kingdom_id;
  if (!recipient || recipient === sender) throw new ApiError(409, 'aid_target');
  const treaty = await alliance(tx, season, sender, recipient, at);
  const [source] = await tx.query(
    'select id from regions where id=$1 and owner_kingdom_id=$2 and season_id=$3 for update',
    [cmd.fromRegionId, sender, season],
  );
  if (!source) throw new ApiError(409, 'aid_target');
  const owners = [sender, recipient, ...(await passageOwners(tx, season, sender, 'defensive', at))];
  const route = await roads(tx, season, cmd.fromRegionId, cmd.targetRegionId, owners);
  if (!route) throw new ApiError(409, 'no_road');
  const units = { [cmd.unit]: cmd.count };
  const clock = await seasonClock(tx, season);
  const travel = planMarchTimes(at, route.hours, units, clock);
  const clashAt = nextClashAt(travel.arrivesAt - 1, clash);
  if ((clash.endsAt && clash.endsAt <= clashAt) || treaty.ends_at.getTime() <= clashAt)
    throw new ApiError(409, 'aid_unavailable');
  const [existing] = await tx.query(
    "select id from allied_aid where target_region_id=$1 and clash_at=$2 and status in ('marching','defending')",
    [cmd.targetRegionId, iso(clashAt)],
  );
  if (existing) throw new ApiError(409, 'aid_unavailable');
  const returnsAt = planMarchTimes(
    clashAt,
    await returnRoadHours(tx, season, route.path),
    units,
    clock,
  ).arrivesAt;
  return {
    recipient,
    treatyId: treaty.id,
    preview: { path: route.path, arrivesAt: travel.arrivesAt, clashAt, returnsAt },
  };
}

export async function previewAid(
  db: Db,
  sender: string,
  cmd: DispatchAidCommand,
  at: number,
): Promise<AidPreview> {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, sender, at);
    const { preview } = await planAid(tx, season, sender, cmd, at);
    if (((await regionTroops(tx, cmd.fromRegionId))[cmd.unit] ?? 0) < cmd.count)
      throw new ApiError(409, 'not_enough_troops');
    return preview;
  });
}

export async function dispatchAid(
  db: Db,
  sender: string,
  cmd: DispatchAidCommand,
  at: number,
): Promise<AidView> {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, sender, at);
    const {
      recipient,
      treatyId,
      preview: { path, arrivesAt, clashAt },
    } = await planAid(tx, season, sender, cmd, at);
    if (cmd.expectedClashAt !== undefined && cmd.expectedClashAt !== clashAt)
      throw new ApiError(409, 'aid_unavailable');
    const units = { [cmd.unit]: cmd.count };
    await takeRegionTroops(tx, sender, cmd.fromRegionId, units, at);
    const [row] = await tx.query<AidRow>(
      `insert into allied_aid (season_id,treaty_id,sender_id,recipient_id,target_region_id,unit,count,status,slot,path,departs_at,arrives_at,clash_at)
       values ($1,$2,$3,$4,$5,$6,$7,'marching',$8,$9,$10,$11,$12) returning *`,
      [
        season,
        treatyId,
        sender,
        recipient,
        cmd.targetRegionId,
        cmd.unit,
        cmd.count,
        cmd.slot,
        path,
        iso(at),
        iso(arrivesAt),
        iso(clashAt),
      ],
    );
    if (!row) throw new Error('aid dispatch insert failed');
    await tx.query(
      "delete from allied_aid where target_region_id=$2 and status='requested' and (clash_at=$3 or (sender_id=$1 and clash_at<$3))",
      [sender, cmd.targetRegionId, iso(clashAt)],
    );
    await schedule(tx, row, AID_ARRIVAL, arrivesAt);
    await recomputeEconomy(tx, sender, at);
    await notify(tx, recipient, 'نجدة حليفك في الطريق', cmd.targetRegionId);
    return view(row);
  });
}

async function valid(tx: Queryable, row: AidRow, at: number) {
  const [still] = await tx.query(
    `select 1 from treaties t join regions r on r.id=$2 where t.id=$1 and t.status='active'
     and t.kind in ('defensive','full') and t.ends_at > $3 and r.owner_kingdom_id=$4`,
    [row.treaty_id, row.target_region_id, iso(at), row.recipient_id],
  );
  return Boolean(still);
}

async function returnRoadHours(tx: Queryable, season: string, outbound: readonly string[]) {
  const path = [...outbound].reverse();
  const regions = await tx.query<{ id: string; terrain: TerrainId }>(
    'select id,terrain from regions where id=any($1::uuid[])',
    [path],
  );
  const edges = await tx.query<{ a: string; b: string; crossesRiver: boolean }>(
    'select region_a as a, region_b as b, crosses_river as "crossesRiver" from region_adjacency where season_id=$1',
    [season],
  );
  return pathHours(regions, edges, path).at(-1) ?? 0;
}

async function returnAid(tx: Queryable, row: AidRow, at: number) {
  const clock = await seasonClock(tx, row.season_id);
  const arrivesAt =
    row.status === 'marching' && row.departs_at && row.arrives_at && row.arrives_at.getTime() > at
      ? addAwake(clock, at, awakeBetween(clock, row.departs_at.getTime(), at))
      : planMarchTimes(
          at,
          await returnRoadHours(tx, row.season_id, row.path ?? []),
          { [row.unit]: row.count },
          clock,
        ).arrivesAt;
  await tx.query("update allied_aid set status='returning', arrives_at=$2 where id=$1", [
    row.id,
    iso(arrivesAt),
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
  if (home) await addToReserve(tx, home.id, { [row.unit]: row.count }, at);
  await tx.query('delete from allied_aid where id=$1', [row.id]);
  await recomputeEconomy(tx, row.sender_id, at);
}

export async function defendingAid(tx: Queryable, target: string, at: number) {
  const [row] = await tx.query<AidRow>(
    "select * from allied_aid where target_region_id=$1 and clash_at=$2 and status='defending'",
    [target, iso(at)],
  );
  if (!row) return undefined;
  if (await valid(tx, row, at)) return row;
  await returnAid(tx, row, at);
  return undefined;
}

export async function settleAid(tx: Queryable, row: AidRow, alive: number, occupied: boolean, at: number) {
  if (!alive) await tx.query('delete from allied_aid where id=$1', [row.id]);
  else {
    await tx.query('update allied_aid set count=$2 where id=$1', [row.id, alive]);
    if (occupied) await returnAid(tx, { ...row, count: alive }, at);
  }
  if (alive !== row.count) await recomputeEconomy(tx, row.sender_id, at);
}

export async function endClashAid(tx: Queryable, season: string, at: number) {
  const rows = await tx.query<AidRow>(
    "select * from allied_aid where season_id=$1 and clash_at <= $2 and status='defending'",
    [season, iso(at)],
  );
  for (const row of rows) await returnAid(tx, row, at);
  await tx.query("delete from allied_aid where season_id=$1 and clash_at <= $2 and status='requested'", [
    season,
    iso(at),
  ]);
}

export async function warnDefensiveAllies(
  tx: Queryable,
  season: string,
  defender: string,
  attacker: string,
  at: number,
  msg: { title: string; body: string },
) {
  const allies = await tx.query<{ player_id: string }>(
    `select distinct k.player_id from treaties t join kingdoms k
      on k.id = case when t.proposer_id = $2 then t.recipient_id else t.proposer_id end
      where t.season_id=$1 and $2 in (t.proposer_id,t.recipient_id) and k.id <> $3
      and t.status='active' and t.kind in ('defensive','full') and t.ends_at > $4`,
    [season, defender, attacker, iso(at)],
  );
  for (const a of allies)
    await enqueuePush(tx, a.player_id, { ...msg, title: 'جيش جاي لأرض حليفك', url: '/' });
}

export async function recallAidAfterOccupation(tx: Queryable, target: string, at: number) {
  const rows = await tx.query<AidRow>(
    "select * from allied_aid where target_region_id=$1 and status in ('marching','defending')",
    [target],
  );
  for (const row of rows) await returnAid(tx, row, at);
  await tx.query("delete from allied_aid where target_region_id=$1 and status='requested'", [target]);
}

export async function endTreatyAid(tx: Queryable, treaty: string, at: number) {
  const rows = await tx.query<AidRow>(
    "select * from allied_aid where treaty_id=$1 and status in ('marching','defending')",
    [treaty],
  );
  for (const row of rows) await returnAid(tx, row, at);
  await tx.query("delete from allied_aid where treaty_id=$1 and status='requested'", [treaty]);
}
