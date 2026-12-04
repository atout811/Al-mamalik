/** Daily stats, invariants and the markdown/JSON report for the bot season. */
import { ARMY_RULES } from '@mamalik/shared';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  JOURNAL_SCORE,
  rankJournalScores,
  TRAIN_UNITS,
  type SeasonMapView,
  type SimUnit,
} from '@mamalik/shared';
import type { Db } from '../../../server/src/db.ts';
import type { Bot } from './bots.ts';

const RES = ['food', 'wood', 'stone', 'iron', 'gold'] as const;

export interface DayRow {
  day: number;
  kingdoms: {
    name: string;
    personality: string;
    regions: number;
    army: number;
    stock: Record<string, { cur: number; cap: number }>;
  }[];
}

interface KRow {
  id: string;
  name: string;
  [k: string]: unknown;
}
const kingdomRows = (db: Db, seasonId: string) =>
  db.query<KRow>('select * from kingdoms where season_id = $1 order by pick_order', [seasonId]);

const armyUnits = async (db: Db, seasonId: string) =>
  db.query<{ kingdom_id: string; unit_type: string; n: number }>(
    `select a.kingdom_id, u.unit_type, sum(u.count)::int as n from army_units u join armies a on a.id = u.army_id
     where a.season_id = $1 and a.status <> 'done' group by 1, 2`,
    [seasonId],
  );
const garrisonUnits = async (db: Db, seasonId: string) =>
  db.query<{ kingdom_id: string; unit_type: string; n: number }>(
    `select r.owner_kingdom_id as kingdom_id, g.unit_type, sum(g.count)::int as n
     from garrisons g join regions r on r.id = g.region_id where r.season_id = $1 and r.owner_kingdom_id is not null group by 1, 2`,
    [seasonId],
  );

export async function collectStats(
  db: Db,
  seasonId: string,
  day: number,
  now: number,
  bots: Bot[],
  _maps: SeasonMapView[],
): Promise<DayRow> {
  const ks = await kingdomRows(db, seasonId);
  const army = [...(await armyUnits(db, seasonId)), ...(await garrisonUnits(db, seasonId))];
  const regions = await db.query<{ k: string; n: number }>(
    'select owner_kingdom_id as k, count(*)::int as n from regions where season_id = $1 and owner_kingdom_id is not null group by 1',
    [seasonId],
  );
  const elapsedOf = (k: KRow) => (now - (k.resources_updated_at as Date).getTime()) / 3_600_000;
  return {
    day,
    kingdoms: ks.map((k) => {
      const bot = bots.find((b) => b.kingdomId === k.id);
      const stock: DayRow['kingdoms'][number]['stock'] = {};
      for (const r of RES) {
        const cap = k[`${r}_cap`] as number;
        const cur = Math.min(
          cap,
          Math.max(0, (k[`${r}_amount`] as number) + (k[`${r}_rate_per_hour`] as number) * elapsedOf(k)),
        );
        stock[r] = { cur: Math.round(cur), cap: Math.round(cap) };
      }
      return {
        name: k.name,
        personality: bot?.personality ?? '?',
        regions: regions.find((r) => r.k === k.id)?.n ?? 0,
        army: army.filter((a) => a.kingdom_id === k.id).reduce((s, a) => s + a.n, 0),
        stock,
      };
    }),
  };
}

