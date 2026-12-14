/**
 * Hand-crafted Tiny Swords battleground renderer for Combat V5 (shared by `ArenaSceneV5` and `FormationSceneV5`).
 *
 * Replaces flat per-cell `fillRect` blocks with:
 * - one baked high-craft Canvas texture (single draw call, 0 per-frame GPU cost) using the actual Tiny Swords
 *   tilesets (`Tilemap_color1..5`), organic rounded contours for plateaus, riverbanks, forest floors and rocky
 *   outcrops, hand-crafted wooden plank bridges with posts & rails, worn central clash trails, meadow grass tufts,
 *   wildflowers, and soft upper-left sunlight depth;
 * - live Tiny Swords animated sprites on top: animated shoreline `T_FOAM`, `ts:waterrock:1..4`, swaying
 *   `ts:tree:1..4` & `ts:bush:1..4` with grounded `T_SHADOW` contact shadows, and subtle drifting cloud shadows.
 *
 * Every cell stays 100% aligned with `arena.rows` so tactical readability matches the simulator exactly.
 */
import type Phaser from 'phaser';
import { type SimV5Arena } from '@mamalik/shared';
import { T_FOAM, T_SHADOW, TILE, tilesetTexture } from '../ui/tsAssets.ts';
import { WORLD } from '../ui/kit/index.ts';

export const ARENA_V5_TILESETS = [1, 2, 3, 4, 5] as const;

export type ArenaGroundTerrain = 'plain' | 'forest' | 'mountain' | 'river';

export interface ArenaGroundOptions {
  readonly arena: SimV5Arena;
  readonly terrain?: string;
  readonly boardX: number;
  readonly boardY: number;
  readonly cell: number;
  readonly viewW: number;
  readonly viewH: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly dpr: number;
  readonly reduced: boolean;
  readonly mode: 'replay' | 'planning';
  readonly defenderTint?: number;
  readonly attackerTint?: number;
}

export interface ArenaGroundHandle {
  /** Advance subtle ambient battleground life (cloud shadows, water shimmers). */
  tick(time: number, dtSec: number): void;
  destroy(): void;
}

const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Play an animation safely with `startFrame` wrapped to the animation's real frame count. */
function playLoopSafe(scene: Phaser.Scene, sprite: Phaser.GameObjects.Sprite, key: string, seed: number) {
  const anim = scene.anims.get(key);
  const len = anim?.frames?.length ?? 0;
  if (len <= 0) return;
  sprite.play({ key, startFrame: Math.abs(Math.floor(seed)) % len });
}

/** Infer the dominant biome from the arena rows when an explicit terrain tag is omitted. */
export function resolveArenaTerrain(arena: SimV5Arena, explicit?: string): ArenaGroundTerrain {
  if (explicit === 'plain' || explicit === 'forest' || explicit === 'mountain' || explicit === 'river') {
    return explicit;
  }
  if (explicit === 'plains') return 'plain';
  let water = 0;
  let high = 0;
  let trees = 0;
  for (const row of arena.rows) {
    for (let i = 0; i < row.length; i++) {
      const ch = row[i];
      if (ch === '~' || ch === '=') water++;
      else if (ch === '^') high++;
      else if (ch === 'T') trees++;
    }
  }
  if (water >= 12) return 'river';
  if (high >= 14) return 'mountain';
  if (trees >= 14) return 'forest';
  return 'plain';
}

const BIOME_TILESET: Record<ArenaGroundTerrain, 1 | 2 | 3 | 4 | 5> = {
  plain: 1,
  river: 2,
  forest: 3,
  mountain: 5,
};

type Ctx = CanvasRenderingContext2D;

function makeTilePattern(
  scene: Phaser.Scene,
  ctx: Ctx,
  set: 1 | 2 | 3 | 4 | 5,
  col: number,
  row: number,
  worldTilePx: number,
  fallbackHex: string,
): CanvasPattern | string {
  const key = tilesetTexture(set);
  const actualKey = scene.textures.exists(key)
    ? key
    : scene.textures.exists(tilesetTexture(1))
      ? tilesetTexture(1)
      : null;
  if (!actualKey) return fallbackHex;
  const src = scene.textures.get(actualKey).getSourceImage() as CanvasImageSource | null;
  if (!src) return fallbackHex;
  const tile = document.createElement('canvas');
  tile.width = tile.height = TILE;
  const tctx = tile.getContext('2d');
  if (!tctx) return fallbackHex;
  tctx.drawImage(src, col * TILE, row * TILE, TILE, TILE, 0, 0, TILE, TILE);
  const pat = ctx.createPattern(tile, 'repeat');
  if (!pat) return fallbackHex;
  const scale = worldTilePx / TILE;
  if (typeof DOMMatrix !== 'undefined') {
    pat.setTransform(new DOMMatrix().scale(scale, scale));
  }
  return pat;
}

