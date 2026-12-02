import { describe, expect, it } from 'vitest';
import { cellAt, formationLayout } from './layout.ts';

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
});
