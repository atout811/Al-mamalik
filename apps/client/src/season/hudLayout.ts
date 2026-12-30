/** Pure HUD bar geometry (no Phaser), shared by the bar itself and the icons that fly out of it. */
export const HUD_MAX_W = 430;
/** Centre height of the icon and amount row; the hourly trend and the fill bar sit under it. */
export const HUD_ROW_Y = 16;

/**
 * Screen centre (CSS px) of the HUD cell of the resource at `index` in `STOCK_RESOURCES`, for a screen
 * `w` px wide: the first resource sits at the right (RTL). The paid-cost icons start from here.
 */
export function hudCellCenter(index: number, w: number): [number, number] {
  const bw = Math.min(w, HUD_MAX_W);
  const x0 = (w - bw) / 2;
  const pad = 8;
  const gap = 4;
  const cw = (bw - 2 * pad - gap * 4) / 5;
  return [x0 + bw - pad - cw / 2 - index * (cw + gap), HUD_ROW_Y];
}
