/**
 * Combat V6x "Duel + Skills" prototype config (`sim_version: 10`). Production Combat V6 numbers (balance frozen from the prototype).
 * Two formats on one rule set:
 *   solo12  — 12 slots per side, one fighter per slot.
 *   squad8  —  8 slots per side, each slot a squad of 5 of the same type.
 * One active skill per type, fed by a mana bar (TFT-like). All numbers live here (architecture rule 7).
 * Roster uses the V6 art ids: halberdier = Spearman, swordsman = Axeman, sapper = Naffat.
 * Balance numbers start from the V6 sweep (`final_patch.json`); all fighters are treated as L2.
 */

export const V6X_FORMATS = ['solo12', 'squad8'] as const;
export type V6xFormat = (typeof V6X_FORMATS)[number];
export const V6X_TYPES = ['shieldbearer', 'swordsman', 'halberdier', 'cavalry', 'archer', 'sapper', 'hakim'] as const;
export type V6xType = (typeof V6X_TYPES)[number];
export type V6xStance = 'advance' | 'hold';
export type V6xPriority = 'auto' | 'nearest' | 'backline' | 'lowest_hp';
export const V6X_TERRAINS = ['plain', 'forest', 'mountain', 'river'] as const;
export type V6xTerrain = (typeof V6X_TERRAINS)[number];
/** What a terrain changes: damage, the Barq charge damage, heal, range or speed of one type. */
export type V6xTerrainStat = 'dmg' | 'chargeDmg' | 'heal' | 'range' | 'speed';

export interface V6xTerrainMod {
  readonly type: V6xType;
  readonly stat: V6xTerrainStat;
  /** 1.1 = +10%, 0.85 = -15%. */
  readonly mult: number;
}

export interface V6xTerrainConfig {
  readonly id: V6xTerrain;
  readonly nameAr: string;
  /** At most two modifiers, the same for both sides, on the whole arena. */
  readonly mods: readonly V6xTerrainMod[];
}

export interface V6xFormatConfig {
  readonly slots: number;
  /** Members drawn per slot (1 = single fighter). */
  readonly members: number;
  /** Whole-slot HP and damage multiplier relative to one solo fighter (squad slot = 1.5 solo). */
  readonly powerMult: number;
  /** Collision/target radius of one slot. */
  readonly radius: number;
}

export interface V6xTypeConfig {
  readonly id: V6xType;
  readonly nameAr: string;
  readonly hp: number;
  readonly armor: number;
  readonly atk: number;
  readonly heal: number;
  readonly attackCdMs: number;
  readonly range: number;
  readonly speed: number;
  readonly isRanged: boolean;
  readonly isBackline: boolean;
  readonly splashRadius: number;
  readonly projectileSpeed: number;
  readonly manaMax: number;
  readonly skillNameAr: string;
  readonly skillDescAr: string;
}

