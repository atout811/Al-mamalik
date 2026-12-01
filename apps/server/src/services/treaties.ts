// Parked for v2 (see docs/progress.md); not wired.
import {
  DIPLOMACY,
  MS_PER_HOUR,
  pactFee,
  satisfaction,
  type TreatyActionCommand,
  type TreatyProposalCommand,
  type TreatyView,
} from '@mamalik/shared';
import type { z } from 'zod';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { refreshEconomy } from './army.ts';
import { lockKingdom } from './build.ts';
import type { KingdomRow } from './kingdoms.ts';
import {
  changeStock,
  iso,
  politicalCommand,
  politicalNotice,
  politicsLine,
  politicsMember,
  requireStock,
  schedulePoliticalEvent,
  settledStock,
  type PoliticalInput,
} from './politicsSupport.ts';

interface TreatyRow {
  id: string;
  proposer_id: string;
  recipient_id: string;
  duration_hours: number;
  status: TreatyView['status'];
  offered_until: Date;
  ends_at: Date | null;
  notice_by: string | null;
  broken_by: string | null;
  renewal_by: string | null;
  renewal_hours: number | null;
}

export const isOathbreaker = (until: Date | null, at: number) => (until?.getTime() ?? 0) > at;

export async function activePact(tx: Queryable, first: string, second: string, at: number) {
  const [pact] = await tx.query<TreatyRow>(
    `select * from treaties where status = 'active' and accepted_at <= $3 and ends_at > $3
     and ((proposer_id = $1 and recipient_id = $2) or (proposer_id = $2 and recipient_id = $1))`,
    [first, second, iso(at)],
  );
  return pact;
}

function treatyEvent(tx: Queryable, seasonId: string, treaty: TreatyRow, at: number, agreedTerm = false) {
  return schedulePoliticalEvent(
    tx,
    seasonId,
    'treaty_end',
    {
      kingdomId: treaty.proposer_id,
      otherKingdomId: treaty.recipient_id,
      treatyId: treaty.id,
      agreedTerm: String(agreedTerm),
    },
    at,
    `treaty_end:${treaty.id}:${at}${agreedTerm ? ':term' : ''}`,
  );
}

/** Both players hear about a pact `endWarningHours` before it ends. Skipped when it is already that close. */
async function warnBeforeEnd(
  tx: Queryable,
  seasonId: string,
  treaty: TreatyRow,
  endsAt: number,
  now: number,
) {
  const at = endsAt - DIPLOMACY.endWarningHours * MS_PER_HOUR;
  if (at <= now) return;
  await schedulePoliticalEvent(
    tx,
    seasonId,
    'treaty_warning',
    {
      kingdomId: treaty.proposer_id,
      otherKingdomId: treaty.recipient_id,
      treatyId: treaty.id,
      endsAt: String(endsAt),
    },
    at,
    `treaty_warning:${treaty.id}:${endsAt}`,
  );
}

/** Event handler: an active pact is 6 hours from its end (unless it was renewed or ended meanwhile). */
export async function treatyWarning(tx: Queryable, payload: Record<string, unknown>) {
  const ids = [String(payload['kingdomId']), String(payload['otherKingdomId'])].sort();
  for (const id of ids) if (!(await lockKingdom(tx, id))) return;
  const [treaty] = await tx.query<{
    proposer_name: string;
    recipient_name: string;
    proposer_player: string;
    recipient_player: string;
    notice_by: string | null;
  }>(
    `select a.name as proposer_name, b.name as recipient_name, a.player_id as proposer_player,
            b.player_id as recipient_player, t.notice_by
     from treaties t join kingdoms a on a.id = t.proposer_id join kingdoms b on b.id = t.recipient_id
     where t.id = $1 and t.status = 'active' and t.ends_at = $2`,
    [String(payload['treatyId']), new Date(Number(payload['endsAt'])).toISOString()],
  );
  if (!treaty) return;
  const hours = DIPLOMACY.endWarningHours;
  const how = treaty.notice_by ? '' : ' لو عايزينه يكمل، جدّدوه من صفحة العهود (treaty renew).';
  await politicalNotice(
    tx,
    treaty.proposer_player,
    'العهد هينتهي',
    `عهد عدم الاعتداء مع مملكة ${treaty.recipient_name} هينتهي بعد ${hours} ساعات.${how}`,
  );
  await politicalNotice(
    tx,
    treaty.recipient_player,
    'العهد هينتهي',
    `عهد عدم الاعتداء مع مملكة ${treaty.proposer_name} هينتهي بعد ${hours} ساعات.${how}`,
  );
}

