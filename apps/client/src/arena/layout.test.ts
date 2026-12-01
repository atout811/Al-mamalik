import { describe, expect, it } from 'vitest';
import { BATTLE_SIM } from '@mamalik/shared';
import { arenaLayout, BADGE_H, squadSlots } from './layout.ts';

const SIZES = [
  [360, 740],
  [430, 640],
  [390, 812],
  [360, 640],
] as const;

describe.each(SIZES)('arena layout at %i × %i', (w, h) => {
  const L = arenaLayout(w, h, BATTLE_SIM.board);
  const { rows, cols, gap } = BATTLE_SIM.board;

  it('stacks header, title, board, narration and footer without overlap, all on screen', () => {
    expect(L.header).toBeLessThanOrEqual(72);
    expect(L.titleY + 20).toBeLessThanOrEqual(L.boardY);
    expect(L.boardY + rows * L.cellH).toBeLessThanOrEqual(L.narrationY);
    expect(L.narrationY + L.narrationH).toBeLessThanOrEqual(L.footerY);
    expect(L.footerY + L.footerH).toBe(h);
    expect(L.boardX).toBeGreaterThanOrEqual(0);
    expect(L.boardX + (cols * 2 + gap) * L.cellW).toBeLessThanOrEqual(w);
  });

  it('keeps each squad (3 figures + badge) inside its own cell', () => {
    const s = squadSlots(L.cellW, L.cellH);
    const figW = L.figure * 0.7; // a Tiny Swords figure is about 0.7 as wide as it is tall
    for (const f of s.figs) {
      expect(Math.abs(f.dx) + figW / 2).toBeLessThanOrEqual(L.cellW / 2);
      expect(f.dy - L.figure).toBeGreaterThanOrEqual(-L.cellH / 2);
    }
    const front = Math.max(...s.figs.map((f) => f.dy));
    expect(s.badge.dy - BADGE_H / 2).toBeGreaterThanOrEqual(front);
    expect(s.badge.dy + BADGE_H / 2).toBeLessThanOrEqual(L.cellH / 2);
  });

  it('gives the board most of the screen', () => {
    expect(L.cellH * rows).toBeGreaterThan(h * 0.45);
    expect(L.figure).toBeGreaterThanOrEqual(26);
  });
});