/** Paint a rich baked ground canvas matching Tiny Swords tiles, cliffs, riverbanks, bridges and meadow details. */
function bakeGroundTexture(
  scene: Phaser.Scene,
  opts: ArenaGroundOptions,
  biome: ArenaGroundTerrain,
): string | null {
  if (typeof document === 'undefined') return null;
  const { arena, boardX: bx, boardY: by, cell: c, viewW, topY, bottomY, dpr } = opts;
  const areaH = Math.max(1, Math.ceil(bottomY - topY));
  const areaW = Math.max(1, Math.ceil(viewW));
  const scale = Math.min(2, Math.max(1, dpr));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(areaW * scale);
  canvas.height = Math.ceil(areaH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(scale, scale);

  const ox = bx;
  const oy = by - topY;
  const cellAt = (x: number, y: number): string => {
    const r = arena.rows[y];
    return r === undefined || x < 0 || x >= r.length ? '#' : (r[x] as string);
  };
  const cxOf = (x: number) => ox + (x + 0.5) * c;
  const cyOf = (y: number) => oy + (y + 0.5) * c;

  const baseSet = BIOME_TILESET[biome];
  const tilePx = Math.max(24, c * 4.2);

  // 1. Base biome grass across the full stage (outer margin slightly deeper so the field pops).
  const grassPat = makeTilePattern(scene, ctx, baseSet, 1, 1, tilePx, '#8fb54a');
  ctx.fillStyle = grassPat;
  ctx.fillRect(0, 0, areaW, areaH);

  // Subtle biome color grading so each of the 4 terrains has an unmistakable mood by day.
  if (biome === 'forest') {
    ctx.fillStyle = 'rgba(28, 66, 36, 0.14)';
    ctx.fillRect(0, 0, areaW, areaH);
  } else if (biome === 'mountain') {
    ctx.fillStyle = 'rgba(72, 92, 94, 0.12)';
    ctx.fillRect(0, 0, areaW, areaH);
  } else if (biome === 'plain') {
    ctx.fillStyle = 'rgba(232, 206, 128, 0.08)';
    ctx.fillRect(0, 0, areaW, areaH);
  }

  // Soft sunlit warm earth clearings + worn central battle road running between the two armies.
  paintBattleRoad(ctx, ox, oy, arena, c, biome);

  // 2. Woodland mossy floor & dappled canopy shadow under every `T` cell.
  ctx.save();
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== 'T') continue;
      const px = cxOf(x);
      const py = cyOf(y);
      const rad = c * 1.35;
      const g = ctx.createRadialGradient(px, py, c * 0.2, px, py, rad);
      g.addColorStop(0, 'rgba(34, 62, 32, 0.42)');
      g.addColorStop(0.65, 'rgba(48, 82, 38, 0.22)');
      g.addColorStop(1, 'rgba(48, 82, 38, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // 3. Elevated High Ground (`^`): actual Tiny Swords plateau + stone cliff drop + dark ink outline.
  const plateauPat = makeTilePattern(scene, ctx, biome === 'mountain' ? 5 : 4, 6, 1, tilePx * 0.9, '#b8cc6e');
  const cliffPat = makeTilePattern(scene, ctx, biome === 'mountain' ? 5 : 1, 6, 4, tilePx * 0.85, '#4b7a73');
  paintHighGround(ctx, arena, ox, oy, c, cellAt, plateauPat, cliffPat);

  // 4. Sculpted River (`~`) & organic banks + shallow turquoise edge + deeper centre current.
  paintRiver(ctx, arena, ox, oy, c, cellAt);

  // 5. Hand-crafted Wooden Plank Bridges (`=`) with support posts, shadows, planks, and timber rails.
  paintBridges(ctx, arena, ox, oy, c, cellAt);

  // 6. Blocked Rocky Outcrops (`#`): dark grounded earth skirt + stone shelf.
  paintBlockedRocks(ctx, arena, ox, oy, c, cellAt);

  // 7. Hand-crafted micro-details: grass tufts, tiny wildflowers, and pebbles across open turf.
  paintMicroDetails(ctx, arena, ox, oy, c, cellAt, biome);

  // 8. Soft field framing + subtle sunlight & edge vignette (keeps center combat ultra-readable).
  const bw = arena.width * c;
  const bh = arena.height * c;
  ctx.save();
  ctx.strokeStyle = 'rgba(42, 62, 28, 0.36)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(ox + 0.5, oy + 0.5, bw - 1, bh - 1);

  // Subtle deployment zone tint (very light in replay, slightly clearer in planning).
  const zoneAlpha = opts.mode === 'planning' ? 0.09 : 0.055;
  if (opts.defenderTint !== undefined) {
    ctx.fillStyle = hexToRgba(opts.defenderTint, zoneAlpha);
    ctx.fillRect(
      ox,
      oy + arena.zones.defender.y0 * c,
      bw,
      (arena.zones.defender.y1 - arena.zones.defender.y0 + 1) * c,
    );
  }
  if (opts.attackerTint !== undefined) {
    ctx.fillStyle = hexToRgba(opts.attackerTint, zoneAlpha);
    ctx.fillRect(
      ox,
      oy + arena.zones.attacker.y0 * c,
      bw,
      (arena.zones.attacker.y1 - arena.zones.attacker.y0 + 1) * c,
    );
  }

  // Soft upper-left golden daylight wash + gentle corner vignette.
  const sun = ctx.createRadialGradient(areaW * 0.15, areaH * 0.1, 10, areaW * 0.25, areaH * 0.2, areaH * 0.9);
  sun.addColorStop(0, 'rgba(255, 246, 204, 0.11)');
  sun.addColorStop(1, 'rgba(255, 246, 204, 0)');
  ctx.fillStyle = sun;
  ctx.fillRect(0, 0, areaW, areaH);

  const vig = ctx.createRadialGradient(
    areaW * 0.5,
    areaH * 0.5,
    Math.min(areaW, areaH) * 0.38,
    areaW * 0.5,
    areaH * 0.5,
    Math.max(areaW, areaH) * 0.78,
  );
  vig.addColorStop(0, 'rgba(20, 32, 24, 0)');
  vig.addColorStop(1, 'rgba(20, 32, 24, 0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, areaW, areaH);
  ctx.restore();

  const key = `arena:v5:ground:${biome}:${opts.mode}:${areaW}x${areaH}`;
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, canvas);
  return key;
}

function hexToRgba(hex: number, a: number): string {
  const r = (hex >> 16) & 255;
  const g = (hex >> 8) & 255;
  const b = hex & 255;
  return `rgba(${r},${g},${b},${a})`;
}

/** Worn central clash trail & subtle sunlit clearings so the battlefield feels lived-in. */
function paintBattleRoad(
  ctx: Ctx,
  ox: number,
  oy: number,
  arena: SimV5Arena,
  c: number,
  biome: ArenaGroundTerrain,
) {
  const midX = ox + (arena.width * c) / 2;
  const topY = oy + c * 2;
  const botY = oy + (arena.height - 2) * c;
  ctx.save();
  // Organic S-curve worn dirt trail down the centre (avoids feeling like a ruler).
  const roadPts: [number, number][] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = topY + (botY - topY) * t;
    const sway = Math.sin(t * Math.PI * 2) * c * (biome === 'mountain' ? 2.4 : 1.6);
    roadPts.push([midX + sway, y]);
  }
  const traceCurve = () => {
    ctx.beginPath();
    roadPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  };
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Soft outer earth feather
  ctx.strokeStyle = biome === 'mountain' ? 'rgba(138, 126, 104, 0.28)' : 'rgba(176, 146, 94, 0.26)';
  ctx.lineWidth = c * 5.2;
  traceCurve();
  ctx.stroke();
  // Inner packed sunlit dirt path
  ctx.strokeStyle = biome === 'mountain' ? 'rgba(182, 168, 138, 0.34)' : 'rgba(218, 192, 134, 0.38)';
  ctx.lineWidth = c * 2.8;
  traceCurve();
  ctx.stroke();

  // Warm sunlit meadow clearings on plain/forest flanks
  if (biome === 'plain' || biome === 'forest') {
    for (let k = 0; k < 5; k++) {
      const rx = ox + (0.18 + hash01(k, 9) * 0.64) * arena.width * c;
      const ry = oy + (0.12 + hash01(11, k) * 0.76) * arena.height * c;
      const rad = c * (3.2 + hash01(k, 3) * 2.5);
      const g = ctx.createRadialGradient(rx, ry, 2, rx, ry, rad);
      g.addColorStop(0, biome === 'plain' ? 'rgba(232, 210, 148, 0.22)' : 'rgba(172, 204, 96, 0.16)');
      g.addColorStop(1, 'rgba(232, 210, 148, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Raised Tiny Swords high-ground plateaus (`^`) with grounded shadows, stone cliff faces and crisp inked rims. */
function paintHighGround(
  ctx: Ctx,
  arena: SimV5Arena,
  ox: number,
  oy: number,
  c: number,
  cellAt: (x: number, y: number) => string,
  plateauPat: CanvasPattern | string,
  cliffPat: CanvasPattern | string,
) {
  const cliffH = c * 1.15;
  ctx.save();
  // Pass 1: dark grounded drop-shadow below southern cliff edges
  ctx.fillStyle = 'rgba(26, 46, 42, 0.42)';
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '^' || cellAt(x, y + 1) === '^') continue;
      ctx.beginPath();
      ctx.roundRect(ox + x * c - 1, oy + (y + 1) * c + cliffH * 0.55, c + 2, cliffH * 0.85, c * 0.3);
      ctx.fill();
    }
  }
  // Pass 2: textured stone cliff face under southern edges
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '^' || cellAt(x, y + 1) === '^') continue;
      const x0 = ox + x * c;
      const y0 = oy + (y + 1) * c - 1;
      ctx.fillStyle = cliffPat;
      ctx.fillRect(x0 - 0.5, y0, c + 1, cliffH);
      // Dark crevice base + stone block highlights
      ctx.fillStyle = 'rgba(34, 56, 52, 0.55)';
      ctx.fillRect(x0 - 0.5, y0 + cliffH * 0.68, c + 1, cliffH * 0.34);
      if ((x + y) % 2 === 0) {
        ctx.fillStyle = 'rgba(182, 206, 198, 0.25)';
        ctx.fillRect(x0 + c * 0.14, y0 + cliffH * 0.16, c * 0.48, cliffH * 0.22);
      }
      ctx.fillStyle = '#2f4f4b';
      ctx.fillRect(x0 - 0.5, y0 + cliffH - 1.2, c + 1, 1.4);
    }
  }
  // Pass 3: raised plateau turf with rounded organic outer corners and crisp dark rim
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '^') continue;
      const x0 = ox + x * c;
      const y0 = oy + y * c;
      const n = cellAt(x, y - 1) === '^';
      const s = cellAt(x, y + 1) === '^';
      const w = cellAt(x - 1, y) === '^';
      const e = cellAt(x + 1, y) === '^';
      const r = c * 0.32;
      const radii: [number, number, number, number] = [
        !n && !w ? r : 0,
        !n && !e ? r : 0,
        !s && !e ? r : 0,
        !s && !w ? r : 0,
      ];
      ctx.fillStyle = plateauPat;
      ctx.beginPath();
      ctx.roundRect(x0 - 0.4, y0 - 0.4, c + 0.8, c + 0.8, radii);
      ctx.fill();
      // Subtle warm sunlit plateau highlight
      ctx.fillStyle = 'rgba(232, 244, 178, 0.22)';
      ctx.fill();
      // Crisp Tiny Swords grassy rim on exposed edges
      ctx.fillStyle = '#2f4f4b';
      if (!n) ctx.fillRect(x0, y0 - 0.5, c + 0.5, 1.5);
      if (!s) ctx.fillRect(x0, y0 + c - 1.1, c + 0.5, 1.6);
      if (!w) ctx.fillRect(x0 - 0.5, y0, 1.5, c + 0.5);
      if (!e) ctx.fillRect(x0 + c - 1, y0, 1.5, c + 0.5);
    }
  }
  ctx.restore();
}

