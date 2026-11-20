import { isBuildingId, type HeatCell } from '@mamalik/shared';
import Phaser from 'phaser';
import { battlePoint, type replayField } from '../replay/isoReplay.ts';
import { paintTexture, pigment as p } from '../ui/sceneArt.ts';
import { polygon } from './capitalArt.ts';
import { paintPlot, paintPlotBase, paintPlotShell, paintPlotYard } from './capitalBuildings.ts';
import { CAPITAL_PALMS, paintCapitalGround, paintPalm } from './capitalGround.ts';
import { capitalDepth, isoQuad, KEEP_CENTER, projectIso, type IsoPoint } from './capitalIso.ts';
import { buildingSpec } from './capitalSpecs.ts';
import { paintFort, paintFortShadow, type FortSpec } from './fortArt.ts';
import { castShadow, paintKeep } from './keepSliceArt.ts';
import { COURT_RISE, paintCourtyard } from './keepSliceGround.ts';
import type { Placed } from './layout.ts';

export const HEAT_DEPTH = 2;
export const FORT_FRAME = { width: 84, height: 100, foot: 72 / 100 };

export function paintReplayGround(
  scene: Phaser.Scene,
  field: ReturnType<typeof replayField>,
  margin: number,
) {
  const { width, height, origin } = field;
  const chunk = 512;
  const scale = 0.75;
  for (let top = 0; top < height; top += chunk) {
    for (let left = 0; left < width; left += chunk) {
      const w = Math.min(chunk, width - left);
      const h = Math.min(chunk, height - top);
      const key = `replay-ground-${left}-${top}`;
      paintTexture(
        scene,
        key,
        w,
        h,
        (c) => {
          c.translate(-left, -top);
          paintCapitalGround(c, left, top, w, h, origin, margin);
        },
        scale,
      );
      scene.add.image(left, top, key).setOrigin(0).setDisplaySize(w, h);
    }
  }
  paintTexture(scene, 'replay-palm', 48, 54, (c) => {
    c.translate(24, 46);
    paintPalm(c);
  });
  for (const [col, row] of CAPITAL_PALMS) {
    scene.add
      .image(...projectIso(col, row, 0, origin), 'replay-palm')
      .setOrigin(0.5, 46 / 54)
      .setDepth(capitalDepth(col, row, 40));
  }
}

export function paintReplayBuildings(scene: Phaser.Scene, plots: readonly Placed[], origin: IsoPoint) {
  if (plots.some((plot) => plot.type === 'castle' && plot.level > 0)) {
    paintTexture(scene, 'replay-court', 268, 144, (c) => {
      c.translate(134, 72);
      paintCourtyard(c);
    });
    scene.add.image(...projectIso(KEEP_CENTER.col, KEEP_CENTER.row, 0, origin), 'replay-court').setDepth(0.5);
  }
  plots.forEach(({ type, level, size, col, row }, index) => {
    if (!isBuildingId(type)) return;
    const spec = buildingSpec(type, level, size);
    if (!spec) return;
    const split = spec.kind === 'plot' && (type === 'houses' || type === 'farm');
    const u = col + size / 2;
    const v = row + size / 2;
    const [x, y] = projectIso(u, v, spec.kind === 'keep' ? COURT_RISE : 0, origin);
    const key = `replay-building-${index}`;
    const blocks = spec.kind === 'keep' ? spec.blocks : spec.annex ? [spec.main, spec.annex] : [spec.main];
    const width = Math.ceil(spec.span * 64) + 24;
    const bottom = Math.ceil(spec.span * 16) + 13;
    const top = Math.ceil(Math.max(...blocks.map((block) => block.top)) + 33);
    const height = top + bottom;
    const front = split
      ? Math.max(
          spec.main.col + spec.main.row + spec.main.width + spec.main.depth + (type === 'houses' ? 0.27 : 0),
          spec.annex ? spec.annex.col + spec.annex.row + spec.annex.width + spec.annex.depth : -Infinity,
        )
      : spec.span;
    const frame = (name: string, depth: number, paint: (c: CanvasRenderingContext2D) => void) => {
      paintTexture(scene, name, width, height, (c) => {
        c.translate(width / 2, top);
        paint(c);
      });
      scene.add
        .image(x, y, name)
        .setOrigin(0.5, top / height)
        .setDepth(depth);
    };
    // Match the capital's depth slices for the houses and farm.
    frame(key + '-base', 0.7, (c) => {
      castShadow(c, blocks);
      if (split) paintPlotBase(c, spec);
    });
    if (split) {
      frame(key + '-yard', capitalDepth(u + spec.span * 0.25, v, index + 1), (c) => paintPlotYard(c, spec));
    }
    frame(key, capitalDepth(u + front, v, index + 1), (c) => {
      if (spec.kind === 'keep') paintKeep(c, level);
      else if (split) paintPlotShell(c, spec);
      else paintPlot(c, spec);
    });
  });
}

