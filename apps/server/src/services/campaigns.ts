import {
  planDailyClash,
  type CampaignView,
  type ProposeCampaignCommand,
  type RespondCampaignCommand,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { seasonClashClock } from './clock.ts';
import { recallCampaignMarch } from './march.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';

interface CampaignRow {
  id: string;
  season_id: string;
  treaty_id: string;
  proposer_id: string;
  recipient_id: string;
  proposer_target_id: string;
  recipient_target_id: string;
  proposer_role: CampaignView['ownRole'];
  recipient_role: CampaignView['allyRole'];
  proposer_army_id: string | null;
  recipient_army_id: string | null;
  proposer_leg_id: string | null;
  recipient_leg_id: string | null;
  clash_at: Date;
  status: CampaignView['status'];
}
const iso = (at: number) => new Date(at).toISOString();

function view(c: CampaignRow): CampaignView {
  return {
    id: c.id,
    proposerId: c.proposer_id,
    recipientId: c.recipient_id,
    ownTargetRegionId: c.proposer_target_id,
    allyTargetRegionId: c.recipient_target_id,
    ownRole: c.proposer_role,
    allyRole: c.recipient_role,
    clashAt: c.clash_at.getTime(),
    status: c.status,
    proposerArmyId: c.proposer_army_id,
    recipientArmyId: c.recipient_army_id,
  };
}

async function tell(tx: Queryable, kingdom: string, title: string) {
  const [player] = await tx.query<{ player_id: string }>('select player_id from kingdoms where id=$1', [
    kingdom,
  ]);
  if (player)
    await enqueuePush(tx, player.player_id, {
      kind: 'campaign',
      title,
      body: 'افتح الدبلوماسية عشان تشوف الحملة',
      url: '/',
    });
}

export async function readCampaigns(db: Queryable, kingdom: string, at: number) {
  const rows = await db.query<CampaignRow>(
    `select * from campaigns where $1 in (proposer_id,recipient_id)
     and (status <> 'proposed' or clash_at > $2) order by clash_at desc,id limit 30`,
    [kingdom, iso(at)],
  );
  return rows.map(view);
}

export async function proposeCampaign(db: Db, kingdom: string, cmd: ProposeCampaignCommand, at: number) {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, kingdom, at);
    const clock = await seasonClashClock(tx, season);
    if (!clock) throw new ApiError(409, 'campaign_unavailable');
    const clash = planDailyClash(at, clock).arrivesAt;
    if (clock.endsAt !== null && clash >= clock.endsAt) throw new ApiError(409, 'season_closed');
    const [pact] = await tx.query<{ id: string }>(
      `select id from treaties where season_id=$1 and status='active' and kind in ('defensive','full')
       and ends_at > $4 and ((proposer_id=$2 and recipient_id=$3) or (proposer_id=$3 and recipient_id=$2))`,
      [season, kingdom, cmd.allyId, iso(clash)],
    );
    if (!pact) throw new ApiError(409, 'campaign_unavailable');
    const targets = [...new Set([cmd.ownTargetRegionId, cmd.allyTargetRegionId])];
    const legal = await tx.query(
      `select id from regions where season_id=$1 and id=any($2::uuid[]) and owner_kingdom_id is not null
        and owner_kingdom_id not in ($3,$4)`,
      [season, targets, kingdom, cmd.allyId],
    );
    if (legal.length !== targets.length) throw new ApiError(409, 'campaign_unavailable');
    const [prior] = await tx.query<CampaignRow>(
      `select * from campaigns where treaty_id=$1 and clash_at=$2 and status in ('proposed','active')
       and proposer_id=$3 and proposer_target_id=$4 and recipient_target_id=$5 and proposer_role=$6 and recipient_role=$7`,
      [
        pact.id,
        iso(clash),
        kingdom,
        cmd.ownTargetRegionId,
        cmd.allyTargetRegionId,
        cmd.ownRole,
        cmd.allyRole,
      ],
    );
    if (prior) return view(prior);
    const [row] = await tx.query<CampaignRow>(
      `insert into campaigns (season_id,treaty_id,proposer_id,recipient_id,proposer_target_id,recipient_target_id,proposer_role,recipient_role,clash_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
      [
        season,
        pact.id,
        kingdom,
        cmd.allyId,
        cmd.ownTargetRegionId,
        cmd.allyTargetRegionId,
        cmd.ownRole,
        cmd.allyRole,
        iso(clash),
      ],
    );
    if (!row) throw new Error('campaign insert failed');
    await tell(tx, cmd.allyId, 'حليفك اقترح حملة');
    return view(row);
  });
}

async function pactValid(tx: Queryable, c: CampaignRow) {
  const [pact] = await tx.query(
    "select id from treaties where id=$1 and status='active' and kind in ('defensive','full') and ends_at>$2",
    [c.treaty_id, c.clash_at],
  );
  return Boolean(pact);
}

export async function respondCampaign(
  db: Db,
  kingdom: string,
  id: string,
  cmd: RespondCampaignCommand,
  at: number,
) {
  return db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, kingdom, at);
    const [c] = await tx.query<CampaignRow>(
      'select * from campaigns where id=$1 and season_id=$2 and $3 in (proposer_id,recipient_id)',
      [id, season, kingdom],
    );
    if (!c) throw new ApiError(404, 'not_found');
    if (c.clash_at.getTime() <= at || (c.status !== 'active' && c.status !== 'proposed'))
      throw new ApiError(409, 'campaign_unavailable');
    const proposer = c.proposer_id === kingdom;
    if (cmd.action !== 'withdraw' && (proposer || c.status !== 'proposed'))
      throw new ApiError(409, 'campaign_unavailable');
    if (cmd.action === 'accept' && !(await pactValid(tx, c))) throw new ApiError(409, 'campaign_unavailable');
    const status = cmd.action === 'accept' ? 'active' : cmd.action === 'withdraw' ? 'withdrawn' : 'declined';
    await tx.query('update campaigns set status=$2 where id=$1', [id, status]);
    if (cmd.action === 'withdraw') {
      const army = proposer ? c.proposer_army_id : c.recipient_army_id;
      const leg = proposer ? c.proposer_leg_id : c.recipient_leg_id;
      if (army && leg) await recallCampaignMarch(tx, kingdom, army, leg, at);
    }
    await tell(
      tx,
      proposer ? c.recipient_id : c.proposer_id,
      cmd.action === 'accept'
        ? 'حليفك قبل الحملة'
        : cmd.action === 'decline'
          ? 'حليفك رفض الحملة'
          : 'حليفك انسحب من الحملة',
    );
    return view({ ...c, status });
  });
}

export async function confirmCampaignMarch(
  tx: Queryable,
  id: string,
  kingdom: string,
  target: string,
  role: CampaignView['ownRole'],
  clashAt: number,
  army: string,
  leg: string,
) {
  const [c] = await tx.query<CampaignRow>(
    "select * from campaigns where id=$1 and status='active' and $2 in (proposer_id,recipient_id)",
    [id, kingdom],
  );
  if (!c || c.clash_at.getTime() !== clashAt || !(await pactValid(tx, c)))
    throw new ApiError(409, 'campaign_unavailable');
  const own = c.proposer_id === kingdom;
  if (
    (own ? c.proposer_target_id : c.recipient_target_id) !== target ||
    (own ? c.proposer_role : c.recipient_role) !== role ||
    (own ? c.proposer_leg_id : c.recipient_leg_id)
  )
    throw new ApiError(409, 'campaign_unavailable');
  if (own)
    await tx.query('update campaigns set proposer_army_id=$2,proposer_leg_id=$3 where id=$1', [
      id,
      army,
      leg,
    ]);
  else
    await tx.query('update campaigns set recipient_army_id=$2,recipient_leg_id=$3 where id=$1', [
      id,
      army,
      leg,
    ]);
}

export async function withdrawCampaignMarch(tx: Queryable, leg: string | null, kingdom: string) {
  if (!leg) return;
  const [c] = await tx.query<CampaignRow>(
    "update campaigns set status='withdrawn' where $1 in (proposer_leg_id,recipient_leg_id) and status='active' returning *",
    [leg],
  );
  if (c) await tell(tx, c.proposer_id === kingdom ? c.recipient_id : c.proposer_id, 'حليفك انسحب من الحملة');
}

export async function campaignForBattle(tx: Queryable, leg: string | null) {
  if (!leg) return null;
  const [c] = await tx.query<{ id: string }>(
    'select id from campaigns where $1 in (proposer_leg_id,recipient_leg_id)',
    [leg],
  );
  return c?.id ?? null;
}

export async function completeCampaigns(tx: Queryable, season: string, at: number) {
  const rows = await tx.query<{ a: string; b: string }>(
    `select distinct a.name as a,b.name as b from campaigns c
     join kingdoms a on a.id=c.proposer_id join kingdoms b on b.id=c.recipient_id
     join battles f on f.effect->>'campaignId'=c.id::text
     where c.season_id=$1 and c.clash_at=$2 order by a.name,b.name`,
    [season, iso(at)],
  );
  await tx.query(
    "update campaigns set status='completed' where season_id=$1 and clash_at <= $2 and status='active'",
    [season, iso(at)],
  );
  return rows.map(({ a, b }) => `حملة ${a} و${b}`);
}
