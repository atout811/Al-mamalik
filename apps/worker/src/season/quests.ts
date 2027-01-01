/** What a bot does with its tries, its expedition, the corridors and its characters' skills, through the API like a player. */
import {
  EXPEDITION,
  SKILL_PICKS,
  UNIT_SKILLS,
  V6_UNITS,
  corridor,
  den,
  picksOf,
  toLocal,
  type CampEnd,
  type CampOpening,
  type CorridorOpening,
  type SeasonMapView,
} from '@mamalik/shared';
import type { Db } from '../../../server/src/db.ts';
import { call, getMap, type Bot, type Ctx } from './bots.ts';

const ARMY = den.share(den.SQUADS, 100);

/** Dearest first: the strong camp, then two tries, then one. An average hand that looks before it strikes. */
async function camps(ctx: Ctx, bot: Bot, first: SeasonMapView): Promise<void> {
  let view = first.camps;
  for (let i = 0; i < 12 && view; i++) {
    const { amount } = view.tries;
    const camp = [...view.camps]
      .sort((a, b) => b.tries - a.tries)
      .find((c) => c.backAt === null && c.tries <= amount);
    if (!camp) return;
    const open = await call(ctx, bot, 'POST', 'camps/start', {
      slot: camp.slot,
      goal: camp.goal,
      army: ARMY,
    });
    if (!open.ok) return;
    const o = open.body as unknown as CampOpening;
    const { orders } = den.lead(o.setup, o.seed, den.HANDS.average, den.reads);
    const end = await call(ctx, bot, 'POST', 'camps/finish', { fightId: o.fightId, orders });
    if (!end.ok || (end.body as unknown as CampEnd).paid === undefined) return;
    view = (await getMap(ctx, bot)).camps;
  }
}

/** Three kingdoms of five walk a corridor, each its own, before they spend what is left on camps. */
async function walk(ctx: Ctx, bot: Bot, map: SeasonMapView): Promise<void> {
  if (!map.corridorNow || bot.index % 5 > 2) return;
  const { walks } = map.corridorNow;
  const power = walks[bot.index % walks.length];
  if (!power) return;
  for (let now: SeasonMapView = map, i = 0; i < 5; i++) {
    const tries = now.camps?.tries.amount ?? 0;
    const doors = (now.corridorNow?.doors ?? []).filter((d) => d.power === power && d.tries <= tries);
    const door = doors[Math.floor(bot.rng() * doors.length)];
    const stage = now.corridors?.find((c) => c.power === power)?.stage;
    if (!door || stage === undefined) return;
    const begun = await call(ctx, bot, 'POST', 'corridors/start', {
      power,
      stage,
      door: door.kind,
      army: ARMY,
    });
    if (!begun.ok) return;
    const o = begun.body as unknown as CorridorOpening;
    const { orders } = corridor.lead(o.setup, o.seed, corridor.PLAYERS.average, 'watches', bot.rng);
    if (!(await call(ctx, bot, 'POST', 'corridors/finish', { fightId: o.fightId, orders })).ok) return;
    now = await getMap(ctx, bot);
  }
}

/** A place that is open and empty is filled at once, with any of those that are left. */
async function learn(ctx: Ctx, bot: Bot, map: SeasonMapView): Promise<void> {
  if (!map.skills) return;
  const levels = (await call(ctx, bot, 'GET', 'units/levels', undefined)).body as unknown as {
    levels: Record<string, number>;
  };
  for (const unit of V6_UNITS) {
    const has = [...picksOf(map.skills, unit).picks];
    for (const [slot, need] of SKILL_PICKS.opensAt.entries()) {
      const left = (UNIT_SKILLS[unit] ?? []).filter((s) => !has.includes(s));
      const skill = left[Math.floor(bot.rng() * left.length)];
      if (has[slot] || !skill || (levels.levels[unit] ?? 1) < need) continue;
      if ((await call(ctx, bot, 'POST', 'units/skill', { unit, slot, skill })).ok) has[slot] = skill;
    }
  }
}
export async function quests(ctx: Ctx, bot: Bot): Promise<void> {
  const map = await getMap(ctx, bot);
  await learn(ctx, bot, map);
  await walk(ctx, bot, map);
  if (!map.camps) return;
  for (const c of map.chests ?? []) await call(ctx, bot, 'POST', `chests/${c.id}/open`, {});
  await camps(ctx, bot, map.corridorNow ? await getMap(ctx, bot) : map);
  // They leave on the last look of the day, as the evening players would do it.
  if (
    map.expedition &&
    !map.expedition.away &&
    map.expedition.nextAt === null &&
    toLocal(ctx.now()).hour >= 20
  ) {
    const [home] = map.regions
      .filter((r) => r.ownerId === bot.kingdomId)
      .map((r) => ({
        id: r.id,
        n: Object.values(r.garrison ?? {}).reduce((n: number, x) => n + (x ?? 0), 0),
      }))
      .sort((a, b) => b.n - a.n);
    const { safe, risky } = EXPEDITION.roads;
    const road = !home || home.n < safe.soldiers ? null : home.n >= risky.soldiers * 2 ? 'risky' : 'safe';
    if (home && road) await call(ctx, bot, 'POST', 'expedition', { regionId: home.id, road });
  }
}

