import { liveTick, partialLog, type SiegeLog, type UtcMillis } from '@mamalik/shared';
import type { Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';

/** A battle you may watch while it runs: you are in it, or you have a pact with one side. */
export interface LiveBattleView {
  id: string;
  regionId: string;
  regionName: string;
  role: 'attacker' | 'defender' | 'ally';
  attackerName: string;
  defenderName: string | null;
  capital: boolean;
  startedAt: number;
  endsAt: number;
}

interface RunningRow {
  id: string;
  region_id: string;
  region_name: string;
  attacker_kingdom_id: string;
  defender_kingdom_id: string | null;
  owner_kingdom_id: string | null;
  attacker_name: string;
  defender_name: string | null;
  is_capital: boolean;
  started_at: Date;
  ends_at: Date;
  status: 'running' | 'done';
}

const SELECT = `select b.id, b.region_id, r.name as region_name, b.attacker_kingdom_id, b.defender_kingdom_id,
       r.owner_kingdom_id, ak.name as attacker_name, dk.name as defender_name, b.status, b.started_at, b.ends_at,
       exists(select 1 from kingdoms c where c.id = r.owner_kingdom_id and c.capital_region_id = r.id) as is_capital
     from battles b join regions r on r.id = b.region_id
       join kingdoms ak on ak.id = b.attacker_kingdom_id
       left join kingdoms dk on dk.id = b.defender_kingdom_id`;

/** How the kingdom stands to the battle: in it, allied to a side (active pact), or a stranger. */
async function roleIn(
  tx: Queryable,
  kingdomId: string,
  b: Pick<RunningRow, 'attacker_kingdom_id' | 'defender_kingdom_id' | 'owner_kingdom_id'>,
  at: UtcMillis,
): Promise<LiveBattleView['role'] | null> {
  if (b.attacker_kingdom_id === kingdomId) return 'attacker';
  if (b.defender_kingdom_id === kingdomId || b.owner_kingdom_id === kingdomId) return 'defender';
  const sides = [b.attacker_kingdom_id, b.defender_kingdom_id, b.owner_kingdom_id].filter(
    (x): x is string => !!x,
  );
  const [pact] = await tx.query(
    `select 1 from treaties where status = 'active' and accepted_at <= $2 and ends_at > $2
       and ((proposer_id = $1 and recipient_id = any($3::uuid[])) or (recipient_id = $1 and proposer_id = any($3::uuid[])))
     limit 1`,
    [kingdomId, new Date(at).toISOString(), sides],
  );
  return pact ? 'ally' : null;
}

const view = (b: RunningRow, role: LiveBattleView['role']): LiveBattleView => ({
  id: b.id,
  regionId: b.region_id,
  regionName: b.region_name,
  role,
  attackerName: b.attacker_name,
  defenderName: b.defender_name,
  capital: b.is_capital,
  startedAt: b.started_at.getTime(),
  endsAt: b.ends_at.getTime(),
});

/** Running battles this kingdom may watch (its own, and its pact partners'). */
export async function liveBattlesFor(
  tx: Queryable,
  seasonId: string,
  kingdomId: string,
  at: UtcMillis,
): Promise<LiveBattleView[]> {
  const rows = await tx.query<RunningRow>(
    `${SELECT} where b.season_id = $1 and b.status = 'running' and b.started_at <= $2 order by b.started_at, b.id`,
    [seasonId, new Date(at).toISOString()],
  );
  const out: LiveBattleView[] = [];
  for (const b of rows) {
    const role = await roleIn(tx, kingdomId, b, at);
    if (role) out.push(view(b, role));
  }
  return out;
}

export interface LiveBattleLog {
  battle: LiveBattleView & { done: boolean };
  /** The tick the clock has reached (the end tick when it is over). */
  tick: number;
  /** Up to `tick` while running (no result, no future); the whole log afterwards. */
  log: SiegeLog | (SiegeLog & { live: true });
  result?: 'attacker_won' | 'defender_won';
}

/** One battle for a watcher. Strangers get a 404, and a running battle never reveals its future or outcome. */
export async function getLiveBattle(
  tx: Queryable,
  userId: string,
  battleId: string,
  at: UtcMillis,
): Promise<LiveBattleLog> {
  const [b] = await tx.query<
    RunningRow & { log: SiegeLog; result: 'attacker_won' | 'defender_won'; season_id: string }
  >(`${SELECT.replace('select b.id,', 'select b.log, b.result, b.season_id, b.id,')} where b.id = $1`, [
    battleId,
  ]);
  if (!b?.started_at || !b.ends_at) throw new ApiError(404, 'not_found');
  const [mine] = await tx.query<{ id: string }>(
    'select id from kingdoms where season_id = $1 and player_id = $2',
    [b.season_id, userId],
  );
  const role = mine ? await roleIn(tx, mine.id, b, at) : null;
  if (!role || b.started_at.getTime() > at) throw new ApiError(404, 'not_found');
  const done = b.status === 'done' || b.ends_at.getTime() <= at;
  const battle = { ...view(b, role), done };
  if (done) return { battle, tick: b.log.endTick, log: b.log, result: b.result };
  const tick = liveTick(b.log.endTick, b.started_at.getTime(), b.ends_at.getTime(), at);
  return { battle, tick, log: partialLog(b.log, tick) };
}
