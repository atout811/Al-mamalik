/**
 * Floating numbers over a squad (damage, heals, "هربوا!"). Pure: at most 2 per squad at a time, each in its
 * own slot (left low, right high) so two never stack; a third pushes the oldest out.
 */

export const FLOATS_PER_SQUAD = 2;

/** Slot offset from the squad's float origin (above its heads): slot 0 left, slot 1 right and higher. */
export function floatOffset(slot: number, cellW: number): { dx: number; dy: number } {
  return slot === 0 ? { dx: -0.22 * cellW, dy: 0 } : { dx: 0.22 * cellW, dy: -16 };
}

export class FloatSlots<T> {
  private readonly slots: (T | null)[] = Array.from({ length: FLOATS_PER_SQUAD }, () => null);
  /** Oldest first. */
  private order: number[] = [];

  /** A slot for `item`; when both are busy, the oldest is handed back as `evicted` (remove it now). */
  take(item: T): { slot: number; evicted: T | null } {
    let slot = this.slots.indexOf(null);
    let evicted: T | null = null;
    if (slot < 0) {
      slot = this.order[0] ?? 0;
      evicted = this.slots[slot] ?? null;
    }
    this.slots[slot] = item;
    this.order = [...this.order.filter((s) => s !== slot), slot];
    return { slot, evicted };
  }

  /** The item's float has finished. */
  release(item: T): void {
    const slot = this.slots.indexOf(item);
    if (slot < 0) return;
    this.slots[slot] = null;
    this.order = this.order.filter((s) => s !== slot);
  }

  /** The floats still showing. */
  items(): T[] {
    return this.slots.filter((x): x is T => x !== null);
  }

  get count(): number {
    return this.slots.filter((s) => s !== null).length;
  }

  clear(): void {
    this.slots.fill(null);
    this.order = [];
  }
}

/** Breathing idle: a slow seeded scale pulse, so squads that don't act this round still live. */
export const BREATH_MIN_MS = 1100;
export const BREATH_MAX_MS = 1500;
export const BREATH_SCALE = 0.035;

/** Period and phase (ms) of one figure's breathing, from a seed hash (never Math.random). */
export function breath(
  hash01: (a: number, b: number) => number,
  id: number,
  i: number,
): { period: number; phase: number } {
  const period = BREATH_MIN_MS + Math.round(hash01(id * 3 + i, 41) * (BREATH_MAX_MS - BREATH_MIN_MS));
  return { period, phase: Math.round(hash01(id * 3 + i, 43) * period) };
}
