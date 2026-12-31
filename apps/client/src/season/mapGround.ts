/**
 * The season map's ground and sea, painted from our own biome textures:
 * - land: the biome of each region clipped to the coast, a bushy dark edge and a sandstone cliff below it;
 * - sea: an animated foam ring along the coast, small glints drifting on the water near the coast
 *   (a few dozen tiny images, not a full-screen layer, to keep fill cost low) and animated rocks in the shallows.
 *
 * The land is baked once into one canvas texture (one draw call, no per-frame cost). Foam frames are stepped
 * by hand ten times a second, only for the pieces on screen.
 */
import type Phaser from 'phaser';
import { createRng, type MapViewRegion } from '@mamalik/shared';
import { WORLD } from '../ui/kit/index.ts';
import { registerWaveFilters, WaterRippleController } from '../ui/shaders/waveShaders.ts';
import { T_FOAM } from '../ui/gameArt.ts';
import type { Coast, Pt, SeasonGeometry } from './mapGeometry.ts';
import { nearBridge, paintBridges } from './mapBridges.ts';
import { playFrom } from './mapLife.ts';
import { paintMountains, type Mountain } from './mapMountains.ts';
import { paintPeaks, planRidges } from './mapRidges.ts';
import { paintWoods, planWoods } from './mapWoods.ts';
import { paintRivers, type River } from './mapRivers.ts';

/** The ground's biomes: 1 oasis plains, 2 lush river/oasis, 3 enchanted grove, 4 desert/ruins, 5 sandstone highlands. */
const BIOMES = [1, 2, 3, 4, 5] as const;
type Biome = (typeof BIOMES)[number];
const BIOME_FILES: Record<Biome, string> = {
  1: '/assets/map/biomes/biome-plains.png',
  2: '/assets/map/biomes/biome-lush.png',
  3: '/assets/map/biomes/biome-forest.png',
  4: '/assets/map/biomes/biome-desert.png',
  5: '/assets/map/biomes/biome-mountain.png',
};
const biomeKey = (n: Biome): string => `arabian:biome:${n}`;

export function loadBiomes(scene: Phaser.Scene): void {
  const prev = scene.load.path;
  scene.load.setPath('');
  for (const n of BIOMES) {
    const key = biomeKey(n);
    if (!scene.textures.exists(key)) scene.load.image(key, BIOME_FILES[n]);
  }
  scene.load.setPath(prev);
}
const TERRAIN_BIOME: Record<string, Biome> = {
  plains: 1,
  great_citadel: 1,
  pasture: 2,
  river: 2,
  forest: 3,
  gold_mine: 4,
  ruins: 4,
  mountain: 5,
};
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
 * Paint the land into one texture and return it as an image at depth 1, or null when the biomes did not
 * load (the scene then keeps its flat drawn island). It comes in pieces: spread them over frames and nothing on the
 * screen stops; the last one gives the image.
 */
