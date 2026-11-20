/**
 * Garrison & defence rules (GDD § الدفاع والتحصينات, "توزيع الحامية وقواعد الدفاع").
 * First-pass values. The battle sim v2 (M2 step 4) reads `DEFENCE_RULES[id].params`; logic never hard-codes them.
 */
export const GARRISON_GROUPS = ['wall', 'gate', 'reserve'] as const;
export type GarrisonGroup = (typeof GARRISON_GROUPS)[number];

/** Groups the player assigns by hand. Whatever is not assigned stands in the reserve. */
export const ASSIGNED_GROUPS = ['wall', 'gate'] as const;
export type AssignedGroup = (typeof ASSIGNED_GROUPS)[number];

export const GARRISON_GROUP_NAMES: Readonly<Record<GarrisonGroup, string>> = {
  wall: 'السور',
  gate: 'البوابة',
  reserve: 'الاحتياطي',
};

/**
 * Troops one piece can hold. The wall group fits `perWall` per wall piece plus `perTower` per tower;
 * the gate group fits `perGate` per gate. The reserve is unlimited.
 */
export const GARRISON_CAPACITY = { perWall: 4, perTower: 8, perGate: 30 } as const;

export const DEFENCE_RULE_IDS = ['reserve_to_breach', 'archers_hunt_siege', 'knights_sortie'] as const;
export type DefenceRuleId = (typeof DEFENCE_RULE_IDS)[number];
export const DEFAULT_DEFENCE_RULE: DefenceRuleId = 'reserve_to_breach';

/** Parameters the sim reads. Every rule has the same keys so the sim never branches on the id. */
export interface DefenceRuleParams {
  /** The reserve runs to the breach once a wall piece or gate falls. */
  readonly reserveToBreach: boolean;
  /** Archers and towers shoot siege units (catapult, ram, ladders) before anything else. */
  readonly archersTargetSiege: boolean;
  /** Cavalry leaves the walls to hit siege units when the escort around them is thin. */
  readonly cavalrySortie: boolean;
  /** Sortie only when escort units per siege unit are at most this. */
  readonly sortieMaxEscortPerSiege: number;
}

export interface DefenceRuleDef {
  readonly id: DefenceRuleId;
  readonly nameAr: string;
  readonly descriptionAr: string;
  readonly params: DefenceRuleParams;
}

export const DEFENCE_RULES: Readonly<Record<DefenceRuleId, DefenceRuleDef>> = {
  reserve_to_breach: {
    id: 'reserve_to_breach',
    nameAr: 'الاحتياطي للفتحة',
    descriptionAr: 'لو السور اتفتح، الاحتياطي يروح للفتحة.',
    params: {
      reserveToBreach: true,
      archersTargetSiege: false,
      cavalrySortie: false,
      sortieMaxEscortPerSiege: 0,
    },
  },
  archers_hunt_siege: {
    id: 'archers_hunt_siege',
    nameAr: 'الرماة على المعدات',
    descriptionAr: 'الرماة يركزوا على معدات الحصار الأول.',
    params: {
      reserveToBreach: false,
      archersTargetSiege: true,
      cavalrySortie: false,
      sortieMaxEscortPerSiege: 0,
    },
  },
  knights_sortie: {
    id: 'knights_sortie',
    nameAr: 'خروج الفرسان',
    descriptionAr: 'الفرسان يخرجوا يضربوا المنجنيق لو الحماية اللي حواليه ضعيفة.',
    params: {
      reserveToBreach: false,
      archersTargetSiege: false,
      cavalrySortie: true,
      sortieMaxEscortPerSiege: 5,
    },
  },
};
