/** The characters' skills of a kingdom (`BAL-02`, seasons with `config.skills`): reading them, and picking one. */
import {
  isV6Unit,
  pickSkill,
  picksOf,
  seasonHasSkills,
  skillsOf,
  type PickSkillCommand,
  type SkillId,
  type SkillPicks,
  type Skills,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { lockCommandSeason } from './seasonCommand.ts';
import { readUnitLevels } from './unitLevels.ts';

/** Null: this season has none. */
export async function readSkillPicks(q: Queryable, kingdomId: string): Promise<SkillPicks[] | null> {
  const [season] = await q.query<{ config: unknown }>(
    'select s.config from kingdoms k join seasons s on s.id = k.season_id where k.id = $1',
    [kingdomId],
  );
  if (!seasonHasSkills(season?.config)) return null;
  const rows = await q.query<{ unit_type: string; picks: (SkillId | null)[]; changes: number }>(
    'select unit_type, picks, changes from kingdom_skills where kingdom_id = $1 order by unit_type',
    [kingdomId],
  );
  return rows.flatMap((r) =>
    isV6Unit(r.unit_type) ? [{ unit: r.unit_type, picks: r.picks, changes: r.changes }] : [],
  );
}

/** As its soldiers take them into a battle. */
export const readSkills = async (q: Queryable, kingdomId: string): Promise<Skills> =>
  skillsOf((await readSkillPicks(q, kingdomId)) ?? []);

/** A battle that is already open keeps what its soldiers knew. */
export async function orderSkill(
  db: Db,
  kingdomId: string,
  cmd: PickSkillCommand,
  now: UtcMillis,
): Promise<{ skills: SkillPicks[] }> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now, cmd.unit);
    await tx.query('select id from kingdoms where id = $1 for update', [kingdomId]);
    const all = await readSkillPicks(tx, kingdomId);
    if (!all) throw new ApiError(409, 'skill_closed');
    const level = (await readUnitLevels(tx, kingdomId))[cmd.unit];
    const got = pickSkill(picksOf(all, cmd.unit), level, cmd.slot, cmd.skill);
    if (!got.ok) throw new ApiError(409, got.error);
    await tx.query(
      `insert into kingdom_skills (kingdom_id, unit_type, picks, changes, updated_at) values ($1, $2, $3::jsonb, $4, $5)
       on conflict (kingdom_id, unit_type) do update
         set picks = excluded.picks, changes = excluded.changes, updated_at = excluded.updated_at`,
      [kingdomId, cmd.unit, JSON.stringify(got.picks.picks), got.picks.changes, new Date(now).toISOString()],
    );
    return { skills: [...all.filter((p) => p.unit !== cmd.unit), got.picks] };
  });
}
