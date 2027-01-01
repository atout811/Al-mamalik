/** The expedition as a season's rule (ECO-03): who goes, who comes back, and what they found. Pure. */
import { z } from 'zod';
import type { StockCost } from '../config/economy.ts';
import { EXPEDITION, EXPEDITION_ROADS, FINDS, type ExpeditionRoad, type Find } from '../config/expedition.ts';
import { inAll } from './camps.ts';

type Counts = Readonly<Record<string, number>>;
const sum = (c: Counts): number => Object.values(c).reduce((n, x) => n + x, 0);

/** `n` of them, each kind by its share, in whole soldiers. The same for the same soldiers; all of them if there are fewer. */
export function part(units: Counts, n: number): Record<string, number> {
  const all = sum(units);
  const take = Math.max(0, Math.min(n, all));
  const rows = Object.entries(units)
    .filter(([, have]) => have > 0)
    .map(([unit, have]) => {
      const exact = (have * take) / all;
      return { unit, have, n: Math.floor(exact), over: exact - Math.floor(exact) };
    })
    .sort((a, b) => b.over - a.over || b.have - a.have || (a.unit < b.unit ? -1 : 1));
  let left = take - rows.reduce((m, r) => m + r.n, 0);
  for (const r of rows) {
    if (left <= 0) break;
    r.n += 1;
    left -= 1;
  }
  return Object.fromEntries(rows.filter((r) => r.n > 0).map((r) => [r.unit, r.n]));
}

/** `roll`: 0 to 1, drawn by the server when they leave. */
export function findOf(road: ExpeditionRoad, roll: number): Find {
  let at = 0;
  for (const f of FINDS) {
    at += EXPEDITION.roads[road].finds[f].chance;
    if (roll < at) return f;
  }
  return 'plain';
}
export const expeditionPays = (road: ExpeditionRoad, find: Find, prize: number): StockCost =>
  inAll(EXPEDITION.roads[road].finds[find].pays * prize);
export const expeditionDead = (road: ExpeditionRoad, units: Counts): Record<string, number> =>
  part(units, Math.round(sum(units) * EXPEDITION.roads[road].dies));

/** One for each day of the season, counted from the hour it began, and never two at once. Null: one may leave now. */
export function nextExpeditionAt(
  startsAt: number,
  dayMs: number,
  last: { readonly leftAt: number; readonly backAt: number } | null,
  now: number,
): number | null {
  if (!last) return null;
  const day = startsAt + (Math.floor((last.leftAt - startsAt) / dayMs) + 1) * dayMs;
  const at = Math.max(day, last.backAt);
  return at > now ? at : null;
}

export const SendExpeditionCommand = z.strictObject({
  regionId: z.string().uuid(),
  road: z.enum(EXPEDITION_ROADS),
});
export type SendExpeditionCommand = z.infer<typeof SendExpeditionCommand>;

export interface ExpeditionView {
  /** They are on the road. What they find is not told before they are back. */
  readonly away: {
    readonly road: ExpeditionRoad;
    readonly regionId: string;
    readonly units: Counts;
    readonly leftAt: number;
    readonly backAt: number;
  } | null;
  /** The last one that came back. */
  readonly last: {
    readonly road: ExpeditionRoad;
    readonly find: Find;
    readonly died: number;
    readonly backAt: number;
  } | null;
  /** When the next one may leave; null: now. */
  readonly nextAt: number | null;
  /** What a camp's prize is worth now: the roads are told in it. */
  readonly prize: number;
}
