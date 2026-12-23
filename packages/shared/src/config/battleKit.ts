/**
 * What each side brings to a battle besides soldiers (owner decision 2026-12-23): one free buff per side, a trap the
 * defender pays for, and a preparation the attacker pays for. Seasons with `config.battleKit` use it in place of
 * relics; without a kit a battle is exactly the older battle.
 */

export type AttackBuffId = 'victory_call' | 'sandstorm';
export type DefenceBuffId = 'mirror_shield' | 'steadfast';
export type BattleBuffId = AttackBuffId | DefenceBuffId;
export type KitTrapId = 'fire_trench' | 'sand_pit' | 'wood_stakes';
/** Bought for one attack, the attacker's answer to the defender's trap. */
export type AttackPrepId = 'war_drums' | 'trap_guard' | 'rally_banner';

export const ATTACK_BUFF_IDS = ['victory_call', 'sandstorm'] as const satisfies readonly AttackBuffId[];
export const DEFENCE_BUFF_IDS = ['mirror_shield', 'steadfast'] as const satisfies readonly DefenceBuffId[];
export const KIT_TRAP_IDS = [
  'fire_trench',
  'sand_pit',
  'wood_stakes',
] as const satisfies readonly KitTrapId[];
export const ATTACK_PREP_IDS = [
  'war_drums',
  'trap_guard',
  'rally_banner',
] as const satisfies readonly AttackPrepId[];

/** A trap on the ground: the middle of it, in the defender's own 400x540 frame, like the squads. */
export interface KitTrap {
  readonly id: KitTrapId;
  readonly x: number;
  readonly y: number;
}

/** What each side brings. */
export interface BattleKit {
  readonly attackerBuff?: AttackBuffId;
  readonly attackerPrep?: AttackPrepId;
  readonly defenderBuff?: DefenceBuffId;
  readonly trap?: KitTrap;
}

export const BATTLE_KIT = {
  /** What a side brings when its player picked nothing. Every buff is open to everyone from the first day. */
  defaults: { attack: 'victory_call', defence: 'mirror_shield' },
  /** The strip a trap may lie in, in the defender's own frame. */
  trapStrip: { yMin: 200, yMax: 300 },
  buffs: {
    victory_call: {
      nameAr: 'نداء النصر',
      summaryAr: 'كل ما تكسر فرقة، أقرب فرقة ليك تسرّع ومعنوياتها تعلى 5 ثواني',
      drawbackAr: 'لو فرقتك اتكسرت الأول، يشتغل بنص القوة',
      ticks: 50,
      speedMult: 1.4,
      morale: 25,
      /** Strength of the call when a squad of ours broke before any of theirs. */
      weakShare: 0.5,
    },
    sandstorm: {
      nameAr: 'عاصفة الرمل',
      summaryAr: 'محدش يقدر يرمي على جيشك أول 6 ثواني',
      drawbackAr: 'رماتك إنت كمان مش هيرموا، والباقي يقاتل عادي',
      ticks: 60,
    },
    mirror_shield: {
      nameAr: 'درع المرآة',
      summaryAr: 'من أول طلقة، جيشك كله يعكس الطلقات لمدة ثانيتين',
      drawbackAr: 'مالوش لازمة قدام جيش من غير رماة',
      ticks: 20,
      reflectShare: 0.15,
    },
    steadfast: {
      nameAr: 'الثبات',
      summaryAr: 'أول فرقة تنهار عندك تكمّل قتال 8 ثواني',
      drawbackAr: 'الفرقة دي مش هتتحرك من مكانها',
      ticks: 80,
      morale: 80,
    },
  },
  preps: {
    war_drums: {
      nameAr: 'طبول الحرب',
      summaryAr: 'جيشك أسرع أول 6 ثواني، وضربته من قريب أقوى 12% أول 15 ثانية',
      drawbackAr: 'مش بتقوّي الرماة',
      gold: 150,
      ticks: 60,
      speedMult: 1.35,
      /** Melee strikes hit harder for this long, so the run in ends in a blow. */
      strikeTicks: 150,
      strikeMult: 1.12,
    },
    trap_guard: {
      nameAr: 'واقي الفخاخ',
      summaryAr: 'لو جيشك داس فخ، ضرره عليك ينزل للربع',
      drawbackAr: 'لو مفيش فخ، دهبك راح على الفاضي',
      gold: 150,
      trapShare: 0.25,
    },
    rally_banner: {
      nameAr: 'راية التجمّع',
      summaryAr: 'أول فرقة تهرب منك ترجع تقاتل، ومش هتهرب تاني لمدة 5 ثواني',
      drawbackAr: 'مش بترجّع الجنود اللي وقعوا',
      gold: 150,
      morale: 80,
      /** Ticks the squad cannot run again after turning back. */
      holdTicks: 50,
    },
  },
  traps: {
    fire_trench: {
      nameAr: 'خندق النار',
      summaryAr: 'أول فرقة تدوسه تولّعه، والنار 8 ثواني تحرق أي حد يعدّي',
      drawbackAr: 'النار مش بتفرّق بين جيشك والعدو',
      gold: 150,
      width: 130,
      depth: 18,
      ticks: 80,
      /** Share of a squad's starting health burned per volley (0.8 s) in the fire. */
      hpSharePerVolley: 0.015,
      moralePerVolley: 1,
    },
    sand_pit: {
      nameAr: 'حفرة الرمال',
      summaryAr: 'أول فرقة تدوسها تغرز مكانها 4 ثواني',
      drawbackAr: 'بتمسك فرقة واحدة بس، وتقدر تضرب اللي جنبها',
      gold: 150,
      width: 110,
      depth: 34,
      ticks: 40,
      morale: 12,
    },
    wood_stakes: {
      nameAr: 'أوتاد الخشب',
      summaryAr: 'تكسر هجمة أي فرسان يعدّوا عليها طول المعركة، وتوقع منهم',
      drawbackAr: 'مالهاش لازمة قدام جيش من غير فرسان',
      gold: 150,
      width: 170,
      depth: 26,
      /** Share of a cavalry squad's starting health lost the first time it rides in. */
      hpShare: 0.25,
      morale: 36,
    },
  },
} as const;
