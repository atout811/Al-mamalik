/**
 * Development only (`?arena=<dummy>&terrain=<terrain>&seed=<n>`, plus `&map=<map terrain>` for the dressing
 * and `&why` to open on the why card): the arena replay of the sample army against a
 * training dummy, simulated locally so the scene can be checked without a server or a login. Never shipped:
 * main.tsx only reads the parameter in `import.meta.env.DEV`.
 */
import { useMemo, useState } from 'react';
import {
  BATTLE_SIM_V2,
  DUMMY_ARMIES,
  DUMMY_IDS,
  SAMPLE_FORMATION,
  SIM_TERRAINS,
  simulateBattle,
  type BattleReplayView,
  type DummyId,
  type SimTerrain,
  type TerrainId,
} from '@mamalik/shared';
import { ArenaPlayer } from './ArenaPlayer.tsx';

export function ArenaDemo({ params }: { params: URLSearchParams }) {
  const dummy = (DUMMY_IDS as readonly string[]).includes(params.get('arena') ?? '')
    ? (params.get('arena') as DummyId)
    : 'balanced';
  const terrain = (SIM_TERRAINS as readonly string[]).includes(params.get('terrain') ?? '')
    ? (params.get('terrain') as SimTerrain)
    : 'plain';
  const [seed, setSeed] = useState(Number(params.get('seed') ?? 1));
  const publicPage = params.has('public');
  const battle = useMemo((): BattleReplayView => {
    const d = DUMMY_ARMIES[dummy];
    const { result, log } =
      params.get('combat') === 'v2'
        ? simulateBattle(SAMPLE_FORMATION, d.side, { terrain, fortLevel: d.fortLevel }, seed, BATTLE_SIM_V2)
        : simulateBattle(SAMPLE_FORMATION, d.side, { terrain, fortLevel: d.fortLevel }, seed);
    const march = params.has('march');
    return {
      id: '',
      kind: march ? 'march' : 'training',
      regionName: march ? 'وادي النخيل' : null,
      attacker: { name: 'كريم', color: 0 },
      defender: march ? { name: 'سارة', color: 1 } : { name: null, color: null },
      winner: result.winner,
      goal: march ? 'raid' : null,
      effect: march ? { loot: { food: 120, gold: 30 } } : { dummy },
      foughtAt: 0,
      log,
    };
  }, [dummy, terrain, seed, params]);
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
    />
  );
}
