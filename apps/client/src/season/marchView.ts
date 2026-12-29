/**
 * Pure helpers for marches on the season map (step 9): where a march may go, where an army stands on its road,
 * and how armies on the same road merge into one calm marker (docs/visual-language.md "Map marker: army").
 */
import {
  eraPeaceUntil,
  FORMATION_V6,
  arrivalLabel,
  awakeBetween,
  timedActive,
  type SimCounts,
  type MapArmyView,
  type AidView,
  type MapWarningView,
  type SeasonMapView,
} from '@mamalik/shared';
import { gameNow } from './gameClock.ts';
import { seasonClock, setSeasonClock } from './seasonClock.ts';
import { arDigits } from '../digits.ts';
import { allUnitsNow, isCombatV6 } from '../rules.ts';
import type { Pt } from './mapGeometry.ts';

/** A gently bent path between two centres: a quadratic bezier whose bend is seeded by the road's ids. */
export function roadCurve(a: Pt, b: Pt, seed: string): Pt[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const bend = (((h >>> 0) % 1000) / 1000 - 0.5) * 0.36;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const cx = a[0] + dx / 2 - dy * bend;
  const cy = a[1] + dy / 2 + dx * bend;
  const out: Pt[] = [];
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]]);
  }
  return out;
}

/** The point `t` (0..1) of the way along a polyline by length, and the heading there (radians). */
export function pointAlong(pts: readonly Pt[], t: number): { x: number; y: number; angle: number } {
  const first = pts[0] ?? [0, 0];
  if (pts.length < 2) return { x: first[0], y: first[1], angle: 0 };
  const lens: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1] as Pt;
    const q = pts[i] as Pt;
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    lens.push(l);
    total += l;
  }
  let want = Math.min(1, Math.max(0, t)) * total;
  for (let i = 1; i < pts.length; i++) {
    const l = lens[i - 1] ?? 0;
    const p = pts[i - 1] as Pt;
    const q = pts[i] as Pt;
    if (want <= l || i === pts.length - 1) {
      const k = l > 0 ? Math.min(1, want / l) : 0;
      return {
        x: p[0] + (q[0] - p[0]) * k,
        y: p[1] + (q[1] - p[1]) * k,
        angle: Math.atan2(q[1] - p[1], q[0] - p[0]),
      };
    }
    want -= l;
  }
  return { x: first[0], y: first[1], angle: 0 };
}

/** Foreign land reachable on known roads, using only transit allowed for the final owner. */
export function marchTargets(map: SeasonMapView, fromId: string, now = gameNow()): string[] {
  const me = map.myKingdomId;
  const byId = new Map(map.regions.map((region) => [region.id, region]));
  if (!me || byId.get(fromId)?.ownerId !== me) return [];
  const transit = new Set<string>();
  if (!map.season?.dailyClash) transit.add(me);
  for (const pact of map.pacts ?? []) {
    if (pact.kind === 'full' && pact.kingdoms.includes(me) && timedActive(pact.endsAt, now)) {
      for (const id of pact.kingdoms) if (id !== me) transit.add(id);
    }
  }
  for (const agreement of map.agreements ?? []) {
    if (
      agreement.status === 'active' &&
      agreement.proposerId === me &&
      timedActive(agreement.endsAt, now) &&
      agreement.terms.kind === 'passage' &&
      (agreement.terms.purpose === 'offensive' || agreement.terms.purpose === 'all')
    ) {
      transit.add(agreement.recipientId);
    }
  }
  const next = new Map<string, string[]>();
  for (const [a, b] of map.roads) {
    next.set(a, [...(next.get(a) ?? []), b]);
    next.set(b, [...(next.get(b) ?? []), a]);
  }

  const targetsFrom = (excluded: string | null): Set<string> => {
    const seen = new Set([fromId]);
    const queue = [fromId];
    const targets = new Set<string>();
    for (const at of queue) {
      for (const id of next.get(at) ?? []) {
        if (seen.has(id)) continue;
        seen.add(id);
        const region = byId.get(id);
        if (!region || region.fog === 'unseen') continue;
        const owner = region.ownerId;
        if (owner !== me && (excluded === null || owner === excluded)) targets.add(id);
        if (owner !== null && owner !== excluded && transit.has(owner)) queue.push(id);
      }
    }
    return targets;
  };

  const out = targetsFrom(null);
  // First era: neutral land only.
  if (eraPeaceUntil(map.season?.eraPlan, now) !== null)
    for (const id of out) if (byId.get(id)?.ownerId) out.delete(id);
  for (const owner of transit) {
    if (owner === me) continue;
    const reachable = targetsFrom(owner);
    for (const id of out) {
      if (byId.get(id)?.ownerId === owner && !reachable.has(id)) out.delete(id);
    }
  }
  for (const id of out) if (sentArmy(map, id)) out.delete(id);
  return [...out].sort();
}

