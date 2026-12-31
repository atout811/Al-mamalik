import type { Order, Setup } from './den.ts';

/** One raid on the screen, played against the server. */
export interface DenFight {
  readonly setup: Setup;
  readonly seed: number;
  /** What was already done in it. */
  readonly orders: readonly Order[];
  readonly title: string;
  /** The server settles it then, wherever the phone is. */
  readonly closesAt?: number;
  /** After every turn. */
  readonly save?: (orders: readonly Order[]) => void;
  /** Once, when it is over; gives back a line for the result. */
  readonly done?: (orders: readonly Order[]) => Promise<string>;
  readonly back: { readonly label: string; readonly go: () => void };
}
