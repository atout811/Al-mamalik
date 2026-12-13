import { smooth } from './horseMotion.ts';
export const guardMoves = [
  ['idle', 'وقوف', 1.85, 0, 1],
  ['walk', 'مشي', 0.9, 25, 2],
  ['run', 'جري', 0.62, 38, 4],
  ['charge', 'اندفاع', 0.5, 42, 4],
  ['strike', 'هجوم', 1.08, 0, 2],
  ['block', 'صدّ', 1.12, 0, 2],
  ['hit', 'تلقّي ضربة', 0.94, 0, 2],
  ['fall', 'سقوط', 1.65, 0, 1],
] as const;
export type GuardMove = (typeof guardMoves)[number][0];

export function runningStep(phase: number, length: number) {
  const t = phase - Math.floor(phase),
    contact = 0.38;
  const u = Math.max(0, (t - contact) / (1 - contact));
  return { x: length * (contact / 2 - t + u * u * (3 - 2 * u)), lift: 8 * Math.sin(Math.PI * u) ** 2 };
}

export function guardPose(move: GuardMove, p: number) {
  const a = p * Math.PI * 2;
  const running = move === 'run' || move === 'charge';
  const wind = move === 'strike' ? smooth(p, 0, 0.24) - smooth(p, 0.25, 0.41) : 0;
  const strike = move === 'strike' ? smooth(p, 0.24, 0.43) - smooth(p, 0.5, 0.97) : 0;
  const block = move === 'block' ? smooth(p, 0, 0.26) - smooth(p, 0.63, 0.98) : 0;
  const recoil = move === 'block' ? smooth(p, 0.3, 0.38) - smooth(p, 0.38, 0.62) : 0;
  const hit = move === 'hit' || move === 'fall' ? smooth(p, 0.05, 0.17) - smooth(p, 0.2, 0.82) : 0;
  const fall = move === 'fall' ? smooth(p, 0.19, 0.73) : 0;
  const bob = running
    ? 2 * Math.sin(2 * a - 0.65) - 1
    : move === 'walk'
      ? 1.1 * Math.cos(a * 2 - 0.45)
      : Math.sin(a) * 0.72;
  return {
    running,
    wind,
    strike,
    block,
    recoil,
    hit,
    fall,
    dx: Math.round((running ? 2 : 0) - wind * 3 + strike * 6 + block * 2 - recoil * 2 - hit * 5 - fall * 4),
    dy: Math.round(bob * (1 - fall) + block * 3 + recoil * 2 + strike * 3 + hit * 2 + fall * 12),
    tilt:
      (move === 'charge' ? 0.32 : running ? 0.2 : 0) -
      wind * 0.16 +
      strike * 0.26 +
      block * 0.09 -
      hit * 0.32 -
      fall * 1.55,
  };
}
