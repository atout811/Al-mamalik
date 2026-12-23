import { sendNotification, setVapidDetails } from 'web-push';
import type { PushKind, PushLevel, UtcMillis } from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { planPushes, type OutgoingPush, type PushData, type WaitingPush } from './pushPlan.ts';

const MAX_ATTEMPTS = 5;
/** How long one "the game is open" report counts. The client reports every 30 s while visible. */
export const PRESENCE_TTL_MS = 75_000;

export interface PushPayload {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  /** Same tag: takes the older notification's place instead of adding another. */
  readonly tag?: string;
  /** False: the phone may deliver it a little later to save battery. */
  readonly urgent?: boolean;
}

/** A notification to queue. `kind` decides when, whether and with what it is sent (`PUSH_RULES`). */
export interface QueuedPush {
  readonly kind: PushKind;
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly data?: PushData;
  /** Pointless after this moment, so a push still waiting then is dropped. */
  readonly expiresAt?: UtcMillis;
}

export interface SubscriptionInput {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly userAgent?: string | undefined;
}

/** Sends one push. Resolves on success; rejects with `statusCode` 404/410 when the subscription is gone. */
export type PushSender = (
  sub: { endpoint: string; p256dh: string; auth: string },
  payload: PushPayload,
) => Promise<void>;

export function webPushSender(vapid: { subject: string; publicKey: string; privateKey: string }): PushSender {
  setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  return async (sub, { urgent = true, ...payload }) => {
    await sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      {
        TTL: 60 * 60 * 12,
        urgency: urgent ? 'high' : 'normal',
        // A phone that was off gets only the newest of these.
        ...(payload.tag ? { topic: payload.tag } : {}),
      },
    );
  };
}

/** Saves a device. The same endpoint re-subscribing (or another player on the same browser) takes over the row. */
export async function saveSubscription(db: Db, playerId: string, sub: SubscriptionInput): Promise<void> {
  await db.query(
    `insert into push_subscriptions (player_id, endpoint, p256dh, auth, user_agent)
     values ($1, $2, $3, $4, $5)
     on conflict (endpoint) do update
       set player_id = excluded.player_id, p256dh = excluded.p256dh, auth = excluded.auth,
           user_agent = excluded.user_agent`,
    [playerId, sub.endpoint, sub.p256dh, sub.auth, sub.userAgent ?? null],
  );
}

export async function deleteSubscription(db: Db, playerId: string, endpoint: string): Promise<void> {
  await db.query('delete from push_subscriptions where player_id = $1 and endpoint = $2', [
    playerId,
    endpoint,
  ]);
}

/**
 * Records that the player has the game open on screen (or just hid/closed it). Opening it also settles everything
 * that was waiting: the game itself shows it.
 */
export async function setPresence(db: Db, playerId: string, active: boolean, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.query('update players set app_active_until = $2, app_seen_at = $3 where id = $1', [
    playerId,
    active ? new Date(now.getTime() + PRESENCE_TTL_MS).toISOString() : null,
    at,
  ]);
  if (active)
    await db.query(
      `update push_outbox set sent_at = $2, last_error = 'in_app' where player_id = $1 and sent_at is null`,
      [playerId, at],
    );
}

export async function readPushLevel(db: Queryable, playerId: string): Promise<PushLevel> {
  const [row] = await db.query<{ push_level: PushLevel }>('select push_level from players where id = $1', [
    playerId,
  ]);
  return row?.push_level ?? 'important';
}

export async function setPushLevel(db: Db, playerId: string, level: PushLevel): Promise<void> {
  await db.query('update players set push_level = $2 where id = $1', [playerId, level]);
}