/** With the war rules: my army already going to that region (or fighting there); the next waits for its battle. */
export const sentArmy = (map: SeasonMapView, targetId: string): MapArmyView | undefined =>
  map.season?.warRules
    ? map.armies.find(
        (a) =>
          a.mine && a.targetRegionId === targetId && (a.status === 'marching' || a.status === 'fighting'),
      )
    : undefined;

/** Which goals a target allows (GDD §8, decisions step 9): bandit land is occupied, a capital only raided. */
export function goalsFor(map: SeasonMapView, targetId: string): { occupy: boolean; raid: boolean } {
  const r = map.regions.find((x) => x.id === targetId);
  if (!r || r.ownerId === map.myKingdomId) return { occupy: false, raid: false };
  if (r.ownerId === null) return { occupy: true, raid: false };
  return { occupy: !r.isCapital, raid: true };
}

/**
 * Where the army is now: the server's progress at `fetchedAt`, walked on toward the end of the leg at the
 * same pace (the truce stops the clock).
 */
export function liveProgress(a: Pick<MapArmyView, 'progress' | 'legEndsAt'>, fetchedAt: number, now: number) {
  if (now <= fetchedAt || a.legEndsAt <= fetchedAt) return a.progress;
  const clock = seasonClock();
  const span = awakeBetween(clock, fetchedAt, a.legEndsAt);
  if (span <= 0) return 1;
  const done = awakeBetween(clock, fetchedAt, Math.min(now, a.legEndsAt)) / span;
  return Math.min(1, a.progress + (1 - a.progress) * done);
}

export const WARNING_SHEET_MAX_HEIGHT = 0.5;

export function activeWarnings(map: SeasonMapView, now: number): MapWarningView[] {
  return map.warnings.filter((w) => w.arrivesAt > now).sort((a, b) => a.arrivesAt - b.arrivesAt);
}

/** Display only the current, visible leg sent by the server. The rest of the march is unknown. */
export function visibleWarningLeg(map: SeasonMapView, warning: MapWarningView): MapArmyView | undefined {
  const army = map.armies.find((a) => a.id === warning.armyId && a.status === 'marching');
  if (!army) return;
  const visible = (id: string) => map.regions.some((r) => r.id === id && r.fog === 'visible');
  if (visible(army.from) && visible(army.to)) return army;
}

export type ArmyKind = 'incoming' | 'mine' | 'other';

export interface ArmyGroup {
  /** The road segment (ids sorted), one marker per segment. */
  key: string;
  /** The leading army: its direction, place and colour stand for the group. */
  lead: MapArmyView;
  armies: MapArmyView[];
  kind: ArmyKind;
  /** Arrival shown on the chip: own armies (timer) and incoming ones (red ⚠). Null for others. */
  chipAt: number | null;
  /** An own army carrying loot. */
  loot: boolean;
  aid?: true;
}

export const segmentKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

const RANK: Record<ArmyKind, number> = { incoming: 0, mine: 1, other: 2 };

export function armyKind(a: MapArmyView, warned: ReadonlySet<string>): ArmyKind {
  if (a.mine) return 'mine';
  return warned.has(a.id) ? 'incoming' : 'other';
}

/**
 * Armies on the same road segment become one marker with a count. The group takes the most important member's
 * look: an attack on me first, then my own army, then anyone else (dim, no chip).
 */
