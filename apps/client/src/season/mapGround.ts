/**
 * The season map's ground and sea, painted from the Tiny Swords pack (docs/visual-language.md "Palette"):
 * - land: the pack's grass tile repeated and clipped to the coast, a bushy dark edge like the pack's own tile
 *   edges, the cliff tile below it, and each region's terrain read from the ground itself (a different
 *   tileset colour: deep green forest, slate highland, lush river land) instead of an alpha wash;
 * - sea: the pack's animated foam ring along the coast, small glints drifting on the water near the coast
 *   (a few dozen tiny images, not a full-screen layer, to keep fill cost low) and animated rocks in the shallows.
 *
 * The land is baked once into one canvas texture (one draw call, no per-frame cost). Foam frames are stepped
 * by hand ten times a second, only for the pieces on screen.
 */
import type Phaser from 'phaser';
import type { MapViewRegion } from '@mamalik/shared';
import { WORLD } from '../ui/kit/index.ts';
import { T_FOAM, TILE, tilesetTexture } from '../ui/tsAssets.ts';
import type { Pt, SeasonGeometry } from './mapGeometry.ts';
import { playFrom } from './mapLife.ts';

/** Tilesets the ground needs (load with `tilesets`). 1 summer grass, 2 lush, 3 deep green, 4 dry olive. */
export const GROUND_TILESETS = [1, 2, 3, 4] as const;
type TilesetN = (typeof GROUND_TILESETS)[number];
const TERRAIN_SET: Record<string, TilesetN> = { plains: 1, forest: 3, mountain: 4, river: 2 };
/** Tile cells (column, row) in the 64 px tileset grid. */
const GRASS: Pt = [1, 1];
const CLIFF: Pt = [6, 4];
/** World units per 64 px pack tile (the sea uses the same scale). */
const TILE_WORLD = 32;
const MAX_TEXTURE = 2048;
const CLIFF_DROP = 13;
/** The bushy coast: one bump every this many world units. */
const BUMP_STEP = 7;
const BUMP_R = 5;

const FOAM_STEP = 28;
const FOAM_SCALE = 0.46;
const FOAM_INSET = 4;
const FOAM_FRAMES = 16;
/** Foam frames are 192 px with art only in the middle: cut each to this square so the quads stay small. */
const FOAM_CUT = 40;
const foamFrame = (i: number) => `cut${i}`;

export const WATER_ROCKS = ['ts:waterrock:1', 'ts:waterrock:2', 'ts:waterrock:3', 'ts:waterrock:4'];
const GLINT_KEY = 'season:glints';

type Ctx = CanvasRenderingContext2D;

function trace(ctx: Ctx, pts: readonly Pt[], dx = 0, dy = 0) {
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
  ctx.closePath();
}

/** Points every `step` world units along a closed polyline. */
function resample(pts: readonly Pt[], step: number): Pt[] {
  const out: Pt[] = [];
  let carry = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i] as Pt;
    const b = pts[(i + 1) % pts.length] as Pt;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let d = carry; d < len; d += step)
      out.push([a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len]);
    carry = (((carry - len) % step) + step) % step;
  }
  return out;
}

/**
 * Paint the land into one texture and return it as an image at depth 1, or null when the tilesets did not
 * load (the scene then keeps its flat drawn island).
 */
