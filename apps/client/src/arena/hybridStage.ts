/**
 * DEV Hybrid arena: the battle is a miniature cut-out of land, rather than a full-screen grass sheet.
 * The frame and its edge scenery are outside the simulation board; features, cells and the ford are untouched.
 */
import type Phaser from 'phaser';
import type { LegacySimLog, SimFeatureKind, TerrainId } from '@mamalik/shared';
import { WORLD } from '../ui/kit/theme.ts';
import { T_FOAM, tilesetTexture } from '../ui/tsAssets.ts';
import { WALL_FRAMES } from '../kingdom/townLayout.ts';
import { terrainTileset } from './dressing.ts';
import type { ArenaLayout } from './layout.ts';
import { logFeatures } from './timeline.ts';

type StageLog = Pick<LegacySimLog, 'board' | 'terrain' | 'ford'> & {
  readonly features?: readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[];
};
export interface HybridStageBounds {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  /** Grass terminates here; the front cutaway continues to cliffBottom. */
  readonly bottom: number;
  readonly cliffBottom: number;
}

const CLIFF_DARK = 0x2f4f4b; // documented Tiny Swords cliff shadow
const CLIFF_LIGHT = 0x699084;
const FRAME_DARK = 0x273e36;
const FRONT_DEPTH = 24;

/** Geometry adapts to the available space but never covers a playable cell. */
export function hybridStageBounds(L: ArenaLayout, board: StageLog['board']): HybridStageBounds {
  const boardR = L.boardX + (board.cols * 2 + board.gap) * L.cellW;
  const boardB = L.boardY + board.rows * L.cellH;
  const left = Math.max(0, L.boardX - 4);
  const right = Math.min(L.w, boardR + 4);
  const top = Math.max(L.header + 4, L.boardY - Math.min(36, L.cellH * 0.45));
  const bottom = boardB + Math.min(3, Math.max(0, L.narrationY - boardB - 2));
  const cliffBottom = bottom + Math.min(FRONT_DEPTH, Math.max(0, L.narrationY - bottom - 2));
  return { left, right, top, bottom, cliffBottom };
}

interface Decor {
  readonly key: string;
  readonly x: number;
  /** Feet on the rear edge or the decorative front face, never on combat cells. */
  readonly y: number;
  readonly maxW: number;
  readonly maxH: number;
  readonly edge: 'rear' | 'front';
}

/** River cut-outs and decoration exclusion are keyed only to the logged water columns. */
export function hybridWaterColumns(log: StageLog): readonly number[] {
  const feats =
    'features' in log && Array.isArray(log.features) ? log.features : logFeatures(log as LegacySimLog);
  return [...new Set(feats.filter((f) => f.kind === 'water').map((f) => f.x))].sort((a, b) => a - b);
}

const flip = (i: number, j: number): number => {
  const n = Math.sin(i * 51.17 + j * 19.31) * 12345.678;
  return n - Math.floor(n);
};

/** Static Tiny Swords scenery on the margins, not new obstacles or marked combat tiles. */
export function hybridStageDecor(L: ArenaLayout, log: StageLog): readonly Decor[] {
  const b = hybridStageBounds(L, log.board);
  const river = hybridWaterColumns(log).map((x) => L.boardX + (x + 0.5) * L.cellW);
  const out: Decor[] = [];
  const available = b.right - b.left;
  const step = log.terrain === 'forest' ? 39 : log.terrain === 'mountain' ? 50 : 60;
  const n = Math.max(1, Math.floor(available / step));
  for (let i = 0; i < n; i++) {
    const x = b.left + ((i + 0.5) * available) / n + (flip(i, 7) - 0.5) * 8;
    const key =
      log.terrain === 'forest'
        ? `ts:tree:${1 + (i % 2)}`
        : log.terrain === 'mountain'
          ? `ts:rock:${1 + (i % 4)}`
          : `ts:bush:${1 + (i % 4)}`;
    const maxW = Math.min(step * 0.95, x - b.left, b.right - x) * 1.6;
    const safeW = Math.min(maxW, step * 0.95);
    if (river.some((r) => Math.abs(x - r) < L.cellW * 0.7 + safeW / 2)) continue;
    const maxH = Math.min(log.terrain === 'forest' ? 42 : 30, L.boardY - 3 - L.header);
    if (maxH >= 14) out.push({ key, x, y: L.boardY - 3, maxW: safeW, maxH, edge: 'rear' });
    // A few rocks along the cliff bank make foreground depth visible, but never rise onto the board.
    const frontH = b.cliffBottom - b.bottom - 4;
    if (frontH >= 12 && i % (log.terrain === 'mountain' ? 2 : 3) === 0) {
      out.push({
        key: `ts:rock:${1 + ((i + 2) % 4)}`,
        x,
        y: b.cliffBottom - 2,
        maxW: Math.min(safeW, 20),
        maxH: frontH,
        edge: 'front',
      });
    }
  }
  return out;
}

