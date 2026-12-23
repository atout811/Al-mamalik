/**
 * What each side brings to a battle besides soldiers (owner decision 2026-12-23): one free buff per side, a trap the
 * defender pays for, and a preparation the attacker pays for. Seasons with `config.battleKit` use it in place of
 * relics; without a kit a battle is exactly the older battle.
 */

import type { V6xTerrain, V6xType } from './battleSimHex.ts';
import type { RanksTarget } from '../battle/ranks/types.ts';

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

/** Prototype: a squad of the army's own soldiers that waits out of sight and comes in from the side. */
export interface SideAmbush {
  readonly unit: V6xType;
  readonly count: number;
  readonly rows: number;
  readonly level: number;
  /** Side of the attacker's own frame. */
  readonly side: 'left' | 'right';
  readonly target?: RanksTarget | undefined;
}

/**
 * Where attackers usually cross the trap strip, in the defender's own frame. Measured on 4,000 simulated
 * battles (2026-12-23): riders keep to two narrow lanes, foot soldiers spread over the middle. How wide the
 * defender lines up did not move them, so only the ground counts.
 */
export const KIT_PATHS: Readonly<
  Record<
    V6xTerrain,
    { readonly horse: readonly number[]; readonly foot: { readonly from: number; readonly to: number } }
  >
> = {
  plain: { horse: [50, 350], foot: { from: 90, to: 310 } },
  forest: { horse: [60, 340], foot: { from: 90, to: 310 } },
  mountain: { horse: [100, 300], foot: { from: 130, to: 270 } },
  river: { horse: [45, 355], foot: { from: 120, to: 280 } },
};

/** What each side brings. */
export interface BattleKit {
  readonly attackerBuff?: AttackBuffId;
  readonly attackerPrep?: AttackPrepId;
  /** Takes the place of the preparation. */
  readonly ambush?: SideAmbush;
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
  ambush: {
    nameAr: 'كمين الجنب',
    summaryAr: 'فرقة تستخبى، وتدخل جري من الجنب بعد الاشتباك بـ 4 ثواني. أول ضربة تهزّ معنويات اللي قدامها',
    drawbackAr: 'صفك يبدأ ناقص الفرقة دي',
    gold: 150,
    /** Fewer would be the best choice every time: they cost the line little and still turn the enemy round. */
    minMen: 12,
    maxMen: 15,
    /** Ticks after the lines meet, and the latest tick of all. */
    afterContact: 40,
    latest: 200,
    /**
     * Morale the first enemy squad it strikes loses at once, by a full ambush of `maxMen`; a smaller one
     * shakes them by its share.
     */
    shock: 50,
    /** Until that strike it comes at a run, and few arrows find it: its speed, and its share of arrow damage. */
    runMult: 2,
    arrowMult: 0.3,
    /** Mid-field in the world frame, and how far along the edge it looks for a free spot. */
    y: 270,
    search: 110,
    /** Free ground it needs between itself and the nearest enemy. */
    clearance: 16,
    /** No way round the cliffs. */
    closedOn: ['mountain'],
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