/** Sculpted turquoise river with earthy undercut northern bank, pale shallows, deeper centre current, and soft foam. */
function paintRiver(
  ctx: Ctx,
  arena: SimV5Arena,
  ox: number,
  oy: number,
  c: number,
  cellAt: (x: number, y: number) => string,
) {
  const isWater = (x: number, y: number) => {
    const ch = cellAt(x, y);
    return ch === '~' || ch === '=';
  };
  ctx.save();
  // Pass 1: warm muddy/grassy shoreline rim hugging every water cell
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (!isWater(x, y)) continue;
      const px = ox + (x + 0.5) * c;
      const py = oy + (y + 0.5) * c;
      ctx.fillStyle = '#385f56';
      ctx.beginPath();
      ctx.arc(px, py, c * 0.82, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Pass 2: pale turquoise shallows
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (!isWater(x, y)) continue;
      const px = ox + (x + 0.5) * c;
      const py = oy + (y + 0.5) * c;
      ctx.fillStyle = '#5ac2bd';
      ctx.beginPath();
      ctx.arc(px, py, c * 0.68, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Pass 3: rich Tiny Swords teal water body
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (!isWater(x, y)) continue;
      ctx.fillStyle = '#47aba9';
      ctx.fillRect(ox + x * c - 0.5, oy + y * c - 0.5, c + 1, c + 1);
    }
  }
  // Pass 4: deeper centre current + earthy northern bank overhang + delicate shoreline foam
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (!isWater(x, y)) continue;
      const x0 = ox + x * c;
      const y0 = oy + y * c;
      const upLand = !isWater(x, y - 1);
      const downLand = !isWater(x, y + 1);
      if (!upLand && !downLand) {
        ctx.fillStyle = 'rgba(42, 126, 132, 0.45)';
        ctx.fillRect(x0 - 0.5, y0, c + 1, c + 0.5);
      }
      if (upLand) {
        // Earthy bank drop shadow on the northern water edge
        ctx.fillStyle = '#2f4f4b';
        ctx.fillRect(x0 - 0.5, y0, c + 1, Math.max(2, c * 0.24));
        ctx.fillStyle = 'rgba(220, 248, 240, 0.65)';
        ctx.fillRect(x0, y0 + Math.max(2, c * 0.24), c + 0.5, Math.max(1.2, c * 0.14));
      }
      if (downLand) {
        ctx.fillStyle = 'rgba(220, 248, 240, 0.72)';
        ctx.fillRect(x0, y0 + c - Math.max(1.8, c * 0.22), c + 0.5, Math.max(1.4, c * 0.16));
      }
      if (cellAt(x, y) === '~' && (x * 7 + y * 13) % 9 === 0) {
        ctx.fillStyle = 'rgba(220, 248, 240, 0.36)';
        ctx.fillRect(x0 + c * 0.15, y0 + c * 0.42, c * 0.85, Math.max(1, c * 0.12));
      }
    }
  }
  ctx.restore();
}

