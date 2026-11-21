import { useEffect, useRef } from 'react';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { PlanBoardScene, type BoardModel } from './PlanBoardScene.ts';

/** The plan board over the screen: the target's battle ground, soldiers you drag, big buttons. All Phaser. */
export function PlanBoard({ model }: { model: BoardModel }) {
  const scene = useRef<PlanBoardScene>(null);
  const latest = useRef(model);
  latest.current = model;
  useEffect(() => undefined, []);
  return (
    <div className="replay-overlay" role="dialog" aria-label={model.title} dir="rtl">
      <AtlasCanvas
        label="خطة المعركة"
        sceneRef={scene}
        pixelArt
        interactive
        makeScene={(host, dpr) => new PlanBoardScene(host, dpr, latest.current)}
      />
    </div>
  );
}
