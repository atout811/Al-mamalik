/** Stone bridges between the islands, painted into the ground texture: nothing to draw per frame. */
import type { Bridge, Pt } from './mapGeometry.ts';

/** Half the width of the deck, and how far it runs onto the land. */
const NARROW = 8;
const ONTO = 11;

/** Is a point under or right beside a bridge? */
export const nearBridge = (bridges: readonly Bridge[], [x, y]: Pt, room = 30): boolean =>
  bridges.some(({ from, to }) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const t = Math.max(0, Math.min(1, ((x - from[0]) * dx + (y - from[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - from[0] - t * dx, y - from[1] - t * dy) < room;
  });

/** `pale` = the garden's wide pale stone bridges. */
export function paintBridges(ctx: CanvasRenderingContext2D, bridges: readonly Bridge[], pale = false) {
  const HALF = pale ? 12 : NARROW;
  for (const { from, to } of bridges) {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    const u: Pt = [(to[0] - from[0]) / len, (to[1] - from[1]) / len];
    const n: Pt = [-u[1], u[0]];
    const at = (along: number, across: number, down = 0): Pt => [
      from[0] + u[0] * along + n[0] * across,
      from[1] + u[1] * along + n[1] * across + down,
    ];
    const band = (
      l: number,
      r: number,
      a: number,
      b: number,
      down: number,
      fill: string | CanvasGradient,
    ) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      [at(l, a, down), at(r, a, down), at(r, b, down), at(l, b, down)].forEach(([x, y], i) =>
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
      );
      ctx.closePath();
      ctx.fill();
    };
    const [l, r] = [-ONTO, len + ONTO];
    ctx.save();
    ctx.lineCap = 'round';
    // Shadow on the water, then the piers with a ring of foam at each foot.
    band(4, len - 4, -HALF, HALF, 17, 'rgba(18, 58, 66, 0.35)');
    const piers = Math.max(1, Math.round(len / 34) - 1);
    for (let i = 1; i <= piers; i++) {
      const [x, y] = at((len * i) / (piers + 1), 0);
      ctx.fillStyle = 'rgba(226, 248, 240, 0.55)';
      ctx.beginPath();
      ctx.ellipse(x, y + 15, HALF + 6, 5.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a2210';
      ctx.fillRect(x - HALF - 1.2, y, HALF * 2 + 2.4, 15);
      ctx.fillStyle = '#a07a4c';
      ctx.fillRect(x - HALF, y, HALF * 2, 14);
      ctx.fillStyle = '#c9a268';
      ctx.fillRect(x - HALF, y, HALF * 0.8, 14);
    }
    // The side of the deck, its dark outline, the paving and two low walls.
    band(l, r, -HALF - 1.6, HALF + 1.6, 6.5, '#3a2210');
    band(l, r, -HALF - 0.4, HALF + 0.4, 5, '#8f6a40');
    band(l, r, -HALF - 1.6, HALF + 1.6, 0, '#3a2210');
    band(l + 0.6, r - 0.6, -HALF, HALF, 0, pale ? '#efdfba' : '#e2c48c');
    ctx.strokeStyle = 'rgba(112, 78, 44, 0.45)';
    ctx.lineWidth = 0.8;
    for (let k = l + 5; k < r - 2; k += 6) {
      ctx.beginPath();
      ctx.moveTo(...at(k, -HALF + 2));
      ctx.lineTo(...at(k, HALF - 2));
      ctx.stroke();
    }
    for (const side of [-1, 1]) {
      ctx.strokeStyle = '#f6e6bd';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(...at(l + 1, side * (HALF - 0.8)));
      ctx.lineTo(...at(r - 1, side * (HALF - 0.8)));
      ctx.stroke();
      // A small turret at each end.
      for (const k of [l + 2, r - 2]) {
        const [x, y] = at(k, side * HALF);
        ctx.fillStyle = '#3a2210';
        ctx.beginPath();
        ctx.arc(x, y, 4.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f0d9a6';
        ctx.beginPath();
        ctx.arc(x, y - 0.8, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