const rows = (r: readonly Record<string, unknown>[]) =>
  r
    .map((x) =>
      Object.entries(x)
        .map(([k, v]) => `${k} ${String(v)}`)
        .join(', '),
    )
    .join('\n  ');

/** How far the corridors were walked, what the skills are, and how often a power was in a battle. */
export async function printPowers(db: Db, seasonId: string): Promise<void> {
  const of = 'kingdom_id in (select id from kingdoms where season_id = $1)';
  const walked = await db.query<Record<string, unknown>>(
    `select stage, count(*)::int as fights, round(100.0 * count(*) filter (where (result->'result'->>'won')::boolean) / count(*))::int as "won%",
       round(avg(tries), 1) as tries from corridor_fights where ${of} and status = 'done' group by 1 order by 1`,
    [seasonId],
  );
  const own = await db.query<Record<string, unknown>>(
    `select stage, count(*)::int as kingdoms, min(won_at)::text as first_won from kingdom_corridors where ${of} group by 1 order by 1`,
    [seasonId],
  );
  const picks = await db.query<Record<string, unknown>>(
    `select picks::text as picks, count(*)::int as kingdoms from kingdom_skills where ${of} group by 1 order by 2 desc`,
    [seasonId],
  );
  const used = await db.query<Record<string, unknown>>(
    `select coalesce(log->'setup'->'attack'->'power'#>>'{}', 'none') as power, count(*)::int as battles,
       round(100.0 * count(*) filter (where result = 'attacker') / count(*))::int as "attacker%"
     from battles where season_id = $1 and log->'setup'->'attack' is not null group by 1 order by 1`,
    [seasonId],
  );
  console.log(
    `Corridor:\n  ${rows(walked)}\nReached:\n  ${rows(own)}\nSkills:\n  ${rows(picks)}\nAttacker's power:\n  ${rows(used)}`,
  );
}

/** Camps by kind, what every kingdom earned with them, and the expeditions. */
export async function printQuests(db: Db, seasonId: string, days: number): Promise<void> {
  const of = 'kingdom_id in (select id from kingdoms where season_id = $1)';
  const total = (c: string) => `(select coalesce(sum(v.value::numeric), 0) from jsonb_each_text(${c}) v)`;
  const kinds = await db.query<Record<string, unknown>>(
    `select kind, goal, count(*)::int as fights, round(100.0 * count(*) filter (where status = 'won') / count(*))::int as "won%"
     from camp_fights where ${of} and status <> 'open' group by 1, 2 order by 1, 2`,
    [seasonId],
  );
  const each = await db.query<Record<string, unknown>>(
    `select row_number() over (order by sum(tries) desc)::int as kingdom, sum(tries)::int as tries,
       round(sum(${total("result->'paid'")}) / $2)::int as "camps/day"
     from camp_fights where ${of} and status <> 'open' group by kingdom_id order by 2 desc`,
    [seasonId, days],
  );
  const chests = await db.query<Record<string, unknown>>(
    `select split_part(source, ':', 1) as chest, count(*)::int as n, count(*) filter (where opened_at is not null)::int as opened
     from chests where ${of} group by 1 order by 1`,
    [seasonId],
  );
  const trips = await db.query<Record<string, unknown>>(
    `select road, find, count(*)::int as n, round(avg(${total('pays')}))::int as paid
     from expeditions where ${of} group by 1, 2 order by 1, 2`,
    [seasonId],
  );
  console.log(
    `Camps:\n  ${rows(kinds)}\nEach kingdom:\n  ${rows(each)}\nChests:\n  ${rows(chests)}\nExpeditions:\n  ${rows(trips)}`,
  );
}
