/** Ready plans of the battle trial: a quick-plan layout plus who waits for what. Plans are written by role. */
import { BATTLE_BRAIN, type BattleRole } from '../config/battleBrain.ts';
import type { V6xTerrain } from '../config/battleSimHex.ts';
import type { RanksCue, RanksOrder } from '../battle/ranks/types.ts';
import type { CountsV6 } from './formationV6.ts';
import { autoFormationRanks, type RanksFormationSquad, type RanksQuickPlanId } from './formationRanks.ts';

export type TrialPlanId = 'free' | 'anvil' | 'pincer' | 'waves' | 'ambush';

interface Part {
  /** `wings`: go round the side of the field the squad stands on. */
  readonly order?: 'hold' | 'attack' | 'pincer' | 'wings';
  readonly cue?: RanksCue;
}

export interface TrialPlan {
  readonly id: TrialPlanId;
  readonly nameAr: string;
  readonly hintAr: string;
  readonly base: RanksQuickPlanId;
  readonly parts: Readonly<Partial<Record<BattleRole, Part>>>;
}

export const TRIAL_PLANS: readonly TrialPlan[] = [
  {
    id: 'free',
    nameAr: 'تلقائي',
    hintAr: 'كل فرقة تتصرف حسب دورها',
    base: 'balanced',
    parts: {},
  },
  {
    id: 'anvil',
    nameAr: 'المطرقة',
    hintAr: 'الصف يثبّت العدو، والفرسان يلفوا لما يشتبكوا',
    base: 'balanced',
    parts: { raider: { order: 'wings', cue: 'contact' } },
  },
  {
    id: 'pincer',
    nameAr: 'الكماشة',
    hintAr: 'النص يشغل العدو، وهدّام يتقسم ويقفل من الجنبين',
    base: 'balanced',
    parts: { breaker: { order: 'pincer', cue: 'contact' }, raider: { order: 'wings', cue: 'late' } },
  },
  {
    id: 'waves',
    nameAr: 'الموجتين',
    hintAr: 'الاحتياطي ينزل لما الصف الأول يتعب',
    base: 'balanced',
    parts: { breaker: { cue: 'shaken' }, raider: { cue: 'late' } },
  },
  {
    id: 'ambush',
    nameAr: 'الكمين',
    hintAr: 'استنوا العدو ييجي، واقفلوا عليه لما يقرّب',
    // Not `shield_wall`: its deep front plus a timed strike wins too often against every plan.
    base: 'balanced',
    parts: {
      anchor: { order: 'hold' },
      guard: { order: 'hold' },
      breaker: { order: 'attack', cue: 'near' },
      raider: { order: 'wings', cue: 'near' },
    },
  },
];

export function trialFormation(
  counts: CountsV6,
  terrain: V6xTerrain,
  id: TrialPlanId,
): RanksFormationSquad[] {
  const plan = TRIAL_PLANS.find((p) => p.id === id) ?? (TRIAL_PLANS[0] as TrialPlan);
  return autoFormationRanks(counts, terrain, plan.base).map((s): RanksFormationSquad => {
    const part = plan.parts[BATTLE_BRAIN.role[s.unit]];
    if (!part) return s;
    const order: RanksOrder | undefined =
      part.order === 'wings'
        ? s.x < 200
          ? 'left'
          : 'right'
        : part.order === 'pincer'
          ? undefined
          : part.order;
    return {
      unit: s.unit,
      count: s.count,
      rows: s.rows,
      x: s.x,
      y: s.y,
      ...(s.angle !== undefined ? { angle: s.angle } : {}),
      ...(order ? { order } : {}),
      ...(part.order === 'pincer' ? { pincer: true as const } : {}),
      ...(part.cue ? { cue: part.cue } : {}),
    };
  });
}
