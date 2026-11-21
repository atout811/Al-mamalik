import { MS_PER_HOUR } from '@mamalik/shared';

export interface ClockState {
  gameOrigin: number;
  realOrigin: number;
  speed: number;
  paused: boolean;
}

export interface ClockUpdate {
  advanceHours?: number;
  speed?: number;
  paused?: boolean;
}

export interface ClockView {
  gameNow: number;
  speed: number;
  paused: boolean;
}

export function createClock(initial: ClockState, realNow = Date.now) {
  let state = initial;
  const gameAt = (real: number) =>
    Math.trunc(state.gameOrigin + (state.paused ? 0 : (real - state.realOrigin) * state.speed));
  return {
    now: () => gameAt(realNow()),
    view: (): ClockView => ({ gameNow: gameAt(realNow()), speed: state.speed, paused: state.paused }),
    next(update: ClockUpdate): ClockState {
      const realOrigin = realNow();
      return {
        realOrigin,
        gameOrigin: Math.trunc(gameAt(realOrigin) + (update.advanceHours ?? 0) * MS_PER_HOUR),
        speed: update.speed ?? state.speed,
        paused: update.paused ?? state.paused,
      };
    },
    apply(next: ClockState) {
      state = next;
    },
  };
}
