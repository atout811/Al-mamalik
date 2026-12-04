/**
 * Pure data behind the work dock (docs/visual-language.md: Work dock): one round portrait per running build
 * and per running training batch, plus the finished ones that wait for a tap. Rendering is in `mapBuild.ts`.
 */
import type {
  KingdomEconomyView,
  MapSiteKind,
  SlotBuilding,
  TrainingEntryView,
  BuildQueueEntryView,
} from '@mamalik/shared';

export type DockArt =
  | { type: 'site'; site: MapSiteKind }
  | { type: 'slot'; building: SlotBuilding }
  | { type: 'unit'; unit: TrainingEntryView['unit'] };

/** What stays of a finished order until the player taps it. */
export type DockDone = { id: string; kind: 'build' | 'train'; regionId: string; art: DockArt };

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
  running.sort((a, b) => a.leftMs - b.leftMs);
  const ids = new Set(running.map((r) => r.id));
  const finished: DockItem[] = done
    .filter((d) => !ids.has(d.id))
    .map((d) => ({ ...d, progress: 1, leftMs: 0, done: true }));
  return [...finished, ...running];
}

/** The portraits to draw and how many more are hidden behind a "+n" chip. */
export function visibleDock<T>(items: readonly T[], max = DOCK_MAX): { shown: T[]; more: number } {
  if (items.length <= max) return { shown: [...items], more: 0 };
  return { shown: items.slice(0, max - 1), more: items.length - (max - 1) };
}
