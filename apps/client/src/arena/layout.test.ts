import { describe, expect, it } from 'vitest';
import { BATTLE_SIM } from '@mamalik/shared';
import {
  arenaLayout,
  BADGE_H,
  FIGURE_WIDTH,
  FOOTER_BUTTON_H,
  FOOTER_BUTTON_Y,
  FOOTER_SEAL_D,
  FOOTER_SEAL_Y,
  LEAN_CLOSE_UP,
  LEAN_ENGAGED,
  lungeReach,
  squadSlots,
} from './layout.ts';

const SIZES = [
  [360, 740],
  [430, 640],
  [390, 812],
  [360, 640],
] as const;

/** The step 6 figure height on a 360 × 740 phone (before the board was enlarged). */
const OLD_FIGURE_360x740 = 34.7;

describe.each(SIZES)('arena layout at %i × %i', (w, h) => {
  const L = arenaLayout(w, h, BATTLE_SIM.board);
  const { rows, cols, gap } = BATTLE_SIM.board;
  const s = squadSlots(L.cellW, L.cellH);
  const halfFig = (FIGURE_WIDTH * L.figure) / 2;

  it('stacks header, title, board, narration and footer without overlap, all on screen', () => {
    expect(L.header).toBeLessThanOrEqual(72);
    expect(L.titleY).toBeLessThan(L.boardY);
    expect(L.boardY + rows * L.cellH).toBeLessThanOrEqual(L.narrationY);
    expect(L.narrationY + L.narrationH).toBeLessThanOrEqual(L.footerY);
    expect(L.footerY + L.footerH).toBe(h);
    expect(L.boardX).toBeGreaterThanOrEqual(0);
    expect(L.boardX + (cols * 2 + gap) * L.cellW).toBeLessThanOrEqual(w);
  });

  it('fills the width minus a small margin', () => {
    expect((cols * 2 + gap) * L.cellW).toBeGreaterThanOrEqual(Math.min(w - 8, 600) - 0.01);
  });

  it('keeps the footer compact with ≥44 px targets', () => {
    expect(L.footerH).toBeLessThanOrEqual(120);
    expect(FOOTER_SEAL_D).toBeGreaterThanOrEqual(44);
    expect(FOOTER_BUTTON_H).toBeGreaterThanOrEqual(44);
    // Seal row and button don't touch, and the button stays inside the footer.
    expect(FOOTER_SEAL_Y + FOOTER_SEAL_D / 2).toBeLessThanOrEqual(FOOTER_BUTTON_Y - FOOTER_BUTTON_H / 2);
    expect(FOOTER_BUTTON_Y + FOOTER_BUTTON_H / 2).toBeLessThanOrEqual(L.footerH);
  });

  it('keeps each squad inside its column and its count badge inside its cell', () => {
    for (const f of s.figs) expect(Math.abs(f.dx) + halfFig).toBeLessThanOrEqual(L.cellW / 2 + 0.5);
    const front = Math.max(...s.figs.map((f) => f.dy));
    expect(s.badge.dy - BADGE_H / 2).toBeGreaterThanOrEqual(front);
    expect(s.badge.dy + BADGE_H / 2).toBeLessThanOrEqual(L.cellH / 2);
  });

  it('never lets a back head reach the feet of the squad in the row above', () => {
    const backFeet = Math.min(...s.figs.map((f) => f.dy));
    const frontFeet = Math.max(...s.figs.map((f) => f.dy));
    // Row above: its centre is one cell up.
    expect(backFeet - L.figure).toBeGreaterThanOrEqual(-L.cellH + frontFeet - 0.5);
    // And the first row's heads stay below the header.
    expect(L.boardY + L.cellH / 2 + backFeet - L.figure).toBeGreaterThanOrEqual(L.header);
  });

  it('keeps two engaged lines apart, even while one of them lunges', () => {
    // Attacker in column c, defender in c + 1, both stepped back from the shared edge.
    const reach = lungeReach(L.cellW);
    const maxDx = Math.max(...s.figs.map((f) => Math.abs(f.dx))) + 0.03 * L.cellW; // + seeded offset
    const attackerFront = LEAN_ENGAGED * L.cellW + maxDx + halfFig + reach;
    const defenderFront = L.cellW - LEAN_ENGAGED * L.cellW - maxDx - halfFig;
    expect(defenderFront - attackerFront).toBeGreaterThan(0);
  });

  it('closes up inside its own cell', () => {
    expect(LEAN_CLOSE_UP * L.cellW + halfFig).toBeLessThan(L.cellW);
  });

  it('gives the board most of the screen', () => {
    expect(L.cellH * rows).toBeGreaterThan(h * 0.5);
    expect(L.figure).toBeGreaterThanOrEqual(40);
  });
});

it('draws figures about 1.6× the step 6 size on a 360 × 740 phone', () => {
  const L = arenaLayout(360, 740, BATTLE_SIM.board);
  expect(L.figure / OLD_FIGURE_360x740).toBeGreaterThanOrEqual(1.55);
  expect(L.figure / OLD_FIGURE_360x740).toBeLessThanOrEqual(2);
});
