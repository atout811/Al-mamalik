import {
  AGREEMENTS,
  AgreementTerms,
  findRoute,
  fixedHoursMs,
  realHoursMs,
  marchLegHours,
  nextClashAt,
  spendStock,
  stockShortfall,
  addStock,
  type AgreementView,
  type AgreementShipment,
  type PassagePurpose,
  type ProposeAgreementCommand,
  type RespondAgreementCommand,
  type StockCost,
  type TerrainId,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockStock, writeStock } from './build.ts';
import { seasonClock, seasonClashClock } from './clock.ts';
import { addInbox } from './inbox.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { rememberPassage } from './seasonMap.ts';
import { scheduleDesertion, scheduleStarvation } from './upkeep.ts';

export const AGREEMENT_EVENT = 'agreement_due';
const iso = (at: number) => new Date(at).toISOString();

interface AgreementRow {
  id: string;
  season_id: string;
  proposer_id: string;
  recipient_id: string;
  awaiting_id: string;
  revision: number;
  terms: AgreementTerms;
  status: AgreementView['status'];
  expires_at: Date;
  ends_at: Date | null;
  escrow: number;
}

interface ShipmentRow {
  id: string;
  agreement_id: string;
  installment: number;
  reverse: boolean;
  status: AgreementShipment['status'];
  path: string[] | null;
  path_index: number;
  arrives_at: Date | null;
}

/** Rows saved before mixed cargo hold the old one-resource trade; parsing brings them up to date. */
const withTerms = (row: AgreementRow): AgreementRow => ({ ...row, terms: AgreementTerms.parse(row.terms) });

type Event =
  | { stage: 'offer' | 'passage' }
  | { stage: 'trade'; installment: number }
  | { stage: 'leg'; shipmentId: string; pathIndex: number };

const asView = (row: AgreementRow, shipments: ShipmentRow[] = []): AgreementView => ({
  id: row.id,
  proposerId: row.proposer_id,
  recipientId: row.recipient_id,
  awaitingId: row.awaiting_id,
  revision: row.revision,
  terms: row.terms,
  status: row.status,
  expiresAt: row.expires_at.getTime(),
  endsAt: row.ends_at?.getTime() ?? null,
  shipments: shipments.map((s) => ({
    id: s.id,
    status: s.status,
    arrivesAt: s.arrives_at?.getTime() ?? null,
  })),
});

export async function readAgreements(tx: Queryable, kingdomId: string, at: number): Promise<AgreementView[]> {
  const rows = (
    await tx.query<AgreementRow>(
      'select * from diplomatic_agreements where $1 in (proposer_id, recipient_id) order by expires_at desc, id',
      [kingdomId],
    )
  ).map(withTerms);
  if (!rows.length) return [];
  const shipments = await tx.query<ShipmentRow>(
    'select * from agreement_shipments where agreement_id = any($1::uuid[]) order by installment, reverse, id',
    [rows.map((r) => r.id)],
  );
  return rows.map((r) => {
    const view = asView(
      r,
      shipments.filter((s) => s.agreement_id === r.id),
    );
    if (view.status === 'offered' && view.expiresAt <= at) view.status = 'expired';
    return view;
  });
}

async function schedule(tx: Queryable, row: AgreementRow, event: Event, at: number) {
  const key = event.stage === 'leg' ? event.shipmentId + ':' + event.pathIndex : event.stage;
  await tx.query(
    `insert into scheduled_events (season_id,type,payload,fires_at,idempotency_key)
     values ($1,$2,$3,$4,$5) on conflict (idempotency_key) do nothing`,
    [
      row.season_id,
      AGREEMENT_EVENT,
      JSON.stringify({
        ...event,
        agreementId: row.id,
        kingdomId: row.proposer_id,
        otherKingdomId: row.recipient_id,
      }),
      iso(at),
      [AGREEMENT_EVENT, row.id, key, at].join(':'),
    ],
  );
}

async function notify(tx: Queryable, row: AgreementRow, key: string, message: string, at: number) {
  for (const kingdom of [row.proposer_id, row.recipient_id])
    await addInbox(tx, kingdom, 'agreement', row.id + ':' + key, { message }, at);
}

