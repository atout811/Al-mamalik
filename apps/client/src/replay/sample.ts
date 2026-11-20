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

export function sampleBattle(defence: SampleDefence = defaultDefence(), seed = 'sample'): SiegeResult {
  return simulateBattleV2(
    SAMPLE_ARMY,
    SAMPLE_PLAN,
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
