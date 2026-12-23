/** Combat V6 season numbers for the bot runs: battle mix, walkovers, score spread, objective share, lead changes. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { SCORE_V6 } from '@mamalik/shared';
import type { Db } from '../../../server/src/db.ts';
import { rankingV6 } from '../../../server/src/services/scoreV6.ts';

export interface V6Day {
  day: number;
  leader: string;
  points: number[];
}

/** Read once per game day: who leads, and everyone's points. */
export async function v6DayRow(db: Db, seasonId: string, day: number, at: number): Promise<V6Day> {
  const rows = await rankingV6(db, seasonId, at);
  return { day, leader: rows[0]?.name ?? '', points: rows.map((r) => r.points) };
}

/** How often each buff, trap and preparation was brought to a battle between players, and who won it. */
async function kitLines(db: Db, seasonId: string): Promise<string[]> {
  const rows = await db.query<{ kit: Record<string, unknown>; winner: string; sprung: boolean }>(
    `select b.log->'kit' as kit, b.result as winner,
       (b.log->'events') @> '[{"kind":"kittrap"}]' as sprung
     from battles b where b.season_id = $1 and b.kind = 'march' and b.defender_kingdom_id is not null
       and b.log->'kit' is not null`,
    [seasonId],
  );
  if (!rows.length) return [];
  const by = new Map<string, { n: number; won: number }>();
  for (const r of rows) {
    const ambush = r.kit.ambush as { unit: string } | undefined;
    const trap = r.kit.trap as { id: string } | undefined;
    for (const key of [
      `buff ${String(r.kit.attackerBuff)}`,
      `against ${String(r.kit.defenderBuff)}`,
      `prep ${ambush ? `ambush ${ambush.unit}` : String(r.kit.attackerPrep ?? 'none')}`,
      `trap ${trap?.id ?? 'none'}${trap && !r.sprung ? ' (untouched)' : ''}`,
    ]) {
      const c = by.get(key) ?? { n: 0, won: 0 };
      by.set(key, { n: c.n + 1, won: c.won + (r.winner === 'attacker' ? 1 : 0) });
    }
  }
  return [
    `  kit (attacker wins): ${[...by]
      .sort()
      .map(([k, c]) => `${k} ${c.won}/${c.n}`)
      .join(', ')}`,
  ];
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Who fought over and was paid for the scoring places (landmarks, or the old 3-star key sites). */
async function placeLines(db: Db, seasonId: string): Promise<string[]> {
  const paid = await db.query<{ kind: string; name: string; nights: number }>(
    `select coalesce(l.kind, 'key site') as kind, k.name, count(*)::int as nights
     from score_events e join kingdoms k on k.id = e.kingdom_id
     left join season_landmarks l on l.region_id::text = e.ref
     where e.season_id = $1 and e.slot = 'key_hold' group by 1, 2 order by 1, 3 desc, 2`,
    [seasonId],
  );
  const fights = await db.query<{ kind: string; name: string; n: number; vs: number; taken: number }>(
    `select l.kind, r.name, count(b.id)::int as n, count(b.defender_kingdom_id)::int as vs,
       count(*) filter (where b.effect->>'occupied' = 'true')::int as taken
     from season_landmarks l join regions r on r.id = l.region_id
     left join battles b on b.region_id = l.region_id and b.kind = 'march'
     where l.season_id = $1 group by 1, 2 order by 1, 2`,
    [seasonId],
  );
  return [
    `  nights paid: ${paid.map((p) => `${p.kind}:${p.name} x${p.nights}`).join(', ') || 'none'}`,
    ...(fights.length
      ? [
          `  landmark battles: ${fights.map((f) => `${f.kind} ${f.n} (vs players ${f.vs}, taken ${f.taken})`).join(', ')}`,
        ]
      : []),
  ];
}

export async function renderV6(
  db: Db,
  seasonId: string,
  seed: string,
  days: number,
  players: number,
  v6Days: V6Day[],
  endAt: number,
  outDir: string,
): Promise<string> {
  const battles = await db.query<{
    day: number;
    result: string;
    goal: string;
    effect: Record<string, unknown> | null;
    defender: string | null;
  }>(
    `select floor(extract(epoch from (b.fought_at - s.starts_at)) / 86400)::int + 1 as day, b.result, b.goal, b.effect,
            b.defender_kingdom_id as defender
     from battles b join seasons s on s.id = b.season_id where b.season_id = $1 and b.kind = 'march'`,
    [seasonId],
  );
  const [walk] = await db.query<{ n: number }>(
    `select count(*)::int as n from inbox_items i join kingdoms k on k.id = i.kingdom_id
     where k.season_id = $1 and i.kind = 'battle' and i.data->>'battleId' is null and i.data->>'role' = 'attacker'`,
    [seasonId],
  );
  const vsPlayers = battles.filter((b) => b.defender);
  const occupied = battles.filter((b) => b.effect?.['occupied']).length;
  const coreLoot = battles.filter((b) => b.effect?.['core'] && !b.effect?.['lootShielded']).length;
  const shielded = battles.filter((b) => b.effect?.['lootShielded']).length;
  const atkWins = battles.filter((b) => b.result === 'attacker').length;
  const ranking = await rankingV6(db, seasonId, endAt);
  const pts = ranking.map((r) => r.points);
  const land = ranking.map((r) => Math.round(SCORE_V6.landFactor * Math.sqrt(r.regions)));
  const [ledger] = await db.query<{ n: number | null }>(
    `select sum(points)::int as n from score_events where season_id = $1 and awarded_at <= $2`,
    [seasonId, new Date(endAt).toISOString()],
  );
  const capital = SCORE_V6.independentCapital * players;
  const objective = ledger?.n ?? 0;
  const landTotal = sum(land);
  const slots = await db.query<{ slot: string; n: number; pts: number }>(
    `select slot, count(*)::int as n, sum(points)::int as pts from score_events where season_id = $1 group by 1 order by 1`,
    [seasonId],
  );
  let changes = 0;
  for (let i = 1; i < v6Days.length; i++) if (v6Days[i]?.leader !== v6Days[i - 1]?.leader) changes++;
  const perDay = battles.length / Math.max(1, days);
  const out = [
    `V6 season (seed ${seed}, ${players} players, ${days} days)`,
    `  battles: ${battles.length} (${perDay.toFixed(2)}/day), vs players ${vsPlayers.length}, attacker wins ${atkWins}`,
    `  occupations ${occupied}, core loots ${coreLoot}, loot shielded ${shielded}, walkovers ${walk?.n ?? 0}`,
    `  day-${days} points ${ranking.map((r) => `${r.name}:${r.points}(${r.regions}r)`).join(' ')}`,
    `  spread first/last: ${pts[0] ?? 0} vs ${pts[pts.length - 1] ?? 0}`,
    `  points share: land ${landTotal}, capital ${capital}, objectives ${objective} (objectives = ${Math.round((100 * objective) / Math.max(1, landTotal + capital + objective))}% of all, ${Math.round((100 * objective) / Math.max(1, landTotal))}% of land)`,
    `  objective ledger by slot: ${slots.map((x) => `${x.slot} x${x.n}=${x.pts}`).join(', ')}`,
    `  lead changes: ${changes}; leaders by day: ${v6Days.map((d) => d.leader.replace('bot', '')).join(',')}`,
    `  battles per day: ${Array.from({ length: days }, (_, i) => battles.filter((b) => b.day === i + 1).length).join(',')}`,
    ...(await placeLines(db, seasonId)),
    ...(await kitLines(db, seasonId)),
  ].join('\n');
  const [sample] = await db.query<{ body: string }>(
    `select body from chronicle_entries where season_id = $1 and kind = 'daily'
     order by (jsonb_array_length(coalesce(data->'walkovers', '[]'::jsonb)) + jsonb_array_length(data->'battles')) desc, day limit 1`,
    [seasonId],
  );
  mkdirSync(outDir, { recursive: true });
  writeFileSync(`${outDir}/v6.txt`, out + '\n');
  writeFileSync(`${outDir}/v6-journal-sample.txt`, (sample?.body ?? '') + '\n');
  return out;
}
