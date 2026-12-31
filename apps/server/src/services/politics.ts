import { rememberPartner } from './seasonMap.ts';
import { kingdomHasBattlePlan } from './battleKit.ts';
import { regionTroops } from './armyRoster.ts';
import {
  ABSENCE_SHIELD,
  ALLIANCES,
  NON_AGGRESSION,
  SCOUT,
  activePact,
  betrayalMarkEnd,
  pactActionError,
  pactNoticeEnd,
  fixedHoursMs,
  paceRules,
  scoutError,
  scoutReport,
  shieldActivationError,
  shieldMarchError,
  spendStock,
  stockAt,
  timedActive,
  type PactAction,
  type PactKind,
  type PactState,
  type ProposePactCommand,
  type PublicPact,
  type ScoutReport,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { denAt } from './den.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { aidInBattle, endAidAgainst, endTreatyAid } from './aid.ts';
import { recallPactArmies } from './march.ts';
import { lockStock, writeStock } from './build.ts';
import { seasonClock } from './clock.ts';
import { addInbox } from './inbox.ts';
import { enqueuePush } from './push.ts';
import { scheduleDesertion } from './upkeep.ts';

export const SHIELD_END_EVENT = 'absence_shield_end';
export const PACT_DEADLINE_EVENT = 'pact_deadline';
export const BETRAYAL_MARK_END_EVENT = 'betrayal_mark_end';

const iso = (at: UtcMillis) => new Date(at).toISOString();

async function schedule(
  tx: Queryable,
  seasonId: string,
  type: string,
  key: string,
  at: number,
  payload: object,
) {
  await tx.query(
    `insert into scheduled_events (season_id, type, idempotency_key, fires_at, payload)
     values ($1, $2, $3, $4, $5::jsonb) on conflict (idempotency_key) do nothing`,
    [seasonId, type, key, iso(at), JSON.stringify(payload)],
  );
}

/** Serializes outbound marches, ownership changes and political commands in the same season. */
export async function lockPolitics(tx: Queryable, seasonId: string): Promise<void> {
  await tx.query('select id from seasons where id = $1 for no key update', [seasonId]);
}

interface ShieldRow {
  shield_until: Date | null;
  shield_blocks_used: number;
}

async function endShield(tx: Queryable, kingdomId: string, block: number, at: number) {
  await tx.query('update kingdoms set shield_until = null where id = $1', [kingdomId]);
  await addInbox(tx, kingdomId, 'shield', `end:${block}`, { stage: 'ended', block }, at);
}

export async function changeShield(db: Db, kingdomId: string, action: 'activate' | 'end', now: number) {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, now);
    const [shield] = await tx.query<ShieldRow>(
      'select shield_until, shield_blocks_used from kingdoms where id = $1',
      [kingdomId],
    );
    if (!shield) throw new ApiError(404, 'not_found');
    const until = shield.shield_until?.getTime() ?? null;
    const active = timedActive(until, now);
    if (action === 'end') {
      if (!active) throw new ApiError(409, 'shield_inactive');
      await endShield(tx, kingdomId, shield.shield_blocks_used, now);
      return;
    }
    const [marching] = await tx.query(
      `select 1 from armies a join regions r on r.id = a.target_region_id
       where a.season_id = $2 and a.status = 'marching'
         and (a.kingdom_id = $1 or r.owner_kingdom_id = $1) limit 1`,
      [kingdomId, seasonId],
    );
    const clock = await seasonClock(tx, seasonId);
    const problem = shieldActivationError(shield.shield_blocks_used, active, Boolean(marching), clock);
    if (problem) throw new ApiError(409, problem);
    if (until !== null) await endShield(tx, kingdomId, shield.shield_blocks_used, until);
    const block = shield.shield_blocks_used + 1;
    const endsAt = now + fixedHoursMs(clock, ABSENCE_SHIELD.blockHours);
    await tx.query('update kingdoms set shield_until = $2, shield_blocks_used = $3 where id = $1', [
      kingdomId,
      iso(endsAt),
      block,
    ]);
    await addInbox(tx, kingdomId, 'shield', `start:${block}`, { stage: 'active', block, endsAt }, now);
    await schedule(tx, seasonId, SHIELD_END_EVENT, `shield:${kingdomId}:${block}`, endsAt, {
      kingdomId,
      block,
    });
  });
}

