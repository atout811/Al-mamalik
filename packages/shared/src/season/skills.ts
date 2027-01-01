/** The characters' skills as a season's rule (`BAL-02`): what a kingdom has picked, and whether it may pick now. Pure. */
import { z } from 'zod';
import { SANAD_SKILLS, SKILL_PICKS, UNIT_SKILLS, type SkillId, type Skills } from '../config/skills.ts';
import { V6_UNITS, type V6Unit } from '../config/v6Units.ts';

/** `seasons.config.skills`: set when the season starts, never changed after. Always together with `config.assault`. */
export const seasonHasSkills = (config: unknown): boolean =>
  !!config && typeof config === 'object' && 'skills' in config && config.skills === true;

/** One character's two places, in the order of the levels that open them. */
export interface SkillPicks {
  readonly unit: V6Unit;
  readonly picks: readonly (SkillId | null)[];
  /** How many of them were changed for another. */
  readonly changes: number;
}
export const PickSkillCommand = z.strictObject({
  unit: z.enum(V6_UNITS),
  slot: z
    .number()
    .int()
    .min(0)
    .max(SKILL_PICKS.opensAt.length - 1),
  skill: z.enum(SANAD_SKILLS),
});
export type PickSkillCommand = z.infer<typeof PickSkillCommand>;

export const freshPicks = (unit: V6Unit): SkillPicks => ({
  unit,
  picks: SKILL_PICKS.opensAt.map(() => null),
  changes: 0,
});
export const picksOf = (all: readonly SkillPicks[], unit: V6Unit): SkillPicks =>
  all.find((p) => p.unit === unit) ?? freshPicks(unit);

export type SkillRefusal = 'skill_closed' | 'skill_unknown' | 'skill_taken' | 'skill_fixed';
/** Puts a skill in a place: an empty one is free, a full one is changed once. */
export function pickSkill(
  had: SkillPicks,
  level: number,
  slot: number,
  skill: SkillId,
): { readonly ok: true; readonly picks: SkillPicks } | { readonly ok: false; readonly error: SkillRefusal } {
  const no = (error: SkillRefusal) => ({ ok: false, error }) as const;
  if (!UNIT_SKILLS[had.unit]?.includes(skill)) return no('skill_unknown');
  if (level < (SKILL_PICKS.opensAt[slot] ?? Infinity)) return no('skill_closed');
  if (had.picks.includes(skill)) return no('skill_taken');
  const change = !!had.picks[slot];
  if (change && had.changes >= SKILL_PICKS.changes) return no('skill_fixed');
  return {
    ok: true,
    picks: {
      unit: had.unit,
      picks: had.picks.map((p, i) => (i === slot ? skill : p)),
      changes: had.changes + (change ? 1 : 0),
    },
  };
}
/** What goes into a battle. */
export const skillsOf = (all: readonly SkillPicks[]): Skills =>
  Object.fromEntries(
    all
      .map((p) => [p.unit, p.picks.filter((s): s is SkillId => s !== null)] as const)
      .filter(([, s]) => s.length),
  );
