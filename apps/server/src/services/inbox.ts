/**
 * The results inbox (step 10): one `inbox_items` row per thing that happened to a kingdom. Worker handlers
 * write rows (idempotent by `ref`), the player lists the unseen ones and taps "تمام" to mark them seen.
 */
import type { InboxItemView, InboxKind, InboxView, UtcMillis } from '@mamalik/shared';
import type { Queryable } from '../db.ts';

const INBOX_LIMIT = 50;

/** Adds a card. The same (kingdom, kind, ref) twice is one card, so a retried worker event is safe. */
export async function addInbox(
  tx: Queryable,
  kingdomId: string | null,
  kind: InboxKind,
  ref: string,
  data: object,
  at: UtcMillis,
): Promise<void> {
  if (!kingdomId) return;
  await tx.query(
    `insert into inbox_items (kingdom_id, kind, ref, data, created_at) values ($1, $2, $3, $4::jsonb, $5)
     on conflict (kingdom_id, kind, ref) do nothing`,
    [kingdomId, kind, ref, JSON.stringify(data), new Date(at).toISOString()],
  );
}

/** The army has arrived: its "جيش جاي" card is replaced by the battle card. */
export async function resolveWarning(tx: Queryable, armyId: string, at: UtcMillis): Promise<void> {
  await tx.query(
    `update inbox_items set seen_at = $2 where kind = 'warning' and ref = $1 and seen_at is null`,
    [armyId, new Date(at).toISOString()],
  );
}

/** Unseen cards, newest first (a warning for an army that has not arrived yet sorts with the rest). */
export async function listInbox(db: Queryable, kingdomId: string, now: UtcMillis): Promise<InboxView> {
  const [rows, [count]] = await Promise.all([
    db.query<{ id: string; kind: InboxKind; data: unknown; created_at: Date }>(
      `select i.id, i.kind,
         case when i.kind = 'pact_offer' then i.data - 'proposerId' ||
           jsonb_build_object('marked', coalesce(k.betrayal_until > $3, false))
         else i.data end as data, i.created_at
       from inbox_items i left join kingdoms k on k.id::text = i.data->>'proposerId'
       where i.kingdom_id = $1 and i.seen_at is null
       order by i.created_at desc, i.id limit $2`,
      [kingdomId, INBOX_LIMIT, new Date(now).toISOString()],
    ),
    db.query<{ n: number }>(
      'select count(*)::int as n from inbox_items where kingdom_id = $1 and seen_at is null',
      [kingdomId],
    ),
  ]);
  return {
    items: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      createdAt: r.created_at.getTime(),
      data: r.data,
    })) as InboxItemView[],
    unseen: count?.n ?? 0,
  };
}

/** Marks these cards (or every card when `ids` is absent) seen. Only this kingdom's own rows are touched. */
export async function markInboxSeen(
  db: Queryable,
  kingdomId: string,
  ids: readonly string[] | undefined,
  now: UtcMillis,
): Promise<InboxView> {
  await db.query(
    `update inbox_items set seen_at = $2
     where kingdom_id = $1 and seen_at is null and kind <> 'pact_offer' and ($3::uuid[] is null or id = any($3::uuid[]))`,
    [kingdomId, new Date(now).toISOString(), ids ? [...ids] : null],
  );
  return listInbox(db, kingdomId, now);
}
