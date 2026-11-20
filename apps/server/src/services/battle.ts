import {
  findRoute,
  marchArrival,
  simulateBattle,
  unitTotal,
  UNITS,
  type TerrainId,
  type UnitCounts,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { addUnits, refreshEconomy } from './army.ts';
import { lockKingdom } from './build.ts';
import { cleanUnits, type KingdomRow } from './kingdoms.ts';
import { enqueuePush } from './push.ts';

const iso = (t: UtcMillis) => new Date(t).toISOString();

export interface ArrivingArmy {
  readonly id: string;
  readonly units: Record<string, number>;
  readonly origin_region_id: string | null;
  readonly target_region_id: string;
  readonly target_name: string;
  readonly owner_kingdom_id: string | null;
}

/** Sends survivors of a lost battle back to where they came from. Without a route they disband. */
async function retreat(
  tx: Queryable,
  kingdom: KingdomRow,
  units: UnitCounts,
  from: string,
  to: string | null,
  at: UtcMillis,
): Promise<void> {
  if (!to || to === from || unitTotal(units) === 0) return;
  const regions = await tx.query<{ id: string; terrain: TerrainId }>(
    'select id, terrain from regions where season_id = $1',
    [kingdom.season_id],
  );
  const edges = await tx.query<{ region_a: string; region_b: string; crosses_river: boolean }>(
    'select region_a, region_b, crosses_river from region_adjacency where season_id = $1',
    [kingdom.season_id],
  );
  const route = findRoute(
    regions,
    edges.map((e) => ({ a: e.region_a, b: e.region_b, crossesRiver: e.crosses_river })),
    from,
    to,
  );
  if (!route) return;
  const arrivesAt = marchArrival(at, route.hours, units);
  const [army] = await tx.query<{ id: string }>(
    `insert into armies (season_id, kingdom_id, status, units, origin_region_id, target_region_id, path, departs_at, arrives_at)
     values ($1, $2, 'marching', $3::jsonb, $4, $5, $6::jsonb, $7, $8) returning id`,
    [
      kingdom.season_id,
      kingdom.id,
      JSON.stringify(units),
      from,
      to,
      JSON.stringify(route.path),
      iso(at),
      iso(arrivesAt),
    ],
  );
  if (!army) return;
  const [event] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, 'army_arrive', $2::jsonb, $3, $4) returning id`,
    [
      kingdom.season_id,
      JSON.stringify({ kingdomId: kingdom.id, armyId: army.id }),
      iso(arrivesAt),
      `army_arrive:${army.id}`,
    ],
  );
  await tx.query('update armies set scheduled_event_id = $2 where id = $1', [army.id, event?.id]);
}

const unitsText = (u: UnitCounts): string => {
  const parts = Object.entries(u)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([id, n]) => `${n} ${UNITS[id as keyof typeof UNITS].nameAr}`);
  return parts.length ? parts.join('، ') : 'لا أحد';
};

/**
 * A marching army reached a neutral or foreign region: run the simulator once, store the report, apply
 * casualties, and hand the region over on a win. The defence is whatever the owner has stationed there
 * (or the bandit garrison); an empty region falls without a fight.
 */
export async function resolveBattle(
  tx: Queryable,
  attacker: KingdomRow,
  army: ArrivingArmy,
  at: UtcMillis,
): Promise<void> {
  const regionId = army.target_region_id;
  const [region] = await tx.query<{ terrain: TerrainId; neutral_garrison: Record<string, number> }>(
    'select terrain, neutral_garrison from regions where id = $1 for update',
    [regionId],
  );
  if (!region) return;
  const defenderId = army.owner_kingdom_id;
  const defender = defenderId ? await lockKingdom(tx, defenderId) : undefined;

  let defenderUnits: UnitCounts;
  if (defender) {
    const [row] = await tx.query<{ units: Record<string, number> }>(
      `select units from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
      [defender.id, regionId],
    );
    defenderUnits = cleanUnits(row?.units ?? {});
  } else defenderUnits = cleanUnits(region.neutral_garrison);

  const attackerUnits = cleanUnits(army.units);
  const { result, log } = simulateBattle(
    attackerUnits,
    {},
    defenderUnits,
    { terrain: region.terrain },
    `battle:${army.id}`,
  );
  const won = result === 'attacker_won';
  // ⚠ M1: a capital cannot be taken (that needs sieges). Its garrison can still be wiped out.
  const isCapital = defender?.capital_region_id === regionId;
  const captured = won && !isCapital;

  await tx.query('delete from armies where id = $1', [army.id]);

  // Defender side: survivors stay, or the stationed army / bandit garrison is gone.
  if (defender) {
    if (unitTotal(log.defenderAfter) === 0)
      await tx.query(`delete from armies where kingdom_id = $1 and region_id = $2 and status = 'stationed'`, [
        defender.id,
        regionId,
      ]);
    else
      await tx.query(
        `update armies set units = $3::jsonb where kingdom_id = $1 and region_id = $2 and status = 'stationed'`,
        [defender.id, regionId, JSON.stringify(log.defenderAfter)],
      );
  } else {
    await tx.query('update regions set neutral_garrison = $2::jsonb where id = $1', [
      regionId,
      JSON.stringify(log.defenderAfter),
    ]);
  }

  if (won) {
    await addUnits(tx, attacker.season_id, attacker.id, regionId, log.attackerAfter);
    if (captured) {
      await tx.query('update regions set owner_kingdom_id = $2, neutral_garrison = $3::jsonb where id = $1', [
        regionId,
        attacker.id,
        '{}',
      ]);
      if (defender) {
        await tx.query('update buildings set kingdom_id = $2 where region_id = $1 and kingdom_id = $3', [
          regionId,
          attacker.id,
          defender.id,
        ]);
        await tx.query(
          `update scheduled_events set status = 'cancelled' where status = 'pending' and id in (
             select scheduled_event_id from build_queue
             where region_id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress'))`,
          [regionId, defender.id],
        );
        await tx.query(
          `update build_queue set status = 'cancelled', position = null
           where region_id = $1 and kingdom_id = $2 and status in ('queued', 'in_progress')`,
          [regionId, defender.id],
        );
      }
    }
  } else {
    await retreat(tx, attacker, log.attackerAfter, regionId, army.origin_region_id, at);
  }

  await tx.query(
    `insert into battles (season_id, region_id, attacker_kingdom_id, defender_kingdom_id, result, captured, seed, log, fought_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
    [
      attacker.season_id,
      regionId,
      attacker.id,
      defender?.id ?? null,
      result,
      captured,
      `battle:${army.id}`,
      JSON.stringify(log),
      iso(at),
    ],
  );

  await refreshEconomy(tx, attacker, at);
  if (defender) await refreshEconomy(tx, defender, at);

  const lost = (before: UnitCounts, after: UnitCounts) => unitTotal(before) - unitTotal(after);
  await enqueuePush(tx, attacker.player_id, {
    title: won ? 'نصر!' : 'هزيمة',
    body: won
      ? `${captured ? 'احتلّ جيشك' : 'انتصر جيشك في'} ${army.target_name} (خسرت ${lost(log.attackerBefore, log.attackerAfter)}؛ الباقي ${unitsText(log.attackerAfter)})`
      : `خسر جيشك المعركة في ${army.target_name}${unitTotal(log.attackerAfter) > 0 ? ' وانسحب الباقي' : ' وانمسح'}`,
    url: '/',
  });
  if (defender) {
    await enqueuePush(tx, defender.player_id, {
      title: won ? 'خسارة إقليم' : 'صدّيت الهجوم',
      body: won
        ? `${captured ? 'سقط' : 'هُزمت حاميتك في'} ${army.target_name} أمام ${attacker.name}`
        : `${army.target_name} صمدت أمام هجوم ${attacker.name} (خسرت ${lost(log.defenderBefore, log.defenderAfter)})`,
      url: '/',
    });
  }
}
