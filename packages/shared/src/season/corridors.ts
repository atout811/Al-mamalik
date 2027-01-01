/** Walking a corridor as a season's rule: the doors a kingdom finds, what a stage takes and pays, and what it came to. */
import { z } from 'zod';
import { OrdersSchema, VERSION, type Order, type Result, type Setup } from '../battle/corridor/orders.ts';
import { CAMPS } from '../config/camps.ts';
import { DEN_UNIT } from '../config/den.ts';
import { STOCK_RESOURCES, type StockCost, type StockResource } from '../config/economy.ts';
import { CORRIDOR, POWER_IDS, type DoorKind, type PowerId } from '../config/powers.ts';
import type { Coat, Limb } from '../config/scorpion.ts';
import { V6_START_LEVEL } from '../config/v6Units.ts';
import type { Skills } from '../config/skills.ts';
import type { UnitLevels } from '../training/unitLevels.ts';
import { CampArmySchema } from './camps.ts';
import type { CorridorView } from './powers.ts';

type CampSquad = z.infer<typeof CampArmySchema>[number]['squad'];

const number = (text: string): number => {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  return Math.imul(h, 2246822519) >>> 0;
};
/** The character a kingdom has raised the most; null: none of them yet. */
export function heroOf(levels: UnitLevels): CampSquad | null {
  const all = (Object.keys(DEN_UNIT) as CampSquad[]).map((s) => ({ s, level: levels[DEN_UNIT[s]] ?? 1 }));
  const [best] = all.sort((a, b) => b.level - a.level);
  return best && best.level > V6_START_LEVEL ? best.s : null;
}

/** A way into a stage. */
export interface Door {
  readonly kind: DoorKind | null;
  readonly tries: number;
  /** Against the prize of a camp of one try. */
  readonly pays: number;
  /** All of it in what the kingdom is shortest of. */
  readonly scarce: boolean;
  readonly hero: CampSquad | null;
}
/** With what it pays now. */
export interface DoorView extends Door {
  readonly power: PowerId;
  readonly prize: StockCost;
}
/** What a camp pays for so many tries. */
const campPays = (tries: number): number =>
  Object.values(CAMPS.kinds).find((k) => k.tries === tries)?.pays ?? tries;
function door(stage: number, kind: DoorKind | null, hero: CampSquad | null): Door {
  const full = CORRIDOR.tries[stage] ?? 1;
  const risk = kind === 'risk';
  return {
    kind,
    tries: risk ? Math.max(1, full - 1) : full,
    pays: CORRIDOR.pays * campPays(full) * (risk && full === 1 ? CORRIDOR.doors.risk.pays : 1),
    scarce: kind === 'need',
    hero: kind === 'hero' ? hero : null,
  };
}
/** The doors of `stage` (from 0) as this kingdom finds them: always the same ones, and not the same as its neighbour's. */
export function doorsFor(kingdomId: string, power: PowerId, stage: number, levels: UnitLevels): Door[] {
  const hero = heroOf(levels);
  if (stage <= 0 || stage >= CORRIDOR.stages - 1) return [door(stage, null, null)];
  const kinds: DoorKind[] = ['risk', 'need', 'hero'];
  const out = hero ? number(`${kingdomId}:${power}:${stage}`) % kinds.length : 2;
  return kinds.filter((_, i) => i !== out).map((kind) => door(stage, kind, hero));
}
/** What a door pays now. `prize` is a camp's of one try. */
export function doorPrize(d: Door, prize: number, scarcest: StockResource): StockCost {
  const total = prize * d.pays;
  return d.scarce
    ? { [scarcest]: Math.round(total) }
    : Object.fromEntries(STOCK_RESOURCES.map((r) => [r, Math.round(total / STOCK_RESOURCES.length)]));
}

export const OpenCorridorCommand = z.strictObject({
  power: z.enum(POWER_IDS),
  /** What he saw, from 0: another stage is not opened in its place. */
  stage: z
    .number()
    .int()
    .min(0)
    .max(CORRIDOR.stages - 1),
  door: z.enum(['risk', 'need', 'hero']).nullable(),
  army: CampArmySchema,
});
export const CorridorOrdersCommand = z.strictObject({ fightId: z.string().uuid(), orders: OrdersSchema });
export type OpenCorridorCommand = z.infer<typeof OpenCorridorCommand>;
export interface CorridorOrdersCommand {
  readonly fightId: string;
  readonly orders: readonly Order[];
}

export function corridorSetup(
  power: PowerId,
  stage: number,
  d: Door,
  army: OpenCorridorCommand['army'],
  levels: UnitLevels,
  skills: Skills,
  beast?: { readonly coats: Readonly<Record<Limb, Coat>>; readonly health: number },
): Setup {
  return {
    version: VERSION,
    power,
    stage,
    troops: army.map((t) => ({
      ...t,
      level: (levels[DEN_UNIT[t.squad]] ?? 1) + (t.squad === d.hero ? CORRIDOR.doors.hero.levels : 0),
      ...(skills[DEN_UNIT[t.squad]] ? { skills: skills[DEN_UNIT[t.squad]] } : {}),
    })),
    ...(d.kind === 'risk' ? { risk: CORRIDOR.doors.risk.harm } : {}),
    ...(beast ?? {}),
  };
}

/** What stands before him now, for the map. The fight that is open: he goes back into it from there. */
export interface CorridorNow {
  readonly open: { readonly power: PowerId; readonly stage: number } | null;
  /** The corridors this season opens. */
  readonly walks: readonly PowerId[];
  /** When each stage opens, the same in every corridor; the last is the beast's. */
  readonly opensAt: readonly number[];
  /** The ways into the next stage of every corridor that can be walked. */
  readonly doors: readonly DoorView[];
}
/** What the phone needs to play a stage, and to go on with one. */
export interface CorridorOpening {
  readonly fightId: string;
  readonly power: PowerId;
  readonly stage: number;
  readonly tries: number;
  readonly pays: StockCost;
  readonly setup: Setup;
  readonly seed: number;
  readonly orders: readonly Order[];
}
export interface CorridorEnd {
  readonly result: Result;
  readonly paid: StockCost;
  /** Chests that the tries won so far have filled just now. */
  readonly chests: number;
  /** Tries that came back: a lost fight takes only one. */
  readonly back: number;
  /** How far he is now. */
  readonly now: CorridorView;
}
