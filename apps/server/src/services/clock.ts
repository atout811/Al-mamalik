/**
 * The season clock (speed + truce switch) stored in `seasons.config` (docs/decisions.md, 2026-12-02).
 * Rules in `@mamalik/shared` are in game time; these helpers read the season's clock so callers can scale.
 */
import {
  clockOf,
  daySpeed,
  battleSimFor,
  seasonCombatV2,
  seasonCombatV3,
  seasonCombatV4,
  seasonCombatV5,
  seasonCombatV6,
  seasonSettingsFrom,
  type ClashClock,
  type SeasonClock,
  type SeasonSettings,
} from '@mamalik/shared';
import type { BattleSimConfig } from '@mamalik/shared';
import type { Queryable } from '../db.ts';

export async function seasonSettings(q: Queryable, seasonId: string): Promise<SeasonSettings> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonSettingsFrom(row?.config);
}

export async function seasonClock(q: Queryable, seasonId: string): Promise<SeasonClock> {
  return clockOf(await seasonSettings(q, seasonId));
}

/** Staged daily clash seasons only; existing scheduled marches are never reinterpreted. */
export async function seasonClashClock(
  q: Queryable,
  seasonId: string,
): Promise<(ClashClock & { endsAt: number | null }) | null> {
  const [row] = await q.query<{ config: unknown; starts_at: Date | null; ends_at: Date | null }>(
    'select config, starts_at, ends_at from seasons where id = $1',
    [seasonId],
  );
  if (
    !row?.starts_at ||
    !row.config ||
    typeof row.config !== 'object' ||
    !('dailyClash' in row.config) ||
    row.config.dailyClash !== true
  )
    return null;
  return {
    startsAt: row.starts_at.getTime(),
    speed: daySpeed(seasonSettingsFrom(row.config)),
    endsAt: row.ends_at?.getTime() ?? null,
  };
}

export async function kingdomClock(q: Queryable, kingdomId: string): Promise<SeasonClock> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return clockOf(seasonSettingsFrom(row?.config));
}

/** Does this season fight with the Combat V2 ruleset (cohesion, catapult)? Set by the room owner before the start. */
export async function seasonIsCombatV2(q: Queryable, seasonId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonCombatV2(row?.config);
}

/** Does this season fight with the Combat V3 ruleset (cavalry, abilities, synergies)? Set by the room owner before the start. */
export async function seasonIsCombatV3(q: Queryable, seasonId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonCombatV3(row?.config);
}

/** Does this season fight with the Combat V4 ruleset (continuous tactical combat)? Set by the room owner before the start. */
export async function seasonIsCombatV4(q: Queryable, seasonId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonCombatV4(row?.config);
}

/** Does this season fight with Combat V5 (free-form warfare, `sim_version` 8)? Set by the room owner before the start. */
export async function seasonIsCombatV5(q: Queryable, seasonId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonCombatV5(row?.config);
}

/** Does this season fight with Combat V6 (12v12 single fighters, kingdom-wide unit levels, `sim_version` 10)? */
export async function seasonIsCombatV6(q: Queryable, seasonId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return seasonCombatV6(row?.config);
}

/** The battle ruleset every battle of the season uses (`BATTLE_SIM` unless the season is Combat V2 or V3). */
export async function seasonBattleSim(q: Queryable, seasonId: string): Promise<BattleSimConfig> {
  const [row] = await q.query<{ config: unknown }>('select config from seasons where id = $1', [seasonId]);
  return battleSimFor(seasonCombatV2(row?.config), seasonCombatV3(row?.config));
}
