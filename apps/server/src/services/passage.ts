import type { Queryable } from '../db.ts';

/** Transit is directional. Do not let a grant turn its owner's other regions into an attack corridor against them. */
export async function passageOwners(
  db: Queryable,
  season: string,
  traveler: string,
  purpose: 'offensive' | 'defensive',
  now: number,
) {
  const rows = await db.query<{ id: string }>(
    `select recipient_id as id from diplomatic_agreements
      where season_id=$1 and proposer_id=$2 and status='active' and ends_at>$3
        and terms->>'kind'='passage' and terms->>'purpose' in ('all',$4)
    union select case when proposer_id=$2 then recipient_id else proposer_id end as id
      from treaties where season_id=$1 and $2 in (proposer_id,recipient_id)
        and kind='full' and status='active' and ends_at>$3`,
    [season, traveler, new Date(now).toISOString(), purpose],
  );
  return rows.map((row) => row.id);
}

/** Owners whose land and borders this traveler sees: any running passage, whatever its purpose. One way only. */
export async function passageSightOwners(db: Queryable, season: string, traveler: string, now: number) {
  const rows = await db.query<{ id: string }>(
    `select distinct recipient_id as id from diplomatic_agreements
      where season_id=$1 and proposer_id=$2 and status='active' and ends_at>$3 and terms->>'kind'='passage'`,
    [season, traveler, new Date(now).toISOString()],
  );
  return rows.map((row) => row.id);
}
