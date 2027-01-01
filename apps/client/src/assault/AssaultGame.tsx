/** Hosts a battle's canvas over the map: an assault, a bandits' den, the scorpion, a corridor, or the owner's preparation of his land. */
import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import Phaser from 'phaser';
import { PAINTED_ART_CONFIG } from '../ui/gameArt.ts';
import { destroyGame } from '../ui/gameLife.ts';
import { setBattleMusic } from '../ui/sound.ts';
import { AssaultScene } from './AssaultScene.ts';
import { DenScene } from '../beast/den/DenScene.ts';
import type { DenFight } from '../beast/den/fight.ts';
import { CampsScene } from '../camps/CampsScene.ts';
import type { CampsHost } from '../camps/host.ts';
import type { HuntFight } from '../beast/hunt.ts';
import { ScorpionScene } from '../beast/turns/ScorpionScene.ts';
import type { WalkHost } from '../beast/storm/host.ts';
import { StormBeast } from '../beast/storm/StormBeast.ts';
import { StormStage } from '../beast/storm/StormStage.ts';
import type { Fight } from './fight.ts';
import { PlanScene, type Defence } from './PlanScene.ts';

export type AssaultShown =
  | { readonly fight: Fight }
  | { readonly den: DenFight }
  | { readonly camps: CampsHost }
  | { readonly defence: Defence }
  | { readonly hunt: HuntFight }
  | { readonly walk: WalkHost };

/** `shown` is read once: a battle that goes on is never begun again by a new render. */
export function AssaultGame({ shown }: { shown: AssaultShown }) {
  const host = useRef<HTMLDivElement>(null);
  const first = useRef(shown);

  useEffect(() => {
    const el = host.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    const what = first.current;
    let game: Phaser.Game | undefined;
    let stopped = false;
    // The size it opens with is kept: the browser's bar comes and goes, and the battle must not jump with it.
    const h = Math.max(320, parent.clientHeight);
    const w = Math.min(parent.clientWidth, Math.round(h * 0.62));
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const fit = () => {
      const k = Math.min(parent.clientWidth / w, parent.clientHeight / h);
      el.style.width = `${w * k}px`;
      el.style.height = `${h * k}px`;
      game?.scale.setZoom(k / ratio);
    };
    const start = () => {
      if (game || stopped) return;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        banner: false,
        ...PAINTED_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: false, mouse: true, touch: true, gamepad: false },
        scale: {
          mode: Phaser.Scale.NONE,
          width: Math.round(w * ratio),
          height: Math.round(h * ratio),
          zoom: 1 / ratio,
        },
        callbacks: {
          postBoot: (g) => {
            g.scene.add('assault', AssaultScene, false);
            g.scene.add('plan', PlanScene, false);
            g.scene.add('den', DenScene, false);
            g.scene.add('camps', CampsScene, false);
            g.scene.add('scorpion', ScorpionScene, false);
            g.scene.add('storm-stage', StormStage, false);
            g.scene.add('storm-beast', StormBeast, false);
            if ('fight' in what) g.scene.start('assault', what.fight);
            else if ('den' in what) g.scene.start('den', what.den);
            else if ('camps' in what) g.scene.start('camps', what.camps);
            else if ('hunt' in what) g.scene.start('scorpion', what.hunt);
            else if ('walk' in what) g.scene.start('storm-stage', { host: what.walk });
            else g.scene.start('plan', what.defence);
          },
        },
      });
      if (import.meta.env.DEV) (window as unknown as { __fight?: Phaser.Game }).__fight = game;
      fit();
    };
    fit();
    const timeout = window.setTimeout(start, 600);
    void Promise.all([
      document.fonts.load('bold 18px Cairo', 'دورك'),
      document.fonts.load('22px Lalezar', 'دورك'),
    ]).then(start, start);
    const still = (e: Event) => e.preventDefault();
    // Aiming a drop is a long press: no browser menu over the battle.
    el.addEventListener('contextmenu', still);
    window.addEventListener('resize', fit);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      window.removeEventListener('resize', fit);
      el.removeEventListener('contextmenu', still);
      setBattleMusic(false);
      destroyGame(game);
    };
  }, []);

  return createPortal(
    <div className="replay-overlay assault-overlay" role="dialog" aria-label="المعركة" dir="rtl">
      <div ref={host} dir="ltr" role="img" aria-label="ساحة المعركة" />
    </div>,
    document.body,
  );
}
