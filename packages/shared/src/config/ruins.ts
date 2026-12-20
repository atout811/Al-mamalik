import type { V6xTerrain, V6xType } from './battleSimHex.ts';
import type { SeasonEraId } from './eras.ts';
import type { RelicId, TrapId } from './loadoutV12.ts';

export interface RuinGuardianSlot {
  readonly type: V6xType;
  readonly level: number;
  /** Hex deploy column (0..6) and row (6..9 in defender's own frame, r=6 front). */
  readonly c: number;
  readonly r: number;
}

export interface RuinPuzzleDef {
  readonly id: 'phalanx_tomb' | 'wind_spire' | 'djinn_crucible';
  readonly nameAr: string;
  readonly hintAr: string;
  readonly minEra: SeasonEraId;
  readonly terrain: V6xTerrain;
  readonly guardians: readonly RuinGuardianSlot[];
  readonly trap?: { readonly id: TrapId; readonly c: number; readonly r: number };
  readonly rewardRelic: RelicId;
  readonly rewardTrapCharges: number;
}

/**
 * Banked Expedition Charges (owner decision 2026-12-20, Design Rule #3):
 * Cap 2 charges, +1 every 12 real hours. A busy adult opening the game twice a day
 * spends 100% of available PvE runs; grinding hourly grants zero extra runs.
 * Failed attempts refund the charge so PvE is a pure tactical Hex puzzle.
 */
export const EXPEDITION_RULES = {
  baseCap: 2,
  regenMs: 12 * 60 * 60 * 1000,
  refundOnLoss: true,
} as const;

export const RUIN_PUZZLES: readonly RuinPuzzleDef[] = [
  {
    id: 'phalanx_tomb',
    nameAr: 'قبر الكتيبة',
    hintAr: 'صف دروع صلب (10 حراس) مع ختم رمال في النص — لف عليهم من الجنب',
    minEra: 1,
    terrain: 'plain',
    guardians: [
      { type: 'shieldbearer', level: 1, c: 1, r: 6 },
      { type: 'shieldbearer', level: 1, c: 2, r: 6 },
      { type: 'shieldbearer', level: 1, c: 4, r: 6 },
      { type: 'shieldbearer', level: 1, c: 5, r: 6 },
      { type: 'halberdier', level: 1, c: 0, r: 7 },
      { type: 'halberdier', level: 1, c: 6, r: 7 },
      { type: 'archer', level: 1, c: 1, r: 8 },
      { type: 'archer', level: 1, c: 3, r: 8 },
      { type: 'archer', level: 1, c: 5, r: 8 },
      { type: 'archer', level: 1, c: 3, r: 9 },
    ],
    trap: { id: 'quicksand_sigil', c: 3, r: 5 },
    rewardRelic: 'iron_tether',
    rewardTrapCharges: 1,
  },
  {
    id: 'wind_spire',
    nameAr: 'برج الرياح',
    hintAr: 'رماة على المرتفعات (11 حارس) محميين بالرماح ودرع المرآة — ادفع بـ سند قدام',
    minEra: 1,
    terrain: 'mountain',
    guardians: [
      { type: 'halberdier', level: 2, c: 1, r: 6 },
      { type: 'halberdier', level: 2, c: 2, r: 6 },
      { type: 'halberdier', level: 2, c: 4, r: 6 },
      { type: 'halberdier', level: 2, c: 5, r: 6 },
      { type: 'cavalry', level: 1, c: 0, r: 7 },
      { type: 'cavalry', level: 1, c: 6, r: 7 },
      { type: 'archer', level: 2, c: 1, r: 8 },
      { type: 'archer', level: 2, c: 2, r: 8 },
      { type: 'archer', level: 2, c: 3, r: 8 },
      { type: 'archer', level: 2, c: 4, r: 8 },
      { type: 'archer', level: 2, c: 5, r: 8 },
    ],
    trap: { id: 'mirror_ward', c: 3, r: 5 },
    rewardRelic: 'mirage_veil',
    rewardTrapCharges: 1,
  },
  {
    id: 'djinn_crucible',
    nameAr: 'بُوتقة الجن',
    hintAr: 'جيش كامل (12 حارس) بنار شعلة وعلاج بلسم ورقيم نفط — فرّق جيشك واقفز بـ برق على الصف الخلفي',
    minEra: 2,
    terrain: 'plain',
    guardians: [
      { type: 'shieldbearer', level: 2, c: 1, r: 6 },
      { type: 'shieldbearer', level: 2, c: 3, r: 6 },
      { type: 'shieldbearer', level: 2, c: 5, r: 6 },
      { type: 'swordsman', level: 2, c: 2, r: 6 },
      { type: 'swordsman', level: 2, c: 4, r: 6 },
      { type: 'halberdier', level: 2, c: 0, r: 7 },
      { type: 'halberdier', level: 2, c: 6, r: 7 },
      { type: 'sapper', level: 2, c: 1, r: 8 },
      { type: 'sapper', level: 2, c: 3, r: 8 },
      { type: 'sapper', level: 2, c: 5, r: 8 },
      { type: 'hakim', level: 2, c: 2, r: 9 },
      { type: 'hakim', level: 2, c: 4, r: 9 },
    ],
    trap: { id: 'oil_rune', c: 3, r: 5 },
    rewardRelic: 'ember_banner',
    rewardTrapCharges: 2,
  },
] as const;
