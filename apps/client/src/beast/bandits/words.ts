/** Egyptian Arabic labels and painted icon keys for the bandits ambush. No drawing here. */
import type { Squad } from './raid.ts';

export const NAMES: Record<Squad, string> = {
  sanad: 'سند',
  sakhr: 'صخر',
  haddam: 'هدّام',
  barq: 'برق',
  balsam: 'بلسم',
  shoela: 'شعلة',
  watar: 'وتر',
};

/** Short action tag shown on the squad card in battle. */
export const ACTS: Record<Squad, string> = {
  sanad: 'كبس الدروع',
  sakhr: 'صف رماح',
  haddam: 'ضربة فؤوس',
  barq: 'غارة خيل',
  balsam: 'علاج وسرعة',
  shoela: 'جرار نار',
  watar: 'وابل سهام',
};

/** Painted skill icon filenames under `/assets/ui/painted/battle/skills/`. */
export const SKILL_ART: Record<Squad, string> = {
  sanad: 'shieldbearer',
  sakhr: 'halberdier',
  haddam: 'swordsman',
  barq: 'cavalry',
  balsam: 'hakim',
  shoela: 'sapper',
  watar: 'archer',
};

export const iconKey = (squad: Squad): string => `bandit-act-${squad}`;
