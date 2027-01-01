/** What a bot does with its tries and its expedition (ECO-03), through the API like a player. */
import {
  EXPEDITION,
  den,
  toLocal,
  type CampEnd,
  type CampOpening,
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

export async function quests(ctx: Ctx, bot: Bot): Promise<void> {
  const map = await getMap(ctx, bot);
  if (!map.camps) return;
  for (const c of map.chests ?? []) await call(ctx, bot, 'POST', `chests/${c.id}/open`, {});
  await camps(ctx, bot, map);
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
