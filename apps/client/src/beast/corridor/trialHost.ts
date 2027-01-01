/** The trial page alone: nothing is asked of a server, and how far the player came is remembered on this phone. */
import { corridor, scorpion, type CorridorEnd, type PowerId } from '@mamalik/shared';
import { season } from '../turns/TurnScene.ts';
import { keepArmy, lastArmy } from './army.ts';
import type { Begun, WalkHost } from './host.ts';

const wayDone = (power: PowerId): number => {
  try {
    return Math.max(
      0,
      Math.min(corridor.BEAST_STAGE + 1, Number(localStorage.getItem(`${power}-path`)) || 0),
    );
  } catch {
    return 0;
  }
};
const keepWay = (power: PowerId, done: number): void => {
  try {
    localStorage.setItem(`${power}-path`, String(Math.max(wayDone(power), done)));
  } catch {
    // He starts from the door next time.
  }
};

export function trialHost(power: PowerId): WalkHost {
  let left: number | null = null;
  let begun: Begun | null = null;
  const all = new URLSearchParams(location.search).has('all');
  return {
    power,
    stage: () => wayDone(power),
    open: () => null,
    beastIn: () => null,
    tries: () => null,
    doors: () => [],
    army: lastArmy,
    begin: (stage, _door, army) => {
      keepArmy(army);
      const setup: corridor.Setup = {
        version: corridor.VERSION,
        power,
        stage,
        troops: army,
        ...(stage === corridor.BEAST_STAGE
          ? { coats: scorpion.coatsOf(season()), health: left ?? scorpion.DUEL.health }
          : {}),
      };
      begun = { setup, seed: Math.floor(Math.random() * 1e9), orders: [] };
      return Promise.resolve(begun);
    },
    save: () => undefined,
    done: (orders): Promise<CorridorEnd | string> => {
      if (!begun) return Promise.resolve('');
      const result = corridor.resultOf(corridor.replay(begun.setup, begun.seed, orders));
      left = result.won ? null : (result.beastLeft ?? left);
      if (result.won) keepWay(power, begun.setup.stage + 1);
      return Promise.resolve({
        result,
        paid: {},
        chests: 0,
        back: 0,
        now: { power, stage: wayDone(power), beastLeft: left, tried: false },
      });
    },
    back: null,
    trial: { all },
  };
}
