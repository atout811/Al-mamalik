import {
  addAwakeTime,
  CAPITAL_SIEGE,
  regionDefence,
  simulateBattleV2,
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

const HOUR = 3_600_000;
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
  await tx.query(
    `update scheduled_events set status = 'cancelled'
     where status = 'pending' and type = 'rebellion_fight' and payload->>'kingdomId' = $1`,
    [vassal.id],
  );
}

/** The vassal declares a rebellion; the garrison fight happens after a short, truce-aware delay (the overlord is warned). */
export async function declareRebellion(
  db: Db,
  input: { userId: string; kingdomId: string; now: UtcMillis },
): Promise<void> {
  await processDueEvents(db, input.now, { kingdomId: input.kingdomId });
  await db.transaction(async (tx) => {
    const kingdom = await lockKingdom(tx, input.kingdomId);
    if (!kingdom || kingdom.player_id !== input.userId) throw new ApiError(404, 'not_found');
    if (kingdom.season_status === 'ended' || kingdom.ends_at.getTime() <= input.now) {
      throw new ApiError(409, 'season_closed');
    }
    if (!kingdom.overlord_kingdom_id) throw new ApiError(409, 'not_a_vassal');
    if (kingdom['rebellion_at']) throw new ApiError(409, 'rebellion_pending');
    const [mine] = await tx.query<{ units: Record<string, number> }>(
      `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
      [kingdom.id, kingdom.capital_region_id],
    );
    if (unitTotal(cleanUnits(mine?.units ?? {})) === 0) throw new ApiError(409, 'no_army');

    const firesAt = addAwakeTime(input.now, VASSALAGE.rebellionDelayHours * HOUR);
    await tx.query('update kingdoms set rebellion_at = $2 where id = $1', [kingdom.id, iso(input.now)]);
    await tx.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, 'rebellion_fight', $2::jsonb, $3, $4)`,
      [
        kingdom.season_id,
        JSON.stringify({ kingdomId: kingdom.id }),
        iso(firesAt),
        `rebellion_fight:${kingdom.id}:${input.now}`,
      ],
    );
    const overlord = await lockKingdom(tx, kingdom.overlord_kingdom_id);
    if (overlord) {
      await enqueuePush(tx, overlord.player_id, {
        title: 'ثورة!',
        body: `${kingdom.name} أعلن الثورة على حاميتك في عاصمته، والقتال بعد حوالي ${VASSALAGE.rebellionDelayHours} ساعات`,
        url: '/',
      });
    }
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
  const [mine] = await tx.query<{ units: Record<string, number> }>(
    `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
    [vassal.id, capital],
  );
  const [theirs] = await tx.query<{ units: Record<string, number> }>(
    `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
    [overlord.id, capital],
  );
  const rebels = cleanUnits(mine?.units ?? {});
  const garrison = cleanUnits(theirs?.units ?? {});
  const terrain = region?.terrain ?? 'plains';

  if (unitTotal(rebels) === 0) {
    await tx.query('update kingdoms set rebellion_at = null where id = $1', [vassal.id]);
    await enqueuePush(tx, vassal.player_id, {
      title: 'فشلت الثورة',
      body: 'مفيش جنود كفاية في عاصمتك',
      url: '/',
    });
    return;
  }

  let won = true;
  if (unitTotal(garrison) > 0) {
    const def = regionDefence({ fortLevel: 0, terrain, stationed: garrison });
    const seed = `rebellion:${vassal.id}:${(vassal['rebellion_at'] as Date).getTime()}`;
    const { result, log } = simulateBattleV2(rebels, {}, def.layout, def.garrison, { terrain }, seed);
    won = result === 'attacker_won';
    if (unitTotal(log.attackerAfter) === 0)
      await tx.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
        vassal.id,
        capital,
      ]);
    else
      await tx.query(
        `update armies set units = $3::jsonb where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
        [vassal.id, capital, JSON.stringify(log.attackerAfter)],
      );
    await tx.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
      overlord.id,
      capital,
    ]);
    if (won) await retreat(tx, overlord, log.defenderAfter, capital, overlord.capital_region_id, firesAt);
    else if (unitTotal(log.defenderAfter) > 0)
      await tx.query(
        `insert into armies (season_id, kingdom_id, status, region_id, units) values ($1, $2, 'stationed', $3, $4::jsonb)`,
        [overlord.season_id, overlord.id, capital, JSON.stringify(log.defenderAfter)],
      );
    await storeBattle(tx, {
      seasonId: vassal.season_id,
      regionId: capital,
      attackerId: vassal.id,
      defenderId: overlord.id,
      result,
      captured: false,
      seed,
      log,
      at: firesAt,
    });
  }

  if (!won) {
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

  const furyUntil = firesAt + VASSALAGE.furyHours * HOUR;
  await tx.query(
    `update kingdoms set overlord_kingdom_id = null, vassal_since = null, rebellion_at = null, fury_until = $2
     where id = $1`,
    [vassal.id, iso(furyUntil)],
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
    body: `هزمت حامية ${overlord.name}. غضب الثوار: إنتاج وتدريب +${VASSALAGE.furyBonusPct}% لمدة ${VASSALAGE.furyHours} ساعة`,
    url: '/',
  });
  await enqueuePush(tx, overlord.player_id, {
    title: 'خسرت تابع',
    body: `${vassal.name} هزم حاميتك وتحرر`,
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
