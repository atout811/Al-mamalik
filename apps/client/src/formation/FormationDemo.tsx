/**
 * Development only (`?formation=attack|defence`, plus `&combat=v3`, `&enemy=known|approx`, and
 * `&terrain=<sim terrain>`): the formation editor for a sample army or defended region, with no server.
 * Never shipped: main.tsx only reads the parameter in `import.meta.env.DEV`.
 */
import { useState } from 'react';
import {
  autoFormation,
  SIM_TERRAINS,
  type FormationCell,
  type RegionFormationView,
  type SimCounts,
  type SimTerrain,
} from '@mamalik/shared';
import { setCombatV2, setCombatV3 } from '../rules.ts';
import { FormationEditor, type AttackSource } from './FormationEditor.tsx';
import type { ForecastEnemy } from './forecast.ts';

const ARMY: SimCounts = { levy: 40, swordsman: 30, spearman: 30, archer: 30, healer: 10 };
const ARMY_V3: SimCounts = { ...ARMY, catapult: 5, cavalry: 10 };

const V3_ATTACK_CELLS: readonly FormationCell[] = [
  { unit: 'spearman', size: 15, col: 0, row: 1 },
  { unit: 'swordsman', size: 30, col: 0, row: 2 },
  { unit: 'spearman', size: 15, col: 0, row: 3 },
  { unit: 'cavalry', size: 10, col: 1, row: 0 },
  { unit: 'archer', size: 15, col: 1, row: 1 },
  { unit: 'healer', size: 10, col: 1, row: 2 },
  { unit: 'archer', size: 15, col: 1, row: 3 },
  { unit: 'catapult', size: 5, col: 2, row: 2 },
];

export function FormationDemo({ params }: { params: URLSearchParams }) {
  const isV3 = params.get('combat') === 'v3';
  const [army] = useState<SimCounts>(() => {
    if (isV3) {
      setCombatV2(false);
      setCombatV3(true);
    }
    return isV3 ? ARMY_V3 : ARMY;
  });
  const terrain = (SIM_TERRAINS as readonly string[]).includes(params.get('terrain') ?? '')
    ? (params.get('terrain') as SimTerrain)
    : 'plain';
  const mode = params.get('formation') === 'defence' ? 'defence' : 'attack';
  const enemyKind = params.get('enemy');
  const enemy: ForecastEnemy | null =
    enemyKind === 'known'
      ? { units: { swordsman: 50, archer: 30, levy: 20 }, approx: null }
      : enemyKind === 'approx'
        ? { units: null, approx: 120 }
        : null;

  const [defView] = useState<RegionFormationView>(() => ({
    regionId: 'demo-def',
    regionName: 'الدفاع عن مرج التين',
    terrain,
    fortLevel: 2,
    barracksLevel: 2,
    garrison: army,
    homeGuard: 64,
    cells: autoFormation(army, 2, 'defence'),
    fortPieces: [
      { piece: 'wall', col: 0, row: 1 },
      { piece: 'wall', col: 0, row: 2 },
      { piece: 'wall', col: 0, row: 3 },
      { piece: 'tower', col: 2, row: 1 },
    ],
    source: 'saved',
    templateId: null,
    templates: [],
  }));

  if (mode === 'defence') {
    return (
      <FormationEditor
        roomId="demo"
        regionId="demo-def"
        color={0}
        demoView={defView}
        incoming={enemy}
        navBack={() => undefined}
        onClose={() => location.reload()}
        onBarracks={() => undefined}
      />
    );
  }

  const attack: AttackSource = {
    title: 'هجوم على وادي النخيل',
    terrain,
    targetRegionId: 'demo',
    templates: [],
    enemy,
    load: () => Promise.resolve({ units: army, cells: isV3 ? V3_ATTACK_CELLS : [] }),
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