async function debit(tx: Queryable, kingdomId: string, cost: StockCost, at: number) {
  const current = await lockStock(tx, kingdomId);
  if (stockShortfall(current, cost, at).length) throw new ApiError(409, 'agreement_funds');
  const stock = spendStock(current, cost, at);
  await writeStock(tx, kingdomId, stock);
  await scheduleStarvation(tx, kingdomId, stock, at);
  await scheduleDesertion(tx, kingdomId, stock, at);
}

async function credit(tx: Queryable, kingdomId: string, cargo: StockCost, at: number) {
  const stock = addStock(await lockStock(tx, kingdomId), cargo, at);
  await writeStock(tx, kingdomId, stock);
  await scheduleStarvation(tx, kingdomId, stock, at);
  await scheduleDesertion(tx, kingdomId, stock, at);
}

export async function proposeAgreement(db: Db, kingdomId: string, cmd: ProposeAgreementCommand, at: number) {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, kingdomId, at);
    const [other] = await tx.query('select id from kingdoms where season_id=$1 and id=$2', [
      season,
      cmd.otherKingdomId,
    ]);
    if (!other || cmd.otherKingdomId === kingdomId) throw new ApiError(409, 'agreement_terms');
    const expiresAt = at + fixedHoursMs(await seasonClock(tx, season), AGREEMENTS.offerHours);
    const [row] = await tx.query<AgreementRow>(
      `insert into diplomatic_agreements (season_id,proposer_id,recipient_id,awaiting_id,terms,expires_at)
       values ($1,$2,$3,$3,$4::jsonb,$5) returning *`,
      [season, kingdomId, cmd.otherKingdomId, JSON.stringify(cmd.terms), iso(expiresAt)],
    );
    if (!row) throw new Error('Agreement insert returned no row');
    await schedule(tx, row, { stage: 'offer' }, expiresAt);
    await addInbox(tx, cmd.otherKingdomId, 'agreement', row.id, { message: 'وصلك عرض اتفاق' }, at);
    return asView(row);
  });
}

async function setupProtection(tx: Queryable, row: AgreementRow, at: number) {
  const terms = row.terms;
  if (terms.kind !== 'protection') throw new Error('Expected protection terms');
  const clock = await seasonClashClock(tx, row.season_id);
  const [eligible] = await tx.query(
    `select 1 from regions r where r.id=$1 and r.season_id=$2 and r.owner_kingdom_id=$3
       and exists (select 1 from treaties t where t.season_id=$2 and t.status='active'
         and t.kind in ('defensive','full') and t.ends_at > $5
         and ((t.proposer_id=$3 and t.recipient_id=$4) or (t.proposer_id=$4 and t.recipient_id=$3)))`,
    [terms.regionId, row.season_id, row.proposer_id, row.recipient_id, iso(terms.clashAt)],
  );
  if (
    !clock ||
    !eligible ||
    nextClashAt(at, clock) > terms.clashAt ||
    nextClashAt(terms.clashAt - 1, clock) !== terms.clashAt
  )
    throw new ApiError(409, 'agreement_terms');
  let clashAt = terms.clashAt;
  for (let index = 0; index < (terms.clashes ?? 1); index++) {
    if (clock.endsAt !== null && clashAt >= clock.endsAt) throw new ApiError(409, 'agreement_terms');
    const [overlap] = await tx.query(
      `select 1 from protection_clashes c join diplomatic_agreements a on a.id=c.agreement_id
       where c.clash_at=$1 and a.status='active' and a.terms->>'regionId'=$2`,
      [iso(clashAt), terms.regionId],
    );
    if (overlap) throw new ApiError(409, 'agreement_terms');
    await tx.query('insert into protection_clashes (agreement_id,clash_at) values ($1,$2)', [
      row.id,
      iso(clashAt),
    ]);
    if (index + 1 < (terms.clashes ?? 1)) clashAt = nextClashAt(clashAt, clock);
  }
  const escrow = terms.price * (terms.clashes ?? 1);
  if (escrow) await debit(tx, row.proposer_id, { gold: escrow }, at);
  return clashAt;
}

