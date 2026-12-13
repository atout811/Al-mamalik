import { field, gate, junction, yard } from './terrain.ts';

export const WALK_POSES = 12;
export const WIND_POSES = 16;
// Phase is measured in turns, so changing the drawing count never speeds up a loop.
export function pose(turns: number, count: number) {
  return Math.floor(turns * count) % count;
}
function point(u: number, lane: 0 | 1) {
  const start = lane === 0 ? field : yard;
  // Ease the turn at both destinations, keeping normal pace through the junction.
  const end = Math.min(u, 2 - u);
  const ramp = Math.min(end / 0.22, 1);
  const travel = end * ramp * (2 - ramp);
  const f = u < 1 ? travel : 1 - travel;
  const [a, b] = u < 1 ? [start, junction] : [junction, gate];
  const x = a[0] + (b[0] - a[0]) * f + 4 * Math.sin(f * Math.PI);
  const y = a[1] + (b[1] - a[1]) * f;
  const separation = Math.max(0, 1 - Math.abs(1 - u) * 1.65);
  const laneOffset = (lane ? 10 : -10) * separation * separation * (3 - 2 * separation);
  return { x: x + laneOffset, y };
}
// Measure both curved paths once. Each one-way trip takes eleven full strides.
const steps = 128;
function measure(lane: 0 | 1) {
  const lengths = [0];
  let last = point(0, lane),
    total = 0;
  for (let i = 1; i <= steps; i++) {
    const p = point((2 * i) / steps, lane);
    total += Math.hypot(p.x - last.x, p.y - last.y);
    lengths.push(total);
    last = p;
  }
  return lengths.map((d) => (11 * d) / total);
}
const distance = [measure(0), measure(1)] as const;
export function porterAt(seconds: number, lane: 0 | 1) {
  const phase = (seconds / 5 + lane * 2) % 4;
  const returning = phase >= 2;
  const u = returning ? 4 - phase : phase;
  const index = (u * steps) / 2;
  const i = Math.min(steps - 1, Math.floor(index));
  const lengths = distance[lane];
  const from = lengths[i] ?? 0;
  const strides = from + (index - i) * ((lengths[i + 1] ?? 11) - from);
  const cycle = returning ? 22 - strides : strides;
  return {
    ...point(u, lane),
    flip: (lane === 1) !== returning,
    frame: pose(cycle, WALK_POSES),
    rise: 0.55 * Math.sin(2 * Math.PI * cycle) ** 2,
  };
}
