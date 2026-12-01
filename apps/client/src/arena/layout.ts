/**
 * Arena screen layout (pure, logical CSS px). Top to bottom: compact header band (names, strength bars, round),
 * title ribbon, board, narration chip, footer (controls + share). Every band keeps its own space at 640 px tall.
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
  /** Drawn figure height (px, feet to head). Three figures and the badge fit inside one cell. */
  readonly figure: number;
  readonly narrationY: number;
  readonly narrationH: number;
  readonly footerY: number;
  readonly footerH: number;
}

export const ARENA_HEADER = 68;
export const ARENA_TITLE = 40;
export const ARENA_NARRATION = 46;
export const ARENA_FOOTER = 150;
/** Count badge under the figures. */
export const BADGE_H = 16;

export function arenaLayout(
  w: number,
  h: number,
  board: { readonly cols: number; readonly rows: number; readonly gap: number },
): ArenaLayout {
  const across = board.cols * 2 + board.gap;
  const footerY = h - ARENA_FOOTER;
  const narrationY = footerY - ARENA_NARRATION - 4;
  const top = ARENA_HEADER + ARENA_TITLE;
  const bottom = narrationY - 4;
  const boardW = Math.min(w - 12, 560);
  const cellW = boardW / across;
  const cellH = Math.max(24, Math.min((bottom - top) / board.rows, cellW * 1.9));
  // Back figures stand at 45% of the cell, the front one at 70%, the badge below: the head must stay inside.
  const figure = Math.max(12, Math.min(cellW * 0.8, cellH * 0.42));
  return {
    w,
    h,
    header: ARENA_HEADER,
    titleY: ARENA_HEADER + ARENA_TITLE / 2,
    boardX: (w - boardW) / 2,
    boardY: top + (bottom - top - cellH * board.rows) / 2,
    cellW,
    cellH,
    figure,
    narrationY,
    narrationH: ARENA_NARRATION,
    footerY,
    footerH: ARENA_FOOTER,
  };
}

/** Feet position of figure `i` (0, 1 back, 2 front) relative to the cell centre, and the badge centre. */
export function squadSlots(cellW: number, cellH: number) {
  return {
    figs: [
      { dx: -0.2 * cellW, dy: -0.05 * cellH },
      { dx: 0.2 * cellW, dy: -0.05 * cellH },
      { dx: 0, dy: 0.2 * cellH },
    ],
    badge: { dx: 0, dy: 0.5 * cellH - BADGE_H / 2 - 1 },
  };
}