export async function completeShield(tx: Queryable, payload: Record<string, unknown>, at: number) {
  const { kingdomId, block } = payload;
  if (typeof kingdomId !== 'string' || typeof block !== 'number') throw new Error('Invalid shield event');
  const [shield] = await tx.query<ShieldRow>(
    'select shield_until, shield_blocks_used from kingdoms where id = $1 for update',
    [kingdomId],
  );
  if (shield?.shield_blocks_used === block && shield.shield_until && shield.shield_until.getTime() <= at)
    await endShield(tx, kingdomId, block, at);
}

export async function assertMarchUnshielded(
  tx: Queryable,
  kingdomId: string,
  targetId: string | null,
  now: number,
) {
  const shields = await tx.query<{ id: string; shield_until: Date | null }>(
    'select id, shield_until from kingdoms where id = any($1::uuid[])',
    [targetId ? [kingdomId, targetId] : [kingdomId]],
  );
  const until = (id: string | null) => shields.find((s) => s.id === id)?.shield_until?.getTime() ?? null;
  const problem = shieldMarchError(until(kingdomId), until(targetId), now);
  if (problem) throw new ApiError(409, problem);
}

async function targetRegion(tx: Queryable, seasonId: string, regionId: string) {
  const [region] = await tx.query<{ name: string; owner_kingdom_id: string | null }>(
    'select name, owner_kingdom_id from regions where season_id = $1 and id = $2',
    [seasonId, regionId],
  );
  if (!region) throw new ApiError(404, 'region_not_found');
  return region;
}

export async function sendScout(
  db: Db,
  kingdomId: string,
  regionId: string,
  now: number,
): Promise<ScoutReport> {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, now);
    const region = await targetRegion(tx, seasonId, regionId);
    // What a den holds is written on the land itself: nobody pays to be told.
    if (!region.owner_kingdom_id && (await denAt(tx, kingdomId, regionId, now)))
      throw new ApiError(409, 'bad_request');
    const [border] = await tx.query(
      `select 1 from region_adjacency e join regions r on r.id = case when e.region_a = $2 then e.region_b else e.region_a end
       where e.season_id = $3 and (e.region_a = $2 or e.region_b = $2) and r.owner_kingdom_id = $1 limit 1`,
      [kingdomId, regionId, seasonId],
    );
    const [last] = await tx.query<{ scouted_at: Date }>(
      'select scouted_at from scouting_reports where kingdom_id = $1 and region_id = $2',
      [kingdomId, regionId],
    );
    const clock = await seasonClock(tx, seasonId);
    const problem = scoutError(
      region.owner_kingdom_id === kingdomId,
      Boolean(border),
      last?.scouted_at.getTime() ?? null,
      clock,
      now,
    );
    if (problem) throw new ApiError(409, problem);
    const stock = await lockStock(tx, kingdomId);
    const gold = stockAt(stock, now).gold;
    if (gold < SCOUT.cost)
      throw new ApiError(409, 'not_enough_resources', {
        need: { gold: SCOUT.cost },
        have: { gold: Math.floor(gold) },
      });
    const troops = await regionTroops(tx, regionId);
    // The scout counts everybody standing there, allied soldiers included.
    const guests = await aidInBattle(tx, 'defence', regionId, now);
    if (guests) {
      const unit = guests.unit as keyof typeof troops;
      troops[unit] = (troops[unit] ?? 0) + guests.count;
    }
    const [fort] = await tx.query<{ level: number }>(
      "select level from region_slots where region_id = $1 and building = 'fort'",
      [regionId],
    );
    const words = await kingdomHasBattlePlan(tx, kingdomId);
    const report = scoutReport(troops, fort?.level ?? 0, clock, now, words);
    const paid = spendStock(stock, { gold: SCOUT.cost }, now);
    await writeStock(tx, kingdomId, paid);
    await scheduleDesertion(tx, kingdomId, paid, now);
    await tx.query(
      `insert into scouting_reports (season_id, kingdom_id, region_id, scouted_at, report)
       values ($1, $2, $3, $4, $5::jsonb) on conflict (kingdom_id, region_id) do update
       set scouted_at = excluded.scouted_at, report = excluded.report`,
      [seasonId, kingdomId, regionId, iso(now), JSON.stringify(report)],
    );
    await addInbox(
      tx,
      region.owner_kingdom_id,
      'scout',
      `${regionId}:${now}:${kingdomId}`,
      { regionName: region.name },
      now,
    );
    return report;
  });
}

