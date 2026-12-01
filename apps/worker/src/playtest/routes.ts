import type { buildApp } from '../../../server/src/app.ts';
import type { TokenVerifier } from '../../../server/src/auth.ts';
import { ApiError } from '../../../server/src/errors.ts';
import type { Db } from '@mamalik/server/db';
import { RESOURCE_IDS, type KingdomResources, type ResourceState } from '@mamalik/shared';
import { tick } from '../tick.ts';
import type { ClockUpdate, ClockView, createClock } from './clock.ts';
import { saveClock } from './storage.ts';

export interface Notifications {
  unread: number;
  latest: { title: string; body: string }[];
}

export interface Snapshot {
  clock: ClockView;
  season: { id: string; startsAt: number; endsAt: number };
  kingdoms: {
    name: string;
    score: number;
    rank: number;
    regions: string[];
    armySizes: number[];
    resources: KingdomResources;
  }[];
  battleCount: number;
  battles: { region: string; attacker: string; defender: string | null; result: string; at: Date }[];
  events: { type: string; status: string; count: number; next: Date; error: string | null }[];
}

export function registerPlaytestRoutes(
  app: ReturnType<typeof buildApp>,
  db: Db,
  clock: ReturnType<typeof createClock>,
  verify: TokenVerifier,
  seasonId: string,
  onShutdown?: () => void,
) {
  // Lets the round runner stop the server cleanly (closes the database and removes the lock file).
  app.post('/dev/shutdown', (_req, reply) => {
    void reply.status(202).send({ stopping: true });
    setTimeout(() => onShutdown?.(), 100);
  });

  // Last real time an agent seat (anything not sent by the scripted round runner) touched the game API.
  let lastSeatActivity = Date.now();
  app.addHook('onRequest', (req, _reply, done) => {
    if (req.headers.authorization && !req.url.startsWith('/dev/') && req.headers['x-playtest-runner'] !== '1')
      lastSeatActivity = Date.now();
    done();
  });
  app.get('/dev/activity', (_req, reply) =>
    reply.header('cache-control', 'no-store').send({ lastSeatActivity, realNow: Date.now() }),
  );
  app.get('/dev/next-event', async (_req, reply) => {
    const [row] = await db.query<{ at: Date | null }>(
      "select min(fires_at) as at from scheduled_events where season_id = $1 and status = 'pending'",
      [seasonId],
    );
    return reply
      .header('cache-control', 'no-store')
      .send({ at: row?.at ? new Date(row.at).getTime() : null });
  });
  app.get('/dev/clock', (_req, reply) => reply.header('cache-control', 'no-store').send(clock.view()));

  let pendingUpdate = Promise.resolve();
  app.post<{ Body: ClockUpdate }>(
    '/dev/clock',
    {
      schema: {
        body: {
          type: 'object',
          properties: {
            advanceHours: { type: 'number', minimum: 0 },
            speed: { type: 'number', exclusiveMinimum: 0 },
            paused: { type: 'boolean' },
          },
        },
      },
    },
    async (req) => {
      const update = pendingUpdate.then(async () => {
        const next = clock.next(req.body);
        if (!Number.isFinite(next.speed) || !Number.isFinite(new Date(next.gameOrigin).getTime())) {
          throw new ApiError(400, 'bad_request');
        }
        await saveClock(db, seasonId, next);
        clock.apply(next);
        await tick(db, clock.now(), null);
        return clock.view();
      });
      pendingUpdate = update.then(
        () => undefined,
        () => undefined,
      );
      return update;
    },
  );

  async function playerId(header: string | undefined): Promise<string> {
    if (!header?.startsWith('Bearer ')) throw new ApiError(401, 'unauthorized');
    try {
      return (await verify(header.slice(7))).id;
    } catch {
      throw new ApiError(401, 'unauthorized');
    }
  }

  app.get('/dev/notifications', async (req): Promise<Notifications> => {
    const id = await playerId(req.headers.authorization);
    const unread = `from push_outbox p where p.player_id = $1 and p.id > coalesce(
      (select through_id from local_db.notification_reads where player_id = $1), 0)`;
    const [count] = await db.query<{ count: number }>(`select count(*)::int as count ${unread}`, [id]);
    const latest = await db.query<Notifications['latest'][number]>(
      `select title, body ${unread} order by p.id desc limit 8`,
      [id],
    );
    return { unread: count?.count ?? 0, latest };
  });

  app.post('/dev/notifications/read', async (req, reply) => {
    const id = await playerId(req.headers.authorization);
    await db.query(
      `insert into local_db.notification_reads (player_id, through_id)
      select $1, coalesce(max(id), 0) from push_outbox where player_id = $1
      on conflict (player_id) do update set through_id = greatest(notification_reads.through_id, excluded.through_id)`,
      [id],
    );
    return reply.status(204).send();
  });

  /** Every battle of the season, oldest first, for round media and the summary page. */
  app.get('/dev/battles', async (_req, reply) => {
    const rows = await db.query<{
      id: string;
      region: string;
      attacker: string;
      defender: string | null;
      result: string;
      at: Date;
      siege: boolean;
    }>(
      `select b.id, r.name as region, a.name as attacker, d.name as defender, b.result, b.fought_at as at,
        false as siege
       from battles b join regions r on r.id = b.region_id join kingdoms a on a.id = b.attacker_kingdom_id
       left join kingdoms d on d.id = b.defender_kingdom_id
       where b.season_id = $1 and b.kind = 'march' order by b.fought_at`,
      [seasonId],
    );
    return reply
      .header('cache-control', 'no-store')
      .send({ battles: rows.map((b) => ({ ...b, at: new Date(b.at).getTime() })) });
  });

  app.get('/dev/snapshot', async (): Promise<Snapshot> =>
    db.transaction(async (tx) => {
      const [season] = await tx.query<{ starts_at: Date; ends_at: Date }>(
        'select starts_at, ends_at from seasons where id = $1',
        [seasonId],
      );
      if (!season) throw new Error('Playtest season is missing');
      // Score is a placeholder (regions held) until the v2 journal score (step 10).
      const rows = await tx.query<KingdomRow>(
        `select k.*,
          coalesce((select array_agg(r.name order by r.id = k.capital_region_id desc, r.name) from regions r
            where r.owner_kingdom_id = k.id), '{}') as region_names,
          coalesce((select array_agg(t.total order by t.total desc) from (select sum(u.count)::int as total
            from armies a join army_units u on u.army_id = a.id where a.kingdom_id = k.id and a.status <> 'done'
            group by a.id) t), '{}') as army_sizes
         from kingdoms k where k.season_id = $1 order by k.pick_order nulls last, k.name`,
        [seasonId],
      );
      const ranked = rows.map((k) => ({ k, score: k.region_names.length })).sort((x, y) => y.score - x.score);
      const kingdoms: Snapshot['kingdoms'] = ranked.map(({ k, score }) => ({
        name: k.name,
        score,
        rank: 1 + ranked.filter((o) => o.score > score).length,
        regions: k.region_names,
        armySizes: k.army_sizes,
        resources: resourcesOf(k),
      }));
      const [total] = await tx.query<{ count: number }>(
        "select count(*)::int as count from battles where kind = 'march' and season_id = $1",
        [seasonId],
      );
      const battles = await tx.query<Snapshot['battles'][number]>(
        `select r.name as region, a.name as attacker,
      d.name as defender, b.result, b.fought_at as at from battles b
      join regions r on r.id = b.region_id join kingdoms a on a.id = b.attacker_kingdom_id
      left join kingdoms d on d.id = b.defender_kingdom_id
      where b.season_id = $1 and b.kind = 'march' order by b.fought_at desc limit 10`,
        [seasonId],
      );
      const events = await tx.query<Snapshot['events'][number]>(
        `select type, status, count(*)::int as count,
      min(fires_at) as next, max(last_error) as error from scheduled_events
      where season_id = $1 and status in ('pending', 'failed') group by type, status order by next`,
        [seasonId],
      );
      return {
        clock: clock.view(),
        season: { id: seasonId, startsAt: season.starts_at.getTime(), endsAt: season.ends_at.getTime() },
        kingdoms,
        battleCount: total?.count ?? 0,
        battles,
        events,
      };
    }),
  );
}

type KingdomRow = {
  name: string;
  region_names: string[];
  army_sizes: number[];
  resources_updated_at: Date;
} & Record<string, unknown>;

/** v2 has no horses; the snapshot keeps the shared resource shape with horses at zero until step 4. */
function resourcesOf(k: KingdomRow): KingdomResources {
  const updatedAt = k.resources_updated_at.getTime();
  const state = (id: string): ResourceState => ({
    amount: Number(k[`${id}_amount`] ?? 0),
    ratePerHour: Number(k[`${id}_rate_per_hour`] ?? 0),
    cap: Number(k[`${id}_cap`] ?? 0),
    updatedAt,
  });
  return Object.fromEntries(RESOURCE_IDS.map((id) => [id, state(id)])) as unknown as KingdomResources;
}
