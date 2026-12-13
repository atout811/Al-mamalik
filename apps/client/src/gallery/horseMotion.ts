export const moves = [
  ['idle', 'وقوف', 1.8, 0, 1],
  ['walk', 'مشي', 1.05, 28, 2],
  ['trot', 'هرولة', 0.82, 28, 3],
  ['run', 'جري', 0.58, 50, 4],
  ['charge', 'اندفاع', 0.47, 54, 5],
  ['strike', 'هجوم', 1.2, 0, 2],
  ['hit', 'تلقّي ضربة', 0.92, 0, 2],
  ['fall', 'سقوط', 1.65, 0, 1],
] as const;
export type Move = (typeof moves)[number][0];
export const smooth = (p: number, start: number, end: number) => {
  const t = Math.max(0, Math.min(1, (p - start) / (end - start)));
  return t * t * (3 - 2 * t);
};
export function horsePose(move: Move, p: number) {
  const angle = p * Math.PI * 2;
  const running = move === 'run' || move === 'charge';
  const still = !running && move !== 'walk' && move !== 'trot';
  const strike = move === 'strike' ? smooth(p, 0.23, 0.43) - smooth(p, 0.57, 0.96) : 0;
  const wind = move === 'strike' ? smooth(p, 0, 0.23) - smooth(p, 0.23, 0.4) : 0;
  const hit = move === 'hit' || move === 'fall' ? smooth(p, 0.06, 0.15) - smooth(p, 0.18, 0.55) : 0;
  const fall = move === 'fall' ? smooth(p, 0.16, 0.66) : 0;
  const lift = running
    ? Math.sin(angle - 0.4) * 2.6 - 1
    : still
      ? Math.sin(angle) * 0.6
      : Math.sin(angle * 2) * (move === 'walk' ? 0.8 : 1.65);
  const body = Math.round(lift + fall * 10 - hit * 2);
  const rider = Math.round(
    (running ? Math.sin(angle - 1) * 2 - 1 : still ? Math.sin(angle - 0.3) : Math.sin(angle * 2 - 0.55)) *
      1.2 +
      fall * 10 -
      hit * 3,
  );
  return {
    running,
    still,
    body,
    rider,
    fall,
    hit,
    wind,
    strike,
    lean:
      (move === 'charge' ? 0.31 : running ? 0.17 : 0) + strike * 0.23 - wind * 0.14 - hit * 0.3 - fall * 1.52,
    blade:
      (move === 'charge' ? 0.83 : running ? 0.29 : 0) -
      wind * 1.12 +
      strike * 1.33 -
      hit * 0.38 -
      fall * 0.93,
  };
}
// Staggered hind and fore contacts, followed by a short suspension.
export function gallopFoot(p: number, fore: boolean, near: boolean, length: number) {
  const t = (p + 1 - (fore ? 0.37 : 0) - (near ? 0.12 : 0)) % 1;
  const stance = 0.31;
  const u = Math.max(0, (t - stance) / (1 - stance));
  const arc = Math.sin(Math.PI * u);
  return { x: length * (stance / 2 - t + u * u * (3 - 2 * u)), lift: arc * arc * 7 };
}