interface TreatyRow {
  season_id: string;
  id: string;
  proposer_id: string;
  recipient_id: string;
  duration_hours: number;
  status: PactState['status'];
  kind: PactKind;
  upgrade_of: string | null;
  proposal_ends_at: Date;
  ends_at: Date | null;
  notice_at: Date | null;
}

const asPact = (p: TreatyRow): PactState => ({
  proposer: p.proposer_id,
  recipient: p.recipient_id,
  status: p.status,
  proposalEndsAt: p.proposal_ends_at.getTime(),
  endsAt: p.ends_at?.getTime() ?? null,
  cancelling: p.notice_at !== null,
});

const pair =
  'least(proposer_id, recipient_id) = least($2::uuid, $3::uuid) and greatest(proposer_id, recipient_id) = greatest($2::uuid, $3::uuid)';

export async function findActivePact(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  otherId: string,
  now: number,
) {
  const [row] = await tx.query<TreatyRow>(
    `select * from treaties where season_id = $1 and ${pair} and status = 'active' and ends_at > $4`,
    [seasonId, kingdomId, otherId, iso(now)],
  );
  return row;
}

export async function publicPacts(tx: Queryable, seasonId: string, now: number): Promise<PublicPact[]> {
  const rows = await tx.query<TreatyRow & { ends_at: Date }>(
    "select * from treaties where season_id = $1 and status = 'active' and ends_at > $2 order by accepted_at, id",
    [seasonId, iso(now)],
  );
  return rows.map((p) => ({
    id: p.id,
    kingdoms: [p.proposer_id, p.recipient_id],
    endsAt: p.ends_at.getTime(),
    cancelling: p.notice_at !== null,
    kind: p.kind,
  }));
}

async function kingdomName(tx: Queryable, id: string): Promise<string> {
  const [row] = await tx.query<{ name: string }>('select name from kingdoms where id = $1', [id]);
  if (!row) throw new ApiError(404, 'not_found');
  return row.name;
}

async function pactDeadline(tx: Queryable, seasonId: string, p: TreatyRow, stage: string, at: number) {
  await schedule(tx, seasonId, PACT_DEADLINE_EVENT, `pact:${p.id}:${stage}`, at, {
    treatyId: p.id,
    kingdomId: p.proposer_id,
    otherKingdomId: p.recipient_id,
  });
}

async function dismissOffer(tx: Queryable, treatyId: string, at: number) {
  await tx.query(
    "update inbox_items set seen_at = $2 where kind = 'pact_offer' and ref = $1 and seen_at is null",
    [treatyId, iso(at)],
  );
}

const pactRank: Record<PactKind, number> = { nonAggression: 0, defensive: 1, full: 2 };

async function checkAllianceLimits(
  tx: Queryable,
  seasonId: string,
  pact: TreatyRow,
  current: TreatyRow | null | undefined,
  now: number,
) {
  if (pact.kind === 'nonAggression') return;
  const active = (await publicPacts(tx, seasonId, now)).filter(
    (p) => p.id !== current?.id && p.kind !== undefined && p.kind !== 'nonAggression',
  );
  const { proposer_id: proposer, recipient_id: recipient } = pact;
  for (const kingdom of [proposer, recipient]) {
    if (active.filter((p) => p.kingdoms.includes(kingdom)).length >= ALLIANCES.maxDefensiveAllies)
      throw new ApiError(409, 'defensive_alliance_limit');
  }
  if (pact.kind !== 'full') return;

  const full = active.filter((p) => p.kind === 'full');
  const group = new Set([proposer, recipient]);
  for (const kingdom of group) {
    for (const {
      kingdoms: [a, b],
    } of full) {
      if (a === kingdom) group.add(b);
      if (b === kingdom) group.add(a);
    }
    if (group.size > ALLIANCES.maxFullGroup) throw new ApiError(409, 'full_alliance_limit');
  }
}

