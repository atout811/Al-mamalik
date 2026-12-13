/** Replay-only cinematic hints. The stored log and the frame it produced are the only sources of events/positions. */
import { isSimV4Log, type LegacySimLog, type SimEvent } from '@mamalik/shared';
import type { ArenaLayout } from './layout.ts';
import type { Frame } from './timeline.ts';

export const HYBRID_MAX_MOMENTS = 2;
export const HYBRID_MOMENT_GAP = 3;
/** At least 80% of the wide viewport remains visible along each axis. */
export const HYBRID_MAX_ZOOM = 1.25;
const HYBRID_MIN_ZOOM = 1.06;

export interface FocusCell {
  readonly x: number;
  readonly y: number;
}
export interface HybridMoment {
  readonly round: number;
  readonly kind: 'breach' | 'rout' | 'crit' | 'majorHit';
  readonly eventIndex: number;
  readonly points: readonly FocusCell[];
}

interface Candidate extends HybridMoment {
  readonly priority: number;
  readonly severity: number;
}

/** One actual event per round, at most two across a battle. Ties are deterministic; reduced motion stays wide. */
export function selectHybridMoments(
  log: LegacySimLog,
  frames: readonly Frame[],
  reduced = false,
): ReadonlyMap<number, HybridMoment> {
  if (reduced || isSimV4Log(log)) return new Map();
  const candidates: Candidate[] = [];
  const across = log.board.cols * 2 + log.board.gap;
  const valid = (p: { x: number | null; y: number | null }): p is FocusCell =>
    p.x !== null && p.y !== null && p.x >= 0 && p.x < across && p.y >= 0 && p.y < log.board.rows;
  log.rounds.forEach((events, r) => {
    const frame = frames[r + 1];
    const prev = frames[r];
    if (!frame || !prev) return;
    const squad = (id: number) => frame.squads.find((s) => s.id === id);
    const piece = (id: number) => frame.pieces.find((p) => p.id === id);
    const prior = (id: number) => prev.squads.find((s) => s.id === id);
    const cells = (...subjects: ({ x: number | null; y: number | null } | undefined)[]) => {
      const points = new Map<string, FocusCell>();
      for (const p of subjects) if (p && valid(p)) points.set(`${p.x},${p.y}`, { x: p.x, y: p.y });
      return [...points.values()];
    };
    const choose = (e: SimEvent, eventIndex: number): Candidate | undefined => {
      const base = { round: r + 1, eventIndex };
      if ((e.t === 'wall' || e.t === 'hit') && e.broken && e.piece !== undefined) {
        const p = piece(e.piece);
        const s = squad(e.s);
        if (!p || !s || !valid(p) || !valid(s)) return undefined;
        return {
          ...base,
          kind: 'breach',
          priority: 4,
          severity: p.kind === 'fence' ? 1 : 2,
          points: cells(s, p, e.t === 'hit' ? squad(e.to) : undefined),
        };
      }
      if (e.t === 'rout' && e.men > 0) {
        const s = squad(e.s);
        if (!s || !valid(s)) return undefined;
        return { ...base, kind: 'rout', priority: 3, severity: e.men, points: cells(s) };
      }
      if (e.t !== 'hit') return undefined;
      const striker = squad(e.s);
      const target = squad(e.to);
      if (!striker || !target || !valid(striker) || !valid(target)) return undefined;
      const wiped = events.some((other) => other.t === 'die' && other.s === e.to);
      const lossFraction = e.kill / Math.max(1, prior(e.to)?.men ?? target.size);
      if (e.crit && e.kill > 0 && (wiped || e.kill >= 3))
        return { ...base, kind: 'crit', priority: 2, severity: e.kill, points: cells(striker, target) };
      if (e.kill >= 5 || (e.kill >= 3 && lossFraction >= 0.45))
        return { ...base, kind: 'majorHit', priority: 1, severity: e.kill, points: cells(striker, target) };
      return undefined;
    };
    const round = events
      .map(choose)
      .filter((c): c is Candidate => c !== undefined)
      .sort(rank);
    if (round[0]) candidates.push(round[0]);
  });
  const picked = new Map<number, HybridMoment>();
  for (const c of candidates.sort(rank)) {
    if (picked.size >= HYBRID_MAX_MOMENTS) break;
    if ([...picked.keys()].some((r) => Math.abs(r - c.round) < HYBRID_MOMENT_GAP)) continue;
    const { round, kind, points, eventIndex } = c;
    picked.set(c.round, { round, kind, points, eventIndex });
  }
  return picked;
}

function rank(a: Candidate, b: Candidate): number {
  return (
    b.priority - a.priority || b.severity - a.severity || a.round - b.round || a.eventIndex - b.eventIndex
  );
}

export interface HybridViewport {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
export interface HybridPose {
  readonly zoom: number;
  readonly centerX: number;
  readonly centerY: number;
}

/** CSS-world viewport; includes headroom above the first row, excludes the fixed header and narration/footer. */
export function hybridFocusViewport(L: ArenaLayout): HybridViewport {
  return { x: 0, y: L.header, w: L.w, h: L.narrationY - L.header };
}

export function hybridWidePose(L: ArenaLayout, viewport = hybridFocusViewport(L)): HybridPose {
  return { zoom: 1, centerX: viewport.x + viewport.w / 2, centerY: viewport.y + viewport.h / 2 };
}

/**
 * Fit all subjects with silhouette and adjacent-context padding, then clamp the crop to the wide viewport.
 * For very distant subjects or an empty/invalid moment, use the original wide pose. Pure CSS-world coordinates;
 * the scene applies DPR and never zooms the UI camera.
 */
export function hybridCameraPose(
  L: ArenaLayout,
  board: LegacySimLog['board'],
  moment: HybridMoment,
  viewport = hybridFocusViewport(L),
): HybridPose {
  const wide = hybridWidePose(L, viewport);
  const { x, y, w, h } = viewport;
  if (w <= 0 || h <= 0 || !moment.points.length) return wide;
  const across = board.cols * 2 + board.gap;
  if (
    moment.points.some(
      (p) =>
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < 0 ||
        p.x >= across ||
        p.y < 0 ||
        p.y >= board.rows,
    )
  )
    return wide;
  const xs = moment.points.map((p) => L.boardX + (p.x + 0.5) * L.cellW);
  const ys = moment.points.map((p) => L.boardY + (p.y + 0.5) * L.cellH);
  // The full silhouette can rise above its own row; include it and extra room in front/behind.
  const left = Math.min(...xs) - L.cellW * 0.82;
  const right = Math.max(...xs) + L.cellW * 0.82;
  const top = Math.min(...ys) - Math.max(L.figure + L.cellH * 0.22, L.cellH * 0.85);
  const bottom = Math.max(...ys) + L.cellH * 0.58;
  const focusLeft = Math.max(x, left);
  const focusRight = Math.min(x + w, right);
  const focusTop = Math.max(y, top);
  const focusBottom = Math.min(y + h, bottom);
  if (focusRight <= focusLeft || focusBottom <= focusTop) return wide;
  const zoom = Math.min(HYBRID_MAX_ZOOM, w / (focusRight - focusLeft), h / (focusBottom - focusTop));
  if (zoom < HYBRID_MIN_ZOOM) return wide;
  const halfW = w / zoom / 2;
  const halfH = h / zoom / 2;
  const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
  return {
    zoom,
    centerX: clamp((focusLeft + focusRight) / 2, x + halfW, x + w - halfW),
    centerY: clamp((focusTop + focusBottom) / 2, y + halfH, y + h - halfH),
  };
}
