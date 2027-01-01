import type { BeastKind, scorpion } from '@mamalik/shared';

/** A fight with her that has begun: the try is spent. */
export interface Begun {
  readonly seed: number;
  readonly army: scorpion.Army;
  /** What was left of her when it began. */
  readonly health: number;
  /** What was already done in it. */
  readonly orders: readonly scorpion.Order[];
}
/** One fight on the screen, played against the server. */
export interface HuntFight {
  readonly kind: BeastKind;
  readonly coats: scorpion.Setup['coats'];
  /** Left half way; without it the army is chosen first. */
  readonly begun?: Begun;
  /** Who went last time. */
  readonly army: scorpion.Army;
  /** Spends the try; or says why not. */
  readonly begin: (army: scorpion.Army) => Promise<Begun | string>;
  /** After every turn. */
  readonly save: (orders: readonly scorpion.Order[]) => void;
  /** Once, when it is over; gives back a line for the result. */
  readonly done: (orders: readonly scorpion.Order[]) => Promise<string>;
  readonly back: () => void;
}
