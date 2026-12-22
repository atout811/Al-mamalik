/**
 * Development only (`?replayv6=battle|score`, battle options: `&terrain=plain|forest|mountain|river`, `&seed=…`,
 * `&effect=occupied|defended|core|shielded|retreat`, `&viewer=attacker|defender`, `&points=1`): Tactical Ranks
 * 100v100 replay, factual breakdown card, and score list with no server.
 */
import { useMemo } from 'react';
import {
  autoFormationRanks,
  scorePointsV6,
  simulateCombatRanks,
  toCombatRanksSide,
  todayObjectivesV6,
  type BattleReplayView,
  type CountsV6,
  type ReplayEffectView,
  type ScoreV6View,
} from '@mamalik/shared';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { seasonInfoSheet } from '../season/seasonInfo.ts';
import { ReplayPlayerV6 } from './ReplayPlayerV6.tsx';

const ARMY: CountsV6 = {
  shieldbearer: 25,
  swordsman: 15,
  halberdier: 15,
  cavalry: 15,
  archer: 15,
  sapper: 8,
  hakim: 7,
};
const LEVELS = { shieldbearer: 2, swordsman: 3, halberdier: 2, cavalry: 2, archer: 3, sapper: 1, hakim: 2 };

const EFFECTS: Record<string, ReplayEffectView> = {
  occupied: { occupied: true, retreated: 28, lostInRetreat: 12, loot: { food: 120, gold: 30 } },
  defended: {},
  core: { core: true, loot: { wood: 80, iron: 40 } },
  shielded: { core: true, lootShielded: true },
  retreat: { occupied: true, retreated: 20, lostInRetreat: 18 },
};

export function ReplayDemoV6({ params }: { params: URLSearchParams }) {
  if (params.get('replayv6') === 'score') return <ScoreDemo landmarks={params.get('landmarks') === '1'} />;
  return <BattleDemo params={params} />;
}

function BattleDemo({ params }: { params: URLSearchParams }) {
  const t = params.get('terrain');
  const terrain = t === 'forest' || t === 'mountain' || t === 'river' ? t : 'plain';
  const seed = params.get('seed') ?? 'demo-ranks-1';
  const viewer = params.get('viewer') === 'defender' ? 'defender' : 'attacker';
  const view = useMemo((): BattleReplayView => {
    const atkSquads = autoFormationRanks(ARMY, terrain, 'flank');
    const defSquads = autoFormationRanks(ARMY, terrain, 'balanced');
    const { log, result } = simulateCombatRanks(
      {
        attacker: toCombatRanksSide(atkSquads, LEVELS),
        defender: toCombatRanksSide(defSquads, { ...LEVELS, shieldbearer: 3 }),
        terrain,
        seed,
        defenderFortLevel: 1,
      },
      undefined,
      { attackerRelic: 'ember_banner', defenderTrap: { id: 'quicksand_sigil', x: 200, y: 245 } },
    );
    const fx = EFFECTS[params.get('effect') ?? 'occupied'] ?? {};
    return {
      id: '',
      kind: 'march',
      regionName: 'مرج التين',
      attacker: { name: 'كريم', color: 0 },
      defender: { name: 'سارة', color: 1 },
      winner: result.winner,
      goal: 'occupy',
      effect: fx,
      foughtAt: 0,
      log,
      ...(params.get('points') === '1' ? { objectives: [{ kind: 'ranked_win', points: 15 }] } : {}),
    };
  }, [terrain, seed, params]);
  return (
    <ReplayPlayerV6
      key={seed}
      battle={view}
      log={view.log}
      viewer={viewer}
      onClose={() => location.reload()}
    />
  );
}

/** `&landmarks=1`: the castle wording, with 20 players and long numbers. */
function ScoreDemo({ landmarks }: { landmarks: boolean }) {
  const score: ScoreV6View = {
    points: landmarks ? 1255 : scorePointsV6(9, 25),
    regions: 9,
    land: 30,
    capital: 100,
    ledger: 25,
    today: todayObjectivesV6([{ slot: 'repel', points: 10 }]),
    board: [
      { rank: 1, name: 'سارة', points: 190, mine: false },
      { rank: 2, name: 'كريم', points: 155, mine: true },
      { rank: 3, name: 'منى', points: 120, mine: false },
      { rank: 4, name: 'يوسف', points: 110, mine: false },
    ],
  };
  return (
    <PanelCanvas
      mode="modal"
      label="الموسم"
      model={seasonInfoSheet({
        roomName: 'شلة الجامعة',
        day: 6,
        totalDays: 21,
        rank: landmarks ? { rank: 12, points: 1255, total: 20 } : { rank: 2, points: 155, total: 4 },
        landmarks,
        scoreV6: score,
        onClose: () => location.reload(),
      })}
    />
  );
}
