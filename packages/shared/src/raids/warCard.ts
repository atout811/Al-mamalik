import { ATTACK_GOALS, WAR_CARD, type AttackGoal } from '../config/raids.ts';
import { unitTotal, type UnitCounts } from '../army/march.ts';
import { isUnitId } from '../army/training.ts';

export function warGoals(target: {
  isCapital: boolean;
  ownVassal: boolean;
  pactPartner: boolean;
  plunderStock: number;
  burnTargets: readonly string[];
  plunderProtected?: boolean;
  occupied?: boolean;
}): { goals: AttackGoal[]; breaksPact: boolean } {
  if (target.ownVassal) return { goals: [], breaksPact: false };
  const goals = ATTACK_GOALS.filter((goal) => {
    if (goal === 'capture') return true;
    if (target.occupied) return false;
    if (goal === 'burn') return target.burnTargets.length > 0;
    if (goal === 'siege') return target.isCapital;
    return !target.plunderProtected && (target.isCapital || target.plunderStock > 0);
  });
  return { goals, breaksPact: target.pactPartner };
}

/** The named band and the number of lit segments in the five-step bar. */
export function warOdds(winShare: number | null | undefined) {
  if (winShare == null) return null;
  const index =
    winShare <= 0 ? WAR_CARD.oddsSteps.length - 1 : WAR_CARD.oddsSteps.findIndex(({ at }) => winShare >= at);
  const step = WAR_CARD.oddsSteps[index];
  if (!step) return null;
  const filled = WAR_CARD.oddsSteps.length - index;
  return { label: step.label, filled };
}

/** Round the total once, then distribute the remainder to the largest fractional shares. */
export function troopShare(units: UnitCounts, share: number): UnitCounts {
  return apportion(units, share, Math.ceil(unitTotal(units) * share));
}

/** Take an exact number while keeping the roster mix as close as possible. */
export function splitUnitCount(units: UnitCounts, count: number): UnitCounts {
  const total = unitTotal(units);
  const target = Math.max(0, Math.min(total, count));
  return target ? apportion(units, target / total, target) : {};
}

function apportion(units: UnitCounts, share: number, target: number): UnitCounts {
  const parts = Object.entries(units).flatMap(([id, n]) => {
    if (!isUnitId(id) || !n || n <= 0) return [];
    const exact = n * share;
    const count = Math.floor(exact);
    return [{ id, count, fraction: exact - count }];
  });
  const left = target - parts.reduce((sum, part) => sum + part.count, 0);
  parts.sort((a, b) => b.fraction - a.fraction || a.id.localeCompare(b.id, 'en'));
  return Object.fromEntries(
    parts.flatMap(({ id, count }, i) => {
      const sent = count + Number(i < left);
      return sent > 0 ? [[id, sent]] : [];
    }),
  );
}
