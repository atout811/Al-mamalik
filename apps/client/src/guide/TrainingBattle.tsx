/**
 * "معركة تدريب": Sanad's two-minute first battle. The real formation board with one thing to do, the real replay,
 * then one closing line. Opened by the first question, from the lobby, and from the season menu.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import type { BattleReplayView, CountsV6, RuinGuardianSquad } from '@mamalik/shared';
import { FormationSceneRanks } from '../formation/FormationSceneRanks.ts';
import type { DraftV6 } from '../formation/draftV6.ts';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';
import { destroyGame, renderOnDemand } from '../ui/gameLife.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { PIXEL_ART_CONFIG } from '../ui/tsAssets.ts';
import { sanadStrip } from './guidePanels.ts';
import {
  fightLesson,
  LESSON_ARCHERS,
  LESSON_ENEMY,
  LESSON_SPOT,
  lessonArmy,
  lessonReady,
} from './trainingBattle.ts';

const ROSTER: CountsV6 = { shieldbearer: 30, archer: 20 };
const ENEMY = {
  squads: LESSON_ENEMY.map(({ unit, count, rows, x, y }): RuinGuardianSquad => ({
    unit,
    count,
    rows,
    x,
    y,
    level: 1,
  })),
};

export function TrainingBattle({ onClose, nextLabel = 'تمام' }: { onClose: () => void; nextLabel?: string }) {
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
  const [watched, setWatched] = useState(false);
  const start = useCallback((d: DraftV6) => setBattle(fightLesson(d.squads)), []);
  const seen = useCallback(() => setWatched(true), []);

  if (!battle) return <LessonBoard onStart={start} onClose={onClose} />;
  if (!watched) return <ReplayPlayerV6 battle={battle} log={battle.log} viewer="attacker" onClose={seen} />;
  const won = battle.winner === 'attacker';
  const again = () => {
    setBattle(null);
    setWatched(false);
  };
  return createPortal(
    <div className="replay-overlay" style={{ background: '#211811' }} dir="rtl">
      <PanelCanvas
        mode="modal"
        label="نهاية التدريب"
        model={{
          title: won ? 'كسبت التدريب' : 'نجرّب تاني؟',
          maxHeight: 0.85,
          blocks: [
            sanadStrip(won ? 'برافو! الترتيب هو اللي كسّبك.' : 'ولا يهمك، ده تدريب بس.'),
            {
              k: 'text',
              text: won
                ? 'التروس استحملت قدام، والرماة ضربوا براحتهم من ورا. لو كانوا قدام كنت هتخسر بنفس العدد.'
                : 'خلي الرماة ورا التروس، بعيد عن سيوف العدو.',
              size: 16,
            },
            ...(won
              ? [{ k: 'button' as const, label: nextLabel, w: 260, onTap: onClose }]
              : [
                  { k: 'button' as const, label: 'جرّب تاني', w: 260, onTap: again },
                  { k: 'button' as const, label: nextLabel, color: 'grey' as const, w: 260, onTap: onClose },
                ]),
          ],
        }}
      />
    </div>,
    document.body,
  );
}

function LessonBoard({ onStart, onClose }: { onStart: (d: DraftV6) => void; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const actions = useRef({ onStart, onClose });
  actions.current = { onStart, onClose };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let draft: DraftV6 = { squads: lessonArmy() };
    let game: Phaser.Game | undefined;
    let scene: FormationSceneRanks | null = null;
    let stopped = false;
    const boot = () => {
      if (game || stopped) return;
      const s = new FormationSceneRanks(
        {
          title: 'معركة تدريب',
          kind: 'attack',
          terrain: () => 'plain',
          roster: () => ROSTER,
          levels: () => ({}),
          fortLevel: () => 0,
          templateLabel: () => '',
          draft: () => draft,
          saved: () => draft,
          busy: () => false,
          note: () => '',
          enemyPreview: () => ENEMY,
          coach: {
            text: () =>
              lessonReady(draft.squads)
                ? 'كده تمام. التروس تستحمل، والرماة يضربوا من ورا. ابدأ المعركة!'
                : 'أنا سند. جيشك تحت والعدو فوق. الرماة واقفين قدام وده خطر: اسحبهم ورا التروس.',
            focus: () => (lessonReady(draft.squads) ? 'start' : { squad: LESSON_ARCHERS, to: LESSON_SPOT }),
            onSkip: () => actions.current.onClose(),
          },
          onChange: (d) => (draft = d),
          onQuickPlan: () => undefined,
          onSave: () => actions.current.onStart(draft),
          onSaveAndClose: () => undefined,
          onTemplates: () => undefined,
          onPreview: () => undefined,
          onClose: () => actions.current.onClose(),
        },
        dpr,
      );
      scene = s;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene: s,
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
      renderOnDemand(game, { heartbeatMs: Infinity, isBusy: () => s.isRenderBusy() });
      if (import.meta.env.DEV) (window as unknown as { __v6scene?: FormationSceneRanks }).__v6scene = s;
    };
    const timeout = window.setTimeout(boot, 600);
    void Promise.all([
      document.fonts.load('bold 18px Cairo', 'تدريب'),
      document.fonts.load('22px Lalezar', 'تدريب'),
    ]).then(boot, boot);
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (!game) return;
        game.scale.resize(
          Math.max(1, Math.round(el.clientWidth * dpr)),
          Math.max(1, Math.round(el.clientHeight * dpr)),
        );
        scene?.relayout();
      }, 250);
    };
    window.addEventListener('resize', onResize);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', onResize);
      destroyGame(game);
    };
  }, []);

  return createPortal(
    <div className="replay-overlay" role="dialog" aria-label="معركة تدريب" dir="rtl">
      <div ref={host} className="world-map" dir="ltr" role="application" aria-label="لوح التدريب" />
    </div>,
    document.body,
  );
}