export async function checkInvariants(
  db: Db,
  seasonId: string,
  day: number,
  now: number,
  bots: Bot[],
  maps: SeasonMapView[],
): Promise<string[]> {
  const bad: string[] = [];
  const v = (m: string) => bad.push(`day ${day}: ${m}`);
  const ks = await kingdomRows(db, seasonId);
  for (const k of ks)
    for (const r of RES) {
      const amount = k[`${r}_amount`] as number;
      const cap = k[`${r}_cap`] as number;
      if (amount < -0.001) v(`${k.name} ${r} negative (${amount})`);
      if (amount > cap + 0.5) v(`${k.name} ${r} stored ${Math.round(amount)} over cap ${Math.round(cap)}`);
    }
  // Garrison and army counts: never negative, never more alive than were ever trained.
  const [neg] = await db.query<{ n: number }>(
    `select ((select count(*) from garrisons where count < 0) + (select count(*) from army_units where count < 0))::int as n`,
  );
  if (neg?.n) v(`${neg.n} negative unit rows`);
  const [trained] = await db.query<{ n: number }>(
    `select coalesce(sum(count),0)::int as n from training_queue t join kingdoms k on k.id = t.kingdom_id
     where k.season_id = $1 and t.status = 'done'`,
    [seasonId],
  );
  const alive = [...(await armyUnits(db, seasonId)), ...(await garrisonUnits(db, seasonId))].reduce(
    (s, a) => s + a.n,
    0,
  );
  if (alive > (trained?.n ?? 0)) v(`${alive} soldiers alive but only ${trained?.n} ever trained`);
  const badPositions = await db.query<{ id: string }>(
    `select a.id from armies a left join regions r on r.id = a.region_id
     where a.season_id = $1 and a.status = 'standing' and r.owner_kingdom_id is distinct from a.kingdom_id`,
    [seasonId],
  );
  for (const a of badPositions) v(`standing army ${a.id} is outside its territory`);
  const overCap = await db.query<{ kingdom_id: string }>(
    `select kingdom_id from armies where season_id = $1 and status <> 'done' and not legacy_detachment
     group by kingdom_id having count(*) > $2`,
    [seasonId, ARMY_RULES.maxArmies],
  );
  for (const k of overCap) v(`kingdom ${k.kingdom_id} exceeded the army cap`);
  // Events.
  const [stuck] = await db.query<{ n: number }>(
    `select count(*)::int as n from scheduled_events where status = 'pending' and fires_at < $1`,
    [new Date(now - 2 * 3_600_000).toISOString()],
  );
  if (stuck?.n) v(`${stuck.n} pending events overdue by more than 2h`);
  const [failed] = await db.query<{ n: number; err: string | null }>(
    `select count(*)::int as n, max(type || ': ' || coalesce(last_error, '')) as err from scheduled_events where status = 'failed'`,
  );
  if (failed?.n) v(`${failed.n} failed events (${failed.err ?? ''})`);
  const orphans = await db.query<{ type: string; n: number }>(
    `select e.type, count(*)::int as n from scheduled_events e join armies a on a.id = (e.payload->>'armyId')::uuid
     where e.status = 'pending' and e.type like 'army_%' and a.status = 'done' group by 1`,
  );
  for (const o of orphans) v(`${o.n} pending ${o.type} events for finished armies`);
  const orphans2 = await db.query<{ n: number }>(
    `select count(*)::int as n from scheduled_events e where e.status = 'pending' and e.type = 'build_complete'
     and not exists (select 1 from build_queue b where b.scheduled_event_id = e.id and b.status = 'in_progress')`,
  );
  if (orphans2[0]?.n) v(`${orphans2[0].n} pending build_complete events without a running build`);
  const orphans3 = await db.query<{ n: number }>(
    `select count(*)::int as n from scheduled_events e where e.status = 'pending' and e.type = 'train_complete'
     and not exists (select 1 from training_queue b where b.scheduled_event_id = e.id and b.status = 'in_progress')`,
  );
  if (orphans3[0]?.n) v(`${orphans3[0].n} pending train_complete events without a running batch`);
  // Battles.
  const [nolog] = await db.query<{ n: number }>(
    `select count(*)::int as n from battles where season_id = $1 and (seed is null or seed = '' or log is null or log->'summary' is null)`,
    [seasonId],
  );
  if (nolog?.n) v(`${nolog.n} battles without seed or log`);
  // Owners.
  const [foreign] = await db.query<{ n: number }>(
    `select count(*)::int as n from regions r join kingdoms k on k.id = r.owner_kingdom_id where r.season_id = $1 and k.season_id <> $1`,
    [seasonId],
  );
  if (foreign?.n) v('regions owned by a kingdom of another season');
  for (const k of ks) {
    const cap = await db.query<{ owner: string | null }>(
      'select owner_kingdom_id as owner from regions where id = $1',
      [k.capital_region_id],
    );
    if (cap[0]?.owner !== k.id) v(`${k.name}'s capital is owned by ${cap[0]?.owner ?? 'nobody'}`);
  }
  const owned = await db.query<{ k: string; n: number }>(
    'select owner_kingdom_id as k, count(*)::int as n from regions where season_id = $1 and owner_kingdom_id is not null group by 1',
    [seasonId],
  );
  for (const [i, b] of bots.entries()) {
    const shown = maps[i]?.kingdoms.find((k) => k.id === b.kingdomId)?.regionCount ?? 0;
    const real = owned.find((o) => o.k === b.kingdomId)?.n ?? 0;
    if (shown !== real) v(`${b.kingdomId.slice(0, 4)} map says ${shown} regions, DB says ${real}`);
  }
  const [dup] = await db.query<{ n: number }>(
    `select count(*)::int as n from (select region_id from region_slots group by region_id, position having count(*) > 1) x`,
  );
  if (dup?.n) v('duplicate slot rows');
  // Journal: one entry per game day so far, each with its day.
  const j = await db.query<{ day: string | null; data: { dayNumber?: number } }>(
    `select day, data from chronicle_entries where season_id = $1 and kind = 'daily' order by day`,
    [seasonId],
  );
  if (j.length < day - 1 || j.length > day) v(`${j.length} journal entries after ${day} days`);
  if (j.some((e) => !e.day || !e.data?.dayNumber)) v('a journal entry has no day');
  return bad;
}