export function groupArmies(
  armies: readonly MapArmyView[],
  warnings: readonly MapWarningView[],
): ArmyGroup[] {
  const warned = new Set(warnings.map((w) => w.armyId));
  const byKey = new Map<string, MapArmyView[]>();
  for (const a of armies) {
    if (a.from === a.to) continue;
    const k = segmentKey(a.from, a.to);
    byKey.set(k, [...(byKey.get(k) ?? []), a]);
  }
  const out: ArmyGroup[] = [];
  for (const [key, list] of byKey) {
    const sorted = [...list].sort(
      (x, y) =>
        RANK[armyKind(x, warned)] - RANK[armyKind(y, warned)] ||
        (x.arrivesAt ?? Infinity) - (y.arrivesAt ?? Infinity) ||
        (x.id < y.id ? -1 : 1),
    );
    const lead = sorted[0] as MapArmyView;
    const kind = armyKind(lead, warned);
    out.push({
      key,
      lead,
      armies: sorted,
      kind,
      chipAt: kind === 'other' ? null : lead.arrivesAt,
      loot: sorted.some((a) => a.mine && !!a.cargo),
    });
  }
  return out.sort((x, y) => (x.key < y.key ? -1 : 1));
}

/** Reuses the army marker with the sender's livery, while keeping aid out of army commands. */
export function aidMarchGroup(
  aid: AidView,
  color: number,
  fetchedAt: number,
): { group: ArmyGroup; path: string[] } | null {
  const path = aid.path;
  const from = path?.[0];
  const to = path?.at(-1);
  if (
    aid.status !== 'marching' ||
    !path ||
    !from ||
    !to ||
    from === to ||
    aid.arrivesAt === null ||
    aid.departsAt === undefined
  )
    return null;
  const clock = seasonClock();
  const duration = awakeBetween(clock, aid.departsAt, aid.arrivesAt);
  const elapsed = awakeBetween(clock, aid.departsAt, fetchedAt);
  const lead: MapArmyView = {
    id: aid.id,
    kingdomId: aid.senderId,
    color,
    mine: true,
    status: 'marching',
    from,
    to,
    legEndsAt: aid.arrivesAt,
    progress: duration > 0 ? Math.min(1, Math.max(0, elapsed / duration)) : 0,
    size: 'small',
    targetRegionId: aid.targetRegionId,
    arrivesAt: aid.arrivesAt,
    units: { [aid.unit]: aid.count },
  };
  return {
    group: {
      key: 'aid:' + aid.id,
      lead,
      armies: [lead],
      kind: 'mine',
      chipAt: aid.arrivesAt,
      loot: false,
      aid: true,
    },
    path,
  };
}

export const SIZE_NAME: Record<MapArmyView['size'], string> = {
  small: 'جيش صغير',
  medium: 'جيش متوسط',
  large: 'جيش كبير',
};

/**
 * A map payload with every step 9 field present: an older or partial server answer (no `armies`, no
 * `warnings`, an army without `legEndsAt`) must never crash the map.
 */
export function withMapDefaults(map: SeasonMapView): SeasonMapView {
  const m = map as Partial<SeasonMapView> & SeasonMapView;
  setSeasonClock(m);
  return {
    ...m,
    kingdoms: m.kingdoms ?? [],
    regions: m.regions ?? [],
    roads: m.roads ?? [],
    armies: (m.armies ?? []).map((a) => ({ ...a, legEndsAt: a.legEndsAt ?? 0 })),
    warnings: m.warnings ?? [],
  };
}

/** The shared arrival label ("بكره الساعة HH:MM بتوقيت القاهرة") in Arabic-Indic digits. */
export const arrivalText = (at: number, now: number): string => arDigits(arrivalLabel(at, now));

/**
 * Where on its road a marker may stand: never inside a castle or house at either end (the road's middle part).
 * An army that just left, or is about to arrive, waits at the edge of the town.
 */
export const ROAD_SPAN = { from: 0.22, to: 0.78 } as const;
export const onRoad = (progress: number): number =>
  ROAD_SPAN.from + (ROAD_SPAN.to - ROAD_SPAN.from) * Math.min(1, Math.max(0, progress));

/** Time left with its units: "1 س و26 د", "2 س", "45 د". It changes once a minute. */
export function chipTime(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  if (min < 60) return `${arDigits(min)} د`;
  const h = `${arDigits(Math.floor(min / 60))} س`;
  return min % 60 ? `${h} و${arDigits(min % 60)} د` : h;
}

/** `chipTime` for places redrawn every second: under an hour it also counts seconds, "45 د و10 ث". */
export function liveChipTime(ms: number): string {
  const s = Math.max(1, Math.ceil(ms / 1000));
  if (s >= 3600) return chipTime(ms);
  if (s < 60) return `${arDigits(s)} ث`;
  const m = `${arDigits(Math.floor(s / 60))} د`;
  return s % 60 ? `${m} و${arDigits(s % 60)} ث` : m;
}

