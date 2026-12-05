/**
 * Development only (`?formation=attack`, plus `&enemy=known|approx` and `&terrain=<sim terrain>`): the formation
 * editor in attack mode for a sample army, with no server, so the plan preview and the attack presets can be
 * checked in the browser. Never shipped: main.tsx only reads the parameter in `import.meta.env.DEV`.
 */
import { SIM_TERRAINS, type SimCounts, type SimTerrain } from '@mamalik/shared';
import { FormationEditor, type AttackSource } from './FormationEditor.tsx';
import type { ForecastEnemy } from './forecast.ts';

const ARMY: SimCounts = { levy: 40, swordsman: 30, spearman: 30, archer: 30, healer: 10 };

export function FormationDemo({ params }: { params: URLSearchParams }) {
  const terrain = (SIM_TERRAINS as readonly string[]).includes(params.get('terrain') ?? '')
    ? (params.get('terrain') as SimTerrain)
    : 'plain';
  const enemyKind = params.get('enemy');
  const enemy: ForecastEnemy | null =
    enemyKind === 'known'
      ? { units: { swordsman: 50, archer: 30, levy: 20 }, approx: null }
      : enemyKind === 'approx'
        ? { units: null, approx: 120 }
        : null;
  const attack: AttackSource = {
    title: 'هجوم على وادي النخيل',
    terrain,
    targetRegionId: 'demo',
    templates: [],
    enemy,
    load: () => Promise.resolve({ units: ARMY, cells: [] }),
    save: (cells) => Promise.resolve(cells),
  };
  return (
    <FormationEditor
      roomId="demo"
      regionId="attack"
      color={0}
      attack={attack}
      navBack={() => undefined}
      onClose={() => location.reload()}
      onBarracks={() => undefined}
    />
  );
}
