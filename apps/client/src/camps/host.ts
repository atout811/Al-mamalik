import type { CampEnd, CampGoal, CampOpening, CampsView, ChestView } from '@mamalik/shared';
import type { Muster, Order } from '../beast/den/den.ts';

/** What the camps' scene asks of the game around it. Everything that counts comes from the server. */
export interface CampsHost {
  readonly view: () => CampsView | undefined;
  readonly chests: () => readonly ChestView[];
  /** A word for a refusal, in the player's language. */
  readonly problem: (err: unknown) => string;
  readonly start: (slot: number, goal: CampGoal, army: Muster) => Promise<CampOpening>;
  readonly save: (fightId: string, orders: readonly Order[]) => void;
  readonly finish: (fightId: string, orders: readonly Order[]) => Promise<CampEnd>;
  readonly openChest: (id: string) => Promise<void>;
  /** The map again, with what has changed. */
  readonly refresh: () => Promise<void>;
  readonly close: () => void;
  /** On to the corridors of the powers, in a season that has them. */
  readonly corridors?: () => void;
}