async function warnBeforeOfferExpires(
  tx: Queryable,
  seasonId: string,
  treaty: TreatyRow,
  expiresAt: number,
  now: number,
) {
  const at = expiresAt - DIPLOMACY.offerReminderHours * MS_PER_HOUR;
  if (at <= now) return;
  await schedulePoliticalEvent(
    tx,
    seasonId,
    'treaty_offer_reminder',
    { kingdomId: treaty.recipient_id, treatyId: treaty.id },
    at,
    `treaty_offer_reminder:${treaty.id}`,
  );
}

export async function treatyOfferReminder(
  tx: Queryable,
  payload: Record<string, unknown>,
  at: number,
  eventId: string,
) {
  const [offer] = await tx.query<{ name: string; player_id: string }>(
    `select a.name, b.player_id from treaties t join kingdoms a on a.id = t.proposer_id
     join kingdoms b on b.id = t.recipient_id
     where t.id = $1 and t.status = 'pending' and t.offered_until > $2 for update of t`,
    [String(payload['treatyId']), iso(at)],
  );
  if (!offer) return;
  const [pending] = await tx.query(
    "select 1 from scheduled_events where id = $1 and status = 'pending' for update",
    [eventId],
  );
  if (pending)
    await politicalNotice(
      tx,
      offer.player_id,
      'عرض عهد هينتهي',
      `عرض مملكة ${offer.name} هينتهي بعد ${DIPLOMACY.offerReminderHours} ساعات. ردّ من صفحة العهود.`,
    );
}

export async function proposeTreaty(db: Db, input: PoliticalInput & z.infer<typeof TreatyProposalCommand>) {
  return politicalCommand(db, input, input.recipientId, async (tx, mine, rival) => {
    if (!rival) throw new ApiError(404, 'not_found');
    const offeredUntil = Math.min(mine.ends_at.getTime(), input.now + DIPLOMACY.offerHours * MS_PER_HOUR);
    const [treaty] = await tx.query<TreatyRow>(
      `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, offered_until, created_at)
       values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning *`,
      [mine.season_id, mine.id, rival.id, input.durationHours, iso(offeredUntil), iso(input.now)],
    );
    if (!treaty) throw new ApiError(409, 'pact_exists');
    await treatyEvent(tx, mine.season_id, treaty, offeredUntil);
    await warnBeforeOfferExpires(tx, mine.season_id, treaty, offeredUntil, input.now);
    await politicalNotice(
      tx,
      rival.player_id,
      'عرض عدم اعتداء',
      `مملكة ${mine.name} بتعرض عليك عهد لمدة ${input.durationHours} ساعة.`,
    );
    return { id: treaty.id };
  });
}

