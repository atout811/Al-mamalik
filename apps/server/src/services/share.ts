import { randomBytes } from 'node:crypto';
import type { Db, Queryable } from '../db.ts';
import type { BattleReplayView } from '@mamalik/shared';
import { ApiError } from '../errors.ts';
import { getSharedReplay } from './battles.ts';

export const SHARE_TOKEN = /^[A-Za-z0-9_-]{32}$/;

const newToken = (): string => randomBytes(24).toString('base64url');

/** True if this player fought in the battle (as attacker, or as the defending kingdom's owner). */
async function tookPart(db: Queryable, userId: string, battleId: string): Promise<boolean> {
  const rows = await db.query(
    `select 1 from battles b
       join kingdoms ak on ak.id = b.attacker_kingdom_id
       left join kingdoms dk on dk.id = b.defender_kingdom_id
     where b.id = $1 and (ak.player_id = $2 or dk.player_id = $2)`,
    [battleId, userId],
  );
  return rows.length > 0;
}

/** Creates the battle's link, or returns the live one (idempotent). */
export async function createShare(db: Db, userId: string, battleId: string): Promise<string> {
  return db.transaction(async (tx) => {
    if (!(await tookPart(tx, userId, battleId))) throw new ApiError(404, 'not_found');
    const [live] = await tx.query<{ token: string }>(
      'select token from battle_shares where battle_id = $1 and revoked_at is null',
      [battleId],
    );
    if (live) return live.token;
    const token = newToken();
    await tx.query('insert into battle_shares (battle_id, created_by, token) values ($1, $2, $3)', [
      battleId,
      userId,
      token,
    ]);
    return token;
  });
}

/** Kills the link; a later `createShare` makes a fresh, different one. */
export async function revokeShare(db: Db, userId: string, battleId: string): Promise<void> {
  if (!(await tookPart(db, userId, battleId))) throw new ApiError(404, 'not_found');
  await db.query('update battle_shares set revoked_at = now() where battle_id = $1 and revoked_at is null', [
    battleId,
  ]);
}

/** What anyone with the link may see: the replay view (report + log), nothing else about the kingdoms. */
export async function getShared(db: Queryable, token: string): Promise<BattleReplayView> {
  if (!SHARE_TOKEN.test(token)) throw new ApiError(404, 'not_found');
  const battle = await getSharedReplay(db, token);
  if (!battle) throw new ApiError(404, 'not_found');
  return battle;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c] ?? c);

/** Link-preview page for WhatsApp: Open Graph tags, then straight on to the app's share page. */
export function previewHtml(b: BattleReplayView, appUrl: string, token: string): string {
  const attacker = b.attacker.name ?? 'جيش';
  const defender = b.defender.name ?? (b.kind === 'training' ? 'جيش التدريب' : 'قطاع الطرق');
  const place = b.regionName ?? 'ساحة التدريب';
  const title = `معركة ${place}: ${attacker} ضد ${defender}`;
  const won = b.winner === 'attacker';
  const desc = `${won ? 'انتصر المهاجم' : 'صمد المدافع'}${won && b.effect.occupied ? ' واتاخد الإقليم' : ''}. اتفرج على المعركة في الممالك.`;
  const target = `${appUrl}/?share=${token}`;
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}"><meta property="og:site_name" content="الممالك">
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="0;url=${esc(target)}">
</head><body><a href="${esc(target)}">${esc(title)}</a></body></html>`;
}

/** Tiny fixed-window limiter, per key, in memory (one server process). */
export function rateLimiter(max: number, windowMs: number, clock: () => number) {
  const hits = new Map<string, { n: number; resetAt: number }>();
  return (key: string): boolean => {
    const t = clock();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.resetAt <= t) {
      hits.set(key, { n: 1, resetAt: t + windowMs });
      return true;
    }
    h.n += 1;
    return h.n <= max;
  };
}