export async function proposePact(db: Db, kingdomId: string, cmd: ProposePactCommand, now: number) {
  return db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, now);
    const { owner_kingdom_id: otherId } = await targetRegion(tx, seasonId, cmd.regionId);
    if (!otherId || otherId === kingdomId) throw new ApiError(409, 'same_kingdom');
    const current = await findActivePact(tx, seasonId, kingdomId, otherId, now);
    const upgradeOf =
      current && !current.notice_at && pactRank[cmd.kind] > pactRank[current.kind] ? current.id : null;
    const clock = await seasonClock(tx, seasonId);
    if (!(paceRules(clock).pactHours as readonly number[]).includes(cmd.hours))
      throw new ApiError(400, 'bad_request');
    const expiresAt = now + fixedHoursMs(clock, NON_AGGRESSION.proposalHours);
    const [pact] = await tx.query<TreatyRow>(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, proposal_ends_at, kind, upgrade_of)
       values ($1, $2, $3, $4, $5, $6, $7) returning *`,
      [seasonId, kingdomId, otherId, cmd.hours, iso(expiresAt), cmd.kind, upgradeOf],
    );
    if (!pact) throw new Error('Treaty insert returned no row');
    await addInbox(
      tx,
      otherId,
      'pact_offer',
      pact.id,
      {
        treatyId: pact.id,
        proposerId: kingdomId,
        proposerName: await kingdomName(tx, kingdomId),
        hours: cmd.hours,
        kind: cmd.kind,
        upgradeOf,
        expiresAt,
      },
      now,
    );
    await pactDeadline(tx, seasonId, pact, 'offer', expiresAt);
    return pact.id;
  });
}

export async function respondToPact(
  db: Db,
  kingdomId: string,
  treatyId: string,
  action: PactAction,
  now: number,
) {
  await db.transaction(async (tx) => {
    const seasonId = await lockCommandSeason(tx, kingdomId, now);
    const [pact] = await tx.query<TreatyRow>(
      'select * from treaties where season_id = $1 and id = $2 and $3 in (proposer_id, recipient_id)',
      [seasonId, treatyId, kingdomId],
    );
    if (!pact) throw new ApiError(404, 'pact_unavailable');
    const otherId = kingdomId === pact.proposer_id ? pact.recipient_id : pact.proposer_id;
    const current = action === 'accept' ? await findActivePact(tx, seasonId, kingdomId, otherId, now) : null;
    const state = asPact(pact);
    const isUpgrade =
      current &&
      pact.upgrade_of === current.id &&
      !current.notice_at &&
      pactRank[pact.kind] > pactRank[current.kind];
    const problem = pactActionError(state, kingdomId, action, now, Boolean(current) && !isUpgrade);
    if (problem) throw new ApiError(409, problem);
    const clock = await seasonClock(tx, seasonId);
    if (action === 'cancel') {
      if (state.endsAt === null) throw new ApiError(409, 'pact_unavailable');
      const endsAt = pactNoticeEnd(state.endsAt, now, clock);
      await tx.query('update treaties set notice_at = $2, ends_at = $3 where id = $1', [
        treatyId,
        iso(now),
        iso(endsAt),
      ]);
      await pactDeadline(tx, seasonId, pact, 'notice', endsAt);
      for (const [who, partner] of [
        [kingdomId, otherId],
        [otherId, kingdomId],
      ] as const)
        await addInbox(
          tx,
          who,
          'pact_notice',
          pact.id,
          { partnerName: await kingdomName(tx, partner), endsAt },
          now,
        );
      return;
    }
    if (action === 'decline') {
      await tx.query("update treaties set status = 'declined' where id = $1", [treatyId]);
    } else {
      if (pact.upgrade_of && !isUpgrade) throw new ApiError(409, 'pact_unavailable');
      await checkAllianceLimits(tx, seasonId, pact, current, now);
      const endsAt = now + fixedHoursMs(clock, pact.duration_hours);
      if (current && isUpgrade) {
        const upgradedEnd = Math.max(current.ends_at?.getTime() ?? 0, endsAt);
        await tx.query('update treaties set kind = $2, ends_at = $3 where id = $1', [
          current.id,
          pact.kind,
          iso(upgradedEnd),
        ]);
        await tx.query("update treaties set status = 'ended', accepted_at = $2 where id = $1", [
          pact.id,
          iso(now),
        ]);
        await pactDeadline(tx, seasonId, current, 'upgrade:' + pact.id, upgradedEnd);
        await addInbox(
          tx,
          pact.proposer_id,
          'pact_notice',
          pact.id,
          {
            partnerName: await kingdomName(tx, pact.recipient_id),
            endsAt: upgradedEnd,
            upgradedTo: pact.kind,
          },
          now,
        );
        await dismissOffer(tx, treatyId, now);
        return;
      }
      // An expired row can still occupy the unique index if the worker has yet to see it.
      await tx.query(
        `update treaties set status = 'ended' where season_id = $1 and ${pair} and status = 'active' and ends_at <= $4`,
        [seasonId, kingdomId, otherId, iso(now)],
      );
      await tx.query("update treaties set status = 'active', accepted_at = $2, ends_at = $3 where id = $1", [
        treatyId,
        iso(now),
        iso(endsAt),
      ]);
      await pactDeadline(tx, seasonId, pact, 'active', endsAt);
      // Decision 2026-12-14: signing a pact turns home every army either side has marching on the other.
      await recallPactArmies(tx, seasonId, kingdomId, otherId, now);
      await endAidAgainst(tx, seasonId, kingdomId, otherId, now);
    }
    await dismissOffer(tx, treatyId, now);
  });
}

export async function completePactDeadline(tx: Queryable, payload: Record<string, unknown>, at: number) {
  if (typeof payload.treatyId !== 'string') throw new Error('Invalid pact deadline');
  const [p] = await tx.query<TreatyRow>('select * from treaties where id = $1 for update', [
    payload.treatyId,
  ]);
  if (!p) return;
  if (p.status === 'proposed' && p.proposal_ends_at.getTime() <= at) {
    await tx.query("update treaties set status = 'expired' where id = $1", [p.id]);
    await dismissOffer(tx, p.id, at);
  } else if (p.status === 'active' && !activePact(asPact(p), at)) {
    if (p.kind === 'full') await rememberPartner(tx, p.season_id, p.proposer_id, p.recipient_id, at);
    await tx.query("update treaties set status = 'ended' where id = $1", [p.id]);
    await endTreatyAid(tx, p.id, at);
  }
}

export async function betrayPact(
  tx: Queryable,
  seasonId: string,
  attacker: string,
  victim: string,
  now: number,
  previewPactId?: string | null,
) {
  const pact = await findActivePact(tx, seasonId, attacker, victim, now);
  if (!pact) return;
  if (previewPactId !== pact.id) throw new ApiError(409, 'pact_confirmation_required');
  await tx.query(
    "update treaties set status = 'betrayed', betrayed_at = $2, betrayer_id = $3 where id = $1",
    [pact.id, iso(now), attacker],
  );
  await endTreatyAid(tx, pact.id, now);
  if (pact.kind === 'full') await rememberPartner(tx, seasonId, attacker, victim, now);
  const mark = betrayalMarkEnd(now, await seasonClock(tx, seasonId));
  await tx.query('update kingdoms set betrayal_until = $2 where id = $1', [attacker, iso(mark)]);
  await schedule(tx, seasonId, BETRAYAL_MARK_END_EVENT, `betrayal-mark:${pact.id}`, mark, {
    kingdomId: attacker,
  });
  const attackerName = await kingdomName(tx, attacker);
  await addInbox(tx, victim, 'betrayal', pact.id, { attackerName }, now);
  const [target] = await tx.query<{ player_id: string }>('select player_id from kingdoms where id = $1', [
    victim,
  ]);
  if (target)
    await enqueuePush(tx, target.player_id, {
      kind: 'betrayal',
      title: pact.kind === 'nonAggression' ? 'عهد عدم اعتداء اتكسر' : 'التحالف اتكسر',
      body: `${attackerName} نقض العهد وبعت جيش عليك`,
      url: '/',
    });
}

export async function completeBetrayalMark(tx: Queryable, payload: Record<string, unknown>, at: number) {
  if (typeof payload.kingdomId !== 'string') throw new Error('Invalid betrayal mark event');
  await tx.query('update kingdoms set betrayal_until = null where id = $1 and betrayal_until <= $2', [
    payload.kingdomId,
    iso(at),
  ]);
}
