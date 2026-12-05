/**
 * Arena screen layout (pure, logical CSS px). Top to bottom: compact header band (names, strength bars, round),
 * a slim title ribbon, the board (full width minus a small margin, as tall as the screen allows), the
 * narration chip, and a compact footer (one row of round controls, a slim share button).
 * Every band keeps its own space at 640 px tall.
 *
 * Figures are big (about 1.6× the step 6 size on a 360 px phone): the 8 board columns leave each cell only
 * ~44 px wide, so a squad's 3 figures stand one behind the other (in depth) instead of side by side, and the
 * back figure's head may reach into the cell above, never down to the feet of the figures standing there.
 */

export interface ArenaLayout {
  readonly w: number;
  readonly h: number;
  /** Header band height (wood), from y 0. */
  readonly header: number;
  /** Centre y of the title ribbon. */
  readonly titleY: number;
  readonly boardX: number;
  readonly boardY: number;
  readonly cellW: number;
  readonly cellH: number;
  /** Drawn figure height (px, feet to head). */
  readonly figure: number;
  readonly narrationY: number;
  readonly narrationH: number;
  readonly footerY: number;
  readonly footerH: number;
}

export const ARENA_HEADER = 68;
export const ARENA_TITLE = 34;
export const ARENA_NARRATION = 46;
/** One row of round seals (48) and a slim share button (52): at most ~120 px. */
export const ARENA_FOOTER = 116;
/** Seal row and share button centres, from the footer top. */
export const FOOTER_SEAL_Y = 32;
/** Round seal diameter (ui/kit/toolSeal.ts TOOL_D). */
export const FOOTER_SEAL_D = 48;
export const FOOTER_BUTTON_Y = 86;
/** The share button's drawn height (the button art at 0.55 scale); its tap target is the same. */
export const FOOTER_BUTTON_H = 52;
/** Count badge under the figures. */
export const BADGE_H = 16;
/** Board margin on each side. */
export const BOARD_MARGIN = 4;

/** Feet of the 3 figures, relative to the cell centre (fractions of the cell): back, middle, front. */
const FIG_DX = [-0.05, 0.05, 0] as const;
const FIG_DY = [-0.18, 0.01, 0.2] as const;
/** The back figure's head (feet −0.18·cellH, minus the figure) stays above the front feet (+0.2) of the cell above. */
const FIG_PER_CELL_H = 0.62;
/** Back heads may rise this far (cell heights) above the first row, over the title band's lower edge. */
const HEAD_ROOM = 0.15;
const FIG_PER_CELL_W = 1.28;
// DEV-only visual candidate: offset the three silhouettes more clearly in depth, and leave
// space between neighboring squads even with the scene's +/-3% seeded position jitter.
const V2_FIG_DX = [0, -0.1, 0.1] as const;
const V2_FIG_DY = [-0.19, -0.01, 0.16] as const;
const V2_FIG_PER_CELL_W = 1;
const V2_FIG_PER_CELL_H = 0.56;

export function arenaLayout(
  w: number,
  h: number,
  board: { readonly cols: number; readonly rows: number; readonly gap: number },
  visualV2 = false,
  hybrid = false,
): ArenaLayout {
  const across = board.cols * 2 + board.gap;
  const footerY = h - ARENA_FOOTER;
  const narrationY = footerY - ARENA_NARRATION - 4;
  const top = ARENA_HEADER + ARENA_TITLE + (hybrid ? 20 : 0);
  const bottom = narrationY - (hybrid ? 45 : 4);
  const boardW = Math.min(w - (hybrid ? 30 : BOARD_MARGIN * 2), 600);
  const cellW = boardW / across;
  const cellH = Math.max(24, Math.min((bottom - top) / (board.rows + HEAD_ROOM), cellW * 2.6));
  const figure = Math.max(
    12,
    Math.min(
      cellW * (visualV2 ? V2_FIG_PER_CELL_W : FIG_PER_CELL_W),
      cellH * (visualV2 ? V2_FIG_PER_CELL_H : FIG_PER_CELL_H),
      110,
    ),
  );
  const used = cellH * board.rows;
  return {
    w,
    h,
    header: ARENA_HEADER,
    titleY: ARENA_HEADER + ARENA_TITLE / 2,
    boardX: (w - boardW) / 2,
    boardY: top + HEAD_ROOM * cellH + Math.max(0, bottom - top - used - HEAD_ROOM * cellH) / 2,
    cellW,
    cellH,
    figure,
    narrationY,
    narrationH: ARENA_NARRATION,
    footerY,
    footerH: ARENA_FOOTER,
  };
}

