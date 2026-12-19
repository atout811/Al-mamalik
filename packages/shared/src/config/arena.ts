/**
 * Arena (step 6): the training arena's dummy armies and limits, and how map terrain becomes an arena.
 * Balance values live here so they never touch logic (architecture rule 7).
 */
import type { SimSide } from '../battle/types.ts';
import type { SimTerrain, SimUnit } from './battleSim.ts';
import type { V6xTerrain } from './battleSimV6x.ts';
import type { TerrainId } from './terrain.ts';

/** Map terrain → arena terrain (GDD §8 "الأرض"). Lands without their own arena fight on the plain. */
export const ARENA_TERRAIN: Readonly<Record<TerrainId, SimTerrain>> = {
  plains: 'plain',
  forest: 'forest',
  mountain: 'mountain',
  river: 'river',
  gold_mine: 'mountain',
  pasture: 'plain',
  ruins: 'plain',
  great_citadel: 'plain',
};

/**
 * Map terrain → the 4 Combat V6 battle terrains (step 4). Same idea as `ARENA_TERRAIN`: a gold mine is hill country
 * (mountain); pasture, ruins and the Great Citadel have no terrain modifier of their own and fight on the plain.
 */
export const V6_BATTLE_TERRAIN: Readonly<Record<TerrainId, V6xTerrain>> = {
  plains: 'plain',
  forest: 'forest',
  mountain: 'mountain',
  river: 'river',
  gold_mine: 'mountain',
  pasture: 'plain',
  ruins: 'plain',
  great_citadel: 'plain',
};

/** Unknown or missing terrain falls back to the plain (no modifier). */
export const v6BattleTerrain = (terrain: string | null | undefined): V6xTerrain =>
  (terrain && (V6_BATTLE_TERRAIN as Record<string, V6xTerrain>)[terrain]) || 'plain';

export const SIM_TERRAINS: readonly SimTerrain[] = ['plain', 'forest', 'river', 'mountain'];

export const DUMMY_IDS = ['horde', 'archers', 'balanced', 'fenced', 'walled'] as const;
export type DummyId = (typeof DUMMY_IDS)[number];

export interface DummyArmy {
  readonly id: DummyId;
  readonly nameAr: string;
  /** One line: what this dummy teaches. */
  readonly hintAr: string;
  /** The dummy defends; the player's formation attacks. */
  readonly side: SimSide;
  readonly fortLevel: number;
}

const sq = (unit: SimUnit, size: number, col: number | null, row: number | null) => ({
  unit,
  size,
  col,
  row,
});

export const DUMMY_ARMIES: Readonly<Record<DummyId, DummyArmy>> = {
  horde: {
    id: 'horde',
    nameAr: 'حشد كتير',
    hintAr: 'عدد كبير ورخيص: السيافة بيخلصوا عليه',
    fortLevel: 0,
    side: {
      squads: [0, 1, 2, 3, 4].map((row) => sq('levy', 22, 0, row)).concat([sq('levy', 22, 1, 2)]),
    },
  },
  archers: {
    id: 'archers',
    nameAr: 'صف رماة',
    hintAr: 'رماة ورا حشد: اتقدم بسرعة قبل ما يكتروا السهام',
    fortLevel: 0,
    side: {
      squads: [
        sq('levy', 18, 0, 1),
        sq('levy', 18, 0, 3),
        sq('archer', 15, 1, 0),
        sq('archer', 15, 1, 2),
        sq('archer', 15, 1, 4),
        sq('healer', 8, 2, 2),
      ],
    },
  },
  balanced: {
    id: 'balanced',
    nameAr: 'جيش متوازن',
    hintAr: 'سيافة ورماحة ورماة وحكيم: اختبار عادل لتشكيلتك',
    fortLevel: 0,
    side: {
      squads: [
        sq('levy', 18, 0, 0),
        sq('swordsman', 14, 0, 1),
        sq('spearman', 14, 0, 2),
        sq('swordsman', 14, 0, 3),
        sq('levy', 18, 0, 4),
        sq('archer', 14, 1, 1),
        sq('archer', 14, 1, 3),
        sq('healer', 8, 1, 2),
      ],
    },
  },
  fenced: {
    id: 'fenced',
    nameAr: 'ورا سياج',
    hintAr: 'حصن أول مستوى: السياج بيتكسر بالسيافة والحشد',
    fortLevel: 1,
    side: {
      squads: [
        sq('spearman', 14, 0, 1),
        sq('spearman', 14, 0, 2),
        sq('spearman', 14, 0, 3),
        sq('archer', 14, 1, 1),
        sq('archer', 14, 1, 3),
        sq('healer', 8, 1, 2),
      ],
      fortPieces: [
        { piece: 'fence', col: 0, row: 1 },
        { piece: 'fence', col: 0, row: 2 },
        { piece: 'fence', col: 0, row: 3 },
      ],
    },
  },
  walled: {
    id: 'walled',
    nameAr: 'ورا سور وبرج',
    hintAr: 'حصن تاني مستوى: محتاج جيش أكبر بكتير',
    fortLevel: 2,
    side: {
      squads: [
        // Nobody stands on a wall and only archers on the tower: melee holds the open flanks.
        sq('swordsman', 14, 0, 0),
        sq('swordsman', 14, 0, 4),
        sq('spearman', 14, 1, 1),
        sq('archer', 14, 1, 2),
        sq('archer', 14, 1, 3),
        sq('archer', 12, 2, 2),
        sq('healer', 8, 2, 3),
      ],
      fortPieces: [
        { piece: 'wall', col: 0, row: 1 },
        { piece: 'wall', col: 0, row: 2 },
        { piece: 'wall', col: 0, row: 3 },
        { piece: 'tower', col: 1, row: 2 },
      ],
    },
  },
};

export const ARENA = {
  /** Training runs allowed per player per minute (server rate limit). */
  trainingPerMinute: 6,
  /** Training battles kept per kingdom; older ones are deleted (with their share links). */
  trainingKept: 20,
  /** Soldiers allowed per squad in a training formation (no garrison check in training). */
  trainingSquadMax: 60,
} as const;