export async function actOnTreaty(
  db: Db,
  input: PoliticalInput & { treatyId: string; action: z.infer<typeof TreatyActionCommand>['action'] },
) {
  const seasonId = await politicsMember(db, input);
  const [treaty] = await db.query<TreatyRow>(
    'select * from treaties where id = $1 and season_id = $2 and $3 in (proposer_id, recipient_id)',
    [input.treatyId, seasonId, input.kingdomId],
  );
  if (!treaty) throw new ApiError(404, 'not_found');
  const rivalId = treaty.proposer_id === input.kingdomId ? treaty.recipient_id : treaty.proposer_id;
  return politicalCommand(db, input, rivalId, async (tx, mine, rival) => {
    const [current] = await tx.query<TreatyRow>('select * from treaties where id = $1', [treaty.id]);
    if (!current || !rival) throw new ApiError(404, 'not_found');
    if (input.action === 'break') {
      if (
        current.status !== 'active' ||
        current.notice_by ||
        !current.ends_at ||
        current.ends_at.getTime() <= input.now
      )
        throw new ApiError(409, 'pact_unavailable');
      const endsAt = Math.min(current.ends_at.getTime(), input.now + DIPLOMACY.noticeHours * MS_PER_HOUR);
      await tx.query('update treaties set notice_by = $2, ends_at = $3 where id = $1', [
        current.id,
        mine.id,
        iso(endsAt),
      ]);
      await treatyEvent(tx, mine.season_id, current, endsAt);
      await warnBeforeEnd(tx, mine.season_id, current, endsAt, input.now);
      await politicalNotice(
        tx,
        rival.player_id,
        'إنذار بإنهاء عهد',
        `مملكة ${mine.name} طلبت إنهاء عهد عدم الاعتداء. العهد ساري لحد الموعد المبين في صفحة العهود.`,
      );
      return { id: current.id, endsAt };
    }

    if (input.action === 'renew') {
      const hours = current.duration_hours;
      if (current.status === 'ended') {
        // A pact that just lapsed is renewed by offering the same terms again, in one step.
        const offeredUntil = Math.min(mine.ends_at.getTime(), input.now + DIPLOMACY.offerHours * MS_PER_HOUR);
        const [offer] = await tx.query<TreatyRow>(
          `insert into treaties (season_id, proposer_id, recipient_id, duration_hours, offered_until, created_at)
           values ($1, $2, $3, $4, $5, $6) on conflict do nothing returning *`,
          [mine.season_id, mine.id, rival.id, hours, iso(offeredUntil), iso(input.now)],
        );
        if (!offer) throw new ApiError(409, 'pact_exists');
        await treatyEvent(tx, mine.season_id, offer, offeredUntil);
        await warnBeforeOfferExpires(tx, mine.season_id, offer, offeredUntil, input.now);
        await politicalNotice(
          tx,
          rival.player_id,
          'عرض عدم اعتداء',
          `مملكة ${mine.name} بتعرض تجديد العهد لمدة ${hours} ساعة.`,
        );
        return { id: offer.id, proposed: true };
      }
      if (
        current.status !== 'active' ||
        current.notice_by ||
        !current.ends_at ||
        current.ends_at.getTime() <= input.now ||
        current.renewal_by === mine.id
      )
        throw new ApiError(409, 'pact_renewal_unavailable');
      if (!current.renewal_by) {
        await tx.query('update treaties set renewal_by = $2, renewal_hours = $3 where id = $1', [
          current.id,
          mine.id,
          hours,
        ]);
        await politicalNotice(
          tx,
          rival.player_id,
          'تجديد العهد',
          `مملكة ${mine.name} عايزة تجدد العهد ${hours} ساعة تانيين. وافق بأمر treaty renew أو من صفحة العهود.`,
        );
        return { id: current.id, renewalRequested: true, endsAt: current.ends_at.getTime() };
      }
      const fee = pactFee(
        isOathbreaker(mine.oathbreaker_until, input.now) || isOathbreaker(rival.oathbreaker_until, input.now),
      );
      const myStock = settledStock(mine, input.now);
      const theirStock = settledStock(rival, input.now);
      requireStock(myStock.amounts, { gold: fee });
      if (theirStock.amounts.gold < fee)
        throw new ApiError(409, 'pact_partner_cannot_pay', { need: { gold: fee } });
      await changeStock(tx, mine, myStock, { gold: -fee });
      await changeStock(tx, rival, theirStock, { gold: -fee });
      const agreed = current.renewal_hours ?? hours;
      const endsAt = Math.min(mine.ends_at.getTime(), current.ends_at.getTime() + agreed * MS_PER_HOUR);
      if (endsAt === current.ends_at.getTime()) throw new ApiError(409, 'pact_renewal_unavailable');
      await tx.query(
        'update treaties set ends_at = $2, renewal_by = null, renewal_hours = null where id = $1',
        [current.id, iso(endsAt)],
      );
      await treatyEvent(tx, mine.season_id, current, endsAt, true);
      await warnBeforeEnd(tx, mine.season_id, current, endsAt, input.now);
      const line = `مملكة ${mine.name} ومملكة ${rival.name} جددوا عهد عدم الاعتداء.`;
      await politicsLine(tx, mine.season_id, input.now, line);
      await politicalNotice(tx, rival.player_id, 'العهد اتجدد', line);
      return { id: current.id, endsAt };
    }

    if (current.recipient_id !== mine.id) throw new ApiError(404, 'not_found');
    if (current.status !== 'pending' || current.offered_until.getTime() <= input.now)
      throw new ApiError(409, 'pact_unavailable');
    if (input.action === 'reject') {
      await tx.query("update treaties set status = 'rejected' where id = $1", [current.id]);
      await politicalNotice(tx, rival.player_id, 'العهد اترفض', `مملكة ${mine.name} رفضت عرض عدم الاعتداء.`);
      return { id: current.id };
    }

    const [hostilities] = await tx.query(
      `select 1 from armies a join regions r on r.id = a.target_region_id
       where a.status = 'marching' and not a.is_returning
         and ((a.kingdom_id = $1 and r.owner_kingdom_id = $2) or (a.kingdom_id = $2 and r.owner_kingdom_id = $1))
       union all
       select 1 from sieges where status = 'active'
         and ((besieger_kingdom_id = $1 and defender_kingdom_id = $2)
           or (besieger_kingdom_id = $2 and defender_kingdom_id = $1))
       limit 1`,
      [mine.id, rival.id],
    );
    if (hostilities) throw new ApiError(409, 'pact_hostilities');
    const fee = pactFee(
      isOathbreaker(mine.oathbreaker_until, input.now) || isOathbreaker(rival.oathbreaker_until, input.now),
    );
    const myStock = settledStock(mine, input.now);
    const theirStock = settledStock(rival, input.now);
    requireStock(myStock.amounts, { gold: fee });
    if (theirStock.amounts.gold < fee)
      throw new ApiError(409, 'pact_partner_cannot_pay', { need: { gold: fee } });
    await changeStock(tx, mine, myStock, { gold: -fee });
    await changeStock(tx, rival, theirStock, { gold: -fee });
    const endsAt = Math.min(mine.ends_at.getTime(), input.now + current.duration_hours * MS_PER_HOUR);
    await tx.query("update treaties set status = 'active', accepted_at = $2, ends_at = $3 where id = $1", [
      current.id,
      iso(input.now),
      iso(endsAt),
    ]);
    await treatyEvent(tx, mine.season_id, current, endsAt, true);
    await warnBeforeEnd(tx, mine.season_id, current, endsAt, input.now);
    const line = `مملكة ${mine.name} ومملكة ${rival.name} عقدوا عهد عدم اعتداء.`;
    await politicsLine(tx, mine.season_id, input.now, line);
    await politicalNotice(tx, rival.player_id, 'عهد جديد', line);
    return { id: current.id, endsAt };
  });
}