/** Hand-crafted timber plank bridges (`=`) with water shadow, wood grain seams, side rails and corner posts. */
function paintBridges(
  ctx: Ctx,
  arena: SimV5Arena,
  ox: number,
  oy: number,
  c: number,
  cellAt: (x: number, y: number) => string,
) {
  ctx.save();
  // Water shadow beneath bridge edges
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '=') continue;
      ctx.fillStyle = 'rgba(24, 48, 48, 0.38)';
      ctx.fillRect(ox + x * c + 2, oy + y * c + 2.5, c + 1, c + 1);
    }
  }
  // Wooden planks + grain + side guardrails & posts
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '=') continue;
      const x0 = ox + x * c;
      const y0 = oy + y * c;
      const shade = (y + x) % 2 === 0 ? '#c48d52' : '#b88046';
      ctx.fillStyle = shade;
      ctx.fillRect(x0 - 0.3, y0 - 0.3, c + 0.6, c + 0.6);
      // Plank seam line
      ctx.fillStyle = '#7c4e24';
      ctx.fillRect(x0, y0 + c - Math.max(1, c * 0.14), c + 0.4, Math.max(1, c * 0.14));
      // Subtle sunlit highlight on top edge of plank
      ctx.fillStyle = 'rgba(248, 224, 174, 0.32)';
      ctx.fillRect(x0 + 1, y0 + 0.5, c - 2, Math.max(0.8, c * 0.1));

      const leftEdge = cellAt(x - 1, y) !== '=';
      const rightEdge = cellAt(x + 1, y) !== '=';
      const railW = Math.max(2, c * 0.24);
      if (leftEdge) {
        ctx.fillStyle = '#4a2c12';
        ctx.fillRect(x0 - 0.6, y0 - 0.4, railW + 0.8, c + 0.8);
        ctx.fillStyle = '#8a5a30';
        ctx.fillRect(x0, y0, railW * 0.65, c + 0.4);
        if (y % 2 === 0) {
          ctx.fillStyle = '#3a2210';
          ctx.fillRect(x0 - 1, y0 + c * 0.25, railW + 1.5, Math.max(2.2, c * 0.32));
        }
      }
      if (rightEdge) {
        ctx.fillStyle = '#4a2c12';
        ctx.fillRect(x0 + c - railW - 0.2, y0 - 0.4, railW + 0.8, c + 0.8);
        ctx.fillStyle = '#8a5a30';
        ctx.fillRect(x0 + c - railW + 0.4, y0, railW * 0.65, c + 0.4);
        if (y % 2 === 0) {
          ctx.fillStyle = '#3a2210';
          ctx.fillRect(x0 + c - railW - 0.5, y0 + c * 0.25, railW + 1.5, Math.max(2.2, c * 0.32));
        }
      }
    }
  }
  ctx.restore();
}

