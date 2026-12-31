/** Dens as a season's rule (owner decision 2026-12-31): which free lands hold one, how large it is, and what waits. */
import { z } from 'zod';
import type { DEN, Shape } from '../config/den.ts';
import { banditsFor, denOf } from '../battle/den/rules.ts';
import { OrdersSchema, type Order, type Setup } from '../battle/den/orders.ts';
import type { AssaultOpening } from './assault.ts';

/** `seasons.config.den`: set when the season starts, never changed after. Always together with `config.assault`. */
export const seasonHasDens = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'den' in config && config.den === true;

/** What holds a free land for the kingdom that looks at it. */
export interface DenView {
  readonly size: number;
  readonly shape: Shape;
  /** Lands this kingdom took before: why the den is as large as it is. */
  readonly lands: number;
}

const DAY = 86_400_000;
const place = (regionId: string): number => {
  let h = 0;
  for (const c of regionId) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
};
/** The bandits build their den anew every day (UTC), and each land has its own. */
export const denView = (
  regionId: string,
  richness: keyof typeof DEN.held.rich | null,
  lands: number,
  now: number,
): DenView => ({
  size: banditsFor(lands, richness ?? 'normal'),
  shape: denOf(place(regionId) + Math.floor(now / DAY)),
  lands,
});

/** What the phone needs to play it; the rest is like any battle that waits at a border. */
export interface DenOpening extends Omit<AssaultOpening, 'setup' | 'orders'> {
  readonly den: true;
  readonly setup: Setup;
  readonly orders: readonly Order[];
}

export const DenOrdersCommand = z.strictObject({ assaultId: z.string().uuid(), orders: OrdersSchema });
export type DenOrdersCommand = z.infer<typeof DenOrdersCommand>;
