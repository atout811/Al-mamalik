/**
 * Pure drawing helpers for Tactical Ranks (no Phaser, no DOM): where each soldier stands inside a squad, which
 * figures fall when the log says a squad lost men, where the camera looks and how labels keep apart. Nothing here
 * decides an outcome: every casualty count comes straight from the recorded log.
 */
import {
  BATTLE_SIM_RANKS,
  RANKS_FLAG_ROUTING,
  type CombatRanksEvent,
  type CombatRanksLog,
  type V6xType,
} from '@mamalik/shared';

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** An element the caller knows is there. */
export const nth = <T>(list: ArrayLike<T>, i: number): T => list[i] as T;

/** Deterministic 0..1 value from integers (stable looks and arrow paths, never game luck). */
/** Ticks an arrow or a fire pot is in the air. */
export const SHOT_FLIGHT = 4.2;

export function hash01(a: number, b = 0, c = 0): number {
  let h = Math.imul(a + 0x7f4a7c15, 0x2c1b3c6d) ^ Math.imul(b + 0x165667b1, 0x297a2d39);
  h = Math.imul(h ^ Math.imul(c + 0x27d4eb2f, 0x85ebca6b), 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function rowsFor(count: number, rows: number): number {
  return Math.max(1, Math.min(count, rows));
}

/** Rank (0 = front) of the `j`-th slot of a squad. */
export function rankOfSlot(j: number, count: number, rows: number): number {
  return Math.floor((j * rowsFor(count, rows)) / count);
}

/** Slot `j` in the squad's own frame (front is -y), matching the simulator's footprint. */
export function slotLocal(j: number, count: number, rows: number): Point {
  const r = rowsFor(count, rows);
  const rank = Math.floor((j * r) / count);
  const first = Math.ceil((rank * count) / r);
  const inRank = Math.ceil(((rank + 1) * count) / r) - first;
  return {
    x: (j - first - (inRank - 1) / 2) * BATTLE_SIM_RANKS.fileWidth,
    y: (rank - (r - 1) / 2) * BATTLE_SIM_RANKS.rankDepth,
  };
}

/** World position of a local slot for a squad at (x, y) turned `deg` degrees. */
export function toWorld(x: number, y: number, deg: number, local: Point): Point {
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: x + local.x * cos - local.y * sin, y: y + local.x * sin + local.y * cos };
}

/** Painter's order: farther (smaller y) first, then stable by x. */
export function byDepth<T extends Point>(a: T, b: T): number {
  return a.y - b.y || a.x - b.x;
}

export type CasualtyCause = 'front' | 'scatter' | 'cluster';

/**
 * Which slots lose their soldier: `front` = the men nearest the attacker (melee), `scatter` = anywhere (arrows),
 * `cluster` = one spot (oil and fire). Returns exactly `min(count, slots.length)` distinct slot indices.
 */
export function chooseVictims(
  slots: readonly Point[],
  count: number,
  cause: CasualtyCause,
  seed: number,
  attacker?: Point,
): number[] {
  const k = Math.max(0, Math.min(count, slots.length));
  const centre =
    cause === 'cluster' && slots.length
      ? (slots[Math.floor(hash01(seed, 1) * slots.length)] as Point)
      : attacker;
  const score = slots.map((s, i) => {
    const noise = hash01(seed, i, 7);
    if (cause === 'scatter' || !centre) return { i, v: noise };
    // A little noise so the same edge of a rank does not always go first.
    return { i, v: Math.hypot(s.x - centre.x, s.y - centre.y) + noise * 3 };
  });
  score.sort((a, b) => a.v - b.v);
  return score.slice(0, k).map((s) => s.i);
}

/** Remove the victims; the rearmost survivors step into the gaps so only they have to move. */
export function fillGaps(order: readonly number[], victims: readonly number[]): number[] {
  const gone = new Set(victims);
  const length = order.length - gone.size;
  const movers: number[] = [];
  for (let i = order.length - 1; i >= length; i--) {
    if (!gone.has(i)) movers.push(order[i] as number);
  }
  let m = 0;
  return Array.from({ length }, (_, i) => (gone.has(i) ? (movers[m++] as number) : (order[i] as number)));
}

export interface Epoch {
  readonly tick: number;
  /** Figure id standing in each slot, front rank first. */
  readonly order: readonly number[];
}

export interface Corpse {
  readonly tick: number;
  readonly squad: number;
  readonly figure: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
}

export interface CasualtyTimeline {
  /** Per squad, in tick order; the first one is the deployment. */
  readonly epochs: readonly (readonly Epoch[])[];
  /** Every fallen soldier in tick order. */
  readonly corpses: readonly Corpse[];
  /** Per squad: the tick it left the field alive (null = never). */
  readonly fledAt: readonly (number | null)[];
  /** Per squad: the tick its archers ran out of arrows (Infinity = never). */
  readonly outOfAmmoAt: readonly number[];
}

export const isMeleeUnit = (u: V6xType): boolean =>
  u === 'shieldbearer' || u === 'halberdier' || u === 'cavalry' || u === 'swordsman';

/** Turn the recorded headcounts and shots into who falls, where and when. */
export function buildCasualtyTimeline(log: CombatRanksLog): CasualtyTimeline {
  const outOfAmmoAt = log.squads.map(() => Infinity);
  for (const e of log.events) {
    if (e.kind === 'noammo' && e.actor !== undefined && e.actor >= 0 && e.actor < outOfAmmoAt.length) {
      outOfAmmoAt[e.actor] = Math.min(outOfAmmoAt[e.actor] as number, e.tick);
    }
  }
  const epochs: Epoch[][] = log.squads.map((s) => [
    // A squad born in battle is empty until its birth.
    { tick: 0, order: s.born ? [] : Array.from({ length: s.startN }, (_, i) => i) },
  ]);
  const corpses: Corpse[] = [];
  const fledAt: (number | null)[] = log.squads.map(() => null);
  const wasRouting = log.squads.map(() => false);

  for (const frame of log.frames) {
    for (let i = 0; i < log.squads.length; i++) {
      const meta = nth(log.squads, i);
      const snap = frame.squads[i];
      if (!snap) continue;
      const [x, y, n, rows, angle, , flags] = snap;
      if (meta.born && nth(epochs, i).length === 1) {
        if (n > 0)
          nth(epochs, i).push({ tick: frame.tick, order: Array.from({ length: meta.startN }, (_, f) => f) });
      }
      for (const [k, half] of log.squads.entries()) {
        // The men who left for the other half walk away; they did not fall.
        if (half.born?.from !== i || half.born.tick !== frame.tick || k === i) continue;
        const whole = (nth(epochs, i).at(-1) as Epoch).order;
        nth(epochs, i).push({ tick: frame.tick, order: whole.slice(0, whole.length - half.startN) });
      }
      const last = nth(epochs, i).at(-1) as Epoch;
      const have = last.order.length;
      const routing = (flags & RANKS_FLAG_ROUTING) !== 0 || nth(wasRouting, i);
      wasRouting[i] = (flags & RANKS_FLAG_ROUTING) !== 0;
      if (n >= have) continue;

      const depth = rowsFor(have, rows) * BATTLE_SIM_RANKS.rankDepth;
      const atOwnEdge =
        meta.side === 'attacker' ? y >= BATTLE_SIM_RANKS.height - depth - 16 : y <= depth + 16;
      if (n === 0 && routing && atOwnEdge) {
        // Ran off the field alive: nobody falls.
        fledAt[i] = frame.tick;
        nth(epochs, i).push({ tick: frame.tick, order: [] });
        continue;
      }

      let cause: CasualtyCause = 'cluster';
      let attacker: Point | undefined;
      let rank = 0;
      for (const [from, to] of frame.shots ?? []) {
        const src = log.squads[from];
        if (to !== i || !src || src.side === meta.side) continue;
        const melee = isMeleeUnit(src.unit) || frame.tick >= (outOfAmmoAt[from] as number);
        const r = melee ? 3 : src.unit === 'sapper' ? 2 : 1;
        if (r <= rank) continue;
        rank = r;
        cause = melee ? 'front' : src.unit === 'sapper' ? 'cluster' : 'scatter';
        const at = frame.squads[from];
        attacker = at ? { x: at[0], y: at[1] } : undefined;
      }

      const slots = last.order.map((_, j) => toWorld(x, y, angle, slotLocal(j, have, rows)));
      const victims = chooseVictims(slots, have - n, cause, frame.tick * 31 + i, attacker);
      for (const j of victims) {
        const p = slots[j] as Point;
        corpses.push({
          tick: frame.tick,
          squad: i,
          figure: last.order[j] as number,
          x: p.x,
          y: p.y,
          angle,
        });
      }
      nth(epochs, i).push({ tick: frame.tick, order: fillGaps(last.order, victims) });
    }
  }
  return { epochs, corpses, fledAt, outOfAmmoAt };
}

/** Index of the last epoch at or before `tick`. */
export function epochAt(epochs: readonly Epoch[], tick: number): number {
  let lo = 0;
  let hi = epochs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((epochs[mid] as Epoch).tick <= tick) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/* ------------------------------------------------------------------ camera */

export interface CameraView {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export const FULL_VIEW: CameraView = {
  x: BATTLE_SIM_RANKS.width / 2,
  y: BATTLE_SIM_RANKS.height / 2,
  zoom: 1,
};
export const AUTO_ZOOM_MAX = 1.35;

/** Keep the view inside the field. */
export function clampView(v: CameraView, maxZoom = 2.2): CameraView {
  const zoom = Math.max(1, Math.min(maxZoom, v.zoom));
  const hw = BATTLE_SIM_RANKS.width / 2 / zoom;
  const hh = BATTLE_SIM_RANKS.height / 2 / zoom;
  return {
    zoom,
    x: Math.max(hw, Math.min(BATTLE_SIM_RANKS.width - hw, v.x)),
    y: Math.max(hh, Math.min(BATTLE_SIM_RANKS.height - hh, v.y)),
  };
}

/** A view that holds every point of interest (with room around it), zoomed no further than `AUTO_ZOOM_MAX`. */
export function viewFor(points: readonly Point[]): CameraView {
  if (!points.length) return FULL_VIEW;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  const zoom = Math.min(
    AUTO_ZOOM_MAX,
    BATTLE_SIM_RANKS.width / (x1 - x0 + 110),
    BATTLE_SIM_RANKS.height / (y1 - y0 + 150),
  );
  return clampView({ x: (x0 + x1) / 2, y: (y0 + y1) / 2, zoom }, AUTO_ZOOM_MAX);
}

/** Events the camera must keep on screen. */
export const isDecisive = (e: CombatRanksEvent): boolean =>
  e.kind === 'rout' ||
  e.kind === 'charge' ||
  e.kind === 'brace' ||
  e.kind === 'trap' ||
  e.kind === 'rear' ||
  e.kind === 'breach' ||
  e.kind === 'potburst' ||
  e.kind === 'shieldwall';

/* ------------------------------------------------------------------ labels */

export interface LabelBox {
  x: number;
  y: number;
  readonly w: number;
  readonly h: number;
}

const overlaps = (a: LabelBox, b: LabelBox): boolean =>
  Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

/** Move labels up or down (in place) until they stop covering each other; earlier ones keep their spot. */
export function declutterLabels(
  boxes: readonly LabelBox[],
  minY = 0,
  maxY: number = BATTLE_SIM_RANKS.height,
) {
  const placed: LabelBox[] = [];
  for (const box of boxes) {
    const home = box.y;
    for (const step of [0, 1, -1, 2, -2, 3, -3]) {
      const y = Math.max(minY + box.h / 2, Math.min(maxY - box.h / 2, home + step * (box.h + 1)));
      box.y = y;
      if (!placed.some((p) => overlaps(p, box))) break;
      box.y = home;
    }
    placed.push(box);
  }
}

/** At most two moments worth slowing down for: the first charge home and the rout that starts the end. */
export function turningPoints(log: CombatRanksLog): number[] {
  const first = log.events.find((e) => e.kind === 'charge' || e.kind === 'breach');
  const rout = log.events.find((e) => e.kind === 'rout' && e.side !== log.summary.winner);
  return [first, rout]
    .flatMap((e) => (e ? [e.tick] : []))
    .filter((t, i, all) => i === 0 || t - (all[0] as number) > 12);
}