/** Feet position of figure `i` (0 back, 1 middle, 2 front) relative to the cell centre, and the badge centre. */
export function squadSlots(cellW: number, cellH: number, visualV2 = false) {
  const dxs = visualV2 ? V2_FIG_DX : FIG_DX;
  const dys = visualV2 ? V2_FIG_DY : FIG_DY;
  return {
    figs: dxs.map((dx, i) => ({ dx: dx * cellW, dy: (dys[i] ?? 0) * cellH })),
    badge: { dx: 0, dy: 0.5 * cellH - BADGE_H / 2 - 1 },
  };
}

/**
 * Where a squad stands inside its cell, along its forward direction (fraction of the cell width):
 * - engaged (a foe or a standing fence/wall right in front): it steps back from the edge, so the two lines
 *   keep a clear strip of grass between them and the fence post stands alone in it;
 * - closing up (the friend in front just fell): it presses forward into the front of its own cell;
 * - otherwise it stands in the middle. It never leaves its own cell (the log decides cells, not the art).
 */
export const LEAN_ENGAGED = -0.18;
export const LEAN_CLOSE_UP = 0.22;
export type Lean = 'engaged' | 'closeUp' | 'none';
export const leanOf = (l: Lean): number =>
  l === 'engaged' ? LEAN_ENGAGED : l === 'closeUp' ? LEAN_CLOSE_UP : 0;

/** A melee lunge: never far enough to cross the strip between two engaged lines. */
export const lungeReach = (cellW: number): number => Math.min(7, cellW * 0.15);

/** A Tiny Swords figure is about 0.7 as wide as it is tall. */
export const FIGURE_WIDTH = 0.7;

export const RESULT_BTN_K = 0.56;
export const RESULT_BTN_H = 94 * RESULT_BTN_K;
export const RESULT_ROW_H = 54;
export const RESULT_ROW_PITCH = 60;

export interface ResultCardLayout {
  readonly top: number;
  readonly ph: number;
  readonly ribbonY: number;
  readonly ribbonTop: number;
  readonly effectY: number;
  readonly evidenceY: number;
  readonly rowsY: number;
  readonly whyY: number;
  readonly bottomBtnY: number;
}

/** Stacks the result card from the measured `effect` and `evidence` text heights so nothing overlaps or clips. */
export function resultCardLayout(h: number, effectH: number, evidenceH: number): ResultCardLayout {
  const effectOff = 46;
  const evidenceOff = effectOff + effectH + 6;
  const rowsOff = evidenceOff + evidenceH + 10;
  const whyOff = rowsOff + RESULT_ROW_H + RESULT_ROW_PITCH + 8 + RESULT_BTN_H / 2;
  const bottomBtnOff = whyOff + RESULT_BTN_H + 8;
  const ph = Math.ceil(bottomBtnOff + RESULT_BTN_H / 2 + 14);
  const minTop = ARENA_HEADER + 44;
  const maxBottom = h - ARENA_FOOTER - 6;
  const idealTop = ARENA_HEADER + Math.max(44, (h - ARENA_HEADER - ARENA_FOOTER - ph) / 2 + 12);
  const top = Math.max(minTop, Math.min(idealTop, maxBottom - ph));
  const ribbonY = top - 2;
  return {
    top,
    ph,
    ribbonY,
    ribbonTop: ribbonY - 52 * 0.8,
    effectY: top + effectOff + effectH / 2,
    evidenceY: top + evidenceOff + evidenceH / 2,
    rowsY: top + rowsOff,
    whyY: top + whyOff,
    bottomBtnY: top + bottomBtnOff,
  };
}