export async function respondToAgreement(
  db: Db,
  kingdomId: string,
  id: string,
  cmd: RespondAgreementCommand,
  at: number,
): Promise<AgreementView> {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, kingdomId, at);
    const [saved] = await tx.query<AgreementRow>(
      `select * from diplomatic_agreements where id=$1 and season_id=$2
       and status='offered' and awaiting_id=$3 and expires_at > $4 and revision=$5`,
      [id, season, kingdomId, iso(at), cmd.revision],
    );
    if (!saved) throw new ApiError(409, 'agreement_unavailable');
    const row = withTerms(saved);
    if (cmd.action === 'decline') {
      await tx.query("update diplomatic_agreements set status='declined' where id=$1", [id]);
      await notify(tx, row, 'declined', 'عرض الاتفاق اترفض', at);
      return asView({ ...row, status: 'declined' });
    }
    if (cmd.action === 'counter') {
      if (cmd.terms.kind !== row.terms.kind) throw new ApiError(409, 'agreement_terms');
      const other = kingdomId === row.recipient_id ? row.proposer_id : row.recipient_id;
      const expiresAt = at + fixedHoursMs(await seasonClock(tx, season), AGREEMENTS.offerHours);
      await tx.query(
        'update diplomatic_agreements set terms=$2::jsonb,awaiting_id=$3,expires_at=$4,revision=revision+1 where id=$1',
        [id, JSON.stringify(cmd.terms), other, iso(expiresAt)],
      );
      await schedule(tx, row, { stage: 'offer' }, expiresAt);
      await addInbox(
        tx,
        other,
        'agreement',
        id + ':counter:' + at,
        { message: 'وصلك تعديل لعرض الاتفاق' },
        at,
      );
      return asView({
        ...row,
        terms: cmd.terms,
        revision: row.revision + 1,
        awaiting_id: other,
        expires_at: new Date(expiresAt),
      });
    }

    const terms = row.terms;
    const clock = await seasonClock(tx, season);
    let end = at;
    let escrow = 0;
    if (terms.kind === 'protection') {
      end = await setupProtection(tx, row, at);
      escrow = terms.price * (terms.clashes ?? 1);
    } else if (terms.kind === 'passage') {
      end = at + fixedHoursMs(clock, terms.hours);
      if (terms.price) {
        await debit(tx, row.proposer_id, { gold: terms.price }, at);
        await credit(tx, row.recipient_id, { gold: terms.price }, at);
      }
      await rememberPassage(tx, season, row.proposer_id, row.recipient_id, at);
      await schedule(tx, row, { stage: 'passage' }, end);
    } else {
      const [seasonRow] = await tx.query<{ ends_at: Date | null }>(
        'select ends_at from seasons where id=$1',
        [season],
      );
      end = at + fixedHoursMs(clock, terms.intervalHours) * (terms.installments - 1);
      if (seasonRow?.ends_at && end >= seasonRow.ends_at.getTime())
        throw new ApiError(409, 'agreement_terms');
      for (let installment = 1; installment <= terms.installments; installment++)
        await schedule(
          tx,
          row,
          { stage: 'trade', installment },
          at + fixedHoursMs(clock, terms.intervalHours) * (installment - 1),
        );
    }
    await tx.query("update diplomatic_agreements set status='active',ends_at=$2,escrow=$3 where id=$1", [
      id,
      iso(end),
      escrow,
    ]);
    await notify(tx, row, 'accepted', 'الاتفاق اتقبل', at);
    return asView({ ...row, status: 'active', ends_at: new Date(end), escrow });
  });
}

export async function hasPassage(
  tx: Queryable,
  seasonId: string,
  travelerId: string,
  ownerId: string,
  purpose: PassagePurpose,
  at: number,
): Promise<boolean> {
  const [row] = await tx.query(
    `select 1 from diplomatic_agreements where season_id=$1 and proposer_id=$2 and recipient_id=$3
       and status='active' and terms->>'kind'='passage' and terms->>'purpose' in ($4,'all')
       and ends_at > $5 limit 1`,
    [seasonId, travelerId, ownerId, purpose, iso(at)],
  );
  return Boolean(row);
}