/** When land I just took goes back to full output: the map chip over it. */
export const settleChipText = (msLeft: number): string => `هيستقر بعد ${liveChipTime(msLeft)}`;
/** The same on the region card, with what it costs until then. */
export const settleCardText = (msLeft: number): string => `بيطلّع نص إنتاجه، ${settleChipText(msLeft)}`;

/** Owned regions with stationed forces that can reach `targetId` (or `fromId` if specified). */
export function availableAttackRegions(map: SeasonMapView, targetId?: string, fromId?: string) {
  return map.regions
    .filter(
      (r) =>
        r.ownerId === map.myKingdomId &&
        (!fromId || r.id === fromId) &&
        (!targetId || marchTargets(map, r.id).includes(targetId)) &&
        headCount(r.garrison ?? {}) > 0,
    )
    .sort((a, b) => headCount(b.garrison ?? {}) - headCount(a.garrison ?? {}) || a.id.localeCompare(b.id));
}

/** Legacy helper kept for compatibility: returns idle standing armies if any exist. */
export function availableAttackArmies(map: SeasonMapView, targetId?: string, fromId?: string): MapArmyView[] {
  return (map.armies ?? [])
    .filter(
      (a) =>
        a.mine &&
        a.status === 'idle' &&
        !!a.regionId &&
        map.regions.some((r) => r.id === a.regionId && r.ownerId === map.myKingdomId) &&
        (!fromId || a.regionId === fromId) &&
        (!targetId || marchTargets(map, a.regionId).includes(targetId)) &&
        headCount(a.units ?? {}) > 0,
    )
    .sort((a, b) => headCount(b.units ?? {}) - headCount(a.units ?? {}) || a.id.localeCompare(b.id));
}
/** What a foreign or bandit card offers: attack from my best region, or why not (never hidden). */
export type AttackOption =
  | { kind: 'attack'; fromId: string; fromName: string }
  | { kind: 'no_troops'; trainAt: string }
  | { kind: 'armies_unavailable' }
  | { kind: 'no_land' }
  /** My army is on its way there: one at a time (seasons with the war rules). */
  | { kind: 'army_sent'; arrivesAt: number | null }
  /** My land touches it, but mountains close the border. */
  | { kind: 'mountains' }
  /** First era: no attacks between players until then. */
  | { kind: 'era_peace'; until: number };

/**
 * The attack action on a card of land that is not mine (seen land only; null otherwise). The source is my region
 * with the most soldiers among those that reach it; with none, the nearest region of mine with a barracks (or
 * any that reaches it) is where to train.
 */
export function attackOption(map: SeasonMapView, targetId: string, now = gameNow()): AttackOption | null {
  const target = map.regions.find((r) => r.id === targetId);
  if (!target || target.fog === 'unseen' || !map.myKingdomId || target.ownerId === map.myKingdomId)
    return null;
  const peace = target.ownerId ? eraPeaceUntil(map.season?.eraPlan, now) : null;
  if (peace !== null) return { kind: 'era_peace', until: peace };
  const sent = sentArmy(map, targetId);
  if (sent) return { kind: 'army_sent', arrivesAt: sent.arrivesAt };
  const mine = map.regions.filter((r) => r.ownerId === map.myKingdomId);
  const reach = mine.filter((r) => marchTargets(map, r.id).includes(targetId));
  if (!reach.length) {
    const own = new Set(mine.map((r) => r.id));
    const walled = (map.season?.kingdomsMap?.walls ?? []).some(
      ([a, b]) => (a === targetId && own.has(b)) || (b === targetId && own.has(a)),
    );
    return { kind: walled ? 'mountains' : 'no_land' };
  }
  const best = availableAttackRegions(map, targetId)[0];
  if (best)
    return {
      kind: 'attack',
      fromId: best.id,
      fromName: best.name ?? 'إقليم',
    };
  if ((map.armies ?? []).some((a) => a.mine) || mine.some((r) => headCount(r.garrison ?? {}) > 0))
    return { kind: 'armies_unavailable' };
  const barracks = (r: (typeof mine)[number]) =>
    (r.slots ?? []).some((s) => s.building === 'barracks' && s.level > 0);
  const train = reach.find(barracks) ?? mine.find(barracks) ?? reach[0];
  return { kind: 'no_troops', trainAt: (train ?? reach[0])?.id ?? targetId };
}