export function paintGround(
  scene: Phaser.Scene,
  geo: SeasonGeometry,
  regions: readonly MapViewRegion[],
): Phaser.GameObjects.Image | null {
  if (!scene.textures.exists(tilesetTexture(1))) return null;
  const res = Math.min(1, MAX_TEXTURE / geo.size);
  const px = Math.ceil(geo.size * res);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(res, res);

  const patterns = new Map<string, CanvasPattern | string>();
  const pattern = (set: TilesetN, [c, r]: Pt): CanvasPattern | string => {
    const key = `${set}:${c}:${r}`;
    const have = patterns.get(key);
    if (have) return have;
    const tex = scene.textures.exists(tilesetTexture(set)) ? tilesetTexture(set) : tilesetTexture(1);
    const tile = document.createElement('canvas');
    tile.width = tile.height = TILE;
    tile
      .getContext('2d')
      ?.drawImage(
        scene.textures.get(tex).getSourceImage() as CanvasImageSource,
        c * TILE,
        r * TILE,
        TILE,
        TILE,
        0,
        0,
        TILE,
        TILE,
      );
    const p = ctx.createPattern(tile, 'repeat');
    const made = p ?? `#${WORLD.grass.toString(16)}`;
    if (p) p.setTransform(new DOMMatrix().scale(TILE_WORLD / TILE));
    patterns.set(key, made);
    return made;
  };

  const coast = geo.coast;
  const [cx, cy] = geo.centre;
  // Bumps sit just outside the coast line, like the pack's rounded tile edges.
  const bumps = resample(coast, BUMP_STEP).map(([x, y]): Pt => {
    const d = Math.hypot(x - cx, y - cy) || 1;
    return [x + ((x - cx) / d) * 1.5, y + ((y - cy) / d) * 1.5];
  });
  const landPath = (r: number) => {
    ctx.beginPath();
    trace(ctx, coast);
    for (const [x, y] of bumps) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  };

  // The cliff below the land: a dark foot, then the pack's stone tile.
  ctx.fillStyle = '#2f4f4b';
  ctx.beginPath();
  trace(ctx, coast, 0, CLIFF_DROP + 4);
  ctx.fill();
  ctx.fillStyle = pattern(1, CLIFF);
  ctx.beginPath();
  trace(ctx, coast, 0, CLIFF_DROP);
  ctx.fill();
  // Dark rim of the grass, then the grass.
  ctx.fillStyle = '#2f4f4b';
  landPath(BUMP_R + 1.8);
  ctx.fill('nonzero');
  ctx.fillStyle = pattern(1, GRASS);
  landPath(BUMP_R);
  ctx.fill('nonzero');

  // Terrain from the ground: each region's cell in its own tileset colour, clipped to the land.
  ctx.save();
  landPath(BUMP_R);
  ctx.clip('nonzero');
  regions.forEach((r, i) => {
    const set = r.terrain ? TERRAIN_SET[r.terrain] : undefined;
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (!cell || cell.length < 3 || !centre) return;
    if (set && set !== 1) {
      ctx.fillStyle = pattern(set, GRASS);
      ctx.beginPath();
      trace(ctx, cell);
      ctx.fill();
    }
    if (r.terrain === 'river') paintRiver(ctx, centre, inner(cell, centre));
  });
  ctx.restore();

  const key = `season:ground:${geo.size}`;
  if (scene.textures.exists(key)) scene.textures.remove(key);
  scene.textures.addCanvas(key, canvas);
  return scene.add
    .image(0, 0, key)
    .setOrigin(0, 0)
    .setScale(1 / res)
    .setDepth(1);
}

