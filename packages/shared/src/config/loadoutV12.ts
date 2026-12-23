export type RelicId = 'mirage_veil' | 'iron_tether' | 'ember_banner';
export type TrapId = 'quicksand_sigil' | 'oil_rune' | 'mirror_ward';

export interface RelicDef {
  readonly id: RelicId;
  readonly nameAr: string;
  readonly summaryAr: string;
  readonly tradeoffAr: string;
}

export interface TrapDef {
  readonly id: TrapId;
  readonly nameAr: string;
  readonly summaryAr: string;
  readonly counterplayAr: string;
}

/**
 * Pre-battle loadout config for Tactical Ranks (`sim_version: 14`)
 * and legacy Hex (`sim_version: 12`, read-only replays & tests).
 * Strict rules: max 1 Relic per army + max 1 single-use Defender Trap per region.
 * Conditional trade-offs only — zero raw stat sticks, zero RNG procs, <= 18% swing over varied armies.
 */
export const LOADOUT_V12 = {
  maxRelicsPerArmy: 1,
  maxTrapsPerRegion: 1,
  /** Legacy Hex defender trap rows on the 7x10 hex board (midfield/front rows 4..6). */
  trapRows: [4, 5, 6] as const,
  /** Valid defender trap placement rectangle in defender's own 400×540 Ranks frame (midfield in front of defender). */
  trapZoneRanks: {
    xMin: 20,
    xMax: 380,
    yMin: 200,
    yMax: 300,
  } as const,
  relics: {
    mirage_veil: {
      id: 'mirage_veil',
      nameAr: 'وشاح السراب',
      summaryAr: 'الصف الخلفي مخفي عن الرماية أول 6 ثواني',
      tradeoffAr: 'صحة الصف الخلفي −2%',
      // Hex (legacy)
      untargetableMs: 2200,
      // Ranks
      untargetableTicks: 60,
      backlineHpMult: 0.92,
      ranksBacklineHpMult: 0.98,
    },
    iron_tether: {
      id: 'iron_tether',
      nameAr: 'قيد الحديد',
      summaryAr: 'المشاة تمتص نص صدمة معنويات الالتفاف وتقلّل ضرر الجنب والخلف 35%',
      tradeoffAr: 'مكافأة التفاف جيشك أقل 20%',
      // Hex (legacy)
      stunDurationMult: 0.5,
      frontlineStepMult: 1.14,
      // Ranks
      flankMoraleShockMult: 0.5,
      chargeMoraleShockMult: 0.65,
      flankDamageTakenReduction: 0.35,
      ownFlankBonusReduction: 0.2,
    },
    ember_banner: {
      id: 'ember_banner',
      nameAr: 'راية الجمر',
      summaryAr: 'أول ضربتين أو صدمة لكل فرقة أقوى +15% ضرر ومعنويات',
      tradeoffAr: 'صحة الجيش كله −2%',
      // Hex (legacy)
      firstSkillMult: 1.2,
      armyHpMult: 0.94,
      // Ranks
      firstStrikeMult: 1.15,
      firstStrikeCount: 2,
      ranksArmyHpMult: 0.98,
    },
  },
  traps: {
    quicksand_sigil: {
      id: 'quicksand_sigil',
      nameAr: 'ختم الرمال',
      summaryAr: 'يكسر صدمة الفرسان ويبطّئ أول فرقة مهاجمة 15% ويخصم 8 معنويات',
      counterplayAr: 'اسحبه بـ سند عشان يحمي الفرسان',
      // Hex (legacy)
      triggerRadius: 1,
      rootMs: 1800,
      // Ranks
      triggerRadiusPx: 38,
      rootTicks: 10,
      noChargeTicks: 30,
      slowSpeedMult: 0.85,
      moraleDrop: 8,
    },
    oil_rune: {
      id: 'oil_rune',
      nameAr: 'رقيم النفط',
      summaryAr: 'يشعل أول فرقة مهاجمة 4 ثواني وينزّل معنوياتها −12',
      counterplayAr: 'فرّق صفوفك أو هات بلسم يطفي النار',
      // Hex (legacy)
      triggerRadius: 1,
      burnDurMs: 3600,
      burnDmgPerSec: 18,
      // Ranks
      triggerRadiusPx: 38,
      burnTicks: 40,
      burnMoraleDrop: 12,
      /** Share of the triggered squad's starting max HP burned per volley tick (5 ticks over 4s = 10% HP). */
      burnHpSharePerVolley: 0.02,
    },
    mirror_ward: {
      id: 'mirror_ward',
      nameAr: 'درع المرآة',
      summaryAr: 'يعكس أول طلقة رماية أو نفط للرامي بنسبة 65% ويلغي ضررها',
      counterplayAr: 'اكسره بفرقة صغيرة أو قتال قريب',
      reflectShare: 0.65,
    },
  },
} as const;

export const ALL_RELIC_IDS = [
  'mirage_veil',
  'iron_tether',
  'ember_banner',
] as const satisfies readonly RelicId[];
export const ALL_TRAP_IDS = [
  'quicksand_sigil',
  'oil_rune',
  'mirror_ward',
] as const satisfies readonly TrapId[];