export interface BattleSimV6xConfig {
  readonly simVersion: 10;
  /** Damage multiplier on everything the defender deals (approved 10% defender edge, 2026-12-18). */
  readonly defenderEdge: number;
  /** Replay frames are decimated to this interval in the stored log (the sim itself ticks at `tickMs`). */
  readonly logFrameIntervalMs: number;
  /** Sim field = the portrait phone play area. Defender (red) deploys top-left, attacker (teal) bottom-right. */
  readonly arenaWidth: number;
  readonly arenaHeight: number;
  /** Corner deploy zones: slots are (depth along the screen diagonal, lateral across it) from each side's corner. */
  readonly deploy: {
    /** The deploy zone ends at this depth (a line perpendicular to the diagonal). */
    readonly zoneDepth: number;
    /** Depth of each row from the front row to the back, per format. */
    readonly rowDepths: Readonly<Record<V6xFormat, readonly number[]>>;
    /** A row is never wider than +-this (the corner is a wedge, so back rows are narrower). */
    readonly maxHalfWidth: number;
    /** Column positions as a share of the row half-width. */
    readonly columns: readonly number[];
    /** Archers/healers do not kite back past this depth. */
    readonly kiteBackDepth: number;
  };
  readonly terrains: Readonly<Record<V6xTerrain, V6xTerrainConfig>>;
  readonly unitRadius: number;
  readonly tickMs: number;
  readonly snapshotIntervalMs: number;
  readonly maxDurationMs: number;
  readonly suddenIntensityMs: number;
  readonly suddenIntensityStepMs: number;
  readonly suddenDmgBonusPerStep: number;
  readonly suddenHealCutPerStep: number;
  readonly varianceShare: number;
  readonly holdMaxWaitMs: number;
  readonly holdTriggerRadius: number;
  readonly formats: Readonly<Record<V6xFormat, V6xFormatConfig>>;
  /** Levels 1-4. The type tables below are the L2 baseline; other levels scale from it. */
  readonly levels: {
    readonly min: number;
    readonly max: number;
    readonly base: number;
    readonly defaultLevel: number;
    /** HP and damage change by this share per level away from `base`. */
    readonly hpDmgPerLevel: number;
    /** Flat numbers (heal, burn dps, shields) change by this share per level away from `base`. */
    readonly flatPerLevel: number;
    /** Second (passive) skill is on from this level. */
    readonly passiveFromLevel: number;
  };
  /** Second skills (passive, level 3+). */
  readonly skills2: {
    readonly sanad: { readonly stunMs: number; readonly pathRadius: number };
    readonly haddam: { readonly armorPerStack: number; readonly maxStacks: number; readonly durMs: number; readonly armorCap: number };
    readonly sakhr: { readonly radius: number; readonly armorAdd: number; readonly atkMult: number };
    readonly barq: { readonly angleDeg: number; readonly dmgMult: number };
    readonly watar: { readonly dmgMult: number; readonly hpBelow: number };
    readonly shoela: { readonly dmgTakenMult: number; readonly afterMs: number };
    readonly balsam: {
      readonly radius: number;
      readonly hpBelow: number;
      readonly heal: number;
      readonly immuneMs: number;
      readonly cooldownMs: number;
    };
  };
  readonly mana: {
    readonly passivePerSec: number;
    readonly perAttack: number;
    readonly perDamageTakenShare: number;
    readonly startMax: number;
    /** A full-mana unit that finds no good moment casts anyway after this wait. */
    readonly castTimeoutMs: number;
  };
  readonly ai: {
    /** Front-liners further ahead than the line median by this much slow down (no lone runners). */
    readonly cohesionLead: number;
    readonly cohesionSlow: number;
    /** Back-liners stay at least this far behind the front-line median. */
    readonly backlineGap: number;
    /** Speed share of a back-liner that is already level with the front line. */
    readonly backlineSlow: number;
    readonly kiteRadius: number;
    readonly kiteSpeedMult: number;
    readonly cavWaitMs: number;
    readonly retreatHpShare: number;
    readonly retreatResumeHpShare: number;
    /** Hurt melee only falls back while an enemy is within this distance (no walking away from a far-off foe). */
    readonly retreatThreatRange: number;
    /** When the enemy is down to this many fighters, everyone hunts: no retreat, guard, cohesion or back-line hold. */
    readonly finishFoes: number;
    readonly guardDistance: number;
    readonly guardMaxRange: number;
    readonly hakimBehind: number;
    readonly archerThreatRange: number;
    /** Cavalry swing round the enemy front line towards the back line. */
    readonly flank: {
      /** Extra clearance between the cavalry and the outermost front-liner it passes. */
      readonly clearance: number;
      /** A front-liner counts as blocking the straight run when it is within this of the line. */
      readonly blockRadius: number;
      /** Stop flanking once the cavalry is this far past the enemy front line. */
      readonly passedMargin: number;
    };
    /** Shields step into the dash path of a cavalry that is running at one of their back-liners. */
    readonly intercept: {
      readonly scanRange: number;
      /** Distance in front of the protected unit the shield stands on the dash line. */
      readonly standOff: number;
      readonly maxReach: number;
      /** At most this many shields leave the line to intercept at once. */
      readonly maxInterceptors: number;
    };
    /** Axe prefers armored front-liners within this extra distance of the nearest enemy. */
    readonly axeArmorMin: number;
    readonly axeArmorExtraRange: number;
    /** Archers kite from any melee enemy within this of them. */
    readonly archerKiteRange: number;
  };
  readonly passives: {
    readonly shieldInterceptShare: number;
    readonly shieldInterceptLateral: number;
    readonly shieldTauntDr: number;
    readonly swordArmorIgnore: number;
    readonly halberdVsCav: number;
    readonly spearMinRange: number;
    readonly spearMinMult: number;
    readonly cavChargeDist: number;
    readonly cavChargeBonus: number;
    readonly archerMeleePenaltyRange: number;
    readonly archerMeleePenaltyMult: number;
    readonly sapperClumpBonus: number;
    readonly sapperSecondaryMult: number;
  };
  readonly skills: {
    readonly wall: {
      readonly durMs: number;
      readonly lateral: number;
      readonly tauntRadius: number;
      readonly blockShieldTakesShare: number;
      readonly tauntDr: number;
    };
    readonly sweep: {
      readonly radius: number;
      readonly mult: number;
      readonly shredAmount: number;
      readonly shredMs: number;
      readonly knockback: number;
    };
    readonly brace: {
      readonly durMs: number;
      readonly radius: number;
      readonly hitMult: number;
      readonly vsCavMult: number;
      readonly stunMs: number;
    };
    readonly charge: {
      readonly minDist: number;
      readonly maxDist: number;
      readonly pathWidth: number;
      readonly pathMult: number;
      readonly hitMult: number;
      readonly knockdownMs: number;
      readonly stoppedStunMs: number;
    };
    readonly rain: {
      readonly radius: number;
      readonly durMs: number;
      readonly dpsAtkMult: number;
      readonly slowShare: number;
      readonly slowMs: number;
    };
    readonly cauldron: {
      readonly radius: number;
      readonly durMs: number;
      readonly dps: number;
      readonly armorIgnore: number;
      readonly minEnemies: number;
    };
    readonly antidote: {
      readonly radius: number;
      readonly heal: number;
      readonly shield: number;
      readonly shieldMs: number;
      readonly minMissing: number;
    };
  };
  readonly types: Readonly<Record<V6xType, V6xTypeConfig>>;
}

