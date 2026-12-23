/**
 * Private messages between two kingdoms of one season. Every query is bound to the caller's own kingdom, so a
 * third player can never read a conversation; the journal and the public map never mention them.
 */
import {
  MESSAGES,
  type MessagePage,
  type MessageThreadsView,
  type PrivateMessage,
  type SendMessageCommand,
  type UtcMillis,
} from '@mamalik/shared';
import type { Db, Queryable } from '../db.ts';
import { ApiError } from '../errors.ts';
import { enqueuePush } from './push.ts';
import { lockCommandSeason } from './seasonCommand.ts';

interface MessageRow {
  id: string | number;
  mine: boolean;
  body: string;
  created_at: Date;
}

const toMessage = (r: MessageRow): PrivateMessage => ({
  id: Number(r.id),
  mine: r.mine,
  text: r.body,
  at: r.created_at.getTime(),
});

/** The other kingdom, which must be in my season. */
async function requirePeer(db: Queryable, kingdomId: string, peerId: string) {
  const [peer] = await db.query<{ player_id: string; my_name: string }>(
    `select p.player_id, me.name as my_name from kingdoms p join kingdoms me on me.season_id = p.season_id
     where me.id = $1 and p.id = $2 and p.id <> me.id`,
    [kingdomId, peerId],
  );
  if (!peer) throw new ApiError(404, 'not_found');
  return peer;
}

export async function listThreads(db: Queryable, kingdomId: string): Promise<MessageThreadsView> {
  const [last, unread] = await Promise.all([
    db.query<MessageRow & { peer: string }>(
      `select distinct on (peer) peer, id, mine, body, created_at from (
         select to_kingdom_id as peer, true as mine, id, body, created_at
           from private_messages where from_kingdom_id = $1
         union all
         select from_kingdom_id, false, id, body, created_at from private_messages where to_kingdom_id = $1
       ) m order by peer, id desc`,
      [kingdomId],
    ),
    db.query<{ peer: string; n: number }>(
      `select from_kingdom_id as peer, count(*)::int as n from private_messages
       where to_kingdom_id = $1 and read_at is null group by 1`,
      [kingdomId],
    ),
  ]);
  const counts = new Map(unread.map((r) => [r.peer, r.n]));
  return {
    threads: last
      .map((r) => ({ kingdomId: r.peer, last: toMessage(r), unread: counts.get(r.peer) ?? 0 }))
      .sort((a, b) => b.last.id - a.last.id),
    unread: unread.reduce((n, r) => n + r.n, 0),
  };
}

export async function listMessages(
  db: Queryable,
  kingdomId: string,
  peerId: string,
  before?: number,
): Promise<MessagePage> {
  await requirePeer(db, kingdomId, peerId);
  const rows = await db.query<MessageRow>(
    `select id, from_kingdom_id = $1 as mine, body, created_at from private_messages
     where ((from_kingdom_id = $1 and to_kingdom_id = $2) or (from_kingdom_id = $2 and to_kingdom_id = $1))
       and ($3::bigint is null or id < $3::bigint)
     order by id desc limit $4`,
    [kingdomId, peerId, before ?? null, MESSAGES.pageSize + 1],
  );
  return {
    messages: rows.slice(0, MESSAGES.pageSize).reverse().map(toMessage),
    more: rows.length > MESSAGES.pageSize,
  };
}

/**
 * Sends one message. A retry with the same `clientId` returns the first one. The push says who wrote, never what,
 * and goes out only when the recipient had nothing unread from this sender, so a burst is one notification.
 */
export async function sendMessage(
  db: Db,
  kingdomId: string,
  peerId: string,
  cmd: SendMessageCommand,
  now: UtcMillis,
): Promise<PrivateMessage> {
  return db.transaction(async (tx) => {
    await lockCommandSeason(tx, kingdomId, now);
    const peer = await requirePeer(tx, kingdomId, peerId);
    const [waiting] = await tx.query(
      `select 1 from private_messages where from_kingdom_id = $1 and to_kingdom_id = $2 and read_at is null limit 1`,
      [kingdomId, peerId],
    );
    const [row] = await tx.query<MessageRow>(
      `insert into private_messages (from_kingdom_id, to_kingdom_id, client_id, body, created_at)
       values ($1, $2, $3, $4, $5) on conflict (from_kingdom_id, client_id) do nothing
       returning id, true as mine, body, created_at`,
      [kingdomId, peerId, cmd.clientId, cmd.text, new Date(now).toISOString()],
    );
    if (!row) {
      const [sent] = await tx.query<MessageRow>(
        `select id, true as mine, body, created_at from private_messages
         where from_kingdom_id = $1 and client_id = $2 and to_kingdom_id = $3`,
        [kingdomId, cmd.clientId, peerId],
      );
      if (!sent) throw new ApiError(400, 'bad_request');
      return toMessage(sent);
    }
    if (!waiting)
      await enqueuePush(tx, peer.player_id, {
        kind: 'message',
        title: `رسالة من ${peer.my_name}`,
        body: 'رسالة خاصة ليك. افتح اللعبة عشان تقراها',
        url: `/?chat=${kingdomId}`,
      });
    return toMessage(row);
  });
}

export async function markMessagesRead(
  db: Queryable,
  kingdomId: string,
  peerId: string,
  upTo: number,
  now: UtcMillis,
): Promise<MessageThreadsView> {
  await db.query(
    `update private_messages set read_at = $4
     where to_kingdom_id = $1 and from_kingdom_id = $2 and id <= $3::bigint and read_at is null`,
    [kingdomId, peerId, upTo, new Date(now).toISOString()],
  );
  return listThreads(db, kingdomId);
}
