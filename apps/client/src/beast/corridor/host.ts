/** What stands behind the corridor's screens: the server in a season, and this phone alone on the trial page. */
import type { PowerId, CorridorEnd, CorridorOpening, DoorKind, DoorView } from '@mamalik/shared';
import type { Muster } from '../den/den.ts';
import type { Order, Setup } from './corridor.ts';

/** A fight that has begun: its tries are spent. */
export type Begun = Pick<CorridorOpening, 'setup' | 'seed' | 'orders'>;

export interface WalkHost {
  /** Which corridor it is. */
  readonly power: PowerId;
  /** Stages that are behind him, and the one he left half way. */
  readonly stage: () => number;
  readonly open: () => number | null;
  /** How long until the beast is at her place; null: she is there. */
  readonly beastIn: () => string | null;
  /** What he has to spend; null: a fight costs nothing here. */
  readonly tries: () => number | null;
  /** The ways into the stage before him. */
  readonly doors: () => readonly DoorView[];
  readonly army: () => Muster;
  /** Spends the tries, or says why not. For a fight that is open the same one comes back, whatever is asked for. */
  readonly begin: (stage: number, door: DoorKind | null, army: Muster) => Promise<Begun | string>;
  /** After every turn. */
  readonly save: (orders: readonly Order[]) => void;
  /** Once, when it is over; a text when the answer did not come. */
  readonly done: (orders: readonly Order[]) => Promise<CorridorEnd | string>;
  readonly back: (() => void) | null;
  /** The trial page: every stage can be open, and he is asked what he thinks. */
  readonly trial?: { readonly all: boolean };
}
export type { Order, Setup };