/** Distance from the centre to the nearest cell edge (same idea as mapGeometry.innerRadius). */
function inner(cell: readonly Pt[], [cx, cy]: Pt) {
  let best = Infinity;
  for (let i = 0; i < cell.length; i++) {
    const a = cell[i] as Pt;
    const b = cell[(i + 1) % cell.length] as Pt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((cx - a[0]) * dx + (cy - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(a[0] + dx * t - cx, a[1] + dy * t - cy));
  }
  return best;
}

/** A stream across a river region: dark bank, pale foam edge, pack water. */
function paintRiver(ctx: Ctx, [cx, cy]: Pt, r: number) {
  const k = r * 0.95;
  const line: Pt[] = [
    [cx - k, cy + k * 0.35],
    [cx - k * 0.45, cy + k * 0.05],
    [cx, cy + k * 0.2],
    [cx + k * 0.4, cy - k * 0.1],
    [cx + k, cy - k * 0.4],
  ];
  const stroke = (w: number, colour: string) => {
    ctx.lineWidth = w;
    ctx.strokeStyle = colour;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  };
  stroke(19, '#2f4f4b');
  stroke(15, '#dcf8f0');
  stroke(10, '#47aba9');
}

/** The animated foam ring and the sea's slow life. */
export class SeaLife {
  private foam: Phaser.GameObjects.Image[] = [];
  private rocks: Phaser.GameObjects.Sprite[] = [];
  private glints: { img: Phaser.GameObjects.Image; x: number; phase: number }[] = [];
  private frame = -1;

  constructor(
    private readonly scene: Phaser.Scene,
    world: Phaser.GameObjects.Layer,
    geo: SeasonGeometry,
  ) {
    const [cx, cy] = geo.centre;
    if (scene.textures.exists(T_FOAM)) {
      const tex = scene.textures.get(T_FOAM);
      for (let i = 0; i < FOAM_FRAMES; i++)
        if (!tex.has(foamFrame(i)))
          tex.add(foamFrame(i), 0, i * 192 + FOAM_CUT, FOAM_CUT, 192 - 2 * FOAM_CUT, 192 - 2 * FOAM_CUT);
      resample(geo.coast, FOAM_STEP).forEach(([x, y], i) => {
        const d = Math.hypot(x - cx, y - cy) || 1;
        // The south coast has the cliff under it: the foam follows the cliff's foot there.
        const drop = CLIFF_DROP * Math.max(0, (y - cy) / d);
        const img = scene.add
          .image(
            x - ((x - cx) / d) * FOAM_INSET,
            y - ((y - cy) / d) * FOAM_INSET + drop,
            T_FOAM,
            foamFrame((i * 5) % FOAM_FRAMES),
          )
          .setScale(FOAM_SCALE)
          .setDepth(0.5)
          .setData('k', (i * 5) % FOAM_FRAMES);
        world.add(img);
        this.foam.push(img);
      });
    }
    if (!scene.textures.exists(GLINT_KEY)) {
      // A short pale wave dash with a fainter one under it.
      const g = scene.make.graphics({}, false);
      g.fillStyle(WORLD.foam, 0.8).fillRoundedRect(0, 0, 14, 2.5, 1.2);
      g.fillStyle(WORLD.foam, 0.4).fillRoundedRect(4, 4, 9, 2, 1);
      g.generateTexture(GLINT_KEY, 16, 8);
      g.destroy();
    }
    // Glints in a ring of sea around the island, placed by a fixed spiral (no randomness at run time).
    for (let k = 0; k < 48; k++) {
      const a = k * 2.399;
      const r = geo.coastAt(a) + 34 + ((k * 53) % 220);
      const x = cx + Math.cos(a) * r;
      const img = scene.add
        .image(x, cy + Math.sin(a) * r, GLINT_KEY)
        .setAlpha(0.55)
        .setDepth(0.2);
      world.add(img);
      this.glints.push({ img, x, phase: k * 1.3 });
    }
    // A few rocks in the shallows, fixed per map (no randomness at run time).
    const keys = WATER_ROCKS.filter((k) => scene.textures.exists(k));
    if (keys.length)
      for (let k = 0; k < 7; k++) {
        const a = k * 2.399 + 0.7;
        const r = geo.coastAt(a) + 46 + ((k * 37) % 70);
        const s = scene.add
          .sprite(cx + Math.cos(a) * r, cy + Math.sin(a) * r, keys[k % keys.length] as string, 0)
          .setScale(0.55)
          .setDepth(0.6);
        world.add(s);
        this.rocks.push(s);
      }
  }

  /** Start or stop the looping pieces (reduced motion stops them on their first frame). */
  setMotion(on: boolean) {
    for (const r of this.rocks) {
      if (on && this.scene.anims.exists(r.texture.key)) playFrom(r, r.texture.key, r.x);
      else r.stop().setFrame(0);
    }
    if (!on) for (const f of this.foam) f.setFrame(foamFrame(f.getData('k') as number));
  }

  /** Step the foam (10 fps, on-screen pieces only) and drift the glints. */
  tick(time: number, view: Phaser.Geom.Rectangle) {
    const pad = 60;
    const seen = (x: number, y: number) =>
      x > view.x - pad && x < view.right + pad && y > view.y - pad && y < view.bottom + pad;
    for (const g of this.glints) {
      if (!seen(g.x, g.img.y)) continue;
      const t = time / 4200 + g.phase;
      g.img.setX(g.x + Math.sin(t) * 7).setAlpha(0.3 + 0.3 * Math.max(0, Math.sin(t * 1.7)));
    }
    const frame = Math.floor(time / 100);
    if (frame === this.frame) return;
    this.frame = frame;
    for (const f of this.foam) {
      if (f.x < view.x - pad || f.x > view.right + pad || f.y < view.y - pad || f.y > view.bottom + pad)
        continue;
      f.setFrame(foamFrame(((f.getData('k') as number) + frame) % FOAM_FRAMES));
    }
  }
}
