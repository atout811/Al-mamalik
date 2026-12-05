import { describe, expect, it } from 'vitest';
import { cellAt, formationLayout, reserveSlot, RESERVE_LABEL_W } from './layout.ts';

it.each([360, 390, 430])('keeps all eight reserve targets at least 44px at %i width', (w) => {
  const L = formationLayout(w, 640);
  for (let n = 1; n <= 8; n++) {
    const slots = Array.from({ length: n }, (_, i) => reserveSlot(L, i, n));
    for (const [i, r] of slots.entries()) {
      expect(r.w).toBeGreaterThanOrEqual(44);
      expect(r.h).toBeGreaterThanOrEqual(44);
      expect(r.x).toBeGreaterThanOrEqual(L.reserve.x);
      expect(r.x + r.w).toBeLessThan(L.reserve.x + L.reserve.w - RESERVE_LABEL_W);
      expect(r.y + r.h).toBeLessThan(L.reserve.y + L.reserve.h);
      for (const s of slots.slice(i + 1))
        expect(r.x + r.w <= s.x || s.x + s.w <= r.x || r.y + r.h <= s.y || s.y + s.h <= r.y).toBe(true);
    }
  }
});

describe('river formation field', () => {
  it.each([
    [360, 640],
    [390, 812],
    [430, 812],
  ])('leaves room for both banks and accessible formation cells at %i × %i', (w, h) => {
    const field = formationLayout(w, h, 3, 5, true);
    const compact = formationLayout(w, h);
    expect(field.gap.w).toBeGreaterThan(compact.gap.w * 2);
    expect(field.cellW).toBeGreaterThanOrEqual(44);
    expect(field.cellH).toBeGreaterThanOrEqual(44);
    expect(field.boardX + field.cellW * 3).toBeLessThan(w);
    expect(field.boardY + field.cellH * 5).toBeLessThan(field.reserve.y);
    expect(cellAt(field, field.boardX - 1, field.boardY + field.cellH / 2)).toBeNull();
    expect(cellAt(field, field.boardX + field.cellW * 2.5, field.boardY + field.cellH * 4.5)).toEqual({
      col: 2,
      row: 4,
    });
  });

  it('collapses empty reserve cleanly at 360x640 giving taller board cells', () => {
    const full = formationLayout(360, 640, 3, 5, false, false, true);
    const compact = formationLayout(360, 640, 3, 5, false, false, false);
    expect(compact.reserve.h).toBeLessThan(full.reserve.h);
    expect(compact.cellH).toBeGreaterThan(full.cellH);
    expect(compact.boardY + compact.cellH * 5).toBeLessThanOrEqual(compact.reserve.y);
  });
});
