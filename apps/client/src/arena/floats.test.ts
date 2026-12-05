import { describe, expect, it } from 'vitest';
import { breath, BREATH_MAX_MS, BREATH_MIN_MS, floatOffset, FloatSlots } from './floats.ts';
import type { Lean } from './layout.ts';
import { leans, type Frame, type PieceFrame, type SquadFrame } from './timeline.ts';

describe('floating numbers', () => {
  it('keeps at most 2 per squad, in different slots, pushing out the oldest', () => {
    const f = new FloatSlots<string>();
    const a = f.take('a');
    const b = f.take('b');
    expect(a.slot).not.toBe(b.slot);
    expect(f.count).toBe(2);
    const c = f.take('c');
    expect(c.evicted).toBe('a');
    expect(c.slot).toBe(a.slot);
    expect(f.count).toBe(2);
    f.release('b');
    const d = f.take('d');
    expect(d.evicted).toBeNull();
    expect(d.slot).toBe(b.slot);
  });

  it('never stacks the two slots', () => {
    const p = floatOffset(0, 44);
    const q = floatOffset(1, 44);
    expect(Math.abs(p.dx - q.dx)).toBeGreaterThanOrEqual(18);
    expect(Math.abs(p.dy - q.dy)).toBeGreaterThanOrEqual(14);
  });
});

describe('breathing idle', () => {
  it('has a seeded period and phase per figure', () => {
    const hash = (a: number, b: number) => ((a * 37 + b * 11) % 100) / 100;
    const all = [0, 1, 2].map((i) => breath(hash, 5, i));
    for (const b of all) {
      expect(b.period).toBeGreaterThanOrEqual(BREATH_MIN_MS);
      expect(b.period).toBeLessThanOrEqual(BREATH_MAX_MS);
      expect(b.phase).toBeLessThanOrEqual(b.period);
    }
    expect(breath(hash, 5, 1)).toEqual(all[1]);
    expect(new Set(all.map((b) => b.phase)).size).toBeGreaterThan(1);
  });
});

const sq = (
  id: number,
  side: 'attacker' | 'defender',
  x: number | null,
  y: number | null,
  state: SquadFrame['state'] = 'field',
): SquadFrame => ({ id, side, unit: 'swordsman', size: 10, x, y, men: state === 'field' ? 10 : 0, state });

const frame = (squads: SquadFrame[], pieces: PieceFrame[] = []): Frame => ({
  round: 0,
  squads,
  pieces,
  men: { attacker: 0, defender: 0 },
  strength: { attacker: 1, defender: 1 },
  cohesion: null,
  broken: null,
});

describe('where a squad stands in its cell', () => {
  it('steps back from a foe right in front (same row or diagonal)', () => {
    const f = frame([sq(0, 'attacker', 4, 2), sq(1, 'defender', 5, 3), sq(2, 'attacker', 1, 0)]);
    const l = leans(f, f, new Map(), false);
    expect(l.get(0)).toBe('engaged');
    expect(l.get(1)).toBe('engaged');
    expect(l.get(2)).toBe('none');
  });

  it('steps back from a standing fence; a broken one or a tower does not count', () => {
    const fence: PieceFrame = { id: 0, kind: 'fence', x: 5, y: 1, hp: 80, maxHp: 80, broken: false };
    const f = frame([sq(0, 'attacker', 4, 1), sq(1, 'defender', 5, 1)], [fence]);
    const l = leans(f, f, new Map(), false);
    expect(l.get(0)).toBe('engaged');
    expect(l.get(1)).toBe('engaged');
    const g = frame([sq(0, 'attacker', 4, 1)], [{ ...fence, broken: true }]);
    expect(leans(g, g, new Map(), false).get(0)).toBe('none');
    const t = frame([sq(0, 'attacker', 4, 1)], [{ ...fence, kind: 'tower' }]);
    expect(leans(t, t, new Map(), false).get(0)).toBe('none');
  });

  it('closes up when the friend in front falls, and holds while the gap stays open', () => {
    const before = frame([sq(0, 'attacker', 2, 2), sq(1, 'attacker', 1, 2), sq(9, 'defender', 7, 0)]);
    const after = frame([sq(0, 'attacker', 2, 2, 'dead'), sq(1, 'attacker', 1, 2), sq(9, 'defender', 7, 0)]);
    // While the round is fought the fallen still stand: nobody moves up yet.
    const during = leans(before, after, new Map(), true);
    expect(during.get(1)).toBe('none');
    const settled = leans(before, after, during, false);
    expect(settled.get(1)).toBe('closeUp');
    // Next round: nothing new, the gap is still open, so it holds.
    const prevLeans: ReadonlyMap<number, Lean> = settled;
    expect(leans(after, after, prevLeans, false).get(1)).toBe('closeUp');
    // A reserve steps into the gap: back to the middle of its cell.
    const filled = frame([sq(0, 'attacker', 2, 2, 'dead'), sq(1, 'attacker', 1, 2), sq(3, 'attacker', 2, 2)]);
    expect(leans(after, filled, prevLeans, false).get(1)).toBe('none');
  });

  it('a melee squad that moves next to a foe stands engaged, in its own cell', () => {
    const before = frame([sq(0, 'attacker', 3, 2), sq(1, 'defender', 5, 2)]);
    const after = frame([sq(0, 'attacker', 4, 2), sq(1, 'defender', 5, 2)]);
    const l = leans(before, after, new Map(), true);
    expect(l.get(0)).toBe('engaged');
    // Cells are the log's: two squads never share one.
    const cells = after.squads.map((s) => `${s.x},${s.y}`);
    expect(new Set(cells).size).toBe(cells.length);
  });
});