// ---------------------------------------------------------------- safe send default (batch 1)

/** The share of each unit type a new march starts with; the rest stays home. */
export const SAFE_SEND_SHARE = 0.6;

const headCount = (c: SimCounts): number => allUnitsNow().reduce((n, u) => n + (c[u] ?? 0), 0);

/** ~60% of every unit type (rounded down); a garrison of one soldier still sends something. */
export function safeSend(garrison: SimCounts): SimCounts {
  const units = allUnitsNow();
  const out: SimCounts = {};
  for (const u of units) {
    const n = Math.floor((garrison[u] ?? 0) * SAFE_SEND_SHARE);
    if (n > 0) out[u] = n;
  }
  if (headCount(out) === 0) {
    const biggest = [...units].sort((a, b) => (garrison[b] ?? 0) - (garrison[a] ?? 0))[0];
    if (biggest && (garrison[biggest] ?? 0) > 0) out[biggest] = 1;
  }
  return isCombatV6() ? capCounts(out, V6_ARMY_CAP) : out;
}

/** Active combat army cap: up to 100 soldiers per battle (owner decision 2026-12-21). */
export const V6_ARMY_CAP = FORMATION_V6.maxFighters;

/** Trim `counts` to `cap` fighters in all, taking from the largest stack first (stable order). */
export function capCounts(counts: SimCounts, cap: number): SimCounts {
  const out: SimCounts = { ...counts };
  let extra = headCount(out) - cap;
  const order = [...allUnitsNow()].sort((a, b) => (out[b] ?? 0) - (out[a] ?? 0));
  while (extra > 0) {
    const u = order.sort((a, b) => (out[b] ?? 0) - (out[a] ?? 0))[0];
    if (!u || (out[u] ?? 0) <= 0) break;
    out[u] = (out[u] ?? 0) - 1;
    extra--;
  }
  for (const u of allUnitsNow()) if ((out[u] ?? 0) <= 0) Reflect.deleteProperty(out, u);
  return out;
}

/**
 * Combat V6 quick fill: up to `cap` fighters in the garrison's own mix (largest remainders, never above what
 * is there). A garrison of `cap` or fewer sends everyone.
 */
export function fillArmy(garrison: SimCounts, cap = V6_ARMY_CAP): SimCounts {
  const units = allUnitsNow().filter((u) => (garrison[u] ?? 0) > 0);
  const total = units.reduce((n, u) => n + (garrison[u] ?? 0), 0);
  const out: SimCounts = {};
  if (total <= 0) return out;
  if (total <= cap) {
    for (const u of units) out[u] = garrison[u] ?? 0;
    return out;
  }
  const quota = units.map((u) => {
    const exact = ((garrison[u] ?? 0) * cap) / total;
    return { u, n: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let left = cap - quota.reduce((n, q) => n + q.n, 0);
  for (const q of [...quota].sort((a, b) => b.rem - a.rem)) {
    if (left <= 0) break;
    if (q.n < (garrison[q.u] ?? 0)) {
      q.n++;
      left--;
    }
  }
  for (const q of quota) if (q.n > 0) out[q.u] = q.n;
  return out;
}

/** One line under the V6 march sheet saying what a win does on this target (no goal choice in V6). */
export function v6OutcomeHint(
  target: { isCapital?: boolean; ownerId: string | null } | undefined,
  targetIsCore?: boolean,
): string {
  if (targetIsCore || target?.isCapital) return 'أرض محمية: غنيمة بس';
  return 'لو كسبت هتاخد الإقليم';
}

/** Own soldiers that stay in the region after sending `sent` from `garrison`. */
export function stayingHome(garrison: SimCounts, sent: SimCounts): number {
  return allUnitsNow().reduce((n, u) => n + Math.max(0, (garrison[u] ?? 0) - (sent[u] ?? 0)), 0);
}

/** True when the send would leave the region without any of its own troops (only the free home guard). */
export const leavesEmpty = (garrison: SimCounts, sent: SimCounts): boolean =>
  headCount(garrison) > 0 && headCount(sent) > 0 && stayingHome(garrison, sent) === 0;