export async function settleProtectionAtClash(tx: Queryable, seasonId: string, at: number) {
  const agreements = await tx.query<AgreementRow>(
    `select a.* from diplomatic_agreements a join protection_clashes c on c.agreement_id=a.id
       where a.season_id=$1 and a.status='active' and c.clash_at=$2 and c.fulfilled is null order by a.id`,
    [seasonId, iso(at)],
  );
  for (const row of agreements) {
    if (row.terms.kind !== 'protection') continue;
    const { regionId, unit, count } = row.terms;
    const [present] = await tx.query(
      `select 1 from allied_aid x join treaties t on t.id=x.treaty_id join regions r on r.id=x.target_region_id
       where x.season_id=$1 and x.sender_id=$2 and x.recipient_id=$3 and x.target_region_id=$4
         and x.unit=$5 and x.count >= $6 and x.side='defence' and x.status='defending' and x.arrives_at <= $7
         and t.status='active' and t.ends_at > $7 and r.owner_kingdom_id=$3`,
      [seasonId, row.recipient_id, row.proposer_id, regionId, unit, count, iso(at)],
    );
    await tx.query('update protection_clashes set fulfilled=$3 where agreement_id=$1 and clash_at=$2', [
      row.id,
      iso(at),
      Boolean(present),
    ]);
    const recipient = present ? row.recipient_id : row.proposer_id;
    if (row.terms.price) await credit(tx, recipient, { gold: row.terms.price }, at);
    const [outcome] = await tx.query<{ pending: boolean; successful: boolean; missed: boolean }>(
      `select bool_or(fulfilled is null) as pending, bool_or(fulfilled is true) as successful,
          bool_or(fulfilled is false) as missed from protection_clashes where agreement_id=$1`,
      [row.id],
    );
    let status: AgreementView['status'] = 'active';
    if (outcome && !outcome.pending)
      status = outcome.successful ? (outcome.missed ? 'partial' : 'fulfilled') : 'refunded';
    await tx.query('update diplomatic_agreements set status=$2,escrow=escrow-$3 where id=$1', [
      row.id,
      status,
      row.terms.price,
    ]);
    await notify(
      tx,
      row,
      'protection:' + at,
      present ? 'أجر حماية الحسم اتصرف' : 'أجر حماية الحسم رجع لصاحبه',
      at,
    );
  }
}

interface RoadRegion {
  id: string;
  terrain: TerrainId;
  owner: string | null;
}
interface Road {
  a: string;
  b: string;
  crossesRiver: boolean;
}

async function caravanPermissions(tx: Queryable, row: AgreementRow, at: number) {
  const [a, b] = [row.proposer_id, row.recipient_id];
  const permits = await tx.query<{ owner: string; traveler: string }>(
    `select recipient_id as owner, proposer_id as traveler from diplomatic_agreements
       where season_id=$1 and status='active' and terms->>'kind'='passage'
         and terms->>'purpose' in ('trade','all') and proposer_id in ($2,$3) and ends_at > $4
     union
     select case when proposer_id in ($2,$3) then recipient_id else proposer_id end,
            case when proposer_id in ($2,$3) then proposer_id else recipient_id end
       from treaties where season_id=$1 and status='active' and kind='full' and ends_at > $4
         and (proposer_id in ($2,$3) or recipient_id in ($2,$3))`,
    [row.season_id, a, b, iso(at)],
  );
  return (owner: string | null, traveler: string) =>
    owner === null ||
    owner === a ||
    owner === b ||
    permits.some((p) => p.owner === owner && p.traveler === traveler);
}

async function roads(tx: Queryable, seasonId: string) {
  const edges = await tx.query<Road>(
    'select region_a as a,region_b as b,crosses_river as "crossesRiver" from region_adjacency where season_id=$1',
    [seasonId],
  );
  const regions = await tx.query<RoadRegion>(
    'select id,terrain,owner_kingdom_id as owner from regions where season_id=$1',
    [seasonId],
  );
  return { edges, regions };
}