/** Unified rugged rocky outcrops (`#`): grounded dark rim + solid slate rock mass (no bubble-wrap circles). */
function paintBlockedRocks(
  ctx: Ctx,
  arena: SimV5Arena,
  ox: number,
  oy: number,
  c: number,
  cellAt: (x: number, y: number) => string,
) {
  ctx.save();
  // Pass 1: grounded shadow / dark cliff foot
  ctx.fillStyle = 'rgba(32, 46, 42, 0.5)';
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '#') continue;
      ctx.fillRect(ox + x * c - 1, oy + y * c + 1, c + 2, c + 2);
    }
  }
  // Pass 2: unified dark ink outline around exposed rock cluster edges
  ctx.fillStyle = '#2f4f4b';
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '#') continue;
      const x0 = ox + x * c;
      const y0 = oy + y * c;
      const n = cellAt(x, y - 1) === '#';
      const s = cellAt(x, y + 1) === '#';
      const w = cellAt(x - 1, y) === '#';
      const e = cellAt(x + 1, y) === '#';
      const r = c * 0.35;
      ctx.beginPath();
      ctx.roundRect(x0 - 1, y0 - 1, c + 2, c + 2, [
        !n && !w ? r : 0,
        !n && !e ? r : 0,
        !s && !e ? r : 0,
        !s && !w ? r : 0,
      ]);
      ctx.fill();
    }
  }
  // Pass 3: unified rugged slate rock interior + subtle faceted stone highlights
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '#') continue;
      const x0 = ox + x * c;
      const y0 = oy + y * c;
      ctx.fillStyle = (x + y) % 3 === 0 ? '#687872' : '#5c6c66';
      ctx.fillRect(x0 - 0.3, y0 - 0.3, c + 0.6, c + 0.6);
      if (hash01(x * 7, y * 5) < 0.35) {
        ctx.fillStyle = 'rgba(184, 204, 196, 0.22)';
        ctx.fillRect(x0 + c * 0.12, y0 + c * 0.12, c * 0.55, c * 0.3);
      }
    }
  }
  ctx.restore();
}

