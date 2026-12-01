import { describe, expect, it } from 'vitest';
import { countdown, durationText } from './economyView.ts';
import { gameNow, realDelay, setRealClockForTest, syncGameClock } from './gameClock.ts';

describe('game clock', () => {
  it('follows the server time, not the wall clock, so a fresh order counts down from its full duration', () => {
    let real = 1_000_000;
    setRealClockForTest(() => real);
    // Playtest: the game is 3.5 h ahead of the wall clock and runs at 360×.
    const serverNow = real + 3.5 * 3_600_000;
    syncGameClock(serverNow, { speed: 360, paused: false });
    const entry = { startedAt: serverNow, completesAt: serverNow + 20 * 60_000, durationMs: 20 * 60_000 };
    expect(countdown(entry.completesAt - gameNow())).toBe(countdown(entry.durationMs));
    expect(durationText(entry.durationMs)).toBe('٢٠ د');
    real += 1000; // one real second = six game minutes
    expect(entry.completesAt - gameNow()).toBe(14 * 60_000);
    expect(realDelay(14 * 60_000)).toBeCloseTo(2333.33, 1);
  });

  it('stands still while paused', () => {
    let real = 0;
    setRealClockForTest(() => real);
    syncGameClock(5_000, { speed: 1, paused: true });
    real += 60_000;
    expect(gameNow()).toBe(5_000);
    expect(realDelay(1)).toBe(Number.POSITIVE_INFINITY);
  });
});
