/**
 * The three eras of a season (owner decision 2026-12-23): land, pacts, castle. The opening times are fixed when the
 * season starts and live in `seasons.config.eraPlan`; a season without a plan keeps the older rules.
 */
import {
  ERA_OPENING_AR,
  ERA_RULES,
  eraOpenings,
  eraPeaceUntil,
  eraPlanFrom,
  type EraOpening,
  type EraPlan,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { enqueuePush } from './push.ts';
import { awardObjective } from './scoreV6.ts';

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

/** Worker handler: tells everyone what opened. */
export async function completeEraOpening(tx: Queryable, payload: Record<string, unknown>): Promise<void> {
  const seasonId = typeof payload.seasonId === 'string' ? payload.seasonId : null;
  const kind = payload.kind as EraOpening;
  const text = ERA_OPENING_AR[kind];
  if (!seasonId || !text) throw new Error('era_opens: bad payload');
  const kingdoms = await tx.query<{ player_id: string }>(
    'select player_id from kingdoms where season_id = $1 order by id',
    [seasonId],
  );
  for (const k of kingdoms)
    await enqueuePush(tx, k.player_id, { kind: 'era', title: text.title, body: text.line, url: '/' });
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
