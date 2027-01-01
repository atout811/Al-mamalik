/** What a kingdom has of the four powers, and taking one into a battle. How they are won is in `corridor.ts`. */
import {
  POWER_IDS,
  freshCorridor,
  mayTryPower,
  ownsPower,
  seasonHasPowers,
  type CorridorView,
  type PowerId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

export async function kingdomHasPowers(q: Queryable, kingdomId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return seasonHasPowers(row?.config);
}

/** All four, also those nobody began. */
export async function readCorridors(q: Queryable, kingdomId: string): Promise<CorridorView[]> {
  const rows = await q.query<{
    power: PowerId;
    stage: number;
    beast_left: number | null;
    tried_at: Date | null;
  }>('select power, stage, beast_left, tried_at from kingdom_corridors where kingdom_id = $1', [kingdomId]);
  return POWER_IDS.map((power) => {
    const r = rows.find((x) => x.power === power);
    return r
      ? { power, stage: r.stage, beastLeft: r.beast_left, tried: r.tried_at !== null }
      : freshCorridor(power);
  });
}

async function corridor(tx: Queryable, kingdomId: string, power: PowerId): Promise<CorridorView> {
  const all = (await kingdomHasPowers(tx, kingdomId)) ? await readCorridors(tx, kingdomId) : [];
  return all.find((c) => c.power === power) ?? freshCorridor(power);
}

/** Into the battle that opens now: his own, or the one he may try once, which is gone with it. */
export async function takePower(
  tx: Queryable,
  kingdomId: string,
  power: PowerId | null | undefined,
  at: UtcMillis,
): Promise<PowerId | null> {
  if (!power) return null;
  const c = await corridor(tx, kingdomId, power);
  if (ownsPower(c)) return power;
  if (!mayTryPower(c)) throw new ApiError(409, 'power_locked');
  await tx.query('update kingdom_corridors set tried_at = $3 where kingdom_id = $1 and power = $2', [
    kingdomId,
    power,
    new Date(at).toISOString(),
  ]);
  return power;
}

/** A defence keeps its power for every battle to come, so only what he owns can stand in it. */
export async function assertOwnsPower(tx: Queryable, kingdomId: string, power: PowerId): Promise<void> {
  if (!ownsPower(await corridor(tx, kingdomId, power))) throw new ApiError(409, 'power_locked');
}