function cargoFor(row: AgreementRow, reverse: boolean): StockCost {
  if (row.terms.kind !== 'trade') throw new Error('Expected caravan terms');
  if (!reverse) return row.terms.send;
  if (!row.terms.want) throw new Error('Expected return cargo');
  return row.terms.want;
}

async function scheduleNextLeg(
  tx: Queryable,
  row: AgreementRow,
  shipmentId: string,
  path: string[],
  pathIndex: number,
  graph: Awaited<ReturnType<typeof roads>>,
  at: number,
) {
  const from = path[pathIndex - 1];
  const to = path[pathIndex];
  const terrain = graph.regions.find((r) => r.id === to)?.terrain;
  const edge = graph.edges.find((e) => (e.a === from && e.b === to) || (e.b === from && e.a === to));
  if (!terrain || !edge) throw new Error('Caravan path no longer has a road');
  const clock = await seasonClock(tx, row.season_id);
  const arrivesAt =
    at + realHoursMs(clock, marchLegHours(terrain, edge.crossesRiver) * AGREEMENTS.caravanSpeedFactor);
  await schedule(tx, row, { stage: 'leg', shipmentId, pathIndex }, arrivesAt);
}

async function finishTrade(tx: Queryable, row: AgreementRow) {
  if (row.terms.kind !== 'trade') return;
  await tx.query(
    `update diplomatic_agreements set status='fulfilled' where id=$1
       and (select count(*) from agreement_shipments where agreement_id=$1 and not reverse)=$2
       and not exists (select 1 from agreement_shipments where agreement_id=$1 and status='traveling')`,
    [row.id, row.terms.installments],
  );
}

async function sendCaravans(tx: Queryable, row: AgreementRow, installment: number, at: number) {
  if (row.terms.kind !== 'trade' || installment < 1 || installment > row.terms.installments) return;
  const [already] = await tx.query(
    'select 1 from agreement_shipments where agreement_id=$1 and installment=$2',
    [row.id, installment],
  );
  if (already) return;
  const miss = async (message: string) => {
    await tx.query(
      "insert into agreement_shipments (agreement_id, installment, status) values ($1,$2,'missed')",
      [row.id, installment],
    );
    await notify(tx, row, 'missed:' + installment, message, at);
    await finishTrade(tx, row);
  };

  const capitals = await tx.query<{ id: string; capital_region_id: string | null; season_end: Date | null }>(
    `select k.id,k.capital_region_id,s.ends_at as season_end from kingdoms k join seasons s on s.id=k.season_id
       where k.id in ($1,$2)`,
    [row.proposer_id, row.recipient_id],
  );
  const from = capitals.find((k) => k.id === row.proposer_id);
  const to = capitals.find((k) => k.id === row.recipient_id);
  const graph = await roads(tx, row.season_id);
  const allowed = await caravanPermissions(tx, row, at);
  const directions = row.terms.want ? [false, true] : [false];
  const plans = [];
  const clock = await seasonClock(tx, row.season_id);
  for (const reverse of directions) {
    const source = reverse ? to : from;
    const destination = reverse ? from : to;
    if (
      !source?.capital_region_id ||
      !destination?.capital_region_id ||
      !graph.regions.some((r) => r.id === source.capital_region_id && r.owner === source.id) ||
      !graph.regions.some((r) => r.id === destination.capital_region_id && r.owner === destination.id)
    )
      return miss('دفعة التجارة فاتت لأن طريق القافلة مقفول');
    const route = findRoute(
      graph.regions.filter((r) => allowed(r.owner, source.id)),
      graph.edges,
      source.capital_region_id,
      destination.capital_region_id,
    );
    if (!route || route.path.length < 2) return miss('دفعة التجارة فاتت لأن طريق القافلة مقفول');
    const arrivesAt = at + realHoursMs(clock, route.hours * AGREEMENTS.caravanSpeedFactor);
    if (source.season_end && arrivesAt >= source.season_end.getTime())
      return miss('دفعة التجارة فاتت لأن القافلة مش هتلحق الموسم');
    const current = await lockStock(tx, source.id);
    const cargo = cargoFor(row, reverse);
    if (stockShortfall(current, cargo, at).length) return miss('دفعة التجارة فاتت عشان الرصيد ماكفّاش');
    const stock = spendStock(current, cargo, at);
    plans.push({ reverse, kingdom: source.id, route, arrivesAt, stock });
  }

  for (const { reverse, kingdom, route, arrivesAt, stock } of plans) {
    await writeStock(tx, kingdom, stock);
    await scheduleStarvation(tx, kingdom, stock, at);
    await scheduleDesertion(tx, kingdom, stock, at);
    const [shipment] = await tx.query<{ id: string }>(
      `insert into agreement_shipments (agreement_id,installment,reverse,status,path,arrives_at)
       values ($1,$2,$3,'traveling',$4,$5) returning id`,
      [row.id, installment, reverse, route.path, iso(arrivesAt)],
    );
    if (!shipment) throw new Error('Caravan insert returned no row');
    await scheduleNextLeg(tx, row, shipment.id, route.path, 1, graph, at);
  }
}

