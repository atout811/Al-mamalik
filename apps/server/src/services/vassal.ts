// Parked for v2 (see docs/progress.md); not wired. Its routes and events are off; battle.ts still calls
// beginVassalage/freeVassal until march-battle (step 9) replaces capital capture.
import {
  addAwakeTime,
  estimateRebellion,
  fightRebellion,
  isUnitId,
  MS_PER_HOUR,
  type RebellionCommand,
  type UnitCounts,
  CAPITAL_SIEGE,
  unitTotal,
  VASSALAGE,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { refreshEconomy } from './army.ts';
import { retreat, storeBattle } from './battle.ts';
import { lockKingdom } from './build.ts';
import { processDueEvents } from './events.ts';
import { cleanUnits, type KingdomRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';

const HOUR = MS_PER_HOUR;
const iso = (t: UtcMillis) => new Date(t).toISOString();

/**
 * The attacker took `defender`'s capital: the defender becomes a vassal (20% tribute, cannot attack the overlord)
 * and the capital is protected for a while. The attacker's troops stay in the capital as the garrison.
 * Callers refresh both economies afterwards.
 */
export async function beginVassalage(
  tx: Queryable,
  overlord: KingdomRow,
  vassal: KingdomRow,
  at: UtcMillis,
): Promise<void> {
  await tx.query(
    `update kingdoms set overlord_kingdom_id = $2, vassal_since = $3, rebellion_at = null, protected_until = $4
     where id = $1`,
    [vassal.id, overlord.id, iso(at), iso(at + CAPITAL_SIEGE.protectionHours * HOUR)],
  );
  if (vassal.capital_region_id)
    await tx.query('delete from border_scouts where region_id = $1', [vassal.capital_region_id]);
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where status = 'pending' and type = 'rebellion_fight' and payload->>'kingdomId' = $1`,
    [vassal.id],
  );
}

type RebellionInput = RebellionCommand & { userId: string; kingdomId: string; now: UtcMillis };

async function rebellionOrder(tx: Queryable, input: RebellionInput) {
  const kingdom = await lockKingdom(tx, input.kingdomId);
  if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
  if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now)
    throw new ApiError(409, 'season_closed');
  if (!kingdom.overlord_kingdom_id || !kingdom.capital_region_id) throw new ApiError(409, 'not_a_vassal');
  if (kingdom['rebellion_at']) throw new ApiError(409, 'rebellion_pending');
  if (Object.keys(input.units).some((id) => !isUnitId(id))) throw new ApiError(400, 'bad_request');
  const rebels = cleanUnits(input.units);
  const [army] = await tx.query<{ units: Record<string, number> }>(
    "select units from armies where id = $1 and kingdom_id = $2 and region_id = $3 and status = 'stationed'",
    [input.armyId, kingdom.id, kingdom.capital_region_id],
  );
  if (!army || !unitTotal(rebels)) throw new ApiError(409, 'no_army');
  if (Object.entries(rebels).some(([id, count]) => (army.units[id] ?? 0) < count))
    throw new ApiError(409, 'not_enough_units');
  const firesAt = addAwakeTime(input.now, VASSALAGE.rebellionDelayHours * HOUR);
  if (firesAt >= kingdom.ends_at.getTime()) throw new ApiError(409, 'season_closed');
  return {
    kingdom,
    rebels,
    firesAt,
    capital: kingdom.capital_region_id,
    occupierId: kingdom.overlord_kingdom_id,
  };
}

export async function previewRebellion(db: Db, input: RebellionInput) {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  return db.transaction(async (tx) => {
    const { rebels, firesAt, capital, occupierId } = await rebellionOrder(tx, input);
    const [region] = await tx.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [
      capital,
    ]);
    const [occupier] = await tx.query<{ name: string; units: Record<string, number> | null }>(
      `select k.name, a.units from kingdoms k left join armies a on a.kingdom_id = k.id
       and a.region_id = $2 and a.status = 'stationed' where k.id = $1`,
      [occupierId, capital],
    );
    const estimate = estimateRebellion(
      rebels,
      cleanUnits(occupier?.units ?? {}),
      region?.terrain ?? 'plains',
      input.now,
    );
    return { estimate, firesAt, serverNow: input.now, occupierName: occupier?.name ?? '', rebels };
  });
}

/** Book the chosen troops. Later training stays in reserve and is not committed to the fight. */
export async function declareRebellion(db: Db, input: RebellionInput): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const { kingdom, rebels, firesAt, occupierId } = await rebellionOrder(tx, input);
    await tx.query('update kingdoms set rebellion_at = $2 where id = $1', [kingdom.id, iso(input.now)]);
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'rebellion_fight', $2::jsonb, $3, $4)`,
      [
        kingdom.season_id,
        JSON.stringify({
          kingdomId: kingdom.id,
          otherKingdomId: occupierId,
          armyId: input.armyId,
          units: rebels,
        }),
        iso(firesAt),
        `rebellion_fight:${kingdom.id}:${input.now}`,
      ],
    );
    const overlord = await lockKingdom(tx, occupierId);
    if (overlord)
      await enqueuePush(tx, overlord.player_id, {
        title: 'ثورة!',
        body: `مملكة ${kingdom.name} أعلنت الثورة على حاميتك في عاصمتها.`,
        url: '/',
      });
  });
}
/** Event: the rebels fight the overlord's garrison in the vassal's own capital (open ground, no walls). */
export async function rebellionFight(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const vassal = await lockKingdom(tx, String(payload['kingdomId']));
  const overlordId = vassal?.overlord_kingdom_id;
  if (!vassal || !overlordId || !vassal['rebellion_at'] || !vassal.capital_region_id) return;
  const overlord = await lockKingdom(tx, overlordId);
  if (!overlord) return;
  const capital = vassal.capital_region_id;

  const [region] = await tx.query<{ terrain: TerrainId }>('select terrain from regions where id = $1', [
    capital,
  ]);
  const [mine] = await tx.query<{ id: string; units: Record<string, number> }>(
    "select id, units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'",
    [vassal.id, capital],
  );
  const [theirs] = await tx.query<{ id: string; units: Record<string, number> }>(
    "select id, units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'",
    [overlord.id, capital],
  );
  const committed = payload['units'] as Record<string, number> | undefined;
  const available = mine?.units ?? {};
  const rebels =
    !payload['armyId'] || payload['armyId'] === mine?.id
      ? cleanUnits(
          Object.fromEntries(
            Object.entries(committed ?? available).map(([id, count]) => [
              id,
              Math.min(count, available[id] ?? 0),
            ]),
          ),
        )
      : {};
  if (!mine || unitTotal(rebels) === 0) {
    await tx.query('update kingdoms set rebellion_at = null where id = $1', [vassal.id]);
    await enqueuePush(tx, vassal.player_id, {
      title: 'اتلغت الثورة',
      body: 'الجيش اللي اخترته للثورة مبقاش موجود في العاصمة.',
      url: '/',
    });
    return;
  }
  const garrison = cleanUnits(theirs?.units ?? {});
  const terrain = region?.terrain ?? 'plains';
  const seed = `rebellion:${vassal.id}:${(vassal['rebellion_at'] as Date).getTime()}`;
  const { result, log } = fightRebellion(rebels, garrison, terrain, seed);
  const won = result === 'attacker_won';
  const remaining = { ...available };
  for (const [id, count] of Object.entries(rebels))
    remaining[id] = (remaining[id] ?? 0) - count + (log.attackerAfter[id as keyof UnitCounts] ?? 0);
  await updateStationed(tx, mine.id, cleanUnits(remaining));
  if (theirs && !won) await updateStationed(tx, theirs.id, log.defenderAfter);
  if (won)
    await retreat(tx, overlord, log.defenderAfter, capital, overlord.capital_region_id, firesAt, theirs?.id);
  await storeBattle(tx, {
    seasonId: vassal.season_id,
    regionId: capital,
    attackerId: vassal.id,
    defenderId: overlord.id,
    result,
    captured: false,
    outcome: won ? 'liberated' : 'rebellion',
    seed,
    log,
    at: firesAt,
  });

  if (!won) {
    await refreshEconomy(tx, vassal, firesAt);
    await tx.query('update kingdoms set rebellion_at = null where id = $1', [vassal.id]);
    await enqueuePush(tx, vassal.player_id, {
      title: 'فشلت الثورة',
      body: 'الحامية صمدت، وفضلت تابع',
      url: '/',
    });
    await enqueuePush(tx, overlord.player_id, {
      title: 'قمعت الثورة',
      body: `حاميتك صمدت أمام ثورة ${vassal.name}`,
      url: '/',
    });
    return;
  }

  await freeVassal(tx, vassal, overlord, firesAt);
}

