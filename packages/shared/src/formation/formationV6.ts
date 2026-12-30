/** Counts of fighters by unit, and the template link command every formation screen shares. */
import { z } from 'zod';
import { FORMATION_HEX } from '../config/formation.ts';
import { V6_UNITS, type V6Unit } from '../config/v6Units.ts';

export type FormationKind = 'defence' | 'attack';

/** Counts of fighters by V6 type (a roster, garrison, army or reserve). */
export type CountsV6 = Partial<Record<V6Unit, number>>;

export const totalV6 = (c: CountsV6): number => V6_UNITS.reduce((n, u) => n + (c[u] ?? 0), 0);

/** Keeps only V6 ids with a positive whole count. */
export function cleanCountsV6(c: Readonly<Record<string, number | undefined>>): CountsV6 {
  const out: CountsV6 = {};
  for (const u of V6_UNITS) {
    const n = c[u] ?? 0;
    if (n > 0) out[u] = Math.floor(n);
  }
  return out;
}

/** Which fighters of `counts` stand in a formation of at most `room`: everyone, else the roster's mix. */
export function pickFightersV6(counts: CountsV6, room: number = FORMATION_HEX.maxFighters): CountsV6 {
  const have = cleanCountsV6(counts);
  const total = totalV6(have);
  if (room <= 0) return {};
  if (total <= room) return have;
  const quota = V6_UNITS.map((u) => {
    const n = have[u] ?? 0;
    return { u, base: Math.floor((n * room) / total), rem: (n * room) % total };
  });
  let left = room - quota.reduce((s, q) => s + q.base, 0);
  const byRem = [...quota].sort((a, b) => b.rem - a.rem || V6_UNITS.indexOf(a.u) - V6_UNITS.indexOf(b.u));
  const out: CountsV6 = {};
  for (const q of byRem) {
    const extra = left > 0 && q.rem > 0 ? 1 : 0;
    if (extra) left -= 1;
    const n = q.base + extra;
    if (n > 0) out[q.u] = n;
  }
  return out;
}

/** Levels by type; a missing type is `V6_START_LEVEL`. */
export type LevelsV6 = Partial<Record<V6Unit, number>>;

export const LinkTemplateCommand = z.strictObject({
  templateId: z.string().uuid().nullable(),
});
export type LinkTemplateCommand = z.infer<typeof LinkTemplateCommand>;
