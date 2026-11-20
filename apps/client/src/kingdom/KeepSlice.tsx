import { useEffect, useRef, useState } from 'react';
import type Phaser from 'phaser';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { atlasChrome, paintTexture } from '../ui/sceneArt.ts';
import { SceneTitle, SceneTools } from '../ui/SceneTools.tsx';
import {
  KEEP_CENTER,
  KEEP_PREVIEW_LEVELS,
  KEEP_SLOT,
  keepFrontVertex,
  keepSpec,
  projectIso,
  unprojectGround,
  type IsoPoint,
  type KeepPreviewLevel,
} from './capitalIso.ts';
import { castShadow, paintKeep } from './keepSliceArt.ts';
import { COURT_RISE, paintKeepGround } from './keepSliceGround.ts';

const WIDTH = 544;
const HEIGHT = 310;
const [keepX, keepY] = [WIDTH / 2, HEIGHT / 2];
const [gridX, gridY] = projectIso(KEEP_CENTER.col, KEEP_CENTER.row);
const origin: IsoPoint = [keepX - gridX, keepY - gridY];
const FRAME_WIDTH = 272;
const FRAME_HEIGHT = 202;
const FRAME_TOP = 116;
const RESOLUTION = 1.75;

class KeepSliceScene extends AtlasScene {
  private frames = new Map<KeepPreviewLevel, Phaser.GameObjects.Image>();

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private level: KeepPreviewLevel,
  ) {
    super(host, dpr, WIDTH, HEIGHT, 560, 480, 1.16);
  }

  protected paint() {
    paintTexture(
      this,
      'keep-slice-ground',
      WIDTH,
      HEIGHT,
      (ctx) => {
        ctx.translate(keepX, keepY);
        paintKeepGround(ctx);
      },
      RESOLUTION,
    );
    this.add.image(0, 0, 'keep-slice-ground').setOrigin(0).setDisplaySize(WIDTH, HEIGHT);

    for (const level of KEEP_PREVIEW_LEVELS) {
      const key = `keep-slice-${level}`;
      paintTexture(
        this,
        key,
        FRAME_WIDTH,
        FRAME_HEIGHT,
        (ctx) => {
          ctx.translate(FRAME_WIDTH / 2, FRAME_TOP);
          ctx.translate(0, -COURT_RISE);
          castShadow(ctx, keepSpec(level));
          paintKeep(ctx, level);
        },
        RESOLUTION,
      );
      const [anchorX, frontY] = keepFrontVertex(level);
      const anchorY = frontY - COURT_RISE;
      const frame = this.add
        .image(keepX + anchorX, keepY + anchorY, key)
        .setOrigin(0.5 + anchorX / FRAME_WIDTH, (FRAME_TOP + anchorY) / FRAME_HEIGHT)
        .setDisplaySize(FRAME_WIDTH, FRAME_HEIGHT)
        .setVisible(level === this.level);
      this.frames.set(level, frame);
    }
  }

  showLevel(level: KeepPreviewLevel) {
    this.frames.get(this.level)?.setVisible(false);
    this.level = level;
    this.frames.get(level)?.setVisible(true);
  }

  focusKeep() {
    this.focus(keepX, keepY - 26, Math.max(1.3, this.zoom));
  }

  protected tap(x: number, y: number) {
    const [col, row] = unprojectGround(x, y + COURT_RISE, origin);
    if (
      col >= KEEP_SLOT.col &&
      col < KEEP_SLOT.col + KEEP_SLOT.size &&
      row >= KEEP_SLOT.row &&
      row < KEEP_SLOT.row + KEEP_SLOT.size
    ) {
      this.focusKeep();
    }
  }
}

export function KeepSlice({ onClose }: { onClose: () => void }) {
  const scene = useRef<KeepSliceScene>(null);
  const [level, setLevel] = useState<KeepPreviewLevel>(1);
  useEffect(() => scene.current?.showLevel(level), [level]);

  return (
    <div className="world-map-wrap capital-atlas" style={atlasChrome}>
      <AtlasCanvas
        sceneRef={scene}
        label="معاينة القلعة والأرض المحيطة بها"
        makeScene={(host, dpr) => new KeepSliceScene(host, dpr, level)}
      />
      <SceneTitle icon="kingdom" title="معاينة القلعة" subtitle="العاصمة" />
      <SceneTools
        fitLabel="عرض الساحة بالكامل"
        zoomBy={(factor) => {
          if (scene.current?.ready) scene.current.zoomBy(factor);
        }}
      />
      <div className="fort-sheet atlas-dock" dir="rtl">
        <div className="fort-tools" role="group" aria-label="مستوى القلعة في المعاينة">
          {KEEP_PREVIEW_LEVELS.map((number) => (
            <button
              key={number}
              className={level === number ? 'chip on' : 'chip'}
              aria-pressed={level === number}
              onClick={() => setLevel(number)}
            >
              مستوى {number.toLocaleString('ar-EG')}
            </button>
          ))}
        </div>
        <div className="fort-tools">
          <button
            className="btn small secondary"
            onClick={() => {
              if (scene.current?.ready) scene.current.focusKeep();
            }}
          >
            ركّز على القلعة
          </button>
          <button className="btn small secondary" onClick={onClose}>
            ارجع للعاصمة
          </button>
        </div>
      </div>
    </div>
  );
}
