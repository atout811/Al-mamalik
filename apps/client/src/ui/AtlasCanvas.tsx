import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { destroyGame, renderOnDemand } from './gameLife.ts';
import type { AtlasScene } from './AtlasScene.ts';
import { PAINTED_ART_CONFIG } from './gameArt.ts';

export function AtlasCanvas<T extends AtlasScene>({
  makeScene,
  sceneRef,
  label,
  interactive = false,
  maxDpr = 2,
}: {
  makeScene: (host: HTMLDivElement, dpr: number) => T;
  sceneRef: RefObject<T | null>;
  label: string;
  /** A companion scene can use Phaser input while the atlas handles its own gestures. */
  interactive?: boolean;
  maxDpr?: number;
}) {
  const host = useRef<HTMLDivElement>(null);
  const factory = useRef(makeScene);
  factory.current = makeScene;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let game: Phaser.Game | undefined;
    let stopped = false;
    const start = () => {
      if (game || stopped) return;
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const width = Math.max(1, Math.round(el.clientWidth * dpr));
      const height = Math.max(1, Math.round(el.clientHeight * dpr));
      const scene = factory.current(el, dpr);
      sceneRef.current = scene;
      game = new Phaser.Game({
        type: Phaser.AUTO,
        parent: el,
        scene,
        banner: false,
        ...PAINTED_ART_CONFIG,
        audio: { noAudio: true },
        input: { keyboard: interactive, mouse: interactive, touch: interactive, gamepad: false },
        scale: { mode: Phaser.Scale.NONE, width, height },
      });
      renderOnDemand(game, {
        heartbeatMs: scene.onDemandHeartbeatMs(),
        isBusy: () => scene.isRenderBusy(),
      });
    };
    // Let Cairo shape the cached canvas labels. Segoe UI and Tahoma cover offline devices.
    const timeout = window.setTimeout(start, 550);
    void document.fonts.load('bold 18px Cairo', 'العاصمة').then(start, start);
    return () => {
      stopped = true;
      window.clearTimeout(timeout);
      sceneRef.current = null;
      destroyGame(game);
    };
  }, [sceneRef, interactive, maxDpr]);

  return <div ref={host} className="world-map" dir="ltr" role="img" aria-label={label} />;
}