export function* groundPieces(
  scene: Phaser.Scene,
  geo: SeasonGeometry,
  regions: readonly MapViewRegion[],
  rivers: readonly River[] = [],
  mountains: readonly Mountain[] = [],
  walls: readonly (readonly [string, string])[] = [],
  roads: readonly (readonly [string, string])[] = [],
): Generator<undefined, Phaser.GameObjects.Image | null, undefined> {
  if (!scene.textures.exists(biomeKey(1))) return null;
  const res = Math.min(1, MAX_TEXTURE / geo.size);
  const px = Math.ceil(geo.size * res);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = px;
  // Painted on the CPU: on a phone the GPU is shared with the system UI, and a long queue there freezes both.
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(res, res);
  // The browser puts painting off until somebody looks at the picture: look after every piece, or all of it is
  // painted at once when the picture goes to the graphics card.
  const settle = () => void ctx.getImageData(0, 0, 1, 1);

  const patterns = new Map<Biome, CanvasPattern | string>();
  const pattern = (biome: Biome): CanvasPattern | string => {
    const have = patterns.get(biome);
    if (have) return have;
    const key = scene.textures.exists(biomeKey(biome)) ? biomeKey(biome) : biomeKey(1);
    const p = ctx.createPattern(scene.textures.get(key).getSourceImage() as CanvasImageSource, 'repeat');
    p?.setTransform(new DOMMatrix().scale(0.85));
    const made = p ?? `#${WORLD.grass.toString(16)}`;
    patterns.set(biome, made);
    return made;
  };

  // Bumps sit just outside the coast line.
  const bumps = geo.coasts.flatMap(({ line, centre: [cx, cy] }) =>
    resample(line, BUMP_STEP).map(([x, y]): Pt => {
      const d = Math.hypot(x - cx, y - cy) || 1;
      return [x + ((x - cx) / d) * 1.5, y + ((y - cy) / d) * 1.5];
    }),
  );
  const traceCoasts = (dy = 0) => {
    for (const { line } of geo.coasts) trace(ctx, line, 0, dy);
  };
  const landPath = (r: number) => {
    ctx.beginPath();
    traceCoasts();
    for (const [x, y] of bumps) {
      ctx.moveTo(x + r, y);
      ctx.arc(x, y, r, 0, Math.PI * 2);
    }
  };

  if (geo.kingdoms) {
    // Shallows: pale turquoise that deepens away from the shore, wide in the bays.
    ctx.save();
    ctx.lineJoin = 'round';
    for (const [w, a] of [
      [120, 0.07],
      [84, 0.1],
      [52, 0.14],
      [28, 0.2],
    ] as const) {
      ctx.strokeStyle = `rgba(150, 226, 208, ${a})`;
      ctx.lineWidth = w;
      ctx.beginPath();
      traceCoasts(6);
      ctx.stroke();
      yield settle();
    }
    ctx.restore();
  }

  // The cliff below the land: a dark sandstone foot, then warm terracotta cliffs.
  ctx.fillStyle = '#4a2c1a';
  ctx.beginPath();
  traceCoasts(CLIFF_DROP + 4);
  ctx.fill();
  ctx.fillStyle = '#8f5633';
  ctx.beginPath();
  traceCoasts(CLIFF_DROP);
  ctx.fill();
  // Dark rim of the land, then the sunlit oasis ground.
  ctx.fillStyle = '#3a2210';
  landPath(BUMP_R + 1.8);
  ctx.fill('nonzero');
  ctx.fillStyle = pattern(1);
  landPath(BUMP_R);
  ctx.fill('nonzero');

  yield settle();

  // Terrain from the ground: organic feathered biome transitions (no hard straight Voronoi seams).
  const organicTrace = (pts: readonly Pt[], seedStr: string) => {
    const r = createRng(`bio:${seedStr}`);
    const out: Pt[] = [];
    for (let k = 0; k < pts.length; k++) {
      const a = pts[k] as Pt;
      const b = pts[(k + 1) % pts.length] as Pt;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const steps = Math.max(2, Math.min(6, Math.round(len / 28)));
      for (let s = 0; s < steps; s++) {
        const t = s / steps;
        const wob = s === 0 ? 0 : (r.next() - 0.5) * Math.min(18, len * 0.16);
        out.push([a[0] + dx * t + nx * wob, a[1] + dy * t + ny * wob]);
      }
    }
    trace(ctx, out);
  };

  ctx.save();
  landPath(BUMP_R);
  ctx.clip('nonzero');
  /**
   * The garden's terrain colours melt into each other over a wide band. Blurred by drawing each colour's lands small and
   * stretching them: one pass for a colour instead of a blur filter for a region, and it works where canvas has none.
   */
  const paintGardenTerrain = function* (): Generator<undefined, void, undefined> {
    const sheet = (n: number) => {
      const c = document.createElement('canvas');
      c.width = c.height = n;
      const g = c.getContext('2d', { willReadFrequently: true }) as Ctx;
      g.imageSmoothingQuality = 'high';
      return g;
    };
    const layer = sheet(px);
    for (const set of [2, 4, 5] as const) {
      const small = sheet(Math.ceil(px / 16));
      small.scale(small.canvas.width / geo.size, small.canvas.width / geo.size);
      small.beginPath();
      let any = false;
      for (const [i, r] of regions.entries()) {
        const found = r.terrain ? TERRAIN_BIOME[r.terrain] : undefined;
        // A garden wood stands on lush grass, not on the grove's dark floor.
        if ((found === 3 ? 2 : found) !== set) continue;
        any = true;
        trace(small, geo.cells[i] ?? []);
      }
      if (!any) continue;
      small.fill();
      layer.globalCompositeOperation = 'copy';
      let mask = small;
      for (const n of [Math.ceil(px / 32), Math.ceil(px / 16), Math.ceil(px / 4)]) {
        const next = sheet(n);
        next.drawImage(mask.canvas, 0, 0, n, n);
        mask = next;
      }
      layer.setTransform(1, 0, 0, 1, 0, 0);
      layer.drawImage(mask.canvas, 0, 0, px, px);
      yield settle();
      layer.globalCompositeOperation = 'source-in';
      layer.scale(res, res);
      layer.fillStyle = pattern(set);
      layer.fillRect(0, 0, geo.size, geo.size);
      ctx.save();
      ctx.globalAlpha = set === 5 ? 0.5 : 0.95;
      ctx.drawImage(layer.canvas, 0, 0, geo.size, geo.size);
      ctx.restore();
      yield settle();
    }
  };
  const paintRegion = (r: MapViewRegion, i: number) => {
    const terrain = r.terrain as string | null;
    const set = terrain ? TERRAIN_BIOME[terrain] : undefined;
    const cell = geo.cells[i];
    const centre = geo.centres[i];
    if (!cell || cell.length < 3 || !centre) return;
    if (set && set !== 1 && !geo.garden) {
      const fill = pattern(set);
      ctx.save();
      // Soft feathered edge pass so adjacent biomes blend organically like the Gate 0 mockup
      if ('filter' in ctx) {
        ctx.filter = 'blur(8px)';
        ctx.fillStyle = fill;
        ctx.beginPath();
        organicTrace(cell, r.id);
        ctx.fill();
        ctx.filter = 'none';
      }
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.78;
      ctx.beginPath();
      organicTrace(cell, r.id);
      ctx.fill();
      ctx.restore();
    }
    const radius = inner(cell, centre);
    // Non-repeating sunlit macro variation washes so large regions never look like flat wallpaper
    const mr = createRng(`macro:${r.id}`);
    for (let w = 0; w < 3; w++) {
      const ang = mr.next() * Math.PI * 2;
      const dist = radius * (0.15 + mr.next() * 0.55);
      const wx = centre[0] + Math.cos(ang) * dist;
      const wy = centre[1] + Math.sin(ang) * dist;
      const rad = radius * (0.35 + mr.next() * 0.4);
      const grad = ctx.createRadialGradient(wx, wy, 2, wx, wy, rad);
      const warm = w % 2 === 0;
      grad.addColorStop(0, warm ? 'rgba(255, 232, 160, 0.13)' : 'rgba(62, 118, 52, 0.10)');
      grad.addColorStop(1, 'rgba(255, 232, 160, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(wx, wy, rad, 0, Math.PI * 2);
      ctx.fill();
    }

    if (terrain === 'plains' || terrain === 'gold_mine' || terrain === 'ruins') {
      paintSandPatches(ctx, cell, centre, radius, r.id);
    } else if (terrain === 'great_citadel') {
      paintCitadelCourtyard(ctx, centre, radius);
    }
    paintMeadowDetails(ctx, cell, centre, radius, terrain ?? 'plains', r.id);
    if (r.isCapital && terrain !== 'great_citadel') {
      paintCapitalCourtyard(ctx, centre, radius);
    }
  };
  if (geo.garden) yield* paintGardenTerrain();
  for (const [i, r] of regions.entries()) {
    paintRegion(r, i);
    yield settle();
  }
  if (geo.garden) {
    // A bright, sunny garden: every green a little lighter and warmer.
    ctx.save();
    ctx.globalCompositeOperation = 'soft-light';
    ctx.fillStyle = 'rgba(214, 255, 96, 0.62)';
    ctx.fillRect(0, 0, geo.size, geo.size);
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = 'rgba(90, 120, 20, 0.16)';
    ctx.fillRect(0, 0, geo.size, geo.size);
    ctx.restore();
    yield settle();
  }
  // Soft sunlit coastal rim along the island's edge for depth.
  ctx.strokeStyle = 'rgba(232, 218, 168, 0.26)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  traceCoasts();
  ctx.stroke();
  // After the rim, so a river's mouth opens cleanly into the sea.
  paintRivers(ctx, geo, rivers);
  yield settle();
  if (geo.garden) {
    // Its trees and rocks are pictures that stand on the ground (`gardenPlan.ts`).
  } else if (geo.kingdoms) {
    paintWoods(ctx, planWoods(geo, regions, roads));
    yield settle();
    const ridges = planRidges(geo, regions, walls);
    paintPeaks(
      ctx,
      [...mountains.flatMap((m) => m.peaks), ...ridges].sort((a, b) => a.y - b.y),
    );
  } else paintMountains(ctx, geo, mountains);
  ctx.restore();
  if (geo.bridges) paintBridges(ctx, geo.bridges, !!geo.garden);
  yield settle();

  const key = `season:ground:${geo.size}`;
  if (scene.textures.exists(key)) scene.textures.remove(key);
  // As a plain image: `addCanvas` would also keep a second full copy of the pixels in memory.
  scene.textures.addImage(key, canvas as unknown as HTMLImageElement);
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

/** Subtle sunlit warm earth clearings inside arid/plains regions, using soft radial blends (no hard ovals). */
function paintSandPatches(ctx: Ctx, cell: readonly Pt[], [cx, cy]: Pt, r: number, regionId: string) {
  const rng = createRng(`${regionId}:sand`);
  ctx.save();
  ctx.beginPath();
  trace(ctx, cell);
  ctx.clip();
  const count = 3;
  for (let k = 0; k < count; k++) {
    const a = (k * 2.1 + rng.next() * 0.9) % (Math.PI * 2);
    const dist = r * (0.4 + rng.next() * 0.34);
    const px = cx + Math.cos(a) * dist;
    const py = cy + Math.sin(a) * dist;
    const rad = Math.max(12, r * (0.28 + rng.next() * 0.16));
    const grad = ctx.createRadialGradient(px, py, 2, px, py, rad);
    grad.addColorStop(0, k % 2 === 0 ? 'rgba(226, 203, 148, 0.34)' : 'rgba(204, 178, 120, 0.28)');
    grad.addColorStop(1, 'rgba(226, 203, 148, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Grounded warm limestone & packed-earth courtyard beneath every capital castle. */
function paintCapitalCourtyard(ctx: Ctx, [cx, cy]: Pt, r: number) {
  const rx = Math.max(30, Math.min(44, r * 0.52));
  const ry = rx * 0.68;
  ctx.save();
  // Soft packed-earth apron fading into grass
  const apron = ctx.createRadialGradient(cx, cy + 4, rx * 0.45, cx, cy + 4, rx * 1.28);
  apron.addColorStop(0, 'rgba(184, 152, 102, 0.46)');
  apron.addColorStop(0.7, 'rgba(184, 152, 102, 0.22)');
  apron.addColorStop(1, 'rgba(184, 152, 102, 0)');
  ctx.fillStyle = apron;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 4, rx * 1.28, ry * 1.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Warm stone plaza core
  ctx.fillStyle = 'rgba(217, 194, 144, 0.72)';
  ctx.strokeStyle = 'rgba(104, 72, 42, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(cx, cy + 4, rx * 0.86, ry * 0.84, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Subtle inner paving highlight
  ctx.fillStyle = 'rgba(236, 222, 180, 0.48)';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, rx * 0.62, ry * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Subtle hand-crafted grass tufts & tiny meadow wildflowers baked into the land (zero per-frame cost). */
function paintMeadowDetails(
  ctx: Ctx,
  cell: readonly Pt[],
  [cx, cy]: Pt,
  r: number,
  terrain: string,
  regionId: string,
) {
  if (terrain === 'mountain' || terrain === 'great_citadel') return;
  const rng = createRng(`${regionId}:meadow`);
  ctx.save();
  ctx.beginPath();
  trace(ctx, cell);
  ctx.clip();
  const tufts = terrain === 'forest' ? 10 : 7;
  ctx.strokeStyle = terrain === 'forest' ? 'rgba(38, 72, 34, 0.34)' : 'rgba(64, 104, 38, 0.32)';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  for (let k = 0; k < tufts; k++) {
    const a = rng.next() * Math.PI * 2;
    const d = r * (0.28 + rng.next() * 0.62);
    const x = cx + Math.cos(a) * d;
    const y = cy + Math.sin(a) * d;
    ctx.beginPath();
    ctx.moveTo(x - 2.5, y);
    ctx.lineTo(x - 4, y - 3.5);
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 4.5);
    ctx.moveTo(x + 2.5, y);
    ctx.lineTo(x + 4, y - 3);
    ctx.stroke();
  }
  if (terrain === 'plains' || terrain === 'pasture' || terrain === 'river') {
    for (let k = 0; k < 5; k++) {
      const a = rng.next() * Math.PI * 2;
      const d = r * (0.34 + rng.next() * 0.54);
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d;
      ctx.fillStyle = k % 2 === 0 ? 'rgba(255, 244, 196, 0.65)' : 'rgba(255, 214, 92, 0.55)';
      ctx.fillRect(x, y, 2, 2);
    }
  }
  ctx.restore();
}

/** Warm sandstone courtyard plaza beneath the Great Citadel. */
function paintCitadelCourtyard(ctx: Ctx, [cx, cy]: Pt, r: number) {
  const plazaR = Math.max(26, Math.min(46, r * 0.55));
  ctx.save();
  ctx.fillStyle = '#3a2210';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 4, plazaR + 2, plazaR * 0.72 + 2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#d9c08a';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 4, plazaR, plazaR * 0.7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.clip();
  ctx.fillStyle = '#e8d9a8';
  ctx.beginPath();
  ctx.ellipse(cx, cy + 2, plazaR * 0.78, plazaR * 0.52, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = 'rgba(138, 90, 58, 0.42)';
  ctx.lineWidth = 1.2;
  for (let gx = cx - plazaR; gx <= cx + plazaR; gx += 12) {
    ctx.beginPath();
    ctx.moveTo(gx, cy - plazaR);
    ctx.lineTo(gx, cy + plazaR);
    ctx.stroke();
  }
  for (let gy = cy - plazaR; gy <= cy + plazaR; gy += 10) {
    ctx.beginPath();
    ctx.moveTo(cx - plazaR, gy);
    ctx.lineTo(cx + plazaR, gy);
    ctx.stroke();
  }
  ctx.restore();
}

/** The animated foam ring and the sea's slow life (plus WebGL water ripple shader on the sea tile). */
/** A point `out` units off the coast at heading `a`; the k-th one takes its turn round the islands. */
function offshore(geo: SeasonGeometry, k: number, a: number, out: number): Pt {
  if (!geo.bridges) {
    const r = geo.coastAt(a) + out;
    return [geo.centre[0] + Math.cos(a) * r, geo.centre[1] + Math.sin(a) * r];
  }
  const { line, centre, inward } = geo.coasts[k % geo.coasts.length] as Coast;
  const [x, y] = line[Math.floor((((a / (2 * Math.PI)) % 1) + 1) * line.length) % line.length] as Pt;
  const d = Math.hypot(x - centre[0], y - centre[1]) || 1;
  const by = inward ? -out : out;
  return [x + ((x - centre[0]) / d) * by, y + ((y - centre[1]) / d) * by];
}

export class SeaLife {
  private foam: Phaser.GameObjects.Image[] = [];
  private rocks: Phaser.GameObjects.Sprite[] = [];
  private glints: { img: Phaser.GameObjects.Image; x: number; phase: number }[] = [];
  private rippleCtrl: WaterRippleController | null = null;
  private frame = -1;
  private motionOn = true;
  private rippleOn = true;
  private paused = false;

  constructor(
    private readonly scene: Phaser.Scene,
    world: Phaser.GameObjects.Layer,
    geo: SeasonGeometry,
    seaTile?: Phaser.GameObjects.TileSprite | null,
  ) {
    if (seaTile && registerWaveFilters(scene)) {
      seaTile.enableFilters();
      seaTile.setFiltersFocusContext(true);
      const ctrl = new WaterRippleController(scene.cameras.main, {
        amplitude: 0.0024,
        frequency: this.viewportFrequency(),
        speed: 2.0,
        reduced: false,
      });
      seaTile.filters?.internal.add(ctrl);
      this.rippleCtrl = ctrl;
    }
    if (scene.textures.exists(T_FOAM)) {
      const tex = scene.textures.get(T_FOAM);
      for (let i = 0; i < FOAM_FRAMES; i++)
        if (!tex.has(foamFrame(i)))
          tex.add(foamFrame(i), 0, i * 192 + FOAM_CUT, FOAM_CUT, 192 - 2 * FOAM_CUT, 192 - 2 * FOAM_CUT);
      const shores = geo.coasts.flatMap(({ line, centre }) =>
        resample(line, FOAM_STEP).map(([x, y]) => ({ x, y, centre })),
      );
      shores.forEach(({ x, y, centre: [cx, cy] }, i) => {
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
      const [x, y] = offshore(geo, k, k * 2.399, 34 + ((k * 53) % 220));
      if (geo.bridges && geo.regionAt(x, y) !== null) continue;
      const img = scene.add.image(x, y, GLINT_KEY).setAlpha(0.55).setDepth(0.2);
      world.add(img);
      this.glints.push({ img, x, phase: k * 1.3 });
    }
    // Coastal rocks in the shallows across all 4 variants, fixed per map (no randomness at run time).
    const keys = WATER_ROCKS.filter((k) => scene.textures.exists(k));
    if (keys.length)
      for (let k = 0; k < 10; k++) {
        const [x, y] = offshore(geo, k, k * 2.399 + 0.7, 42 + ((k * 37) % 74));
        // Between islands the water is narrow: no rock on land or under a bridge.
        if (geo.bridges && (geo.regionAt(x, y) !== null || nearBridge(geo.bridges, [x, y]))) continue;
        const s = scene.add
          .sprite(x, y, keys[k % keys.length] as string, 0)
          .setScale(0.55)
          .setDepth(0.6);
        world.add(s);
        this.rocks.push(s);
      }
  }

  private viewportFrequency(): number {
    const w = this.scene.cameras?.main?.width || this.scene.scale?.width || 390;
    return Math.max(18, Math.min(46, Math.round(w / 11)));
  }

  /** Start or stop the looping pieces (reduced motion stops them on their first frame). */
  setMotion(on: boolean) {
    this.motionOn = on;
    this.applyMotion();
  }

  /** The ripple redraws the whole screen; it can rest while something else needs the phone. */
  setRipple(on: boolean) {
    if (this.rippleOn === on) return;
    this.rippleOn = on;
    this.applyMotion();
  }

  /** Pause or resume ambient sea animations without resetting frames when idle-settling. */
  setAmbientPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    this.applyMotion();
  }

  private applyMotion() {
    const active = this.motionOn && !this.paused;
    if (this.rippleCtrl) {
      this.rippleCtrl.reduced = !this.motionOn;
      this.rippleCtrl.active = active && this.rippleOn;
    }
    for (const r of this.rocks) {
      if (!this.motionOn) {
        r.stop().setFrame(0);
      } else if (this.paused) {
        if (r.anims?.isPlaying) r.anims.pause();
      } else if (r.anims?.isPaused) {
        r.anims.resume();
      } else if (!r.anims?.isPlaying && this.scene.anims.exists(r.texture.key)) {
        playFrom(r, r.texture.key, r.x);
      }
    }
    if (!this.motionOn) for (const f of this.foam) f.setFrame(foamFrame(f.getData('k') as number));
  }

  /** Step the foam (10 fps, on-screen pieces only), drift the glints, and advance the water shader. */
  tick(time: number, view: Phaser.Geom.Rectangle) {
    if (!this.motionOn || this.paused) return;
    if (this.rippleCtrl && this.rippleCtrl.active && !this.rippleCtrl.reduced) {
      this.rippleCtrl.time = time / 1000;
      this.rippleCtrl.frequency = this.viewportFrequency();
    }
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
