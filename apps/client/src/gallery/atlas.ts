const WALK_POSES = 12;

export const roles = ['swordsman', 'cavalry', 'levy', 'spearman', 'archer', 'healer', 'catapult'] as const;
export type Role = (typeof roles)[number];
export const frames = WALK_POSES * 3;
