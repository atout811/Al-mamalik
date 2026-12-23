/**
 * Development only (`?trial=1`): a free battle with the game's own rules. Pick two
 * armies, the enemy's plan and the ground, arrange the squads on the real board, watch the real replay.
 * Everything runs on the device; nothing is saved.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import {
  BATTLE_SIM_TRIAL,
  TRIAL_PLANS,
  simulateCombatRanks,
  toCombatRanksSide,
  trialFormation,
  type BattleReplayView,
  type CountsV6,
  type RanksFormationSquad,
  type TrialPlanId,
  type V6xTerrain,
} from '@mamalik/shared';
import type { DraftV6 } from '../formation/draftV6.ts';
import { FormationSceneRanks } from '../formation/FormationSceneRanks.ts';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { ReplayPlayerV6 } from './ReplayPlayerV6.tsx';

const ARMIES: readonly { readonly name: string; readonly units: CountsV6 }[] = [
  {
    name: 'من كله',
    units: { shieldbearer: 25, swordsman: 15, halberdier: 15, cavalry: 15, archer: 15, sapper: 8, hakim: 7 },
  },
  { name: 'رماة كتير', units: { shieldbearer: 30, archer: 60, hakim: 10 } },
  { name: 'فرسان كتير', units: { shieldbearer: 25, cavalry: 50, archer: 25 } },
  { name: 'رماح ودروع', units: { shieldbearer: 40, halberdier: 40, archer: 20 } },
  { name: 'هدّامين', units: { swordsman: 50, shieldbearer: 25, archer: 25 } },
  { name: 'نفط ورماح', units: { shieldbearer: 35, sapper: 45, halberdier: 20 } },
  { name: 'نفط وهدّامين', units: { swordsman: 30, sapper: 45, archer: 25 } },
];
const GROUNDS: readonly { readonly id: V6xTerrain; readonly name: string }[] = [
  { id: 'plain', name: 'سهل' },
  { id: 'forest', name: 'غابة' },
  { id: 'mountain', name: 'جبل' },
  { id: 'river', name: 'نهر' },
];

interface Setup {
  readonly mine: number;
  readonly enemy: number;
  readonly enemyPlan: number;
  readonly ground: number;
}

const at = <T,>(list: readonly T[], i: number): T => list[i % list.length] as T;
const lineUp = (s: Setup, army: number, plan: TrialPlanId) =>
  trialFormation(at(ARMIES, army).units, at(GROUNDS, s.ground).id, plan);
const enemyLine = (s: Setup) => lineUp(s, s.enemy, at(TRIAL_PLANS, s.enemyPlan).id);

function fight(s: Setup, mine: readonly RanksFormationSquad[], seed: string): BattleReplayView {
  const terrain = at(GROUNDS, s.ground).id;
  const { log, result } = simulateCombatRanks(
    {
      attacker: toCombatRanksSide(mine, {}),
      defender: toCombatRanksSide(enemyLine(s), {}),
      terrain,
      seed,
    },
    BATTLE_SIM_TRIAL,
  );
  return {
    id: '',
    kind: 'training',
    regionName: null,
    attacker: { name: 'إنت', color: 0 },
    defender: { name: 'العدو', color: 1 },
    winner: result.winner,
    goal: 'occupy',
    effect: {},
    foughtAt: 0,
    log,
  };
}

export function TrialBattle() {
  const [setup, setSetup] = useState<Setup>({ mine: 0, enemy: 1, enemyPlan: 0, ground: 0 });
  const [stage, setStage] = useState<'pick' | 'board' | 'replay'>('pick');
  const [draft, setDraft] = useState<DraftV6>({ squads: [] });
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
  const round = useRef(0);

  if (stage === 'replay' && battle) {
    return (
      <ReplayPlayerV6 battle={battle} log={battle.log} viewer="attacker" onClose={() => setStage('board')} />
    );
  }
  if (stage === 'board') {
    return (
      <TrialBoard
        setup={setup}
        first={draft}
        onStart={(d) => {
          round.current += 1;
          setDraft(d);
          setBattle(fight(setup, d.squads, `trial-${round.current}`));
          setStage('replay');
        }}
        onClose={() => setStage('pick')}
      />
    );
  }
  const row = (label: string, onTap: () => void) => ({
    k: 'button' as const,
    label,
    color: 'grey' as const,
    w: 290,
    onTap,
  });
  return createPortal(
    <div className="replay-overlay" style={{ background: '#211811' }} dir="rtl">
      <PanelCanvas
        mode="modal"
        label="تجربة القتال"
        model={{
          title: 'تجربة القتال',
          maxHeight: 0.9,
          blocks: [
            { k: 'text', text: 'دوس على أي سطر عشان تغيّره.', size: 15 },
            row(`جيشك: ${at(ARMIES, setup.mine).name}`, () =>
              setSetup({ ...setup, mine: (setup.mine + 1) % ARMIES.length }),
            ),
            row(`العدو: ${at(ARMIES, setup.enemy).name}`, () =>
              setSetup({ ...setup, enemy: (setup.enemy + 1) % ARMIES.length }),
            ),
            row(`خطة العدو: ${at(TRIAL_PLANS, setup.enemyPlan).nameAr}`, () =>
              setSetup({ ...setup, enemyPlan: (setup.enemyPlan + 1) % TRIAL_PLANS.length }),
            ),
            row(`الأرض: ${at(GROUNDS, setup.ground).name}`, () =>
              setSetup({ ...setup, ground: (setup.ground + 1) % GROUNDS.length }),
            ),
            {
              k: 'button',
              label: 'رصّ جيشك',
              w: 290,
              onTap: () => {
                setDraft({ squads: lineUp(setup, setup.mine, 'free') });
                setStage('board');
              },
            },
          ],
        }}
      />
    </div>,
    document.body,
  );
}

function TrialBoard(props: {
  setup: Setup;
  first: DraftV6;
  onStart: (d: DraftV6) => void;
  onClose: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const { setup, first } = live.current;
    const terrain = at(GROUNDS, setup.ground).id;
    const units = at(ARMIES, setup.mine).units;
    const enemy = {
      squads: enemyLine(setup).map(({ unit, count, rows, x, y }) => ({
        unit,
        count,
        rows,
        x,
        y,
        level: 1,
      })),
    };
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let draft = first;
    let plan: TrialPlanId | null = null;
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => live.current.onStart(draft);
    const boot = () => {
      if (game || stopped) return;
      const scene: FormationSceneRanks = new FormationSceneRanks(
        {
          title: 'تجربة القتال',
          kind: 'attack',
          terrain: () => terrain,
          roster: () => units,
          levels: () => ({}),
          fortLevel: () => 0,
          templateLabel: () => '',
          draft: () => draft,
          saved: () => first,
          busy: () => false,
          note: () => 'اختار فرقة، وقول لها تعمل إيه وإمتى',
          enemyPreview: () => enemy,
          onChange: (d) => {
            draft = d;
            plan = null;
          },
          onQuickPlan: () => undefined,
          planner: {
            plans: TRIAL_PLANS,
            active: () => plan,
            onPlan: (id) => {
              plan = id as TrialPlanId;
              draft = { squads: lineUp(setup, setup.mine, plan) };
              scene.refresh();
            },
          },
          onSave: start,
          onSaveAndClose: start,
          onTemplates: () => undefined,
          onPreview: start,
          onClose: () => live.current.onClose(),
        },
        dpr,
      );
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene,
        banner: false,
        ...PIXEL_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.max(1, Math.round(el.clientWidth * dpr)),
          height: Math.max(1, Math.round(el.clientHeight * dpr)),
        },
      });
      renderOnDemand(game, { heartbeatMs: Infinity, isBusy: () => scene.isRenderBusy() });
    };
    void document.fonts.load('bold 18px Cairo', 'تجربة').then(boot, boot);
    return () => {
      stopped = true;
      destroyGame(game);
    };
  }, []);

  return createPortal(
    <div className="replay-overlay" role="dialog" aria-label="تجربة القتال" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="application" aria-label="لوح الرصّ" />
    </div>,
    document.body,
  );
}
