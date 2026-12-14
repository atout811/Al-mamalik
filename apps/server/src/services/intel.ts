import type { Db } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { findActivePact } from './politics.ts';

export async function shareScout(db: Db, sender: string, recipient: string, region: string, now: number) {
  await db.transaction(async (tx) => {
    const season = await lockCommandSeason(tx, sender, now);
    if (!(await findActivePact(tx, season, sender, recipient, now))) throw new ApiError(403, 'forbidden');
    const [source] = await tx.query<{ scouted_at: Date; report: unknown }>(
      'select scouted_at, report from scouting_reports where kingdom_id=$1 and region_id=$2 and season_id=$3',
      [sender, region, season],
    );
    if (!source) throw new ApiError(404, 'not_found');
    await tx.query(
      `insert into shared_scouts(kingdom_id,region_id,scouted_at,report) values($1,$2,$3,$4::jsonb)
       on conflict(kingdom_id,region_id) do update set scouted_at=excluded.scouted_at, report=excluded.report
       where shared_scouts.scouted_at < excluded.scouted_at`,
      [recipient, region, source.scouted_at.toISOString(), JSON.stringify(source.report)],
    );
  });
}
