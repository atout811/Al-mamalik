/**
 * The game clock the build UI counts with. The server stamps every map and build reply with `serverNow`
 * (game time: in the playtest it runs ahead and faster than the wall clock), so countdowns, the lazy stockpile
 * and refresh timers all use the same time as the `startedAt` / `completesAt` the server wrote.
 */
type Base = { game: number; real: number; speed: number; paused: boolean };

let base: Base = { game: Date.now(), real: Date.now(), speed: 1, paused: false };
let realNow: () => number = () => Date.now();

/** Re-anchor on a server time. Speed and pause stay as last set (only the playtest changes them). */
export function syncGameClock(serverNow: number, rate?: { speed: number; paused: boolean }): void {
  base = {
    game: serverNow,
    real: realNow(),
    speed: rate?.speed ?? base.speed,
    paused: rate?.paused ?? base.paused,
  };
}

/** Game time now (UTC ms). */
export function gameNow(): number {
  return base.paused ? base.game : base.game + (realNow() - base.real) * base.speed;
}

/** Wall-clock ms until `gameMs` of game time has passed (never for a paused clock). */
export function realDelay(gameMs: number): number {
  return base.paused ? Number.POSITIVE_INFINITY : Math.max(0, gameMs) / base.speed;
}

/** Tests only: drive the wall clock by hand. */
export function setRealClockForTest(fn: () => number): void {
  realNow = fn;
  base = { game: fn(), real: fn(), speed: 1, paused: false };
}
