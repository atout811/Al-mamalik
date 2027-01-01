/**
 * An army at a border in a season with `config.assault`: it waits for its owner, and what both sides bring is read when
 * the battle is opened. `assault.ts` plays and finishes it; the arrival in `march.ts` only knows this file.
 */
import {
  ASSAULT_SEASON,
  afterNightTruce,
  assault,
  type den,
  isV6Unit,
  seasonHasAssault,
  v6BattleTerrain,
  type TerrainId,
  type UtcMillis,
} from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { aidInBattle } from './aid.ts';
import { armyUnits, regionTroops } from './armyRoster.ts';
import { seasonClock } from './clock.ts';
import { enqueuePush } from './push.ts';
import { readSkills } from './skills.ts';
import { readUnitLevels } from './unitLevels.ts';

export const ASSAULT_EVENT = 'assault_due';
const iso = (t: UtcMillis) => new Date(t).toISOString();

export async function kingdomHasAssault(q: Queryable, kingdomId: string): Promise<boolean> {
  const [row] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  return seasonHasAssault(row?.config);
}

/** Another army stands at this region's border: whoever comes now waits until that battle is over. */
export async function assaultBusyUntil(q: Queryable, regionId: string): Promise<UtcMillis | null> {
  const [row] = await q.query<{ due_at: Date }>(
    "select due_at from assaults where region_id = $1 and status <> 'done'",
    [regionId],
  );
  return row ? row.due_at.getTime() + 1000 : null;
}

/** A battle played by hand (or by the army alone), on its way back to the arrival that waited for it. */
export type Fought = FoughtAssault | FoughtDen;
export interface FoughtDen {
  readonly den: true;
  readonly seed: string;
  readonly setup: den.Setup;
  readonly outcome: den.Outcome;
  readonly log: den.DenLog;
}
export interface FoughtAssault {
  readonly seed: string;
  readonly setup: assault.Setup;
  readonly outcome: assault.Outcome;
  readonly log: assault.AssaultLog;
}

export interface Arrived {
  readonly armyId: string;
  readonly seasonId: string;
  readonly attackerId: string;
  readonly defenderId: string | null;
  readonly region: { readonly id: string; readonly name: string };
  /** The arrival's own payload. */
  readonly arrival: Record<string, unknown>;
  readonly tripRef: string;
}

/** The army stops at the border and its owner is called. */
export async function holdAtBorder(tx: Queryable, a: Arrived, at: UtcMillis): Promise<void> {
  const [season] = await tx.query<{ ends_at: Date | null }>('select ends_at from seasons where id = $1', [
    a.seasonId,
  ]);
  const clock = await seasonClock(tx, a.seasonId);
  const waited = at + ASSAULT_SEASON.waitMs;
  const last = season?.ends_at ? season.ends_at.getTime() - ASSAULT_SEASON.beforeEndMs : Infinity;
  // Nobody is attacked at night by an army whose owner sleeps too.
  const due = Math.max(at, Math.min(clock.truce && a.defenderId ? afterNightTruce(waited) : waited, last));
  const [row] = await tx.query<{ id: string }>(
    `insert into assaults (season_id, region_id, army_id, attacker_kingdom_id, defender_kingdom_id, arrival,
       arrived_at, due_at) values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) returning id`,
    [
      a.seasonId,
      a.region.id,
      a.armyId,
      a.attackerId,
      a.defenderId,
      JSON.stringify(a.arrival),
      iso(at),
      iso(due),
    ],
  );
  if (!row) throw new Error('assault was not written');
  const [event] = await tx.query<{ id: string }>(
    `insert into scheduled_events (season_id, type, payload, fires_at, idempotency_key)
     values ($1, $2, $3, $4, $5) on conflict (idempotency_key) do nothing returning id`,
    [
      a.seasonId,
      ASSAULT_EVENT,
      JSON.stringify({
        assaultId: row.id,
        kingdomId: a.attackerId,
        ...(a.defenderId ? { otherKingdomId: a.defenderId } : {}),
      }),
      iso(due),
      `assault:${a.tripRef}`,
    ],
  );
  await tx.query("update armies set status = 'fighting', scheduled_event_id = $2 where id = $1", [
    a.armyId,
    event?.id ?? null,
  ]);
  const people = await tx.query<{ id: string; player_id: string; name: string }>(
    'select id, player_id, name from kingdoms where id = any($1::uuid[])',
    [[a.attackerId, ...(a.defenderId ? [a.defenderId] : [])]],
  );
  const attacker = people.find((p) => p.id === a.attackerId);
  const defender = people.find((p) => p.id === a.defenderId);
  if (attacker)
    await enqueuePush(tx, attacker.player_id, {
      kind: 'attack',
      title: 'جيشك وصل',
      body: `جيشك واقف على باب ${a.region.name}. ادخل اهجم بنفسك، ولو اتأخرت هيهجم لوحده`,
      url: `/?assault=${row.id}`,
      expiresAt: due,
    });
  if (defender)
    await enqueuePush(tx, defender.player_id, {
      kind: 'attack',
      title: 'جيش على بابك',
      body: `جيش ${attacker?.name ?? ''} واقف على باب ${a.region.name}. راجع دفاعك قبل ما يهجم`,
      url: '/',
      expiresAt: due,
    });
}