/** The dispatch transaction holds the aggressor's kingdom lock before changing the pact. */
export async function betrayPact(tx: Queryable, mine: KingdomRow, rivalId: string, at: number) {
  const pact = await activePact(tx, mine.id, rivalId, at);
  if (!pact) return;
  const [rival] = await tx.query<{ name: string; player_id: string }>(
    'select name, player_id from kingdoms where id = $1',
    [rivalId],
  );
  if (!rival) return;
  const until = at + DIPLOMACY.betrayalHours * MS_PER_HOUR;
  await tx.query("update treaties set status = 'broken', broken_by = $2, ends_at = $3 where id = $1", [
    pact.id,
    mine.id,
    iso(at),
  ]);
  await tx.query('update kingdoms set oathbreaker_until = $2 where id = $1', [mine.id, iso(until)]);
  await schedulePoliticalEvent(
    tx,
    mine.season_id,
    'betrayal_end',
    { kingdomId: mine.id },
    until,
    `betrayal_end:${mine.id}:${until}`,
  );
  const line = `مملكة ${mine.name} نقضت عهد عدم الاعتداء مع مملكة ${rival.name} وبعتت جيش.`;
  await politicsLine(tx, mine.season_id, at, line);
  await politicalNotice(tx, rival.player_id, 'ناقض العهد', line);
}

