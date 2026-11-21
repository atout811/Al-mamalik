/**
 * "While you were away" (design review B1/B2). The client remembers when and with what stock the player last looked
 * at a kingdom; on return it lists what changed since: finished work, fights, enemy armies on the way, resource gains.
 * Pure functions, no DOM: `useAway` wires them to the app.
 */
import { BUILDINGS, RESOURCES, currentAmount, type BuildingId, type ResourceId } from '@mamalik/shared';
import type { KingdomView } from '../api.ts';
import { formatDuration, formatNum } from '../format.ts';
import type { Moment } from './moments.ts';

/** Shorter absences are not worth a card. */
export const AWAY_MIN_MS = 20 * 60_000;
const MAX_ROWS = 6;

export type Seen = { at: number; amounts: Partial<Record<ResourceId, number>> };

/** Where a row leads when tapped. */
export type AwayTarget =
  | { kind: 'capital' }
  | { kind: 'region'; regionId: string }
  | { kind: 'replay'; battleId: string }
  | { kind: 'live'; battleId: string }
  | { kind: 'command' }
  | { kind: 'moves' };

export type AwayRow = {
  id: string;
  title: string;
  subtitle?: string;
  tone: 'good' | 'bad' | 'plain';
  target: AwayTarget;
};

export type AwaySummary = {
  /** How long the player was gone, in ms. */
  awayMs: number;
  rows: AwayRow[];
  /** "+120 أكل · +80 خشب", empty when nothing grew. */
  gains: string;
  /** Rows that did not fit. */
  more: number;
};

const KEY = 'mamalik.seen.';

export function readSeen(kingdomId: string): Seen | null {
  try {
    const raw = localStorage.getItem(KEY + kingdomId);
    const v = raw ? (JSON.parse(raw) as Partial<Seen>) : null;
    if (!v || typeof v.at !== 'number') return null;
    return { at: v.at, amounts: v.amounts ?? {} };
  } catch {
    return null;
  }
}

export function snapshotSeen(kingdom: KingdomView, now: number): Seen {
  const amounts: Seen['amounts'] = {};
  for (const r of RESOURCES) amounts[r.id] = Math.floor(currentAmount(kingdom.resources[r.id], now));
  return { at: now, amounts };
}

export function writeSeen(kingdomId: string, seen: Seen): void {
  try {
    localStorage.setItem(KEY + kingdomId, JSON.stringify(seen));
  } catch {
    // Storage can be blocked; the card just will not show next time.
  }
}

const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? 'مبنى';

/** What changed since `seen`, newest problems first. Returns null when there is nothing to say. */
export function awaySummary(kingdom: KingdomView, seen: Seen, now: number): AwaySummary | null {
  const rows: AwayRow[] = [];
  const regionName = (id: string) => kingdom.regions.find((r) => r.id === id)?.name ?? 'إقليم';

  // A fight running right now is the most urgent thing to open (M5 step 7).
  for (const b of kingdom.liveBattles) {
    rows.push({
      id: `live:${b.id}`,
      title: `مباشر · ${b.regionName}`,
      subtitle: `اتفرج دلوقتي · تخلص بعد ${formatDuration(b.endsAt - now)}`,
      tone: 'bad',
      target: { kind: 'live', battleId: b.id },
    });
  }
  // Enemy armies still on the way come first: that is the thing to act on.
  for (const i of [...kingdom.incoming].sort((a, b) => a.arrivesAt - b.arrivesAt)) {
    rows.push({
      id: `incoming:${i.armyId}`,
      title: `جيش ${i.fromKingdomName} جاي`,
      subtitle: `${regionName(i.targetRegionId)} · بعد ${formatDuration(i.arrivesAt - now)}`,
      tone: 'bad',
      target: { kind: 'region', regionId: i.targetRegionId },
    });
  }
  for (const r of [...kingdom.results].filter((x) => x.at > seen.at).sort((a, b) => b.at - a.at)) {
    if (r.kind === 'battle') {
      const hasReplay = kingdom.battles.some((b) => b.id === r.battleId);
      rows.push({
        id: r.id,
        title: r.won ? 'كسبت معركة' : 'خسرت معركة',
        subtitle: r.line,
        tone: r.won ? 'good' : 'bad',
        target: hasReplay
          ? { kind: 'replay', battleId: r.battleId }
          : { kind: 'region', regionId: r.regionId },
      } as AwayRow);
    } else if (r.kind === 'build') {
      rows.push({
        id: r.id,
        title: `خلص ${buildingName(r.building)}`,
        subtitle: r.line.replace(`${buildingName(r.building)} · `, ''),
        tone: 'good',
        target:
          r.regionId === kingdom.capitalRegionId
            ? { kind: 'capital' }
            : { kind: 'region', regionId: r.regionId },
      });
    } else if (r.kind === 'train') {
      rows.push({
        id: r.id,
        title: 'جنود جاهزين',
        subtitle: r.line.replace('التدريب خلص · ', ''),
        tone: 'good',
        target: { kind: 'command' },
      });
    } else {
      rows.push({ id: r.id, title: r.line, tone: 'good', target: { kind: 'capital' } });
    }
  }

  const gains = RESOURCES.flatMap((r) => {
    const before = seen.amounts[r.id];
    if (before === undefined) return [];
    const diff = Math.floor(currentAmount(kingdom.resources[r.id], now)) - before;
    return diff >= 10 ? [`+${formatNum(diff)} ${r.nameAr}`] : [];
  }).join(' · ');

  if (rows.length === 0 && !gains) return null;
  return {
    awayMs: now - seen.at,
    rows: rows.slice(0, MAX_ROWS),
    gains,
    more: Math.max(0, rows.length - MAX_ROWS),
  };
}

/** A burst of moments (several things landed at once) as a card instead of a toast queue (B2). */
export function summaryFromMoments(moments: readonly Moment[], kingdom: KingdomView): AwaySummary | null {
  const rows: AwayRow[] = moments.map((m): AwayRow => {
    if (m.kind === 'battle') {
      const hasReplay = kingdom.battles.some((b) => b.id === m.battleId);
      return {
        id: m.id,
        title: m.won ? 'كسبت معركة' : 'خسرت معركة',
        subtitle: m.line,
        tone: m.won ? 'good' : 'bad',
        target: hasReplay
          ? { kind: 'replay', battleId: m.battleId }
          : { kind: 'region', regionId: m.regionId },
      } as AwayRow;
    }
    if (m.kind === 'build')
      return {
        id: m.id,
        title: m.line,
        tone: 'good',
        target:
          m.regionId === kingdom.capitalRegionId
            ? { kind: 'capital' }
            : { kind: 'region', regionId: m.regionId },
      };
    if (m.kind === 'march')
      return { id: m.id, title: m.line, tone: 'plain', target: { kind: 'region', regionId: m.regionId } };
    return { id: m.id, title: m.line, tone: 'plain', target: { kind: 'command' } };
  });
  if (rows.length === 0) return null;
  return { awayMs: 0, rows: rows.slice(0, MAX_ROWS), gains: '', more: Math.max(0, rows.length - MAX_ROWS) };
}
