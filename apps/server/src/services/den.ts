/**
 * Bandits' dens in a season with `config.den`: how large the den of a free land is for a kingdom, and both sides as they
 * stand when it is opened. The wait at the border and the end of the battle are the assault's (`assault.ts`).
 */
import {
  den,
  denView,
  isV6Unit,
  seasonHasDens,
  type DenView,
  type Richness,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import type { FoughtDen } from './assaultHold.ts';
import { aidInBattle } from './aid.ts';
import { resolveArmyAttackV6 } from './formationsV6.ts';
import { readSkills } from './skills.ts';
import { readUnitLevels } from './unitLevels.ts';

/** Lands it took beyond the ones it began with, without `but`: held now, or with an army on its way to them. */
const LANDS_SQL = `select id from regions where owner_kingdom_id = $1
  union select a.target_region_id from armies a join regions r on r.id = a.target_region_id
    where a.kingdom_id = $1 and a.status in ('marching', 'fighting') and r.owner_kingdom_id is null`;
async function landsTaken(q: Queryable, kingdomId: string): Promise<(but: string) => number> {
  const rows = await q.query<{ id: string }>(LANDS_SQL, [kingdomId]);
  const ids = new Set(rows.map((r) => r.id));
  return (but) => Math.max(0, ids.size - (ids.has(but) ? 1 : 0) - den.DEN.held.own);
}

/** The den that stands in the way of this kingdom; null: another kind of battle waits there, or none. */
export async function denAt(
  q: Queryable,
  kingdomId: string,
  regionId: string,
  at: UtcMillis,
): Promise<DenView | null> {
  const [r] = await q.query<{ config: unknown; richness: Richness }>(
    `select s.config, r.richness from regions r join seasons s on s.id = r.season_id
     where r.id = $1 and r.owner_kingdom_id is null
       and not exists (select 1 from season_landmarks l where l.region_id = r.id)`,
    [regionId],
  );
  if (!r || !seasonHasDens(r.config)) return null;
  return denView(regionId, r.richness, (await landsTaken(q, kingdomId))(regionId), at);
}

/** The same for every free land a kingdom sees, on its map. */
export async function densInSight(
  q: Queryable,
  kingdomId: string,
  free: readonly { id: string; richness: Richness }[],
  at: UtcMillis,
): Promise<Map<string, DenView>> {
  const [marks, taken] = await Promise.all([
    q.query<{ id: string }>(
      'select region_id as id from season_landmarks where region_id = any($1::uuid[])',
      [free.map((r) => r.id)],
    ),
    landsTaken(q, kingdomId),
  ]);
  const other = new Set(marks.map((m) => m.id));
  return new Map(
    free.filter((r) => !other.has(r.id)).map((r) => [r.id, denView(r.id, r.richness, taken(r.id), at)]),
  );
}

/** Every kind of soldier as one squad, whatever formation the army has: places mean nothing here. An ally's behind them. */
export async function readDenSetup(
  tx: Queryable,
  armyId: string,
  view: DenView,
  at: UtcMillis,
): Promise<den.Setup> {
  const [army] = await tx.query<{ kingdom_id: string; leg_id: string | null }>(
    'select kingdom_id, leg_id from armies where id = $1',
    [armyId],
  );
  if (!army) throw new Error('den: army vanished');
  const { squads } = await resolveArmyAttackV6(tx, armyId, army.kingdom_id);
  const aid = await aidInBattle(tx, 'attack', army.leg_id, at);
  const ally =
    aid && isV6Unit(aid.unit)
      ? [
          {
            squad: den.DEN_SQUAD[aid.unit],
            men: aid.count,
            level: (await readUnitLevels(tx, aid.sender_id))[aid.unit] ?? 1,
            ally: true as const,
          },
        ]
      : [];
  const skills = await readSkills(tx, army.kingdom_id);
  const troops = new Map<den.Squad, den.Recruit>();
  for (const s of squads) {
    const squad = den.DEN_SQUAD[s.unit];
    troops.set(squad, {
      squad,
      men: (troops.get(squad)?.men ?? 0) + s.count,
      level: s.level,
      ...(skills[s.unit] ? { skills: skills[s.unit] } : {}),
    });
  }
  const own = den.SQUADS.flatMap((s) => troops.get(s) ?? []);
  return {
    shape: view.shape,
    size: view.size,
    troops: [...own, ...ally],
  };
}

/** The raid as the server fights it, ready for the arrival that waited for it. */
export function foughtDen(
  setup: den.Setup,
  text: string,
  seed: number,
  orders: readonly den.Order[],
): FoughtDen {
  const d = den.replay(setup, seed, orders);
  return { den: true, seed: text, setup, outcome: den.outcomeOf(d), log: den.logOf(setup, seed, orders, d) };
}