export function fortTexture(scene: Phaser.Scene, spec: FortSpec) {
  const key = `replay-fort-${spec.kind}-${spec.joins}-${spec.damage}-${spec.open}`;
  if (scene.textures.exists(key)) return key;
  paintTexture(scene, key, FORT_FRAME.width, FORT_FRAME.height, (c) => {
    c.translate(FORT_FRAME.width / 2, FORT_FRAME.height * FORT_FRAME.foot);
    paintFort(c, spec);
  });
  return key;
}

export function fortShadowTexture(scene: Phaser.Scene, spec: FortSpec) {
  const key = `replay-fort-shadow-${spec.kind}-${spec.damage === 3}`;
  if (scene.textures.exists(key)) return key;
  paintTexture(scene, key, 84, 64, (c) => {
    c.translate(32, 24);
    paintFortShadow(c, spec);
  });
  return key;
}

export function filledMoatTexture(scene: Phaser.Scene) {
  const key = 'replay-filled-moat';
  paintTexture(scene, key, 64, 32, (c) => {
    c.translate(32, 16);
    polygon(c, p.shadow, isoQuad(-0.39, -0.39, 0.78, 0.78));
    polygon(c, p.adobe, isoQuad(-0.34, -0.34, 0.68, 0.68));
    for (const [col, row] of [
      [-0.23, -0.18],
      [0.07, -0.21],
      [-0.19, 0.09],
      [0.13, 0.13],
    ] as const) {
      polygon(c, p.sand, isoQuad(col, row, 0.14, 0.11, 1));
    }
  });
  return key;
}

export function paintReplayHeat(
  tiles: Phaser.GameObjects.Graphics,
  pips: Phaser.GameObjects.Graphics,
  heat: readonly HeatCell[],
  origin: IsoPoint,
) {
  tiles.clear();
  pips.clear();
  let maxWall = 1;
  let maxTower = 1;
  let maxTrap = 1;
  for (const cell of heat) {
    maxWall = Math.max(maxWall, cell.wallDamage);
    maxTower = Math.max(maxTower, cell.towerDamage);
    maxTrap = Math.max(maxTrap, cell.trapDamage);
  }
  for (const { col, row, wallDamage, towerDamage, trapDamage, breached, towerKills } of heat) {
    const diamond = isoQuad(col, row, 1, 1, 0, origin).map(([x, y]) => new Phaser.Math.Vector2(x, y));
    if (wallDamage > 0)
      tiles.fillStyle(0xe8651a, 0.25 + (0.58 * wallDamage) / maxWall).fillPoints(diamond, true);
    if (towerDamage > 0)
      tiles.fillStyle(0x2f7bd8, 0.25 + (0.58 * towerDamage) / maxTower).fillPoints(diamond, true);
    if (trapDamage > 0)
      tiles.fillStyle(0x8a2fb8, 0.25 + (0.58 * trapDamage) / maxTrap).fillPoints(diamond, true);
    if (breached) {
      pips.lineStyle(6, p.cream, 0.85).strokePoints(diamond, true);
      pips.lineStyle(3, 0xd81b1b, 1).strokePoints(diamond, true);
    }
    const kills = Math.min(towerKills, 6);
    if (kills > 0) {
      const [x, y] = battlePoint(col, row, origin);
      for (let i = 0; i < kills; i++) {
        const dx = (i - (kills - 1) / 2) * 6;
        pips.fillStyle(p.ink).fillCircle(x + dx, y + 11 - Math.abs(dx) * 0.44, 3.6);
        pips.fillStyle(p.cream).fillCircle(x + dx, y + 11 - Math.abs(dx) * 0.44, 2.45);
      }
    }
  }
}
