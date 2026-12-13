/**
 * Development only (`?arena=<dummy>&terrain=<terrain>&seed=<n>`, plus `&map=<map terrain>` for the dressing
 * and `&why` to open on the why card): the arena replay of the sample army against a
 * training dummy, simulated locally so the scene can be checked without a server or a login. Never shipped:
 * main.tsx only reads the parameter in `import.meta.env.DEV`.
 */
import { useMemo, useState } from 'react';
import {
  BATTLE_SIM_V2,
  BATTLE_SIM_V3,
  BATTLE_SIM_V4,
  DUMMY_ARMIES,
  DUMMY_IDS,
  SAMPLE_FORMATION,
  SIM_TERRAINS,
  simulateBattle,
  simulateBattleV4,
  type BattleReplayView,
  type DummyId,
  type SimSide,
  type SimTerrain,
  type TerrainId,
} from '@mamalik/shared';
import type { BattleMood } from './arenaAtmosphere.ts';
import { ArenaPlayer } from './ArenaPlayer.tsx';
import { demoBattleV5, type DemoSizeV5 } from './demoV5.ts';

const V3_SHOWCASE_ARMY: SimSide = {
  squads: [
    { unit: 'cavalry', size: 10, col: 0, row: 0 },
    { unit: 'swordsman', size: 15, col: 0, row: 1 },
    { unit: 'spearman', size: 15, col: 0, row: 2 },
    { unit: 'swordsman', size: 15, col: 0, row: 3 },
    { unit: 'levy', size: 15, col: 0, row: 4 },
    { unit: 'archer', size: 12, col: 1, row: 1 },
    { unit: 'healer', size: 10, col: 1, row: 2 },
    { unit: 'catapult', size: 5, col: 2, row: 2 },
  ],
};

export function ArenaDemo({ params }: { params: URLSearchParams }) {
  const dummy = (DUMMY_IDS as readonly string[]).includes(params.get('arena') ?? '')
    ? (params.get('arena') as DummyId)
    : 'balanced';
  const terrain = (SIM_TERRAINS as readonly string[]).includes(params.get('terrain') ?? '')
    ? (params.get('terrain') as SimTerrain)
    : 'plain';
  const [seed, setSeed] = useState(Number(params.get('seed') ?? 1));
  const publicPage = params.has('public');
  const moodParam = params.get('mood');
  const mood: BattleMood | null =
    moodParam === 'day' || moodParam === 'dusk' || moodParam === 'night' ? moodParam : null;
  const parseColor = (raw: string | null): number | null | undefined => {
    if (raw === null) return undefined;
    if (raw === 'null') return null;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) && n >= 0 ? n % 12 : undefined;
  };
  const c1 = parseColor(params.get('c1'));
  const c2 = parseColor(params.get('c2'));
  const battle = useMemo((): BattleReplayView => {
    const d = DUMMY_ARMIES[dummy];
    const combat = params.get('combat');
    // Combat V5: `?demo=v5&terrain=river&size=big&fort=2` (terrain: plain | forest | mountain | river).
    const v5 = params.get('demo') === 'v5' || combat === 'v5';
    const v5Size = (params.get('size') ?? 'normal') as DemoSizeV5;
    const attacker =
      (combat === 'v3' || combat === 'v4') && params.has('v3army') ? V3_SHOWCASE_ARMY : SAMPLE_FORMATION;
    const { result, log } = v5
      ? demoBattleV5(terrain, seed, v5Size, Number(params.get('fort') ?? 2))
      : combat === 'v4'
        ? simulateBattleV4(attacker, d.side, { terrain, fortLevel: d.fortLevel }, seed, BATTLE_SIM_V4)
        : (() => {
            const simCfg = combat === 'v3' ? BATTLE_SIM_V3 : combat === 'v2' ? BATTLE_SIM_V2 : undefined;
            return simCfg
              ? simulateBattle(attacker, d.side, { terrain, fortLevel: d.fortLevel }, seed, simCfg)
              : simulateBattle(attacker, d.side, { terrain, fortLevel: d.fortLevel }, seed);
          })();
    const march = params.has('march');
    const attackerColor = c1 !== undefined ? c1 : 0;
    const defenderColor = c2 !== undefined ? c2 : march ? 1 : null;
    return {
      id: '',
      kind: march ? 'march' : 'training',
      regionName: march ? 'وادي النخيل' : null,
      attacker: { name: 'كريم', color: attackerColor },
      defender:
        march || defenderColor !== null
          ? { name: 'سارة', color: defenderColor }
          : { name: null, color: null },
      winner: result.winner,
      goal: march ? 'raid' : null,
      effect: march ? { loot: { food: 120, gold: 30 } } : { dummy },
      foughtAt: 0,
      log,
    };
  }, [dummy, terrain, seed, params, c1, c2]);
  return (
    <ArenaPlayer
      key={seed}
      visualV2={params.get('visual') === 'v2' || params.get('visual') === 'hybrid'}
      hybrid={params.get('visual') === 'hybrid'}
      battle={battle}
      viewer={publicPage ? null : 'attacker'}
      publicPage={publicPage}
      shareToken={'demo'.padEnd(32, 'x')}
      onClose={() => setSeed((s) => s + 1)}
      onAgain={() => setSeed((s) => s + 1)}
      onRetry={() => setSeed((s) => s + 1)}
      mapTerrain={(params.get('map') as TerrainId | null) ?? null}
      startWhy={params.has('why')}
      mood={mood}
    />
  );
}