/** Paint behind terrain features and squads. Call instead of the legacy full-screen ground and edge decor. */
export function paintHybridStage(
  scene: Phaser.Scene,
  L: ArenaLayout,
  log: StageLog,
  textured = false,
  reduced = false,
  mapTerrain?: TerrainId | null,
): HybridStageBounds {
  const b = hybridStageBounds(L, log.board);
  const w = b.right - b.left;
  const h = b.bottom - b.top;
  const cliffH = b.cliffBottom - b.bottom;
  const base = scene.add.graphics().setDepth(-13);
  // The dark green setting and ground shadow frame the cut-out. HUD/narration remain their existing components.
  base.fillStyle(FRAME_DARK, 1).fillRect(0, L.header, L.w, L.narrationY - L.header);
  base.fillStyle(CLIFF_DARK, 1).fillRect(b.left, b.top, w, b.cliffBottom - b.top);
  base.fillStyle(WORLD.grass, 1).fillRect(b.left, b.top, w, h);
  if (textured) {
    const setId = terrainTileset(mapTerrain, log.terrain);
    const texKey = scene.textures.exists(tilesetTexture(setId)) ? tilesetTexture(setId) : tilesetTexture(1);
    scene.add.tileSprite(b.left, b.top, w, h, texKey, WALL_FRAMES.grass).setOrigin(0).setDepth(-12);
  }
  const g = scene.add.graphics().setDepth(-11);
  const gap = Math.max(1, Math.min(3, L.cellW * 0.07));
  // Bright turf lip and shadowed cut face. Split the edge wherever the river exits.
  g.fillStyle(0xaabd66, 0.65).fillRect(b.left, b.top, w, gap);
  g.fillStyle(CLIFF_DARK, 0.35).fillRect(b.left, b.top, gap, h);
  g.fillStyle(CLIFF_DARK, 0.45).fillRect(b.right - gap, b.top, gap, h);
  if (cliffH > 0) {
    g.fillStyle(WORLD.cliff, 1).fillRect(b.left, b.bottom, w, cliffH);
    const lip = Math.min(4, cliffH * 0.2);
    const shale = Math.min(5, cliffH * 0.25);
    for (let i = 0, x = b.left; x < b.right; i++) {
      const width = Math.min(b.right - x, 9 + flip(i + 1, 11) * 15);
      const cut = Math.max(lip, cliffH * (0.45 + flip(i + 1, 33) * 0.25));
      // Staggered facets and darker base make the face read as actual depth at mobile scale.
      g.fillStyle(i % 3 === 0 ? CLIFF_LIGHT : WORLD.cliff, 1).fillRect(x, b.bottom, width, cut);
      g.fillStyle(CLIFF_DARK, 0.7).fillRect(x, b.bottom + cut, width, cliffH - cut);
      g.fillStyle(CLIFF_DARK, 0.42).fillRect(x + width - 1, b.bottom + lip, 1, cliffH - lip);
      x += width;
    }
    g.fillStyle(0x789844, 1).fillRect(b.left, b.bottom, w, lip);
    g.fillStyle(CLIFF_DARK, 1).fillRect(b.left, b.cliffBottom - shale, w, shale);
    for (const col of hybridWaterColumns(log)) {
      // The river continues through the cutaway, purely cosmetic and aligned to the logged column.
      const cx = L.boardX + (col + 0.42) * L.cellW;
      const rw = L.cellW;
      const x = Math.max(b.left, cx - rw / 2);
      const width = Math.min(b.right - x, rw);
      g.fillStyle(WORLD.water, 1).fillRect(x, b.bottom, width, cliffH);
      g.fillStyle(0x398f95, 0.9).fillRect(x + width * 0.2, b.bottom, width * 0.6, cliffH);
      g.fillStyle(WORLD.foam, 0.55).fillRect(
        x + width * 0.22,
        b.bottom + 2,
        width * 0.56,
        Math.min(2, cliffH),
      );
      if (scene.textures.exists(T_FOAM)) {
        const foam = scene.add
          .sprite(x + width * 0.5, b.bottom, T_FOAM, 0)
          .setOrigin(0.5, 0.72)
          .setScale((width * 1.15) / 192, Math.max(0.08, Math.min(0.18, (cliffH + 10) / 192)))
          .setAlpha(0.75)
          .setDepth(-10.5);
        if (!reduced && scene.anims.exists(T_FOAM)) foam.play(T_FOAM);
      }
    }
  }
  for (const d of hybridStageDecor(L, log)) {
    if (!scene.textures.exists(d.key)) continue;
    const image = scene.add
      .image(d.x, d.y, d.key, d.key.startsWith('ts:rock:') ? undefined : 0)
      .setOrigin(0.5, 1)
      .setDepth(d.edge === 'rear' ? -8 : -7);
    // Fit the art in the purely decorative margin, including its transparent sprite frame.
    image.setScale(Math.min(d.maxW / image.width, d.maxH / image.height));
  }
  return b;
}
