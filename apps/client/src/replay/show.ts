/** Pure helpers for the battle show: how many soldiers a squad draws, where they stand, how arrows fly, how fast it plays. */
import type { UnitId } from '@mamalik/shared';
import type { Point } from '../kingdom/townLayout.ts';

/** Presentation numbers. The sim never reads these, so balance stays untouched. */
export const SHOW = {
  /** Head count one drawn soldier stands for. */
  troopsPerFigure: 2,
  maxFigures: 14,
  /** A siege crew is this many pawns around its engine. */
  crewFigures: 2,
  /** Pixels between soldiers in a block (open ground / on a wall). */
  spacing: 24,
  wallSpacing: 15,
  /** The whole battle should play in about this many seconds at normal speed. */
  targetSeconds: 40,
  minTicksPerSecond: 1.5,
  maxTicksPerSecond: 4,
  /** Arrows in one volley, and how long each one flies (share of a tick). */
  arrowsPerVolley: 5,
  arrowFlight: 0.55,
  arrowStagger: 0.1,
  /** Camera follows the action at this multiple of the fit-everything zoom. */
  followZoom: 2.8,
  /** How long a manual pan or zoom keeps the camera off the action. */
  handsOffMs: 3500,
  /** How long a fallen soldier takes to drop. */
  fallMs: 850,
  floaterMs: 1000,
} as const;

export const SIEGE_CREW: ReadonlySet<UnitId> = new Set<UnitId>(['ram', 'catapult', 'ladders', 'digger']);

export function figureCount(unit: UnitId, count: number): number {
  if (count <= 0) return 0;
  if (SIEGE_CREW.has(unit)) return Math.min(SHOW.crewFigures, Math.max(1, count));
  return Math.max(1, Math.min(SHOW.maxFigures, Math.ceil(count / SHOW.troopsPerFigure)));
}

/** Ticks of the log per second of playback: short battles are slowed down, long ones sped up, all land near `targetSeconds`. */
export function ticksPerSecond(endTick: number): number {
  const rate = Math.max(1, endTick) / SHOW.targetSeconds;
  return Math.min(SHOW.maxTicksPerSecond, Math.max(SHOW.minTicksPerSecond, rate));
}

/** Stable number in [0, 1) from a key, so scenery and soldier wobble never change between plays. */
export function hash01(key: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519);
  h ^= h >>> 13;
  return ((h >>> 0) % 100000) / 100000;
}

/** Block formation around (0,0): rows of soldiers with a little deterministic wobble. */
export function formation(n: number, spacing: number, key: string): Point[] {
  if (n <= 0) return [];
  const cols = Math.max(1, Math.min(n, Math.ceil(Math.sqrt(n * 1.5))));
  const rows = Math.ceil(n / cols);
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    const col = i % cols;
    const wobbleX = (hash01(key, i * 2) - 0.5) * spacing * 0.35;
    const wobbleY = (hash01(key, i * 2 + 1) - 0.5) * spacing * 0.3;
    out.push([(col - (inRow - 1) / 2) * spacing + wobbleX, (row - (rows - 1) / 2) * spacing * 0.8 + wobbleY]);
  }
  return out;
}

export interface ArcPoint {
  x: number;
  y: number;
  /** Direction of flight in radians, for turning the arrow. */
  angle: number;
}

/** A shot that rises and falls: straight line plus a parabola of height `lift`. */
export function arc(from: Point, to: Point, t: number, lift: number): ArcPoint {
  const k = Math.max(0, Math.min(1, t));
  const x = from[0] + (to[0] - from[0]) * k;
  const y = from[1] + (to[1] - from[1]) * k - 4 * lift * k * (1 - k);
  const dx = to[0] - from[0];
  const dy = to[1] - from[1] - 4 * lift * (1 - 2 * k);
  return { x, y, angle: Math.atan2(dy, dx) };
}

/** Height of an arrow's arc for a given distance: far shots lob higher. */
export const arcLift = (distance: number) => 18 + Math.min(70, distance * 0.28);