export async function treatyEnd(
  tx: Queryable,
  payload: Record<string, unknown>,
  at: number,
  eventId: string,
) {
  const ids = [String(payload['kingdomId']), String(payload['otherKingdomId'])].sort();
  const partners: KingdomRow[] = [];
  for (const id of ids) {
    const partner = await lockKingdom(tx, id);
    if (!partner) return;
    partners.push(partner);
  }
  const [pending] = await tx.query(
    "select 1 from scheduled_events where id = $1 and status = 'pending' for update",
    [eventId],
  );
  if (!pending) return;
  {
    const [kept] = await tx.query(
      `select 1 from treaties where id = $1 and status = 'active' and notice_by is null
        and (ends_at = $2 or ($3 and ends_at > $2))`,
      [String(payload['treatyId']), iso(at), payload['agreedTerm'] === 'true'],
    );
    if (kept)
      for (const partner of partners) {
        const stock = settledStock(partner, at);
        const reward = Math.max(
          0,
          Math.min(DIPLOMACY.keptPactGoldReward, stock.resources.gold.cap - stock.amounts.gold),
        );
        if (reward) await changeStock(tx, partner, stock, { gold: reward });
        await politicalNotice(
          tx,
          partner.player_id,
          'وفيت بالعهد',
          `مدة العهد المتفق عليها عدّت بسلام. مكافأتك ${reward} دهب حسب المساحة في المخزن.`,
        );
      }
  }
  const [treaty] = await tx.query<
    TreatyRow & {
      season_id: string;
      proposer_name: string;
      recipient_name: string;
      proposer_player: string;
      recipient_player: string;
    }
  >(
    `update treaties t set status = 'ended'
     from kingdoms a, kingdoms b
     where t.id = $1 and a.id = t.proposer_id and b.id = t.recipient_id
       and ((t.status = 'pending' and t.offered_until = $2) or (t.status = 'active' and t.ends_at = $2))
     returning t.*, a.name as proposer_name, b.name as recipient_name, a.player_id as proposer_player,
       b.player_id as recipient_player`,
    [String(payload['treatyId']), iso(at)],
  );
  if (!treaty?.ends_at) return;
  const line = `انتهى عهد عدم الاعتداء بين مملكة ${treaty.proposer_name} ومملكة ${treaty.recipient_name}${treaty.notice_by ? ' بعد الإنذار' : ''}.`;
  await politicsLine(tx, treaty.season_id, at, line);
  await politicalNotice(tx, treaty.proposer_player, 'العهد انتهى', line);
  await politicalNotice(tx, treaty.recipient_player, 'العهد انتهى', line);
}

export async function betrayalEnd(tx: Queryable, payload: Record<string, unknown>, at: number) {
  const mine = await lockKingdom(tx, String(payload['kingdomId']));
  if (mine?.oathbreaker_until?.getTime() !== at) return;
  await tx.query('update kingdoms set oathbreaker_until = null where id = $1', [mine.id]);
  await refreshEconomy(tx, mine, at);
}

export async function treatyViews(
  db: Queryable,
  input: PoliticalInput,
  kingdoms: { id: string; oathbreakerUntil: number | null }[],
): Promise<TreatyView[]> {
  const rows = await db.query<TreatyRow>(
    `select * from treaties where $1 in (proposer_id, recipient_id)
     order by (status in ('pending', 'active')) desc, created_at desc, id limit 50`,
    [input.kingdomId],
  );
  const marked = new Set(kingdoms.filter((k) => (k.oathbreakerUntil ?? 0) > input.now).map((k) => k.id));
  return rows.map((row) => {
    const endsAt = row.ends_at?.getTime() ?? null;
    const offerExpiresAt = row.offered_until.getTime();
    const expired =
      (row.status === 'pending' && offerExpiresAt <= input.now) ||
      (row.status === 'active' && endsAt !== null && endsAt <= input.now);
    return {
      id: row.id,
      proposerId: row.proposer_id,
      recipientId: row.recipient_id,
      durationHours: row.duration_hours,
      status: expired ? 'ended' : row.status,
      offerExpiresAt,
      endsAt,
      noticeBy: row.notice_by,
      brokenBy: row.broken_by,
      renewalBy: row.renewal_by,
      feeGold: pactFee(marked.has(row.proposer_id) || marked.has(row.recipient_id)),
    };
  });
}

export async function politicalKingdoms(db: Queryable, seasonId: string, at: number) {
  const rows = await db.query<{ id: string; name: string; oathbreaker_until: Date | null }>(
    'select id, name, oathbreaker_until from kingdoms where season_id = $1 order by name, id',
    [seasonId],
  );
  return rows.map((row) => {
    const until = row.oathbreaker_until?.getTime() ?? null;
    const marked = until !== null && until > at;
    return {
      id: row.id,
      name: row.name,
      oathbreakerUntil: marked ? until : null,
      satisfaction: satisfaction(marked),
    };
  });
}