/** Subtle grass tufts, wildflowers and pebbles baked into open ground cells. */
function paintMicroDetails(
  ctx: Ctx,
  arena: SimV5Arena,
  ox: number,
  oy: number,
  c: number,
  cellAt: (x: number, y: number) => string,
  biome: ArenaGroundTerrain,
) {
  ctx.save();
  ctx.lineCap = 'round';
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      const ch = cellAt(x, y);
      if (ch !== '.' && ch !== '^') continue;
      const h = hash01(x * 3.1 + 7, y * 5.7 + 13);
      const px = ox + (x + 0.2 + hash01(x, y) * 0.6) * c;
      const py = oy + (y + 0.2 + hash01(y, x) * 0.6) * c;
      if (h < 0.14) {
        // Tiny 3-blade grass tuft
        ctx.strokeStyle = biome === 'forest' ? 'rgba(32, 66, 30, 0.42)' : 'rgba(62, 102, 36, 0.36)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px - 2, py);
        ctx.lineTo(px - 3, py - 3);
        ctx.moveTo(px, py);
        ctx.lineTo(px, py - 3.6);
        ctx.moveTo(px + 2, py);
        ctx.lineTo(px + 3, py - 2.6);
        ctx.stroke();
      } else if (h > 0.94 && (biome === 'plain' || biome === 'river')) {
        // Tiny sunlit wildflower dot
        ctx.fillStyle = (x + y) % 2 === 0 ? 'rgba(255, 244, 194, 0.78)' : 'rgba(255, 214, 92, 0.72)';
        ctx.fillRect(px, py, 1.8, 1.8);
      } else if (h > 0.91 && biome === 'mountain') {
        // Small highland pebble
        ctx.fillStyle = 'rgba(74, 88, 86, 0.48)';
        ctx.fillRect(px, py, 2.2, 1.6);
      }
    }
  }
  ctx.restore();
}

/**
 * Paint the complete Combat V5 battleground (baked ground canvas + live animated Tiny Swords scenery).
 * Returns a handle whose `tick()` advances subtle cloud shadows & water shimmers.
 */
