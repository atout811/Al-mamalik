/** How people sit under one net: close together, a little wider than deep. No drawing here. */
import type { Point } from '../turns/moves.ts';

const GAP = 15;
const DEEP = 9;
const colsOf = (n: number): number => Math.max(3, Math.ceil(Math.sqrt(n * 1.7)));

/** Man `i` of `n` round this place; `way` 1: the first ones stand nearest to the eye. */
function seat(i: number, n: number, at: Point, way: 1 | -1): Point {
  const cols = colsOf(n);
  const rows = Math.ceil(n / cols);
  const row = Math.floor(i / cols);
  const inRow = Math.min(cols, n - row * cols);
  return {
    x: at.x + ((i % cols) - (inRow - 1) / 2) * GAP + (row % 2 ? 4 : -4),
    y: at.y + way * ((rows - 1) / 2 - row) * DEEP,
  };
}
export const heap = Object.assign(seat, {
  /** As wide and as high as the net over them. */
  size: (n: number): readonly [number, number] => {
    const cols = Math.min(colsOf(n), Math.max(1, n));
    return [cols * GAP + 62, Math.ceil(n / colsOf(n)) * DEEP + 66];
  },
});
