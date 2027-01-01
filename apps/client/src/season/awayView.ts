/**
 * "While you were away" for the season map (batch 1). On opening the map after an hour or more, one card lists
 * what happened: builds and training done, armies back, battles, full storehouses, gold trouble, a new journal.
 * Pure: the screen gives it a snapshot saved at the last visit plus the live map, inbox and journal count.
 * (Ideas from the old `ui/away.ts` / `ReturnCard`, rebuilt on the season data.)
 */
import { triesText } from '../camps/words.ts';
import {
  STOCK_RESOURCE_NAMES,
  inboxText,
  type InboxItemView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SimCounts,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { entryName, stockNow } from './economyView.ts';
import { UNIT_PLURAL } from './trainView.ts';

/** Shorter absences are not worth a card. */
export const AWAY_MIN_MS = 60 * 60_000;
const MAX_BATTLES = 3;
/** Fewer tries than this are no news. */
const WORTH_TELLING = 3;

/** What the map remembers at the last visit: when, and the orders that were running. */
export type AwaySnapshot = {
  at: number;
  queue: { id: string; regionId: string; name: string; level: number; completesAt: number | null }[];
  training: { id: string; unit: keyof typeof UNIT_PLURAL; count: number; completesAt: number | null }[];
};

export type AwayTarget =
  | { kind: 'region'; regionId: string }
  | { kind: 'replay'; battleId: string }
  | { kind: 'journal' }
  | { kind: 'stock' }
  | { kind: 'camps' }
  | { kind: 'inbox' };

export type AwayRow = {
  id: string;
  title: string;
  subtitle?: string;
  tone: 'good' | 'bad' | 'plain';
  target: AwayTarget;
};

export type AwaySummary = {
  awayMs: number;
  rows: AwayRow[];
  /** Inbox cards this summary covers: closing the card marks them seen. */
  seenIds: string[];
};

export function snapshotOf(economy: KingdomEconomyView | null, now: number): AwaySnapshot {
  return {
    at: now,
    queue: (economy?.queue ?? [])
      .filter((q) => q.status === 'in_progress')
      .map((q) => ({
        id: q.id,
        regionId: q.regionId,
        name: entryName(q),
        level: q.targetLevel,
        completesAt: q.completesAt,
      })),
    training: (economy?.training ?? [])
      .filter((t) => t.status === 'in_progress')
      .map((t) => ({ id: t.id, unit: t.unit, count: t.count, completesAt: t.completesAt })),
  };
}

export type AwayInput = {
  now: number;
  snap: AwaySnapshot | null;
  economy: KingdomEconomyView | null;
  regions: readonly Pick<MapViewRegion, 'id'>[];
  inbox: readonly InboxItemView[];
  /** Journal entries published since the last visit. */
  newJournals: number;
  /** Tries that wait for him, and what filled the chests that wait. */
  tries?: number;
  chests?: readonly string[];
};

export function buildAway(i: AwayInput): AwaySummary | null {
  const { snap, now } = i;
  if (!snap) return null;
  const awayMs = now - snap.at;
  if (awayMs < AWAY_MIN_MS) return null;
  const rows: AwayRow[] = [];
  const seenIds: string[] = [];
  const regionIds = new Set(i.regions.map((r) => r.id));

  // Danger first: soldiers deserting for unpaid wages.
  const wages = i.inbox.filter((x) => x.kind === 'wages');
  const gold = i.economy?.stock.gold;
  const goldEmpty =
    !!gold && !!i.economy && stockNow(i.economy, now).find((s) => s.id === 'gold')?.amount === 0;
  if (wages.length || goldEmpty) {
    const lost = wages.reduce((n, w) => n + (w.kind === 'wages' ? (w.data.lost ?? 0) : 0), 0);
    rows.push({
      id: 'gold',
      title: goldEmpty ? 'الدهب خلص، العساكر بتهرب' : 'الدهب كان على وشك يخلص',
      ...(lost ? { subtitle: `هرب ${arDigits(lost)} جندي` } : {}),
      tone: 'bad',
      target: { kind: 'stock' },
    });
    for (const w of wages) seenIds.push(w.id);
  }

  const battles = i.inbox.filter((x) => x.kind === 'battle');
  for (const b of battles.slice(0, MAX_BATTLES)) {
    if (b.kind !== 'battle') continue;
    const t = inboxText(b);
    rows.push({
      id: b.id,
      title: t.title,
      // A walkover (V6, empty region) has no replay: the row only opens the inbox.
      ...(b.data.battleId
        ? { subtitle: t.detail ? `${t.detail} · شوف المعركة` : 'شوف المعركة' }
        : t.detail
          ? { subtitle: t.detail }
          : {}),
      tone: b.data.won ? 'good' : 'bad',
      target: b.data.battleId ? { kind: 'replay', battleId: b.data.battleId } : { kind: 'inbox' },
    });
  }
  for (const b of battles) seenIds.push(b.id);
  if (battles.length > MAX_BATTLES)
    rows.push({
      id: 'more-battles',
      title: `و${arDigits(battles.length - MAX_BATTLES)} معارك تانية`,
      tone: 'plain',
      target: { kind: 'inbox' },
    });

  const done = snap.queue.filter(
    (q) => q.completesAt !== null && q.completesAt <= now && !i.economy?.queue.some((x) => x.id === q.id),
  );
  if (done.length) {
    const first = done[0];
    rows.push({
      id: 'builds',
      title: done.length === 1 ? `خلص: ${first?.name ?? ''}` : `خلص بنا ${arDigits(done.length)} مبنى`,
      subtitle: done
        .slice(0, 3)
        .map((q) => `${q.name} مستوى ${arDigits(q.level)}`)
        .join('، '),
      tone: 'good',
      target:
        first && regionIds.has(first.regionId)
          ? { kind: 'region', regionId: first.regionId }
          : { kind: 'stock' },
    });
  }

  const trained = snap.training.filter(
    (t) => t.completesAt !== null && t.completesAt <= now && !i.economy?.training.some((x) => x.id === t.id),
  );
  if (trained.length) {
    const sum: SimCounts = {};
    for (const t of trained) sum[t.unit] = (sum[t.unit] ?? 0) + t.count;
    rows.push({
      id: 'training',
      title: 'خلص التدريب',
      subtitle: Object.entries(sum)
        .map(([u, n]) => `${arDigits(n)} ${UNIT_PLURAL[u as keyof typeof UNIT_PLURAL]}`)
        .join('، '),
      tone: 'good',
      target: { kind: 'stock' },
    });
  }

  const back = i.inbox.filter((x) => x.kind === 'returned');
  if (back.length) {
    const first = back[0];
    rows.push({
      id: 'returned',
      title: back.length === 1 ? 'الجيش رجع' : `${arDigits(back.length)} جيوش رجعت`,
      subtitle: first?.kind === 'returned' ? first.data.regionName : '',
      tone: 'good',
      target: { kind: 'inbox' },
    });
    for (const b of back) seenIds.push(b.id);
  }

  const chests = i.chests ?? [];
  const tries = i.tries ?? 0;
  if (chests.length || tries >= WORTH_TELLING) {
    const n = chests.length;
    const waits = n > 2 ? `معاك ${arDigits(n)} صناديق` : ['', 'معاك صندوق', 'معاك صندوقين'][n] || '';
    const left = tries >= WORTH_TELLING ? `معاك ${triesText(tries)} في المعسكرات` : '';
    const title = chests.includes('expedition') ? 'البعثة رجعت بصندوق' : waits || left;
    rows.push({
      id: 'camps',
      title,
      ...(left && left !== title ? { subtitle: left } : {}),
      tone: 'good',
      target: { kind: 'camps' },
    });
  }

  const full = i.economy ? stockNow(i.economy, now).filter((s) => s.full) : [];
  if (full.length)
    rows.push({
      id: 'cap',
      title: 'المخزن مليان: الإنتاج واقف',
      subtitle: full.map((s) => STOCK_RESOURCE_NAMES[s.id]).join('، '),
      tone: 'bad',
      target: { kind: 'stock' },
    });

  if (i.newJournals > 0)
    rows.push({
      id: 'journal',
      title: i.newJournals === 1 ? 'جرنال جديد' : `${arDigits(i.newJournals)} جرانيل جديدة`,
      subtitle: 'أخبار اليوم والترتيب',
      tone: 'plain',
      target: { kind: 'journal' },
    });

  return rows.length ? { awayMs, rows, seenIds } : null;
}

const KEY = 'mamalik.away.';

export function readSnapshot(kingdomId: string): AwaySnapshot | null {
  try {
    const raw = localStorage.getItem(KEY + kingdomId);
    const v = raw ? (JSON.parse(raw) as Partial<AwaySnapshot>) : null;
    if (!v || typeof v.at !== 'number') return null;
    return { at: v.at, queue: v.queue ?? [], training: v.training ?? [] };
  } catch {
    return null;
  }
}

export function writeSnapshot(kingdomId: string, snap: AwaySnapshot): void {
  try {
    localStorage.setItem(KEY + kingdomId, JSON.stringify(snap));
  } catch {
    // Storage can be blocked; the card just will not show next time.
  }
}