interface ReportIn {
  db: Db;
  seasonId: string;
  bots: Bot[];
  dayRows: DayRow[];
  violations: string[];
  battleFacts: Map<string, { fort: number }>;
  players: number;
  seed: string;
  days: number;
  outDir: string;
  wallMs: number;
}

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '—');

export async function renderReport(r: ReportIn): Promise<string> {
  const { db, seasonId, bots } = r;
  const ks = await kingdomRows(db, seasonId);
  const botOf = (kid: string | null) => bots.find((b) => b.kingdomId === kid);
  const battles = await db.query<{
    id: string;
    attacker: string;
    defender: string | null;
    result: string;
    goal: string;
    terrain: string;
    effect: { occupied?: boolean; loot?: Record<string, number> } | null;
    summary: {
      attacker: { lost?: Record<string, number> };
      defender: { lost?: Record<string, number> };
      rounds: number;
      reason: string;
    };
    day: number;
  }>(
    `select b.id, b.attacker_kingdom_id as attacker, b.defender_kingdom_id as defender, b.result, b.goal, rg.terrain,
            b.effect, b.log->'summary' as summary,
            floor(extract(epoch from (b.fought_at - s.starts_at)) / 86400)::int + 1 as day
     from battles b join regions rg on rg.id = b.region_id join seasons s on s.id = b.season_id
     where b.season_id = $1 and b.kind = 'march' order by b.fought_at, b.id`,
    [seasonId],
  );
  const group = <T>(rows: T[], key: (x: T) => string) => {
    const m = new Map<string, T[]>();
    for (const x of rows) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
    return m;
  };
  const winRate = (rows: typeof battles) => ({
    n: rows.length,
    atk: rows.filter((b) => b.result === 'attacker').length,
  });
  const all = winRate(battles);
  const vsBandits = winRate(battles.filter((b) => !b.defender));
  const vsPlayers = winRate(battles.filter((b) => b.defender));
  const byTerrain = [...group(battles, (b) => b.terrain)].map(([t, rows]) => ({ t, ...winRate(rows) }));
  const byPersonality = [...group(battles, (b) => botOf(b.attacker)?.personality ?? '?')].map(
    ([p, rows]) => ({ p, ...winRate(rows) }),
  );
  const defByPersonality = [
    ...group(
      battles.filter((b) => b.defender),
      (b) => botOf(b.defender)?.personality ?? '?',
    ),
  ].map(([p, rows]) => ({
    p,
    n: rows.length,
    def: rows.filter((b) => b.result === 'defender').length,
  }));
  const fortRows = battles.filter((b) => b.defender);
  const byFort = [...group(fortRows, (b) => String(r.battleFacts.get(b.id)?.fort ?? 0))].map(([f, rows]) => ({
    f,
    n: rows.length,
    def: rows.filter((b) => b.result === 'defender').length,
  }));
  const byDay = [...group(battles, (b) => String(b.day))].map(([d, rows]) => ({
    d: Number(d),
    n: rows.length,
  }));
  const lastBattleDay = Math.max(0, ...byDay.map((x) => x.d));
  const battlesAfter5 = battles.filter((b) => b.day > 5).length;

  // Units: trained, lost, and the kill value (enemy losses) in battles they joined, by cost.
  const trained = await db.query<{ u: string; n: number }>(
    `select t.unit_type as u, sum(t.count)::int as n from training_queue t join kingdoms k on k.id = t.kingdom_id
     where k.season_id = $1 and t.status = 'done' group by 1`,
    [seasonId],
  );
  const lost: Record<string, number> = {};
  for (const b of battles)
    for (const side of [b.summary.attacker, b.summary.defender])
      for (const [u, n] of Object.entries(side?.lost ?? {})) lost[u] = (lost[u] ?? 0) + n;
  const alive = new Map<string, number>();
  for (const row of await db.query<{ u: string; n: number }>(
    `select unit_type as u, sum(n)::int as n from (
       select g.unit_type, g.count as n from garrisons g join regions rg on rg.id = g.region_id where rg.season_id = $1
       union all select u.unit_type, u.count from army_units u join armies a on a.id = u.army_id where a.season_id = $1 and a.status <> 'done') x group by 1`,
    [seasonId],
  ))
    alive.set(row.u, row.n);
  const unitTable = trained.map((t) => {
    const def = TRAIN_UNITS[t.u as SimUnit];
    const cost = Object.values(def.cost).reduce((a, n) => a + (n ?? 0), 0);
    return { u: t.u, trained: t.n, lost: lost[t.u] ?? 0, alive: alive.get(t.u) ?? 0, cost };
  });

  // Final scores.
  const finalRegions = await db.query<{ k: string; n: number; rich: number }>(
    `select owner_kingdom_id as k, count(*)::int as n, count(*) filter (where richness = 'rich')::int as rich
     from regions where season_id = $1 and owner_kingdom_id is not null group by 1`,
    [seasonId],
  );
  const wins = (kid: string) =>
    battles.filter(
      (b) =>
        (b.attacker === kid && b.result === 'attacker') || (b.defender === kid && b.result === 'defender'),
    ).length;
  const ranking = rankJournalScores(
    ks.map((k) => ({
      kingdomId: k.id,
      name: k.name,
      regions: finalRegions.find((f) => f.k === k.id)?.n ?? 0,
      richRegions: finalRegions.find((f) => f.k === k.id)?.rich ?? 0,
      battlesWon: wins(k.id),
    })),
  );
  const totalRegions = await db.query<{ n: number }>(
    'select count(*)::int as n from regions where season_id = $1',
    [seasonId],
  );
  const total = totalRegions[0]?.n ?? 1;
  const shareAt = (day: number) => {
    const row = r.dayRows.find((d) => d.day === day);
    if (!row) return 0;
    return Math.max(...row.kingdoms.map((k) => k.regions)) / total;
  };
  const journal = await db.query<{ body: string }>(
    `select body from chronicle_entries where season_id = $1 and kind = 'daily' order by day desc limit 1`,
    [seasonId],
  );

  // Resource flags: share of kingdom-days with any stock at cap (>=98%) or empty (<5%).
  const flags = RES.map((res) => {
    let n = 0;
    let capped = 0;
    let empty = 0;
    for (const d of r.dayRows)
      for (const k of d.kingdoms) {
        const s = k.stock[res];
        if (!s || s.cap === 0) continue;
        n++;
        if (s.cur >= s.cap * 0.98) capped++;
        if (s.cur < s.cap * 0.05) empty++;
      }
    return { res, capped: pct(capped, n), empty: pct(empty, n) };
  });

  const moves = bots.reduce((total, bot) => total + bot.stats.moves, 0);
  const refused: Record<string, number> = {};
  for (const b of bots)
    for (const [k, n] of Object.entries(b.stats.refused)) refused[k] = (refused[k] ?? 0) + n;
  const flagsOut: string[] = [];
  const topShare14 = shareAt(14);
  if (topShare14 > 0.5)
    flagsOut.push(`SNOWBALL: top kingdom holds ${Math.round(topShare14 * 100)}% of regions on day 14`);
  if (battlesAfter5 === 0) flagsOut.push('STALEMATE: no battles after day 5');
  else if (lastBattleDay < r.days - 7) flagsOut.push(`QUIET END: last battle on day ${lastBattleDay}`);
  for (const f of flags) {
    if (parseInt(f.capped) >= 50) flagsOut.push(`${f.res} is at cap in ${f.capped} of kingdom-days`);
    if (parseInt(f.empty) >= 50) flagsOut.push(`${f.res} is empty in ${f.empty} of kingdom-days`);
  }
  for (const t of byTerrain)
    if (t.n >= 10 && (t.atk / t.n > 0.8 || t.atk / t.n < 0.2))
      flagsOut.push(`TERRAIN ${t.t}: attacker wins ${pct(t.atk, t.n)} of ${t.n}`);
  for (const u of unitTable)
    if (u.trained > 0 && u.trained < 10) flagsOut.push(`UNIT ${u.u}: only ${u.trained} trained`);

  const json = {
    run: { players: r.players, seed: r.seed, days: r.days, wallSeconds: Math.round(r.wallMs / 1000) },
    violations: r.violations,
    flags: flagsOut,
    battles: {
      all,
      vsBandits,
      vsPlayers,
      byTerrain,
      byPersonality,
      defByPersonality,
      byFort,
      byDay,
      lastBattleDay,
    },
    units: unitTable,
    resources: flags,
    ranking,
    topShare14,
    days: r.dayRows,
    calls: bots.map((b) => ({ personality: b.personality, ...b.stats })),
    refused,
  };
  mkdirSync(r.outDir, { recursive: true });
  const tag = `p${r.players}-s${r.seed}`;
  writeFileSync(`${r.outDir}/${tag}.json`, JSON.stringify(json, null, 1));

  const md: string[] = [];
  md.push(
    `# Bot season: ${r.players} players, seed ${r.seed}, ${r.days} days (${Math.round(r.wallMs / 1000)}s)`,
  );
  md.push(
    '',
    `**Invariant violations: ${r.violations.length}**`,
    ...r.violations.slice(0, 40).map((x) => `- ${x}`),
  );
  md.push('', '## Balance flags', ...(flagsOut.length ? flagsOut.map((x) => `- ${x}`) : ['- none']));
  md.push('', '## Battles', `- total ${all.n}, attacker wins ${pct(all.atk, all.n)}`);
  md.push(
    `- vs bandits ${vsBandits.n} (attacker ${pct(vsBandits.atk, vsBandits.n)}), vs players ${vsPlayers.n} (attacker ${pct(vsPlayers.atk, vsPlayers.n)})`,
  );
  md.push(`- last battle on day ${lastBattleDay}; battles after day 5: ${battlesAfter5}`);
  md.push(
    '',
    '| terrain | battles | attacker wins |',
    '|---|---|---|',
    ...byTerrain.map((t) => `| ${t.t} | ${t.n} | ${pct(t.atk, t.n)} |`),
  );
  md.push(
    '',
    '| attacker personality | battles | wins |',
    '|---|---|---|',
    ...byPersonality.map((t) => `| ${t.p} | ${t.n} | ${pct(t.atk, t.n)} |`),
  );
  md.push(
    '',
    '| defender personality | defences | held |',
    '|---|---|---|',
    ...defByPersonality.map((t) => `| ${t.p} | ${t.n} | ${pct(t.def, t.n)} |`),
  );
  md.push(
    '',
    '| fort level of defender | battles vs players | defender held |',
    '|---|---|---|',
    ...byFort.sort((a, b) => a.f.localeCompare(b.f)).map((t) => `| ${t.f} | ${t.n} | ${pct(t.def, t.n)} |`),
  );
  md.push(
    '',
    '## Units',
    '| unit | trained | lost in battle (both sides, bandits incl.) | alive at end | cost/unit |',
    '|---|---|---|---|---|',
    ...unitTable.map((u) => `| ${u.u} | ${u.trained} | ${u.lost} | ${u.alive} | ${u.cost} |`),
  );
  md.push(
    '',
    '## Resources (share of kingdom-days at cap / empty)',
    '| res | capped | empty |',
    '|---|---|---|',
    ...flags.map((f) => `| ${f.res} | ${f.capped} | ${f.empty} |`),
  );
  md.push(
    '',
    '## Final scores',
    '| # | kingdom | personality | regions | rich | wins | points |',
    '|---|---|---|---|---|---|---|',
  );
  const scoreOf = (x: { regions: number; richRegions: number; battlesWon: number }) =>
    x.regions * JOURNAL_SCORE.region +
    x.richRegions * JOURNAL_SCORE.richRegion +
    x.battlesWon * JOURNAL_SCORE.battleWon;
  for (const [i, s] of ranking.entries()) {
    const row = s as {
      name: string;
      kingdomId: string;
      regions: number;
      richRegions: number;
      battlesWon: number;
    };
    md.push(
      `| ${i + 1} | ${row.name} | ${botOf(row.kingdomId)?.personality ?? '?'} | ${row.regions} | ${row.richRegions} | ${row.battlesWon} | ${scoreOf(row)} |`,
    );
  }
  md.push(
    '',
    '## Per day (regions / army / food cur/cap / gold cur/cap), one row per kingdom on days 1, 3, 7, 10, 14, 17, 21',
  );
  md.push(
    '| day | kingdom | type | regions | army | food | wood | iron | gold |',
    '|---|---|---|---|---|---|---|---|---|',
  );
  for (const d of r.dayRows.filter((x) => [1, 3, 7, 10, 14, 17, 21].includes(x.day)))
    for (const k of d.kingdoms)
      md.push(
        `| ${d.day} | ${k.name} | ${k.personality} | ${k.regions} | ${k.army} | ${k.stock.food?.cur}/${k.stock.food?.cap} | ${k.stock.wood?.cur}/${k.stock.wood?.cap} | ${k.stock.iron?.cur}/${k.stock.iron?.cap} | ${k.stock.gold?.cur}/${k.stock.gold?.cap} |`,
      );
  md.push(
    '',
    '## Refused commands (count)',
    ...Object.entries(refused)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([k, n]) => `- ${k}: ${n}`),
  );
  md.push('', '## Last journal', '```', journal[0]?.body ?? '(none)', '```');
  writeFileSync(`${r.outDir}/${tag}.md`, md.join('\n'));
  return [
    `season ${tag}: ${Math.round(r.wallMs / 1000)}s, moves ${moves}, battles ${all.n}, attacker wins ${pct(all.atk, all.n)}, violations ${r.violations.length}`,
    ...flagsOut.map((f) => `  flag: ${f}`),
    ...r.violations.slice(0, 8).map((v) => `  VIOLATION ${v}`),
    `report: ${r.outDir}/${tag}.md`,
  ].join('\n');
}
