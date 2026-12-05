import { describe, expect, it } from 'vitest';
import { BATTLE_SIM } from '@mamalik/shared';
import {
  ARENA_FOOTER,
  ARENA_HEADER,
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
  RESULT_BTN_H,
  RESULT_ROW_H,
  RESULT_ROW_PITCH,
  resultCardLayout,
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

const VISUAL_V2_SIZES = [
  [360, 640],
  [360, 812],
  [390, 640],
  [390, 812],
  [430, 640],
  [430, 812],
] as const;

describe.each(VISUAL_V2_SIZES)('visual V2 squad geometry at %i x %i', (w, h) => {
  const L = arenaLayout(w, h, BATTLE_SIM.board, true);
  const slots = squadSlots(L.cellW, L.cellH, true);
  const halfWidth = (L.figure * FIGURE_WIDTH) / 2;
  // The scene adds a deterministic position jitter of up to 3% per axis.
  const jitterX = 0.03 * L.cellW;
  const jitterY = 0.03 * L.cellH;

  it('keeps the old layout as the default and retains the same board', () => {
    const old = arenaLayout(w, h, BATTLE_SIM.board);
    expect(old).toEqual(arenaLayout(w, h, BATTLE_SIM.board, false));
    expect(squadSlots(old.cellW, old.cellH)).toEqual(squadSlots(old.cellW, old.cellH, false));
    expect(L).toEqual({ ...old, figure: L.figure });
  });

  it('staggers three readable figures, with the last surviving figure centered', () => {
    expect(L.figure).toBeGreaterThanOrEqual(40);
    expect(slots.figs).toHaveLength(3);
    expect(slots.figs[0]?.dx).toBe(0);
    const dxs = slots.figs.map((f) => f.dx);
    expect(Math.max(...dxs) - Math.min(...dxs)).toBeCloseTo(L.cellW * 0.2);
    for (const [i, current] of slots.figs.entries()) {
      const previous = slots.figs[i - 1];
      if (previous) expect(current.dy - previous.dy).toBeGreaterThan(jitterY * 2);
    }
  });

  it('separates idle adjacent columns and preserves the badge margin under full jitter', () => {
    const farthestX = Math.max(...slots.figs.map((f) => Math.abs(f.dx))) + halfWidth + jitterX;
    expect(L.cellW - farthestX * 2).toBeGreaterThanOrEqual(1.5);
    const frontFeet = Math.max(...slots.figs.map((f) => f.dy));
    expect(slots.badge.dy - BADGE_H / 2 - frontFeet - jitterY).toBeGreaterThan(0);
    expect(slots.badge.dy + BADGE_H / 2).toBeLessThanOrEqual(L.cellH / 2);
    const backFeet = Math.min(...slots.figs.map((f) => f.dy));
    expect(L.cellH + backFeet - frontFeet - L.figure - 2 * jitterY).toBeGreaterThan(0);
    expect(L.boardY + L.cellH / 2 + backFeet - L.figure - jitterY).toBeGreaterThanOrEqual(L.header);
    expect(L.cellW - 2 * LEAN_ENGAGED * L.cellW - 2 * farthestX - lungeReach(L.cellW)).toBeGreaterThan(0);
  });
});

describe.each([640, 667, 740, 812])('result card layout at height %i', (h) => {
  it.each([
    ['1-line', 20, 18],
    ['2-line', 42, 40],
  ])('keeps %s effect & evidence inside header/footer without overlap', (_label, effectH, evidenceH) => {
    const r = resultCardLayout(h, effectH, evidenceH);
    const ribbonBottom = r.ribbonY + 51 * 0.8;
    expect(r.ribbonTop).toBeGreaterThanOrEqual(ARENA_HEADER);
    expect(r.effectY - effectH / 2).toBeGreaterThan(ribbonBottom);
    expect(r.evidenceY - evidenceH / 2).toBeGreaterThan(r.effectY + effectH / 2);
    expect(r.rowsY).toBeGreaterThan(r.evidenceY + evidenceH / 2);
    expect(r.whyY - RESULT_BTN_H / 2).toBeGreaterThan(r.rowsY + RESULT_ROW_PITCH + RESULT_ROW_H);
    expect(r.bottomBtnY - RESULT_BTN_H / 2).toBeGreaterThan(r.whyY + RESULT_BTN_H / 2);
    expect(r.bottomBtnY + RESULT_BTN_H / 2).toBeLessThan(r.top + r.ph);
    expect(r.top + r.ph).toBeLessThanOrEqual(h - ARENA_FOOTER);
    expect(RESULT_BTN_H).toBeGreaterThanOrEqual(44);
  });
});