/** Queues a notification. Call it inside the same transaction as the change it announces. */
export async function enqueuePush(tx: Queryable, playerId: string, push: QueuedPush): Promise<void> {
  await tx.query(
    `insert into push_outbox (player_id, kind, title, body, url, data, expires_at)
     values ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
    [
      playerId,
      push.kind,
      push.title,
      push.body,
      push.url,
      JSON.stringify(push.data ?? {}),
      push.expiresAt === undefined ? null : new Date(push.expiresAt).toISOString(),
    ],
  );
}

const BUSY_SQL = `select k.id from kingdoms k join seasons s on s.id = k.season_id
  where k.id = any($1::uuid[]) and (s.status = 'ended'
    or exists (select 1 from build_queue q where q.kingdom_id = k.id and q.status in ('queued', 'in_progress'))
    or exists (select 1 from training_queue q where q.kingdom_id = k.id and q.status in ('queued', 'in_progress')))`;

/** Queues "everything is finished" once nothing is left to build or train. Call it after an order finished. */
export async function enqueueIdle(tx: Queryable, playerId: string, kingdomId: string): Promise<void> {
  if ((await tx.query(BUSY_SQL, [[kingdomId]])).length) return;
  await enqueuePush(tx, playerId, {
    kind: 'idle',
    title: 'البنا والتدريب خلصوا',
    body: 'مفيش حاجة شغالة في مملكتك دلوقتي. ادخل ادّي أوامر جديدة',
    url: '/',
    data: { kingdomId },
  });
}

interface OutboxRow {
  id: string;
  player_id: string;
  in_app: boolean;
  push_level: PushLevel;
  app_seen_at: Date | null;
  kind: PushKind;
  title: string;
  body: string;
  url: string;
  data: PushData;
  expires_at: Date | null;
}

const isGone = (err: unknown) => {
  const code = (err as { statusCode?: unknown }).statusCode;
  return code === 404 || code === 410;
};

/**
 * Sends what is due to all of each player's devices. `planPushes` groups the waiting rows, leaves some for later and
 * skips some for good. A dead device (404/410) is removed. A message is done once at least one device took it, or the
 * player has no devices. If every device failed for another reason it is retried, up to MAX_ATTEMPTS. Returns how
 * many notifications were sent. A player who has the game open right now gets nothing: they see the change in the
 * game itself. A done row with no `last_error` really reached a device; otherwise `last_error` says why it did not.
 */
export async function drainPushOutbox(db: Db, send: PushSender, now: Date): Promise<number> {
  const at = now.toISOString();
  const rows = await db.query<OutboxRow>(
    `select o.id, o.player_id, o.kind, o.title, o.body, o.url, o.data, o.expires_at, p.push_level, p.app_seen_at,
            coalesce(p.app_active_until > $2, false) as in_app
       from push_outbox o join players p on p.id = o.player_id
      where o.sent_at is null and o.attempts < $1 order by o.id`,
    [MAX_ATTEMPTS, at],
  );
  const players = new Map<string, OutboxRow[]>();
  for (const row of rows) players.set(row.player_id, [...(players.get(row.player_id) ?? []), row]);
  const settle = (ids: readonly string[], reason: string) =>
    db.query('update push_outbox set sent_at = $2, last_error = $3 where id = any($1::bigint[])', [
      ids,
      at,
      reason,
    ]);

  let sent = 0;
  for (const [playerId, own] of players) {
    const [first] = own;
    if (!first) continue;
    const ids = own.map((r) => r.id);
    if (first.in_app) {
      await settle(ids, 'in_app');
      continue;
    }
    const devices = await db.query<Device>(
      'select id, endpoint, p256dh, auth from push_subscriptions where player_id = $1',
      [playerId],
    );
    if (!devices.length) {
      await settle(ids, 'no_device');
      continue;
    }
    const plan = await planFor(db, first, own, now);
    for (const { id, reason } of plan.skip) await settle([id], reason);
    for (const message of plan.send) if (await deliver(db, send, devices, message, at)) sent += 1;
  }
  return sent;
}

interface Device {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

async function planFor(db: Db, player: OutboxRow, rows: readonly OutboxRow[], now: Date) {
  const recent = new Date(now.getTime() - 24 * 3_600_000);
  const last = await db.query<{ kind: PushKind; at: Date }>(
    `select kind, max(sent_at) as at from push_outbox
      where player_id = $1 and sent_at > $2 and last_error is null group by kind`,
    [player.player_id, recent.toISOString()],
  );
  const since = player.app_seen_at && player.app_seen_at > recent ? player.app_seen_at : recent;
  const battles = await db.query<{ won: boolean }>(
    `select coalesce((data->>'won')::boolean, false) as won from push_outbox
      where player_id = $1 and kind = 'battle' and sent_at > $2 and last_error is null order by id`,
    [player.player_id, since.toISOString()],
  );
  const kingdoms = rows.flatMap((r) => (r.kind === 'idle' && r.data.kingdomId ? [r.data.kingdomId] : []));
  const busy = kingdoms.length ? await db.query<{ id: string }>(BUSY_SQL, [kingdoms]) : [];
  return planPushes(
    rows.map((r): WaitingPush => ({
      id: r.id,
      kind: r.kind,
      title: r.title,
      body: r.body,
      url: r.url,
      data: r.data,
      expiresAt: r.expires_at?.getTime() ?? null,
    })),
    {
      now: now.getTime(),
      level: player.push_level,
      lastSent: Object.fromEntries(last.map((r) => [r.kind, r.at.getTime()])),
      unseenBattles: battles.map((b) => b.won),
      busyKingdoms: new Set(busy.map((b) => b.id)),
    },
  );
}

/** True when at least one device took it. */
async function deliver(
  db: Db,
  send: PushSender,
  devices: readonly Device[],
  { ids, ...payload }: OutgoingPush,
  at: string,
): Promise<boolean> {
  let delivered = false;
  let lastError: string | null = null;
  for (const device of devices) {
    try {
      await send(device, payload);
      delivered = true;
    } catch (err) {
      if (isGone(err)) await db.query('delete from push_subscriptions where id = $1', [device.id]);
      else lastError = err instanceof Error ? err.message : String(err);
    }
  }
  // Every device that failed was either removed (gone) or hit a temporary error, which is tried again.
  const done = delivered || lastError === null;
  await db.query(
    `update push_outbox set sent_at = $2, attempts = attempts + 1, last_error = $3 where id = any($1::bigint[])`,
    [ids, done ? at : null, delivered ? null : (lastError ?? 'no_device')],
  );
  return delivered;
}
