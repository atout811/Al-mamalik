import { DECREES, type DailyDecree, type DecreeEffect } from '../config/decrees.ts';
import { createRng } from '../random.ts';

export function decreeForDay(seed: string, day: number): DailyDecree {
  let index = createRng(`decree:${seed}:1`).int(0, DECREES.length - 1);
  for (let d = 2; d <= day; d++) {
    const draw = createRng(`decree:${seed}:${d}`).int(0, DECREES.length - 2);
    index = draw < index ? draw : draw + 1;
  }
  return DECREES[index] ?? DECREES[0];
}

export const decreeMultiplier = (decree: DailyDecree | null | undefined, effect: DecreeEffect): number =>
  decree?.effect === effect ? decree.multiplier : 1;
