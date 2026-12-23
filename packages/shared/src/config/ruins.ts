import type { V6xTerrain, V6xType } from './battleSimHex.ts';
import type { SeasonEraId } from './eras.ts';
import type { RelicId, TrapId } from './loadoutV12.ts';
import type { RanksOrder } from '../battle/ranks/types.ts';

export interface RuinGuardianSquad {
  readonly unit: V6xType;
  readonly count: number;
  readonly rows: number;
  readonly level: number;
  /** Defender's own 400×540 deploy frame (bottom half y = 282..520; sim mirrors 180° for defender). */
  readonly x: number;
  readonly y: number;
  readonly angle?: number;
  readonly order?: RanksOrder;
}

export interface RuinPuzzleDef {
  readonly id: 'phalanx_tomb' | 'wind_spire' | 'djinn_crucible';
  readonly nameAr: string;
  readonly hintAr: string;
  readonly minEra: SeasonEraId;
  readonly terrain: V6xTerrain;
  /** Fixed 80-soldier practice roster available to the player for this puzzle (owner decision 2026-12-21). */
  readonly playerRoster: Readonly<Partial<Record<V6xType, number>>>;
  /** Revealed 100-soldier guardian formation (4–7 squads). */
  readonly guardianSquads: readonly RuinGuardianSquad[];
  /** Revealed defender trap placed in defender's own 400×540 frame (`x: 20..380, y: 200..300`). */
  readonly trap?: { readonly id: TrapId; readonly x: number; readonly y: number };
  readonly rewardRelic: RelicId;
  readonly rewardTrapCharges: number;
  /** Seasons with a battle kit: the free traps or preparations of every win. */
  readonly rewardFreeKits: number;
}

/**
 * Banked Expedition Charges (owner decision 2026-12-20, Design Rule #3):
 * Cap 2 charges, +1 every 12 real hours. A busy adult opening the game twice a day
 * spends 100% of available PvE runs; grinding hourly grants zero extra runs.
 * Failed attempts refund the charge so PvE is a pure tactical Ranks puzzle.
 */
export const EXPEDITION_RULES = {
  baseCap: 2,
  regenMs: 12 * 60 * 60 * 1000,
  refundOnLoss: true,
} as const;

/** Default Era 1 practice detachment (80 soldiers) shared by editor & server. */
export const RUIN_DETACHMENT = {
  shieldbearer: 28,
  halberdier: 12,
  cavalry: 20,
  archer: 20,
} as const;

/** Era 2 practice detachment (80 soldiers) including Haddam, Shoela, and Balsam. */
export const RUIN_DETACHMENT_ERA2 = {
  shieldbearer: 20,
  swordsman: 16,
  halberdier: 10,
  cavalry: 14,
  sapper: 10,
  hakim: 10,
} as const;

export const RUIN_LEVELS = {
  shieldbearer: 2,
  swordsman: 2,
  halberdier: 2,
  cavalry: 2,
  archer: 2,
  sapper: 2,
  hakim: 2,
} as const;

export const RUIN_PUZZLES: readonly RuinPuzzleDef[] = [
  {
    id: 'phalanx_tomb',
    nameAr: 'قبر الكتيبة',
    hintAr: '100 حارس بدروع ثابتة وختم رمال في النص — جرب الالتفاف بـ 80 جندي من الجنب',
    minEra: 1,
    terrain: 'plain',
    playerRoster: RUIN_DETACHMENT,
    guardianSquads: [
      { unit: 'shieldbearer', count: 27, rows: 5, level: 1, x: 132, y: 332, order: 'hold' },
      { unit: 'shieldbearer', count: 27, rows: 5, level: 1, x: 268, y: 332, order: 'hold' },
      { unit: 'halberdier', count: 16, rows: 3, level: 1, x: 74, y: 392 },
      { unit: 'archer', count: 15, rows: 3, level: 1, x: 145, y: 450 },
      { unit: 'archer', count: 15, rows: 3, level: 1, x: 255, y: 450 },
    ],
    trap: { id: 'quicksand_sigil', x: 200, y: 245 },
    rewardRelic: 'iron_tether',
    rewardTrapCharges: 1,
    rewardFreeKits: 1,
  },
  {
    id: 'wind_spire',
    nameAr: 'برج الرياح',
    hintAr: '100 حارس في الممر الجبلي الضيّق برماة ورماح ودرع مرآة — اكسر الدرع وتقدم بالدروع',
    minEra: 1,
    terrain: 'mountain',
    playerRoster: RUIN_DETACHMENT,
    guardianSquads: [
      { unit: 'halberdier', count: 25, rows: 4, level: 1, x: 145, y: 330, order: 'hold' },
      { unit: 'halberdier', count: 25, rows: 4, level: 1, x: 255, y: 330, order: 'hold' },
      { unit: 'archer', count: 25, rows: 3, level: 1, x: 150, y: 455 },
      { unit: 'archer', count: 25, rows: 3, level: 1, x: 255, y: 455 },
    ],
    trap: { id: 'mirror_ward', x: 200, y: 250 },
    rewardRelic: 'mirage_veil',
    rewardTrapCharges: 1,
    rewardFreeKits: 1,
  },
  {
    id: 'djinn_crucible',
    nameAr: 'بُوتقة الجن',
    hintAr: '100 حارس في الغابة بنار شعلة وعلاج بلسم ورقيم نفط — استغل شجر الجنبين وهدّام',
    minEra: 2,
    terrain: 'forest',
    playerRoster: RUIN_DETACHMENT_ERA2,
    guardianSquads: [
      { unit: 'shieldbearer', count: 28, rows: 5, level: 1, x: 145, y: 332, order: 'hold' },
      { unit: 'swordsman', count: 20, rows: 4, level: 1, x: 255, y: 332, order: 'attack' },
      { unit: 'cavalry', count: 10, rows: 3, level: 1, x: 340, y: 390 },
      { unit: 'sapper', count: 18, rows: 3, level: 1, x: 125, y: 460 },
      { unit: 'sapper', count: 18, rows: 3, level: 1, x: 275, y: 460 },
      { unit: 'hakim', count: 6, rows: 3, level: 1, x: 200, y: 472 },
    ],
    trap: { id: 'oil_rune', x: 200, y: 245 },
    rewardRelic: 'ember_banner',
    rewardTrapCharges: 2,
    rewardFreeKits: 2,
  },
] as const;
