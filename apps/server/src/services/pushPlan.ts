/** Decides what one player is notified about right now (GDD §13). Pure: the rules are in `PUSH_RULES`. */
import {
  cairoDayKey,
  isNightTruce,
  PUSH_RULES,
  type PushKind,
  type PushLevel,
  type UtcMillis,
} from '@mamalik/shared';

export interface WaitingPush {
  readonly id: string;
  readonly kind: PushKind;
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly data: PushData;
  readonly expiresAt: UtcMillis | null;
}

export interface PushData {
  /** battle: did this player win it. */
  readonly won?: boolean;
  /** hunger, desertion: soldiers lost. */
  readonly lost?: number;
  /** idle: whose queues were empty. */
  readonly kingdomId?: string;
}

export interface PushContext {
  readonly now: UtcMillis;
  readonly level: PushLevel;
  /** When each kind last reached the player. */
  readonly lastSent: Partial<Record<PushKind, UtcMillis>>;
  /** Results already notified since the player last opened the game: the next summary counts them too. */
  readonly unseenBattles: readonly boolean[];
  /** Kingdoms that are building or training again, or whose season is over. */
  readonly busyKingdoms: ReadonlySet<string>;
}

export interface OutgoingPush {
  readonly ids: readonly string[];
  readonly title: string;
  readonly body: string;
  readonly url: string;
  /** A newer notification with the same tag takes the older one's place on the device. */
  readonly tag?: string;
  readonly urgent: boolean;
}

export type SkipReason = 'level' | 'expired' | 'not_idle';

export interface PushPlan {
  readonly send: readonly OutgoingPush[];
  readonly skip: readonly { readonly id: string; readonly reason: SkipReason }[];
}

export const hungerText = (lost: number) => `${lost} جندي هربوا من الجوع. ابني مزارع أو قلّل الجيش`;
export const desertionText = (lost: number) => `${lost} جندي هربوا عشان المرتبات. اكسب دهب أو قلّل الجيش`;

export function battlesText(results: readonly boolean[]): { title: string; body: string } {
  const n = results.length;
  const won = results.filter(Boolean).length;
  const count = n === 2 ? 'معركتين خلصوا' : n <= 10 ? `${n} معارك خلصت` : `${n} معركة خلصت`;
  const score = won === n ? 'كسبتهم كلهم' : won === 0 ? 'خسرتهم كلهم' : `كسبت ${won} وخسرت ${n - won}`;
  return { title: count, body: score };
}

/** Rows in neither list keep waiting. */
export function planPushes(rows: readonly WaitingPush[], ctx: PushContext): PushPlan {
  const send: OutgoingPush[] = [];
  const skip: { id: string; reason: SkipReason }[] = [];
  const grouped = new Map<PushKind, WaitingPush[]>();
  const night = isNightTruce(ctx.now);

  for (const row of rows) {
    const rule = PUSH_RULES[row.kind];
    if (rule.level && rule.level !== ctx.level) skip.push({ id: row.id, reason: 'level' });
    else if (row.expiresAt !== null && row.expiresAt <= ctx.now) skip.push({ id: row.id, reason: 'expired' });
    else if (row.kind === 'idle' && row.data.kingdomId && ctx.busyKingdoms.has(row.data.kingdomId))
      skip.push({ id: row.id, reason: 'not_idle' });
    else if (night && !rule.night) continue;
    else if (rule.everyMinutes || rule.daily) {
      const last = ctx.lastSent[row.kind];
      const tooSoon =
        last !== undefined &&
        (rule.daily
          ? cairoDayKey(last) === cairoDayKey(ctx.now)
          : ctx.now - last < (rule.everyMinutes ?? 0) * 60_000);
      if (!tooSoon) grouped.set(row.kind, [...(grouped.get(row.kind) ?? []), row]);
    } else
      send.push({
        ids: [row.id],
        title: row.title,
        body: row.body,
        url: row.url,
        urgent: true,
      });
  }

  for (const [kind, group] of grouped) {
    const latest = group.at(-1);
    if (latest)
      send.push({
        ...merge(kind, group, latest, ctx),
        ids: group.map((r) => r.id),
        tag: kind,
        urgent: false,
      });
  }
  return { send, skip };
}

function merge(
  kind: PushKind,
  group: readonly WaitingPush[],
  latest: WaitingPush,
  ctx: PushContext,
): { title: string; body: string; url: string } {
  const { title, body, url } = latest;
  if (kind === 'battle') {
    const results = [...ctx.unseenBattles, ...group.map((r) => r.data.won === true)];
    return results.length > 1 ? { ...battlesText(results), url: '/' } : { title, body, url };
  }
  if (kind === 'hunger' || kind === 'desertion') {
    const lost = group.reduce((sum, r) => sum + (r.data.lost ?? 0), 0);
    return { title, body: kind === 'hunger' ? hungerText(lost) : desertionText(lost), url };
  }
  return { title, body, url };
}
