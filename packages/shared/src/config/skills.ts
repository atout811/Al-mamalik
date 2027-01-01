/**
 * The characters' own skills (`BAL-02`): each character has four that work by themselves, a kingdom keeps two of them for
 * the season and may change its mind once. They change how the character is used, not how strong it is. Only seasons with
 * `config.skills` use them. The form is approved by the owner; the skills and every number here are for trial.
 * Measured with bots (`studySkills.ts`), not by people.
 */
import type { V6Unit } from './v6Units.ts';

export const SANAD_SKILLS = ['cover', 'stop', 'shove', 'banner'] as const;
export type SkillId = (typeof SANAD_SKILLS)[number];
/** Characters whose four are made. The others follow once Sanad's are tried. */
export const UNIT_SKILLS: Readonly<Partial<Record<V6Unit, readonly SkillId[]>>> = {
  shieldbearer: SANAD_SKILLS,
};
export const SKILL_PICKS = {
  /** The level of the character that opens each of the two. */
  opensAt: [2, 4],
  /** How often each character may have one of them changed. */
  changes: 1,
} as const;
export type Skills = Readonly<Partial<Record<V6Unit, readonly SkillId[]>>>;

/** In the assault, for both sides alike. */
export const ASSAULT_SKILL = {
  /** What flies does this much to him and to those beside him, all the time. His raised shields do more. */
  cover: { near: 16, share: 0.7 },
  /** Riders who charge him, or one beside him, do no harm with it and stand still for a moment. */
  stop: { near: 16, daze: 1500 },
  /** When each of his squads first meets the enemy, all who are close stand still. */
  shove: { wide: 15, daze: 2000 },
  /** This near the flag everything does less to him. */
  banner: { near: 36, share: 0.5 },
  /** Those that work all the time are shown again after this long. */
  again: 6000,
} as const;

/** In a den, a camp and a corridor. */
export const DEN_SKILL = {
  /** Arrows do this much while he is in the army, whoever stands in front. */
  cover: { share: 0.7 },
  /** In front: how much of a charge gets through when he meets it perfectly. */
  stop: { perfect: 0.15 },
  /** Once in each place: three sure blows on a post that is about to strike, and it does not. */
  shove: {},
  /** Where the chief is, blows on him in front do this much. */
  banner: { share: 0.75 },
} as const;