export function paintArenaGroundV5(scene: Phaser.Scene, opts: ArenaGroundOptions): ArenaGroundHandle {
  const { arena, boardX: bx, boardY: by, cell: c, viewW, topY, bottomY, reduced } = opts;
  const biome = resolveArenaTerrain(arena, opts.terrain);
  const owned: Phaser.GameObjects.GameObject[] = [];
  const clouds: { obj: Phaser.GameObjects.Ellipse; x: number; y: number; vx: number; vy: number }[] = [];
  const shimmers: { obj: Phaser.GameObjects.Rectangle; x: number; phase: number }[] = [];

  const px = (x: number) => bx + (x + 0.5) * c;
  const py = (y: number) => by + (y + 0.5) * c;
  const cellAt = (x: number, y: number): string => {
    const r = arena.rows[y];
    return r === undefined || x < 0 || x >= r.length ? '#' : (r[x] as string);
  };

  // 1. Baked high-craft ground canvas (or clean fallback when running in headless mocks without 2D canvas)
  const bakedKey = bakeGroundTexture(scene, opts, biome);
  if (bakedKey && scene.textures.exists(bakedKey)) {
    const img = scene.add
      .image(0, topY, bakedKey)
      .setOrigin(0, 0)
      .setDisplaySize(viewW, Math.max(1, bottomY - topY))
      .setDepth(-20);
    owned.push(img);
  } else {
    const g = scene.add.graphics().setDepth(-20);
    g.fillStyle(WORLD.grass, 1).fillRect(0, topY, viewW, Math.max(1, bottomY - topY));
    owned.push(g);
  }

  // 2. Animated shoreline T_FOAM along riverbanks + drifting water shimmers + animated water rocks
  if (scene.textures.exists(T_FOAM)) {
    let foams = 0;
    for (let y = 0; y < arena.height; y++) {
      for (let x = 0; x < arena.width; x += 2) {
        if (cellAt(x, y) !== '~') continue;
        const edge =
          (cellAt(x, y - 1) !== '~' && cellAt(x, y - 1) !== '=') ||
          (cellAt(x, y + 1) !== '~' && cellAt(x, y + 1) !== '=');
        if (!edge || foams >= 16) continue;
        const f = scene.add
          .sprite(px(x), py(y), T_FOAM, 0)
          .setScale((c * 1.45) / 192)
          .setAlpha(0.75)
          .setDepth(-14);
        if (!reduced && scene.anims.exists(T_FOAM)) playLoopSafe(scene, f, T_FOAM, x + y);
        owned.push(f);
        foams++;
      }
    }
  }
  let rocks = 0;
  for (let y = 0; y < arena.height && rocks < 6; y++) {
    for (let x = 0; x < arena.width && rocks < 6; x++) {
      if (cellAt(x, y) !== '~') continue;
      if (hash01(x * 5, y) < 0.035) {
        const key = `ts:waterrock:${1 + (rocks % 4)}`;
        if (scene.textures.exists(key)) {
          const s = scene.add
            .sprite(px(x), py(y), key, 0)
            .setScale(c / 38)
            .setDepth(-13);
          if (!reduced && scene.anims.exists(key)) playLoopSafe(scene, s, key, rocks * 3);
          owned.push(s);
          rocks++;
        }
      } else if (
        shimmers.length < 10 &&
        hash01(x * 9, y * 3) < 0.04 &&
        typeof scene.add.rectangle === 'function'
      ) {
        const sh = scene.add
          .rectangle(px(x), py(y), Math.max(4, c * 0.9), Math.max(1.2, c * 0.15), WORLD.foam, 0.42)
          .setDepth(-13.5);
        owned.push(sh);
        shimmers.push({ obj: sh, x: px(x), phase: x * 0.7 + y * 1.3 });
      }
    }
  }

  // 3. Blocked ground rocks with grounded contact shadows
  const hasShadow = scene.textures.exists(T_SHADOW);
  for (let y = 0; y < arena.height; y++) {
    for (let x = 0; x < arena.width; x++) {
      if (cellAt(x, y) !== '#') continue;
      const key = `ts:rock:${1 + Math.floor(hash01(x, y) * 4)}`;
      if (hash01(y, x * 3) < 0.65 && (x + y) % 2 === 0 && scene.textures.exists(key)) {
        const rx = px(x);
        const ry = py(y) + c * 0.35;
        if (hasShadow) {
          const sh = scene.add
            .image(rx, ry - 1, T_SHADOW)
            .setScale((c * 2.2) / 90, (c * 1.0) / 90)
            .setAlpha(0.32)
            .setDepth(-12.8);
          owned.push(sh);
        }
        const img = scene.add
          .image(rx, ry, key)
          .setOrigin(0.5, 0.95)
          .setScale((c * (2.2 + hash01(x, y * 7) * 0.5)) / 64)
          .setDepth(-12.5 + y / 1000);
        owned.push(img);
      }
    }
  }

  // 4. Swaying Tiny Swords Trees (`T`) with grounded shadows & natural height variation
  for (let y = 0; y < arena.height; y += 2) {
    for (let x = 0; x < arena.width; x += 2) {
      let any = false;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) if (cellAt(x + dx, y + dy) === 'T') any = true;
      if (!any) continue;
      const variant = 1 + Math.floor(hash01(x, y) * (biome === 'forest' ? 4 : 2));
      const key = `ts:tree:${variant}`;
      const actualKey = scene.textures.exists(key) ? key : 'ts:tree:1';
      if (!scene.textures.exists(actualKey)) continue;
      const tx = px(x) + c * (0.2 + hash01(x, y * 2) * 0.5);
      const ty = py(y) + c * (1.35 + hash01(y, x * 2) * 0.35);
      const treeScale = (c * (3.1 + hash01(x * 3, y) * 0.7)) / 192;
      if (hasShadow) {
        const sh = scene.add
          .image(tx, ty - c * 0.15, T_SHADOW)
          .setScale(treeScale * 2.4, treeScale * 1.1)
          .setAlpha(0.32)
          .setDepth(-12.6);
        owned.push(sh);
      }
      const s = scene.add.sprite(tx, ty, actualKey, 0).setOrigin(0.5, 0.9).setScale(treeScale).setDepth(ty);
      if (!reduced && scene.anims.exists(actualKey)) playLoopSafe(scene, s, actualKey, x + y);
      owned.push(s);
    }
  }

  // 5. Framing bushes along the outer margin (never blocking tactical cells)
  const bushCount = biome === 'mountain' ? 4 : 7;
  for (let k = 0; k < bushCount; k++) {
    const key = `ts:bush:${1 + (k % 4)}`;
    if (!scene.textures.exists(key)) continue;
    const onLeft = k % 2 === 0;
    const tx = onLeft ? Math.max(8, bx - c * 0.6) : Math.min(viewW - 8, bx + arena.width * c + c * 0.6);
    const ty = by + ((k + 0.6) / bushCount) * arena.height * c;
    const b = scene.add
      .sprite(tx, ty, key, 0)
      .setOrigin(0.5, 0.85)
      .setScale((c * 2.2) / 128)
      .setDepth(-11.5);
    if (!reduced && scene.anims.exists(key)) playLoopSafe(scene, b, key, k * 2);
    owned.push(b);
  }

  // 6. Subtle drifting cloud shadows over the battleground (depth & living sky)
  if (!reduced && opts.mode === 'replay' && typeof scene.add.ellipse === 'function') {
    const areaH = Math.max(1, bottomY - topY);
    for (let k = 0; k < 3; k++) {
      const rx = 56 + k * 22;
      const ry = rx * 0.48;
      const cx0 = ((k * 0.41 + 0.15) % 1) * viewW;
      const cy0 = topY + ((k * 0.37 + 0.2) % 1) * areaH;
      const el = scene.add.ellipse(cx0, cy0, rx * 2, ry * 2, 0x162d2a, 0.065).setDepth(3500);
      owned.push(el);
      clouds.push({ obj: el, x: cx0, y: cy0, vx: 7 + k * 2, vy: 2.5 + k * 0.8 });
    }
  }

  return {
    tick(time: number, dtSec: number) {
      if (reduced) return;
      for (const cl of clouds) {
        cl.x = cl.x + cl.vx * dtSec;
        cl.y = cl.y + cl.vy * dtSec;
        if (cl.x > viewW + 90) cl.x = -90;
        if (cl.y > bottomY + 60) cl.y = topY - 60;
        cl.obj.setPosition(cl.x, cl.y);
      }
      for (const sh of shimmers) {
        const t = time / 1400 + sh.phase;
        sh.obj.setX(sh.x + Math.sin(t) * (c * 0.45)).setAlpha(0.2 + 0.35 * Math.max(0, Math.sin(t * 1.4)));
      }
    },
    destroy() {
      for (const o of owned) {
        if (o.active) o.destroy();
      }
      owned.length = 0;
      clouds.length = 0;
      shimmers.length = 0;
    },
  };
}
