/**
 * Formation editor layout (pure, logical CSS px), top to bottom: wood header (back, title, squad counters),
 * template bar, the board (no-man's land strip on the enemy side, then my 3 × 5 half, front column first),
 * the reserve strip, the wood tray (unit cards, or the squad inspector), and the footer buttons.
 */

export const FE_HEADER = 54;
export const FE_TBAR = 52;
/** The plan preview line under the template bar (batch 2). */
export const FE_FORECAST = 22;
export const FE_RESERVE = 100;
export const FE_RESERVE_COMPACT = 48;
export const FE_TRAY = 108;
export const FE_FOOTER = 68;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface FormationLayout {
  readonly w: number;
  readonly h: number;
  readonly tbar: Rect;
  /** No-man's land between the enemy and my front column. */
  readonly gap: Rect;
  readonly boardX: number;
  readonly boardY: number;
  readonly cellW: number;
  readonly cellH: number;
  readonly figure: number;
  readonly reserve: Rect;
  readonly tray: Rect;
  readonly footer: Rect;
}

export function formationLayout(
  w: number,
  h: number,
  cols = 3,
  rows = 5,
  riverField = false,
  forecastRow = false,
  hasReserves = true,
  fullDeployment = false,
): FormationLayout {
  const reserveH = fullDeployment ? 0 : hasReserves ? FE_RESERVE : FE_RESERVE_COMPACT;
  const footer = { x: 0, y: h - FE_FOOTER, w, h: FE_FOOTER };
  const tray = { x: 0, y: footer.y - FE_TRAY, w, h: FE_TRAY };
  const reserve = { x: 8, y: tray.y - reserveH, w: w - 16, h: reserveH };
  const tbarH = FE_TBAR + (forecastRow ? FE_FORECAST : 0);
  const top = FE_HEADER + tbarH + 2;
  const bottom = reserve.y - 2;
  const boardW = Math.min(w - 16, 520);
  const gapW = riverField ? boardW * 0.49 : Math.max(44, Math.min(72, boardW * 0.15));
  const cellW = (boardW - gapW) / cols;
  const cellH = Math.max(40, Math.min((bottom - top) / rows, cellW * (riverField ? 1.26 : 1.15)));
  const boardY = top + Math.max(0, (bottom - top - cellH * rows) / 2);
  const left = (w - boardW) / 2;
  return {
    w,
    h,
    tbar: { x: 0, y: FE_HEADER, w, h: tbarH },
    gap: { x: left, y: boardY, w: gapW, h: cellH * rows },
    boardX: left + gapW,
    boardY,
    cellW,
    cellH,
    figure: Math.max(14, Math.min(cellW * (riverField ? 0.58 : 0.42), cellH * (riverField ? 0.52 : 0.46))),
    reserve,
    tray,
    footer,
  };
}

/** The board cell under a point, or null. */
export function cellAt(L: FormationLayout, x: number, y: number, cols = 3, rows = 5) {
  const col = Math.floor((x - L.boardX) / L.cellW);
  const row = Math.floor((y - L.boardY) / L.cellH);
  if (col < 0 || col >= cols || row < 0 || row >= rows) return null;
  return { col, row };
}

export const inRect = (r: Rect, x: number, y: number): boolean =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/** Tray card `i` (0 = first unit), laid out from the right (RTL start side). Reflows to 2 RTL rows when n >= 6. */
export function trayCard(L: FormationLayout, i: number, n = 5): Rect {
  const gap = 8;
  if (n >= 6) {
    const cols = 4;
    const cw = (L.w - 16 - gap * (cols - 1)) / cols;
    const padY = 7;
    const rowGap = 6;
    const ch = (L.tray.h - padY * 2 - rowGap) / 2;
    const row = i < cols ? 0 : 1;
    const col = i < cols ? i : i - cols;
    return {
      x: L.w - 8 - cw - col * (cw + gap),
      y: L.tray.y + padY + row * (ch + rowGap),
      w: cw,
      h: ch,
    };
  }
  const cw = (L.w - 16 - gap * (n - 1)) / n;
  return { x: L.w - 8 - cw - i * (cw + gap), y: L.tray.y + 10, w: cw, h: L.tray.h - 20 };
}

/** Reserve slots reflow to two rows rather than shrinking touch targets below 44 px. */
export const RESERVE_LABEL_W = 70;
export function reserveSlot(L: FormationLayout, i: number, n = 1): Rect {
  const available = L.reserve.w - RESERVE_LABEL_W - 12;
  const perRow = Math.max(1, Math.floor((available + 4) / 48));
  const columns = Math.min(perRow, Math.max(1, n));
  const rows = Math.ceil(Math.max(1, n) / columns);
  const s = Math.min(
    50,
    (available - (columns - 1) * 4) / columns,
    (L.reserve.h - 8 - (rows - 1) * 4) / rows,
  );
  const row = Math.floor(i / columns);
  const col = i % columns;
  return {
    x: L.reserve.x + L.reserve.w - RESERVE_LABEL_W - 6 - s - col * (s + 4),
    y: L.reserve.y + (L.reserve.h - rows * s - (rows - 1) * 4) / 2 + row * (s + 4),
    w: s,
    h: s,
  };
}