export const BATTLE_SIM_V6X: BattleSimV6xConfig = {
  simVersion: 10,
  defenderEdge: 1.1,
  logFrameIntervalMs: 400,
  arenaWidth: 100,
  arenaHeight: 200,
  deploy: {
    zoneDepth: 95,
    rowDepths: { solo12: [88, 74, 60], squad8: [85, 61] },
    maxHalfWidth: 36,
    columns: [-1, -1 / 3, 1 / 3, 1],
    kiteBackDepth: 14,
  },
  terrains: {
    plain: {
      id: 'plain',
      nameAr: 'سهل',
      mods: [
        { type: 'cavalry', stat: 'chargeDmg', mult: 1.1 },
        { type: 'hakim', stat: 'heal', mult: 1.1 },
      ],
    },
    forest: {
      id: 'forest',
      nameAr: 'غابة',
      mods: [
        { type: 'swordsman', stat: 'dmg', mult: 1.1 },
        { type: 'archer', stat: 'dmg', mult: 0.85 },
      ],
    },
    mountain: {
      id: 'mountain',
      nameAr: 'جبل',
      mods: [
        { type: 'archer', stat: 'range', mult: 1.15 },
        { type: 'swordsman', stat: 'speed', mult: 0.9 },
      ],
    },
    river: {
      id: 'river',
      nameAr: 'نهر',
      mods: [
        { type: 'halberdier', stat: 'dmg', mult: 1.1 },
        { type: 'cavalry', stat: 'speed', mult: 0.9 },
      ],
    },
  },
  unitRadius: 5.5,
  tickMs: 100,
  snapshotIntervalMs: 200,
  maxDurationMs: 42_000,
  suddenIntensityMs: 11_000,
  suddenIntensityStepMs: 3_000,
  suddenDmgBonusPerStep: 0.35,
  suddenHealCutPerStep: 0.3,
  varianceShare: 0.05,
  holdMaxWaitMs: 3_500,
  holdTriggerRadius: 24,
  formats: {
    solo12: { slots: 12, members: 1, powerMult: 1, radius: 5.5 },
    squad8: { slots: 8, members: 5, powerMult: 1.5, radius: 8.5 },
  },
  levels: {
    min: 1,
    max: 4,
    base: 2,
    defaultLevel: 2,
    hpDmgPerLevel: 0.09,
    flatPerLevel: 0.08,
    passiveFromLevel: 3,
  },
  skills2: {
    sanad: { stunMs: 1_000, pathRadius: 9 },
    haddam: { armorPerStack: 0.18, maxStacks: 3, durMs: 4_000, armorCap: 0.5 },
    sakhr: { radius: 14, armorAdd: 0.1, atkMult: 1.1 },
    barq: { angleDeg: 30, dmgMult: 3 },
    watar: { dmgMult: 1.25, hpBelow: 0.35 },
    shoela: { dmgTakenMult: 1.16, afterMs: 1_000 },
    balsam: { radius: 36, hpBelow: 0.3, heal: 100, immuneMs: 1_500, cooldownMs: 6_000 },
  },
  mana: {
    passivePerSec: 3,
    perAttack: 9,
    perDamageTakenShare: 0.05,
    startMax: 12,
    castTimeoutMs: 2_500,
  },
  ai: {
    cohesionLead: 9,
    cohesionSlow: 0.4,
    backlineGap: 5,
    backlineSlow: 0.45,
    kiteRadius: 22,
    kiteSpeedMult: 0.7,
    cavWaitMs: 3_500,
    retreatHpShare: 0.28,
    retreatResumeHpShare: 0.45,
    retreatThreatRange: 36,
    finishFoes: 2,
    guardDistance: 15,
    guardMaxRange: 48,
    hakimBehind: 12,
    archerThreatRange: 22,
    flank: { clearance: 10, blockRadius: 12, passedMargin: 6 },
    intercept: { scanRange: 110, standOff: 15, maxReach: 60, maxInterceptors: 2 },
    axeArmorMin: 0.3,
    axeArmorExtraRange: 14,
    archerKiteRange: 22,
  },
  passives: {
    shieldInterceptShare: 0.75,
    shieldInterceptLateral: 15,
    shieldTauntDr: 0.15,
    swordArmorIgnore: 0.9,
    halberdVsCav: 0.55,
    spearMinRange: 14,
    spearMinMult: 0.25,
    cavChargeDist: 22,
    cavChargeBonus: 1.6,
    archerMeleePenaltyRange: 13,
    archerMeleePenaltyMult: 0.3,
    sapperClumpBonus: 0.4,
    sapperSecondaryMult: 0.4,
  },
  skills: {
    wall: { durMs: 3_000, lateral: 17, tauntRadius: 26, blockShieldTakesShare: 0.4, tauntDr: 0.15 },
    sweep: { radius: 20, mult: 1.3, shredAmount: 0.4, shredMs: 4_000, knockback: 7 },
    brace: { durMs: 2_600, radius: 22, hitMult: 1.0, vsCavMult: 1.5, stunMs: 800 },
    charge: {
      minDist: 18,
      maxDist: 80,
      pathWidth: 8,
      pathMult: 0.5,
      hitMult: 3.3,
      knockdownMs: 1_600,
      stoppedStunMs: 1_500,
    },
    rain: { radius: 17, durMs: 1_400, dpsAtkMult: 0.8, slowShare: 0.3, slowMs: 2_200 },
    cauldron: { radius: 18, durMs: 3_000, dps: 26, armorIgnore: 0.8, minEnemies: 2 },
    antidote: { radius: 26, heal: 85, shield: 45, shieldMs: 3_000, minMissing: 110 },
  },
  types: {
    shieldbearer: {
      id: 'shieldbearer',
      nameAr: 'حامل الترس',
      hp: 727,
      armor: 0.45,
      atk: 39.28,
      heal: 0,
      attackCdMs: 1_300,
      range: 11,
      speed: 16,
      isRanged: false,
      isBackline: false,
      splashRadius: 0,
      projectileSpeed: 0,
      manaMax: 80,
      skillNameAr: 'حائط الدروع',
      skillDescAr: 'يصد كل السهام عن اللي وراه 3 ثواني ويسحب الأعداء حواليه',
    },
    swordsman: {
      id: 'swordsman',
      nameAr: 'الفأّاس',
      hp: 435,
      armor: 0.12,
      atk: 49.11,
      heal: 0,
      attackCdMs: 1_000,
      range: 11,
      speed: 19,
      isRanged: false,
      isBackline: false,
      splashRadius: 0,
      projectileSpeed: 0,
      manaMax: 80,
      skillNameAr: 'الضربة الكاسحة',
      skillDescAr: 'ضربة دائرية تكسر الدروع وتدفع الأعداء للخلف',
    },
    halberdier: {
      id: 'halberdier',
      nameAr: 'الرمّاح',
      hp: 528,
      armor: 0.3,
      atk: 42.8,
      heal: 0,
      attackCdMs: 1_200,
      range: 16,
      speed: 18,
      isRanged: false,
      isBackline: false,
      splashRadius: 0,
      projectileSpeed: 0,
      manaMax: 70,
      skillNameAr: 'غابة الرماح',
      skillDescAr: 'يثبّت رماحه: أي عدو يقرب أو يندفع يتوقف ويتأذى',
    },
    cavalry: {
      id: 'cavalry',
      nameAr: 'الفارس',
      hp: 386,
      armor: 0.1,
      atk: 31.5,
      heal: 0,
      attackCdMs: 1_100,
      range: 12,
      speed: 32,
      isRanged: false,
      isBackline: false,
      splashRadius: 0,
      projectileSpeed: 0,
      manaMax: 70,
      skillNameAr: 'الاقتحام',
      skillDescAr: 'يشق الصف ويطرح أول هدف في الخلف أرضًا',
    },
    archer: {
      id: 'archer',
      nameAr: 'الرامي',
      hp: 171,
      armor: 0.04,
      atk: 25.9,
      heal: 0,
      attackCdMs: 1_100,
      range: 54,
      speed: 19,
      isRanged: true,
      isBackline: true,
      splashRadius: 0,
      projectileSpeed: 125,
      manaMax: 80,
      skillNameAr: 'مطر السهام',
      skillDescAr: 'وابل على منطقة: ضرر وتبطيء',
    },
    sapper: {
      id: 'sapper',
      nameAr: 'النفّاط',
      hp: 175,
      armor: 0.05,
      atk: 17.32,
      heal: 0,
      attackCdMs: 1_400,
      range: 38,
      speed: 18,
      isRanged: true,
      isBackline: true,
      splashRadius: 16,
      projectileSpeed: 85,
      manaMax: 75,
      skillNameAr: 'قِدرة النفط',
      skillDescAr: 'بقعة نار 3 ثواني تحرق كل من يقف فيها',
    },
    hakim: {
      id: 'hakim',
      nameAr: 'الحكيم',
      hp: 239,
      armor: 0.05,
      atk: 0,
      heal: 27.83,
      attackCdMs: 1_300,
      range: 36,
      speed: 19,
      isRanged: true,
      isBackline: true,
      splashRadius: 0,
      projectileSpeed: 100,
      manaMax: 75,
      skillNameAr: 'الترياق',
      skillDescAr: 'علاج جماعي ويطفّي الحرق والتبطيء',
    },
  },
};
