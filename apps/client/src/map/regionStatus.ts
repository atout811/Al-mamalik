/**
 * What the map says about each region at a glance (design review D1, D2, C6): status pins, report pins and who
 * gets a name label. Pure functions; `RegionPins.ts` draws them.
 */
import { unitTotal } from '@mamalik/shared';
import type { KingdomView, MapView } from '../api.ts';
import type { ZoomTier } from './mapTheme.ts';

/** A status badge on a region: enemy coming or sieged (red pulse), troops standing idle, a treaty waiting. */
export type PinKind = 'attack' | 'idle' | 'treaty';
const ORDER: readonly PinKind[] = ['attack', 'treaty', 'idle'];

type StatusInput = {
  kingdom: Pick<KingdomView, 'armies' | 'incoming' | 'sieges'>;
  map: Pick<MapView, 'regions' | 'myKingdomId'>;
  /** Kingdoms that have a treaty proposal waiting for my answer. */
  pendingFrom: ReadonlySet<string>;
};

/** Region id -> its pins, most urgent first. */
export function statusPins({ kingdom, map, pendingFrom }: StatusInput): Map<string, PinKind[]> {
  const out = new Map<string, Set<PinKind>>();
  const add = (id: string | null | undefined, kind: PinKind) => {
    if (!id) return;
    if (!out.has(id)) out.set(id, new Set());
    out.get(id)?.add(kind);
  };
  for (const i of kingdom.incoming) add(i.targetRegionId, 'attack');
  for (const s of kingdom.sieges) add(s.regionId, 'attack');
  for (const a of kingdom.armies)
    if (a.status === 'stationed' && a.regionId && unitTotal(a.units) > 0) add(a.regionId, 'idle');
  for (const r of map.regions)
    if (r.isCapital && r.ownerKingdomId && pendingFrom.has(r.ownerKingdomId)) add(r.id, 'treaty');
  return new Map(
    [...out].map(([id, kinds]) => [id, ORDER.filter((k) => kinds.has(k))] as [string, PinKind[]]),
  );
}

/** A fight the player has not looked at yet, shown as a banner on its region. */
export type ReportPin = {
  battleId: string;
  regionId: string;
  won: boolean;
  replay: boolean;
  /** A battle running now (M5 step 7): the plate says "live" and the tap opens the live view. */
  live?: boolean;
};

/** Running battles this kingdom may watch, as plates on their regions. They replace an older report there. */
export function livePins(live: KingdomView['liveBattles']): ReportPin[] {
  return live.map((b) => ({ battleId: b.id, regionId: b.regionId, won: true, replay: true, live: true }));
}

export const REPORT_WINDOW_MS = 24 * 3_600_000;

export function reportPins(
  battles: KingdomView['battles'],
  regions: readonly { id: string; name: string }[],
  seen: ReadonlySet<string>,
  now: number,
  hasReplay: (b: KingdomView['battles'][number]) => boolean,
): ReportPin[] {
  const byName = new Map(regions.map((r) => [r.name, r.id]));
  const out = new Map<string, ReportPin>();
  for (const b of [...battles].sort((x, y) => y.foughtAt - x.foughtAt)) {
    const regionId = byName.get(b.regionName);
    if (!regionId || out.has(regionId) || seen.has(b.id) || now - b.foughtAt > REPORT_WINDOW_MS) continue;
    const won = (b.role === 'attacker') === (b.result === 'attacker_won');
    out.set(regionId, { battleId: b.id, regionId, won, replay: hasReplay(b) });
  }
  return [...out.values()];
}

export type LabelKind = 'mine' | 'enemy' | 'neutral';

/**
 * Label hierarchy: mine always (from region zoom), enemy when selected or near my land (all at close zoom),
 * neutral at close zoom only. A selected region always shows its name; nothing shows when zoomed right out.
 */
export function labelShown(o: {
  kind: LabelKind;
  selected: boolean;
  tier: ZoomTier;
  near: boolean;
}): boolean {
  if (o.selected) return true;
  if (o.tier === 'kingdom') return false;
  if (o.kind === 'mine') return true;
  if (o.kind === 'enemy') return o.near || o.tier === 'detail';
  return o.tier === 'detail';
}

/** Regions that share a road with one of mine. */
export function nearMine(
  regions: readonly { id: string; ownerKingdomId: string | null }[],
  edges: readonly { a: string; b: string }[],
  myKingdomId: string,
): Set<string> {
  const mine = new Set(regions.filter((r) => r.ownerKingdomId === myKingdomId).map((r) => r.id));
  const near = new Set<string>();
  for (const { a, b } of edges) {
    if (mine.has(a)) near.add(b);
    if (mine.has(b)) near.add(a);
  }
  return near;
}

const KEY = 'mamalik.reports-seen.';
export function readSeenReports(kingdomId: string): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY + kingdomId) ?? '[]');
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}
export function writeSeenReports(kingdomId: string, ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(KEY + kingdomId, JSON.stringify([...ids].slice(-60)));
  } catch {
    // Without storage the banner simply shows again after a reload.
  }
}
