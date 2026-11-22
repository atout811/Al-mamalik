import { rankScores, type ScoreRegion } from '@mamalik/shared';
import type { Queryable } from '../db.ts';

export async function seasonScores(db: Queryable, seasonId: string, at: number) {
  const kingdoms = await db.query<{
    id: string;
    name: string;
    overlord: string | null;
    capital: string;
    late_join_catch_up_until: Date | null;
  }>(
    'select id, name, overlord_kingdom_id as overlord, capital_region_id as capital, late_join_catch_up_until from kingdoms where season_id = $1 and capital_region_id is not null',
    [seasonId],
  );
  const regions = await db.query<{
    id: string;
    owner: string;
    terrain: ScoreRegion['terrain'];
    hasIron: boolean;
  }>(
    'select id, owner_kingdom_id as owner, terrain, has_iron as "hasIron" from regions where season_id = $1 and owner_kingdom_id is not null',
    [seasonId],
  );
  const wins = await db.query<{ k: string; n: string; bounty: string }>(
    `select winner as k, count(*) as n, count(*) filter (where leader_win) as bounty from (
       select case when result = 'attacker_won' then attacker_kingdom_id else defender_kingdom_id end as winner,
              vs_leader as leader_win
       from battles where status = 'done' and season_id = $1 and fought_at <= $2) w where winner is not null group by winner`,
    [seasonId, new Date(at).toISOString()],
  );
  const citadel = await db.query<{ k: string; points: string }>(
    'select kingdom_id as k, sum(points) as points from citadel_hours where season_id = $1 and hour_at <= $2 group by kingdom_id',
    [seasonId, new Date(at).toISOString()],
  );
  return rankScores(
    kingdoms.map((k) => ({
      kingdomId: k.id,
      name: k.name,
      isVassal: k.overlord !== null,
      vassals: kingdoms.filter((o) => o.overlord === k.id).length,
      battlesWon: Number(wins.find((w) => w.k === k.id)?.n ?? 0),
      bountyWins: Number(wins.find((w) => w.k === k.id)?.bounty ?? 0),
      citadelPoints: Number(citadel.find((c) => c.k === k.id)?.points ?? 0),
      regions: regions.filter((r) => r.owner === k.id).map((r) => ({ ...r, isCapital: r.id === k.capital })),
    })),
  ).map((row) => {
    const until = kingdoms.find((k) => k.id === row.kingdomId)?.late_join_catch_up_until?.getTime() ?? 0;
    return { ...row, catchUp: row.catchUp || until > at };
  });
}
