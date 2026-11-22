import type { TerrainId } from './terrain.ts';
import type { UnitId } from './units.ts';

interface PositionEffect {
  readonly damagePermille?: number;
  readonly range?: number;
}

interface PositionKind {
  readonly nameAr: string;
  readonly effectAr: string;
  readonly effects: Readonly<Partial<Record<UnitId, PositionEffect>>>;
}

export const FIELD_POSITIONS = {
  road: { nameAr: 'الطريق', effectAr: '', effects: {} },
  hill: {
    nameAr: 'التل',
    effectAr: 'مدى وضرر للرماة',
    effects: { archer: { damagePermille: 1250, range: 2 } },
  },
  bridge: {
    nameAr: 'الجسر',
    effectAr: 'ضرر لحاملي الرمح',
    effects: { spearman: { damagePermille: 1500 } },
  },
  ford: {
    nameAr: 'المخاضة',
    effectAr: 'ضرر لحاملي الرمح',
    effects: { spearman: { damagePermille: 1300 } },
  },
  forest_edge: {
    nameAr: 'حافة الغابة',
    effectAr: 'ضرر للرماة والسيافين',
    effects: { archer: { damagePermille: 1200 }, swordsman: { damagePermille: 1250 } },
  },
  mountain_pass: {
    nameAr: 'الممر الجبلي',
    effectAr: 'ضرر للمشاة',
    effects: { spearman: { damagePermille: 1400 }, swordsman: { damagePermille: 1300 } },
  },
  camp: { nameAr: 'المعسكر', effectAr: 'احتياطي الحامية', effects: {} },
} as const satisfies Record<string, PositionKind>;

export type FieldPositionKind = keyof typeof FIELD_POSITIONS;
export const positionEffect = (kind: FieldPositionKind, unit: UnitId): PositionEffect | undefined =>
  (FIELD_POSITIONS[kind] as PositionKind).effects[unit];

export const FIELD_POSTS = {
  north: { col: 10, row: 4 },
  south: { col: 10, row: 15 },
  west: { col: 4, row: 10 },
  east: { col: 15, row: 10 },
  camp: { col: 9, row: 9 },
} as const;

type OuterPost = Exclude<keyof typeof FIELD_POSTS, 'camp'>;
type TerrainPosts = Record<'north' | 'south' | 'west', FieldPositionKind> &
  Partial<Record<OuterPost, FieldPositionKind>>;
const open = { north: 'hill', south: 'road', west: 'road' } as const;

export const FIELD_TERRAIN: Readonly<Record<TerrainId, TerrainPosts>> = {
  plains: open,
  pasture: open,
  forest: { north: 'hill', south: 'forest_edge', west: 'forest_edge', east: 'road' },
  mountain: { north: 'mountain_pass', south: 'road', west: 'hill', east: 'mountain_pass' },
  river: { north: 'hill', south: 'bridge', west: 'road', east: 'ford' },
  gold_mine: { ...open, east: 'hill' },
  ruins: { ...open, east: 'road' },
  great_citadel: { ...open, east: 'hill' },
};

export const FIELD_STANCES = ['hold', 'delay', 'ambush'] as const;
export type FieldStance = (typeof FIELD_STANCES)[number];
export const REGION_DEFENCE = {
  fallbackLossPct: 40,
  inactiveHours: 24,
  garrisonStep: 10,
  ambushTerrains: ['forest', 'mountain'] as readonly TerrainId[],
  firstStrikePermille: 1250,
  exposedAmbushPermille: 900,
  fort: { firstLevel: 1, moatLevel: 2, stoneLevel: 3 },
} as const;
