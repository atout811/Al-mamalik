const WALK_POSES = 12;

export const roles = ['swordsman', 'cavalry', 'levy', 'spearman', 'archer', 'healer'] as const;
export type Role = (typeof roles)[number];
export const frames = WALK_POSES * 3;
