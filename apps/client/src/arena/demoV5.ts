/**
 * A local Combat V5 battle for the DEV demo (`?demo=v5&terrain=river`) and the tests: the sample rosters deployed
 * with the shared auto formation on the shared arena, run through `simulateBattleV5`. No server, no randomness
 * outside the seed.
 */
import {
  arenaV5For,
  autoFormationV5,
  formationToSimSideV5,
  placeFortPiecesV5,
  simulateBattleV5,
  type SimCounts,
  type SimTerrain,
  type SimV5Log,
  type SimV5Result,
} from '@mamalik/shared';

export type DemoSizeV5 = 'small' | 'normal' | 'big';

const ROSTER: Record<DemoSizeV5, SimCounts> = {
  small: { swordsman: 45, spearman: 30, archer: 30, healer: 10, cavalry: 15 },
  normal: { swordsman: 120, spearman: 90, archer: 75, healer: 25, cavalry: 45, levy: 60, catapult: 8 },
  big: { swordsman: 300, spearman: 240, archer: 220, healer: 60, cavalry: 120, levy: 180, catapult: 20 },
};

export function demoBattleV5(
  terrain: SimTerrain,
  seed: number | string,
  size: DemoSizeV5 = 'normal',
  fortLevel = 2,
): { result: SimV5Result; log: SimV5Log } {
  const arena = arenaV5For({ terrain, key: `demo:${terrain}`, fortLevel });
  const fort = placeFortPiecesV5(arena, [], fortLevel);
  const attacker = formationToSimSideV5(autoFormationV5(arena, 'attacker', ROSTER[size], 'attack'));
  const defender = formationToSimSideV5(
    autoFormationV5(arena, 'defender', ROSTER[size === 'big' ? 'normal' : size], 'defence', {
      fortPieces: fort,
    }),
    fort,
  );
  return simulateBattleV5(attacker, defender, arena, seed);
}
