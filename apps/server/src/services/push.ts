import { sendNotification, setVapidDetails } from 'web-push';
import type { Db, Queryable } from '../db.ts';

const MAX_ATTEMPTS = 5;
/** How long one "the game is open" report counts. The client reports every 30 s while visible. */
export const PRESENCE_TTL_MS = 75_000;

export interface PushPayload {
  readonly title: string;
  readonly body: string;
  readonly url: string;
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
  return async (sub, payload) => {
    await sendNotification(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify(payload),
      { TTL: 60 * 60 * 12, urgency: 'high' },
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

/** Records that the player has the game open on screen (or just hid/closed it). */
export async function setPresence(db: Db, playerId: string, active: boolean, now: Date): Promise<void> {
  await db.query('update players set app_active_until = $2 where id = $1', [
    playerId,
    active ? new Date(now.getTime() + PRESENCE_TTL_MS).toISOString() : null,
  ]);
}

/** Queues a notification. Call it inside the same transaction as the change it announces. */
export async function enqueuePush(tx: Queryable, playerId: string, payload: PushPayload): Promise<void> {
  await tx.query('insert into push_outbox (player_id, title, body, url) values ($1, $2, $3, $4)', [
    playerId,
    payload.title,
    payload.body,
    payload.url,
  ]);
}

interface OutboxRow {
  id: string;
  player_id: string;
  in_app: boolean;
  title: string;
  body: string;
  url: string;
  attempts: number;
}

const isGone = (err: unknown) => {
  const code = (err as { statusCode?: unknown }).statusCode;
  return code === 404 || code === 410;
};

/**
 * Sends every waiting notification to all of the player's devices. A dead device (404/410) is
 * removed. A message is marked sent once at least one device took it, or the player has no devices.
 * If every device failed for another reason it is retried, up to MAX_ATTEMPTS. Returns how many were sent.
 * A player who has the game open right now gets nothing: the message is marked done (last_error 'in_app'),
 * since they see the change in the game itself.
 */
export async function drainPushOutbox(db: Db, send: PushSender, now: Date): Promise<number> {
  const rows = await db.query<OutboxRow>(
    `select o.id, o.player_id, o.title, o.body, o.url, o.attempts,
            coalesce(p.app_active_until > $2, false) as in_app
       from push_outbox o join players p on p.id = o.player_id
      where o.sent_at is null and o.attempts < $1 order by o.id limit 100`,
    [MAX_ATTEMPTS, now.toISOString()],
  );
  let sent = 0;
  for (const row of rows) {
    if (row.in_app) {
      await db.query(`update push_outbox set sent_at = $2, last_error = 'in_app' where id = $1`, [
        row.id,
        now.toISOString(),
      ]);
      continue;
    }
    const subs = await db.query<{ id: string; endpoint: string; p256dh: string; auth: string }>(
      'select id, endpoint, p256dh, auth from push_subscriptions where player_id = $1',
      [row.player_id],
    );
    let delivered = subs.length === 0;
    let lastError: string | null = null;
    for (const sub of subs) {
      try {
        await send(sub, { title: row.title, body: row.body, url: row.url });
        delivered = true;
      } catch (err) {
        if (isGone(err)) {
          await db.query('delete from push_subscriptions where id = $1', [sub.id]);
        } else {
          lastError = err instanceof Error ? err.message : String(err);
        }
      }
    }
    // Every device that failed was either removed (gone) or hit a transient error.
    const nothingLeft = lastError === null;
    if (delivered || nothingLeft) {
      await db.query('update push_outbox set sent_at = $2, attempts = attempts + 1 where id = $1', [
        row.id,
        now.toISOString(),
      ]);
      if (delivered) sent += 1;
    } else {
      await db.query('update push_outbox set attempts = attempts + 1, last_error = $2 where id = $1', [
        row.id,
        lastError,
      ]);
    }
  }
  return sent;
}
