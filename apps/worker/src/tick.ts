import type { Db } from '@mamalik/server/db';
import { processDueEvents } from '@mamalik/server/events';
import { drainPushOutbox, type PushSender } from '@mamalik/server/push';
import type { UtcMillis } from '@mamalik/shared';

export interface TickResult {
  readonly events: number;
  readonly pushes: number;
}

/**
 * One pass of the worker: finish everything that is due (oldest first), then send the notifications
 * those events queued. Both steps are idempotent, so overlapping workers or a crash mid-tick are safe.
 * `send` is null when push is switched off; the outbox then simply waits.
 */
export async function tick(db: Db, now: UtcMillis, send: PushSender | null): Promise<TickResult> {
  const events = await processDueEvents(db, now);
  const pushes = send ? await drainPushOutbox(db, send, new Date(now)) : 0;
  return { events, pushes };
}
