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
 * Pre-battle loadout config for `sim_version: 12` (owner decision 2026-12-20).
 * Strict rules: max 1 Relic per army + max 1 Defender Trap per region.
 * Conditional trade-offs only — zero raw stat sticks, zero RNG procs.
 */
export const LOADOUT_V12 = {
  maxRelicsPerArmy: 1,
  maxTrapsPerRegion: 1,
  /** Valid defender trap rows on the 7x10 hex board (midfield/front rows 4..6). */
  trapRows: [4, 5, 6] as const,
  relics: {
    mirage_veil: {
      id: 'mirage_veil',
      nameAr: 'وشاح السراب',
      summaryAr: 'الصف الخلفي مخفي عن الرماية أول 2٫2 ثانية',
      tradeoffAr: 'صحة الصف الخلفي −8%',
      untargetableMs: 2200,
      backlineHpMult: 0.92,
    },
    iron_tether: {
      id: 'iron_tether',
      nameAr: 'قيد الحديد',
      summaryAr: 'الصف الأمامي لا يتزحزح ومدة الشلل للنص',
      tradeoffAr: 'حركة الصف الأمامي أبطأ 14%',
      stunDurationMult: 0.5,
      frontlineStepMult: 1.14,
    },
    ember_banner: {
      id: 'ember_banner',
      nameAr: 'راية الجمر',
      summaryAr: 'أول مهارة نشطة لكل مقاتل أقوى بـ 20%',
      tradeoffAr: 'صحة الجيش كله −6%',
      firstSkillMult: 1.2,
      armyHpMult: 0.94,
    },
  },
  traps: {
    quicksand_sigil: {
      id: 'quicksand_sigil',
      nameAr: 'ختم الرمال',
      summaryAr: 'يثبّت أول مهاجم يقرب منه 1٫8 ثانية ويكسر اندفاع الفرسان',
      counterplayAr: 'اسحبه بـ سند عشان يحمي الفرسان',
      triggerRadius: 1,
      rootMs: 1800,
    },
    oil_rune: {
      id: 'oil_rune',
      nameAr: 'رقيم النفط',
      summaryAr: 'يشعل بقعة نار عند أول مهاجم يدخلها (3٫6 ثانية)',
      counterplayAr: 'فرّق صفوفك أو هات بلسم',
      triggerRadius: 1,
      burnDurMs: 3600,
      burnDmgPerSec: 18,
    },
    mirror_ward: {
      id: 'mirror_ward',
      nameAr: 'درع المرآة',
      summaryAr: 'يعكس أول سهم أو قارورة للرامي بنسبة 65% ويلغي ضررها',
      counterplayAr: 'اكسره بضربة قريبة أو رماية خفيفة',
      reflectShare: 0.65,
    },
  },
} as const;

export const ALL_RELIC_IDS: readonly RelicId[] = ['mirage_veil', 'iron_tether', 'ember_banner'];
export const ALL_TRAP_IDS: readonly TrapId[] = ['quicksand_sigil', 'oil_rune', 'mirror_ward'];
