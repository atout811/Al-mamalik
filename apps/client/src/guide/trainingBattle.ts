/**
 * The training battle: equal-looking odds where only the order of the squads decides. With the archers in front it
 * is lost, with the archers behind the shields it is won, for every seed (`guide.test.ts` checks both). It is
 * simulated on the device because nothing in the season depends on it: no soldiers, loot or points.
 */
import {
  simulateCombatRanks,
  toCombatRanksSide,
  type BattleReplayView,
  type RanksFormationSquad,
} from '@mamalik/shared';

export const LESSON_ARCHERS = 1;
/** Where the hand drags the archers. */
export const LESSON_SPOT = { x: 200, y: 475 } as const;

export const lessonArmy = (): RanksFormationSquad[] => [
  { unit: 'shieldbearer', count: 30, rows: 3, x: 200, y: 395 },
  { unit: 'archer', count: 20, rows: 2, x: 200, y: 312 },
];

export const LESSON_ENEMY: readonly RanksFormationSquad[] = [
  { unit: 'shieldbearer', count: 16, rows: 2, x: 200, y: 340 },
  { unit: 'swordsman', count: 14, rows: 2, x: 200, y: 420 },
];

/** The archers stand behind the shields. */
export function lessonReady(squads: readonly RanksFormationSquad[]): boolean {
  const shields = squads.find((s) => s.unit === 'shieldbearer');
  const archers = squads.find((s) => s.unit === 'archer');
  return !!shields && !!archers && archers.y - shields.y >= 40;
}

export function fightLesson(squads: readonly RanksFormationSquad[], seed = 'sanad-1'): BattleReplayView {
  const { log, result } = simulateCombatRanks({
    attacker: toCombatRanksSide(squads, {}),
    defender: toCombatRanksSide(LESSON_ENEMY, {}),
    terrain: 'plain',
    seed,
  });
  return {
    id: '',
    kind: 'training',
    regionName: null,
    attacker: { name: 'إنت', color: 0 },
    defender: { name: 'قطاع الطرق', color: 1 },
    winner: result.winner,
    goal: 'occupy',
    effect: {},
    foughtAt: 0,
    log,
  };
}