/** The battle's own number, out of the secret text. */
export const assaultSeed = (text: string): number => {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
};
/** Bandits keep one of the camps, the same one each time somebody comes. */
export const banditPlan = (regionId: string): assault.Plan => {
  const roll = assault.random(assaultSeed(regionId));
  const id = assault.CAMP_IDS[Math.floor(roll() * assault.CAMP_IDS.length)] ?? 'both';
  return assault.campPlan(id, roll);
};
/** What a kingdom has until its owner builds his own. */
export const FIRST_PLAN: assault.Plan = assault.CAMPS.flag;

const onlyV6 = (units: Readonly<Record<string, number | undefined>>): assault.Army =>
  Object.fromEntries(Object.entries(units).filter(([u, n]) => isV6Unit(u) && (n ?? 0) > 0));

async function allyOf(
  tx: Queryable,
  side: 'attack' | 'defence',
  id: string | null,
  at: UtcMillis,
): Promise<assault.Ally | null> {
  const aid = await aidInBattle(tx, side, id, at);
  if (!aid || !isV6Unit(aid.unit)) return null;
  const level = (await readUnitLevels(tx, aid.sender_id))[aid.unit] ?? 1;
  return { kind: aid.unit, men: aid.count, level };
}

/** Both sides as they stand now. */
export async function readSetup(
  tx: Queryable,
  armyId: string,
  regionId: string,
  at: UtcMillis,
): Promise<assault.Setup> {
  const [army] = await tx.query<{ kingdom_id: string; leg_id: string | null }>(
    'select kingdom_id, leg_id from armies where id = $1',
    [armyId],
  );
  const [region] = await tx.query<{
    owner: string | null;
    terrain: TerrainId;
    own: assault.Plan | null;
    kingdom: assault.Plan | null;
    fort: number | null;
  }>(
    `select r.owner_kingdom_id as owner, r.terrain, r.assault_plan as own, k.assault_plan as kingdom,
       (select max(level) from region_slots s where s.region_id = r.id and s.building = 'fort') as fort
     from regions r left join kingdoms k on k.id = r.owner_kingdom_id where r.id = $1`,
    [regionId],
  );
  if (!army || !region) throw new Error('assault: army or region vanished');
  const plan = region.owner ? (region.own ?? region.kingdom ?? FIRST_PLAN) : banditPlan(regionId);
  return {
    plan: assault.built(plan, region.fort ?? 0),
    terrain: v6BattleTerrain(region.terrain),
    attack: {
      army: assault.pick(onlyV6(await armyUnits(tx, armyId))),
      levels: await readUnitLevels(tx, army.kingdom_id),
      skills: await readSkills(tx, army.kingdom_id),
      ally: await allyOf(tx, 'attack', army.leg_id, at),
    },
    defence: {
      army: assault.pick(onlyV6(await regionTroops(tx, regionId))),
      levels: region.owner ? await readUnitLevels(tx, region.owner) : {},
      skills: region.owner ? await readSkills(tx, region.owner) : {},
      ally: region.owner ? await allyOf(tx, 'defence', regionId, at) : null,
    },
  };
}
