/**
 * Pure data behind the work dock (docs/visual-language.md: Work dock): one round portrait per running build
 * and per running training batch, plus the finished ones that wait for a tap. Rendering is in `mapBuild.ts`.
 */
import type {
  KingdomEconomyView,
  MapArmyView,
  MapSiteKind,
  SlotBuilding,
  TrainingEntryView,
  BuildQueueEntryView,
} from '@mamalik/shared';

export type DockArt =
  | { type: 'site'; site: MapSiteKind }
  | { type: 'slot'; building: SlotBuilding }
  | { type: 'unit'; unit: TrainingEntryView['unit'] }
  /** An army walking over own land (my colour, the pack warrior). */
  | { type: 'army' };

/** What stays of a finished order until the player taps it. */
export type DockDone = { id: string; kind: 'build' | 'train' | 'move'; regionId: string; art: DockArt };

export type DockItem = DockDone & {
  /** 0..1 of the order's time gone (1 when done). */
  progress: number;
  leftMs: number;
  done: boolean;
};

/** Portraits that fit above the nav at 360 px (48 px + 8 px gaps); the rest collapse into a "+n" chip. */
export const DOCK_MAX = 6;

export const buildArt = (q: Pick<BuildQueueEntryView, 'target' | 'building'>): DockArt =>
  q.target === 'site'
    ? { type: 'site', site: q.building as MapSiteKind }
    : { type: 'slot', building: q.building as SlotBuilding };

export const trainArt = (t: Pick<TrainingEntryView, 'unit'>): DockArt => ({ type: 'unit', unit: t.unit });

export const buildDockId = (q: Pick<BuildQueueEntryView, 'id'>) => `build:${q.id}`;
export const trainDockId = (t: Pick<TrainingEntryView, 'id'>) => `train:${t.id}`;
export const moveDockId = (a: Pick<MapArmyView, 'id'>) => `move:${a.id}`;

/** When my army set off, as far as the phone knows (the move order's time, else a guess from the leg). */
export type MoveStarts = ReadonlyMap<string, number>;

/** My armies walking over own land (status 'moving'). */
export const movingArmies = (armies: readonly MapArmyView[] | undefined): MapArmyView[] =>
  (armies ?? []).filter((a) => a.mine && a.status === 'moving' && a.arrivesAt !== null);

/**
 * A guess for when a move began, for an army the phone first sees mid-walk: every road takes the same time, so
 * the leg in progress tells how long one road is; the roads already walked are unknown, so the ring starts at
 * this leg and fills from there.
 */
export function guessMoveStart(a: Pick<MapArmyView, 'progress' | 'legEndsAt'>, fetchedAt: number): number {
  const left = Math.max(0, a.legEndsAt - fetchedAt);
  const leg = a.progress < 1 ? left / Math.max(0.05, 1 - a.progress) : left;
  return fetchedAt - a.progress * leg;
}

const progressOf = (startedAt: number | null, completesAt: number, now: number) => {
  const span = Math.max(1, completesAt - (startedAt ?? completesAt));
  return Math.min(1, Math.max(0, (now - (startedAt ?? now)) / span));
};

/**
 * Finished orders first (they want a tap), then running ones, the soonest to finish first. Waiting orders
 * (not started) are not shown: the dock is for what is happening now.
 */
export function dockItems(
  economy: KingdomEconomyView | null | undefined,
  now: number,
  done: readonly DockDone[] = [],
  armies: readonly MapArmyView[] = [],
  starts: MoveStarts = new Map(),
): DockItem[] {
  const running: DockItem[] = [];
  for (const q of economy?.queue ?? []) {
    if (q.status !== 'in_progress' || q.completesAt === null) continue;
    running.push({
      id: buildDockId(q),
      kind: 'build',
      regionId: q.regionId,
      art: buildArt(q),
      progress: progressOf(q.startedAt, q.completesAt, now),
      leftMs: Math.max(0, q.completesAt - now),
      done: false,
    });
  }
  for (const t of economy?.training ?? []) {
    if (t.status !== 'in_progress' || t.completesAt === null) continue;
    running.push({
      id: trainDockId(t),
      kind: 'train',
      regionId: t.regionId,
      art: trainArt(t),
      progress: progressOf(t.startedAt, t.completesAt, now),
      leftMs: Math.max(0, t.completesAt - now),
      done: false,
    });
  }
  for (const a of movingArmies(armies)) {
    const arrives = a.arrivesAt as number;
    running.push({
      id: moveDockId(a),
      kind: 'move',
      regionId: a.targetRegionId ?? a.to,
      art: { type: 'army' },
      progress: progressOf(starts.get(a.id) ?? null, arrives, now),
      leftMs: Math.max(0, arrives - now),
      done: false,
    });
  }
  running.sort((a, b) => a.leftMs - b.leftMs);
  const ids = new Set(running.map((r) => r.id));
  const finished: DockItem[] = done
    .filter((d) => !ids.has(d.id))
    .map((d) => ({ ...d, progress: 1, leftMs: 0, done: true }));
  return [...finished, ...running];
}

/** Finished orders that bring out the button clearing them all; a single one is just tapped. */
export const DOCK_CLEAR_MIN = 2;

/** The dock's row: the clear-all button takes one place, so the row never grows past `max`. */
export function dockRow(
  items: readonly DockItem[],
  max = DOCK_MAX,
): { clear: boolean; shown: DockItem[]; more: number } {
  const clear = items.filter((i) => i.done).length >= DOCK_CLEAR_MIN;
  return { clear, ...visibleDock(items, clear ? max - 1 : max) };
}

/** The portraits to draw and how many more are hidden behind a "+n" chip. */
export function visibleDock<T>(items: readonly T[], max = DOCK_MAX): { shown: T[]; more: number } {
  if (items.length <= max) return { shown: [...items], more: 0 };
  return { shown: items.slice(0, max - 1), more: items.length - (max - 1) };
}
