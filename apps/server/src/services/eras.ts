/**
 * The three eras of a season (owner decision 2026-12-23): land, pacts, castle. The opening times are fixed when the
 * season starts and live in `seasons.config.eraPlan`; a season without a plan keeps the older rules.
 */
import {
  computeExpeditionCharges,
  ERA_OPENING_AR,
  ERA_RULES,
  eraOpenings,
  eraPeaceUntil,
  eraPlanFrom,
  type EraOpening,
  type EraPlan,
  type ExpeditionProgress,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { enqueuePush } from './push.ts';
import { awardObjective, rankingV6 } from './scoreV6.ts';

export const ERA_OPENS_EVENT = 'era_opens';
const iso = (t: UtcMillis) => new Date(t).toISOString();

export async function seasonEraPlan(q: Queryable, seasonId: string): Promise<EraPlan | null> {
  const [s] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return eraPlanFrom(s?.config);
}

/** No attack between players in the first era. Neutral land is always allowed. */
export async function assertEraWar(
  q: Queryable,
  kingdomId: string,
  targetOwnerId: string | null,
  now: UtcMillis,
): Promise<void> {
  if (!targetOwnerId) return;
  const [s] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  if (eraPeaceUntil(eraPlanFrom(s?.config), now) !== null) throw new ApiError(409, 'era_peace');
}

export async function scheduleEras(q: Queryable, seasonId: string, plan: EraPlan): Promise<void> {
  for (const { kind, at } of eraOpenings(plan))
    await q.query(
      `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
       values ($1, $2, $3::jsonb, $4, $5) on conflict (idempotency_key) do nothing`,
      [
        seasonId,
        ERA_OPENS_EVENT,
        JSON.stringify({ seasonId, kind }),
        iso(at),
        `${ERA_OPENS_EVENT}:${seasonId}:${kind}`,
      ],
    );
}

/** Worker handler: tells everyone what opened, and gives the lower half one more ruin charge when an era starts. */
export async function completeEraOpening(
  tx: Queryable,
  payload: Record<string, unknown>,
  firesAt: UtcMillis,
): Promise<void> {
  const seasonId = typeof payload.seasonId === 'string' ? payload.seasonId : null;
  const kind = payload.kind as EraOpening;
  const text = ERA_OPENING_AR[kind];
  if (!seasonId || !text) throw new Error('era_opens: bad payload');
  const kingdoms = await tx.query<{ id: string; player_id: string; expedition: ExpeditionProgress | null }>(
    'select id, player_id, expedition from kingdoms where season_id = $1 order by id for update',
    [seasonId],
  );
  for (const k of kingdoms)
    await enqueuePush(tx, k.player_id, { kind: 'era', title: text.title, body: text.line, url: '/' });
  if (kind === 'secrets') return;
  const ranking = await rankingV6(tx, seasonId, firesAt);
  for (const r of ranking) {
    // An unused stock of charges is already full, so only a saved progress can gain one.
    const saved = kingdoms.find((k) => k.id === r.kingdomId)?.expedition;
    if (!saved || r.rank <= ranking.length / 2) continue;
    const now = computeExpeditionCharges(saved.charges, saved.updatedAtMs, firesAt);
    const next: ExpeditionProgress = {
      ...saved,
      charges: Math.min(now.cap, now.charges + 1),
      updatedAtMs: now.updatedAtMs,
    };
    await tx.query('update kingdoms set expedition = $2::jsonb where id = $1', [
      r.kingdomId,
      JSON.stringify(next),
    ]);
  }
}

/** First era: each of a kingdom's first neutral lands pays a few points. */
export async function awardLandRace(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  regionId: string,
  at: UtcMillis,
): Promise<void> {
  if (eraPeaceUntil(await seasonEraPlan(tx, seasonId), at) === null) return;
  const [taken] = await tx.query<{ n: number }>(
    `select count(*)::int as n from score_events where season_id = $1 and kingdom_id = $2 and kind = 'land_race'`,
    [seasonId, kingdomId],
  );
  const n = (taken?.n ?? 0) + 1;
  if (n > ERA_RULES.landRace.lands) return;
  await awardObjective(tx, { seasonId, kingdomId, kind: 'land_race', slot: `land_${n}`, at, ref: regionId });
}
