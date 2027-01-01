import type { Order, Setup } from './engine.ts';

/** One battle on the screen: played against the server, watched again, or tried on the player's own land. */
export interface Fight {
  readonly mode: 'play' | 'watch' | 'try';
  /** Sanad leads him through it, one thing at a time. */
  readonly lesson?: true;
  readonly setup: Setup;
  readonly seed: number;
  /** What was already done in it: all of it, when it is watched. */
  readonly orders: readonly Order[];
  /** It is his land that is attacked, and he watches. */
  readonly owner: boolean;
  /** The land is his, so its traps are no secret to him. */
  readonly known: boolean;
  /** Said when the land opens. */
  readonly title: string;
  /** Played: the server settles it then, wherever the phone is. */
  readonly closesAt?: number;
  /** After every order. */
  readonly save?: (orders: readonly Order[]) => void;
  /** Once, when it is over; gives back a line for the result. */
  readonly done?: (orders: readonly Order[]) => Promise<string>;
  readonly back: { readonly label: string; readonly go: () => void };
}
