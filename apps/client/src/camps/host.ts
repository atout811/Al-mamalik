import type { UpgradeRow } from '../season/trainV6.ts';
import type { Stock } from './goal.ts';
import type {
  V6Unit,
  CampEnd,
  CampGoal,
  CampOpening,
  CampsView,
  ChestView,
  ExpeditionRoad,
  ExpeditionView,
} from '@mamalik/shared';
import type { Muster, Order } from '../beast/den/den.ts';

/** What the camps' scene asks of the game around it. Everything that counts comes from the server. */
export interface CampsHost {
  readonly view: () => CampsView | undefined;
  readonly chests: () => readonly ChestView[];
  readonly expedition: () => ExpeditionView | undefined;
  /** His lands with soldiers in them, the fullest first. */
  readonly lands: () => readonly { readonly id: string; readonly name: string; readonly soldiers: number }[];
  readonly send: (regionId: string, road: ExpeditionRoad) => Promise<void>;
  /** A word for a refusal, in the player's language. */
  /** His upgrades as they stand, and what is in the storehouse now. */
  readonly upgrades: () => { readonly rows: readonly UpgradeRow[]; readonly have: Stock };
  readonly upgrade: (unit: V6Unit) => Promise<void>;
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