async function updateStationed(tx: Queryable, id: string, units: UnitCounts) {
  if (unitTotal(units))
    await tx.query('update armies set units = $2::jsonb where id = $1', [id, JSON.stringify(units)]);
  else await tx.query('delete from armies where id = $1', [id]);
}

export async function freeVassal(tx: Queryable, vassal: KingdomRow, overlord: KingdomRow, firesAt: number) {
  if (vassal.capital_region_id)
    await tx.query('delete from border_scouts where region_id = $1', [vassal.capital_region_id]);
  await tx.query(
    `update scheduled_events set status = 'cancelled' where status = 'pending' and type = 'rebellion_fight'
      and payload->>'kingdomId' = $1 and fires_at > $2`,
    [vassal.id, iso(firesAt)],
  );
  const furyUntil = firesAt + VASSALAGE.furyHours * HOUR;
  await tx.query(
    `update kingdoms set overlord_kingdom_id = null, vassal_since = null, rebellion_at = null, fury_until = $2,
       protected_until = greatest(protected_until, $3::timestamptz) where id = $1`,
    [vassal.id, iso(furyUntil), iso(firesAt + CAPITAL_SIEGE.liberationProtectionHours * HOUR)],
  );
  await tx.query(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'fury_end', $2::jsonb, $3, $4) on conflict (idempotency_key) do nothing`,
    [
      vassal.season_id,
      JSON.stringify({ kingdomId: vassal.id }),
      iso(furyUntil),
      `fury_end:${vassal.id}:${furyUntil}`,
    ],
  );
  // Tribute stops: both sides recompute (the vassal now has fury, the overlord loses the tribute).
  await refreshEconomy(tx, vassal, firesAt, false);
  const freshOverlord = await lockKingdom(tx, overlord.id);
  if (freshOverlord) await refreshEconomy(tx, freshOverlord, firesAt, false);
  await enqueuePush(tx, vassal.player_id, {
    title: 'تحررت!',
    body: `اتحررت من حامية ${overlord.name}. غضب الثوار: إنتاج وتدريب +${VASSALAGE.furyBonusPct}% لمدة ${VASSALAGE.furyHours} ساعة`,
    url: '/',
  });
  await enqueuePush(tx, overlord.player_id, {
    title: 'خسرت تابع',
    body: `مملكة ${vassal.name} اتحررت من حاميتك`,
    url: '/',
  });
}

/** Event: the rebels' fury ran out; production rates drop back. */
export async function furyEnd(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const kingdom = await lockKingdom(tx, String(payload['kingdomId']));
  if (kingdom) await refreshEconomy(tx, kingdom, firesAt);
}
