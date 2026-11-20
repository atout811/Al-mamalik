import { createPgDb } from '@mamalik/server/db';
import { readEnv } from '@mamalik/server/env';
import { webPushSender } from '@mamalik/server/push';
import { tick } from './tick.ts';

const POLL_MS = 10_000;

const env = readEnv();
const db = createPgDb(env.DATABASE_URL);
const send =
  env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY && env.VAPID_SUBJECT
    ? webPushSender({
        subject: env.VAPID_SUBJECT,
        publicKey: env.VAPID_PUBLIC_KEY,
        privateKey: env.VAPID_PRIVATE_KEY,
      })
    : null;
if (!send) console.warn('worker: VAPID keys not set, push notifications are off');

let stopping = false;
let timer: NodeJS.Timeout | undefined;
let running: Promise<void> = Promise.resolve();

async function loop(): Promise<void> {
  try {
    const { events, pushes } = await tick(db, Date.now(), send);
    if (events > 0 || pushes > 0) console.log(`worker: ${events} event(s), ${pushes} push(es)`);
  } catch (err) {
    console.error('worker: tick failed', err);
  }
  if (!stopping) timer = setTimeout(() => (running = loop()), POLL_MS);
}

async function shutdown(): Promise<void> {
  stopping = true;
  clearTimeout(timer);
  await running;
  await db.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

console.log(`worker: polling every ${POLL_MS / 1000}s`);
running = loop();
