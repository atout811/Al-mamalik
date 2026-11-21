/** A made-up battle for the demo and the sample-battle button: the client never decides real outcomes. */
import {
  DEFENCE_RULES,
  simulateBattleV2,
  STARTER_LAYOUTS,
  type AttackPlanV2,
  type DefenceRuleId,
  type SiegeResult,
  type SimPiece,
  type UnitCounts,
} from '@mamalik/shared';

export interface SampleDefence {
  pieces: readonly SimPiece[];
  wall: UnitCounts;
  gate: UnitCounts;
  reserve: UnitCounts;
  rule: DefenceRuleId;
}

export const SAMPLE_ARMY: UnitCounts = {
  catapult: 3,
  ram: 2,
  ladders: 2,
  spearman: 15,
  swordsman: 15,
  archer: 10,
};
export const SAMPLE_PLAN: AttackPlanV2 = {
  side: 'N',
  targetPriority: 'weakest_wall',
  waves: [
    ['catapult', 'ram', 'ladders'],
    ['spearman', 'swordsman', 'archer'],
  ],
};

/** The starter keep with a mixed garrison, used when the player has built nothing yet. */
export const defaultDefence = (): SampleDefence => ({
  pieces: (STARTER_LAYOUTS.find((l) => l.id === 'keep') ?? STARTER_LAYOUTS[0])?.pieces ?? [],
  wall: { archer: 16 },
  gate: { spearman: 8 },
  reserve: { swordsman: 16 },
  rule: 'reserve_to_breach',
});

/** A repeatable attack: same army, plan and seed give the same battle against any layout. */
export interface Attack {
  id: string;
  nameAr: string;
  /** One line for the player: what this attacker does. */
  blurb: string;
  army: UnitCounts;
  plan: AttackPlanV2;
}

/** Made-up armies for the practice arena (GDD ميدان التجربة). */
export const PRACTICE_ATTACKS: readonly Attack[] = [
  {
    id: 'sample',
    nameAr: 'حصار تقيل',
    blurb: 'من الشمال، عتاد الحصار يضرب أضعف سور.',
    army: SAMPLE_ARMY,
    plan: SAMPLE_PLAN,
  },
  {
    id: 'lazy',
    nameAr: 'جيش صغير سريع',
    blurb: 'جنود من غير عتاد حصار يختبروا الحامية.',
    army: { spearman: 30, swordsman: 30 },
    plan: {},
  },
  {
    id: 'east_siege',
    nameAr: 'حصار من الشرق',
    blurb: 'مقاليع وسلالم ورماة بيدكوا السور من الشرق.',
    army: { catapult: 4, ram: 1, ladders: 3, spearman: 20, archer: 15 },
    plan: {
      side: 'E',
      targetPriority: 'weakest_wall',
      waves: [
        ['catapult', 'ram', 'ladders'],
        ['spearman', 'archer'],
      ],
    },
  },
  {
    id: 'west_rush',
    nameAr: 'فرسان من الغرب',
    blurb: 'فرسان وسيوف بيضربوا الأبراج الأول.',
    army: { knight: 15, swordsman: 20, ladders: 3, ram: 2 },
    plan: { side: 'W', targetPriority: 'towers' },
  },
];

export const SAMPLE_ATTACK: Attack = PRACTICE_ATTACKS[0] as Attack;

export function runAttack(
  attack: Attack,
  defence: SampleDefence = defaultDefence(),
  seed = 'sample',
): SiegeResult {
  return simulateBattleV2(
    attack.army,
    attack.plan,
    defence.pieces,
    {
      wall: defence.wall,
      gate: defence.gate,
      reserve: defence.reserve,
      rule: defence.rule,
      params: DEFENCE_RULES[defence.rule].params,
    },
    { terrain: 'plains' },
    seed,
  );
}

export const sampleBattle = (defence: SampleDefence = defaultDefence(), seed = 'sample'): SiegeResult =>
  runAttack(SAMPLE_ATTACK, defence, seed);