async function advanceCaravan(tx: Queryable, row: AgreementRow, id: string, index: number, at: number) {
  const [shipment] = await tx.query<ShipmentRow>(
    "select * from agreement_shipments where id=$1 and agreement_id=$2 and status='traveling' and path_index=$3",
    [id, row.id, index - 1],
  );
  if (!shipment?.path) return;
  const graph = await roads(tx, row.season_id);
  const next = graph.regions.find((r) => r.id === shipment.path?.[index]);
  const traveler = shipment.reverse ? row.recipient_id : row.proposer_id;
  const recipient = shipment.reverse ? row.proposer_id : row.recipient_id;
  const allowed = await caravanPermissions(tx, row, at);
  const last = index === shipment.path.length - 1;
  if (!next || (last ? next.owner !== recipient : !allowed(next.owner, traveler))) {
    if (next?.owner && next.owner !== traveler && next.owner !== recipient)
      await credit(tx, next.owner, cargoFor(row, shipment.reverse), at);
    await tx.query("update agreement_shipments set status='intercepted' where id=$1", [id]);
    await notify(tx, row, id, 'القافلة اتعطلت في الطريق', at);
    await finishTrade(tx, row);
    return;
  }
  if (last) {
    await credit(tx, recipient, cargoFor(row, shipment.reverse), at);
    await tx.query("update agreement_shipments set status='delivered',path_index=$2 where id=$1", [
      id,
      index,
    ]);
    await notify(tx, row, id, 'القافلة وصلت', at);
    await finishTrade(tx, row);
    return;
  }
  await tx.query('update agreement_shipments set path_index=$2 where id=$1', [id, index]);
  await scheduleNextLeg(tx, row, id, shipment.path, index + 1, graph, at);
}

export async function completeAgreementEvent(tx: Queryable, payload: Record<string, unknown>, at: number) {
  if (typeof payload.agreementId !== 'string') throw new Error('Agreement event missing agreementId');
  const [saved] = await tx.query<AgreementRow>('select * from diplomatic_agreements where id=$1', [
    payload.agreementId,
  ]);
  if (!saved) return;
  const row = withTerms(saved);
  if (payload.stage === 'offer' && row.status === 'offered' && row.expires_at.getTime() <= at) {
    await tx.query("update diplomatic_agreements set status='expired' where id=$1", [row.id]);
    return;
  }
  if (row.status !== 'active') return;
  if (
    payload.stage === 'passage' &&
    row.terms.kind === 'passage' &&
    row.ends_at &&
    row.ends_at.getTime() <= at
  ) {
    await rememberPassage(tx, row.season_id, row.proposer_id, row.recipient_id, at);
    await tx.query("update diplomatic_agreements set status='fulfilled' where id=$1", [row.id]);
  } else if (payload.stage === 'trade' && typeof payload.installment === 'number') {
    await sendCaravans(tx, row, payload.installment, at);
  } else if (
    payload.stage === 'leg' &&
    typeof payload.shipmentId === 'string' &&
    typeof payload.pathIndex === 'number'
  ) {
    await advanceCaravan(tx, row, payload.shipmentId, payload.pathIndex, at);
  }
}
