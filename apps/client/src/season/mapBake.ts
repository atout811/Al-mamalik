/**
 * The season map's still vector layers (territory wash and fog, seams, borders, roads) drawn once into a texture.
 *
 * Phaser rebuilds a Graphics object from its command list on every frame: the territory fill alone was ~19k
 * commands, triangulated (earcut) again 60 times a second, and these few layers were ~85% of the map's frame
 * time. Here they are drawn into a texture that covers the screen plus a margin, at the screen's resolution or
 * slightly above it, and only that one image is drawn per frame. It is drawn again only when the layers change,
 * the view zooms past its resolution or pans past the margin.
 */
import Phaser from 'phaser';

const SCALE_STEP = 2;
const MIN_SCALE = 0.05;
const DEFAULT_MAX_TEX = 2048;
const MAX_TEX_CAP = 4096;
/** Texels per device pixel, at most: room to zoom in a little before drawing again. Memory grows with its square. */
const OVERSAMPLE = 1.25;
/** While a finger is zooming, the texture may be this soft before it is drawn again; at rest it is always sharp. */
const MOVING_SHARPNESS = 0.7;

export type MapBakeUpdateOpts = {
  /** The camera is moving: put off sharpening until it rests, unless the texture got too soft. */
  moving?: boolean;
  /** Defer upsample re-baking (`bucketZ > current bucketZ`) while a camera flight is in progress. */
  deferUpsample?: boolean;
  /** Destination zoom of an active camera flight, used to cover zoom-out bounds in a single bake. */
  targetZoom?: number | null;
  /** World square size (`[0..worldSize]`), clamping zoom-out bakes away from empty outer sea. */
  worldSize?: number;
};

/**
 * Quantize effective bake scale (`zoom * dpr`) into discrete buckets (`2x` ratio) so continuous zoom
 * flights and pinches only re-bake at wide tier boundaries instead of every frame.
 */
export function quantizeBakeScale(z: number): number {
  const safe = Math.max(MIN_SCALE, z);
  const exp = Math.ceil(Math.log(safe * 0.999) / Math.log(SCALE_STEP));
  return Math.pow(SCALE_STEP, exp);
}

/** Query WebGL `MAX_TEXTURE_SIZE`, safely bounded to `[512, 4096]` (defaults to `2048` if unavailable). */
export function maxBakeTextureSize(scene: Phaser.Scene): number {
  const renderer = scene.renderer as
    { gl?: { MAX_TEXTURE_SIZE: number; getParameter: (p: number) => unknown } } | undefined;
  const gl = renderer?.gl;
  if (gl && typeof gl.getParameter === 'function') {
    const raw = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
      return Math.min(MAX_TEX_CAP, Math.max(512, Math.floor(raw)));
    }
  }
  return DEFAULT_MAX_TEX;
}

type Area = {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Texels per world unit. */
  z: number;
  bucketZ: number;
  /** Device pixels per world unit it was drawn for. */
  forZ: number;
};

export class MapBake {
  private readonly groups = new Map<string, Phaser.GameObjects.Graphics[]>();
  private rt: Phaser.GameObjects.RenderTexture | null = null;
  private area: Area | null = null;
  private dirty = true;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly layer: Phaser.GameObjects.Layer,
    private readonly depth: number,
    /** Extra room on every side, as a share of the visible width and height. */
    private readonly margin = 0.25,
  ) {
    scene.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.destroy());
  }

  /** A Graphics that never joins the display list: it is only ever drawn into the bake. */
  make(depth: number): Phaser.GameObjects.Graphics {
    return this.scene.make.graphics({}, false).setDepth(depth);
  }

  /** Replace a named set of layers (the old ones are destroyed). Hidden layers (`visible = false`) are skipped. */
  set(name: string, list: Phaser.GameObjects.Graphics[]): void {
    for (const g of this.groups.get(name) ?? []) if (!list.includes(g)) g.destroy();
    this.groups.set(name, list);
    this.dirty = true;
  }

  /** Something in the layers changed (a visibility switch): draw again before the next frame. */
  invalidate(): void {
    this.dirty = true;
  }

  /**
   * Call once per frame after the camera moved: centre (world px), zoom (world → CSS px), the view in CSS px and
   * the device pixel ratio the camera multiplies in.
   */
  update(
    cx: number,
    cy: number,
    zoom: number,
    viewW: number,
    viewH: number,
    dpr: number,
    opts?: MapBakeUpdateOpts,
  ): void {
    if (zoom <= 0 || viewW <= 0 || viewH <= 0 || dpr <= 0) return;
    const z = zoom * dpr;
    const bucketZ = quantizeBakeScale(z);
    const targetZoom = opts?.targetZoom ?? null;
    const deferUpsample = opts?.deferUpsample ?? false;
    const worldSize = opts?.worldSize;
    const halfW = viewW / (2 * zoom);
    const halfH = viewH / (2 * zoom);
    const hasWorld = typeof worldSize === 'number' && worldSize > 0;
    const visMinX = hasWorld ? Math.max(0, cx - halfW) : cx - halfW;
    const visMinY = hasWorld ? Math.max(0, cy - halfH) : cy - halfH;
    const visMaxX = hasWorld ? Math.min(worldSize, cx + halfW) : cx + halfW;
    const visMaxY = hasWorld ? Math.min(worldSize, cy + halfH) : cy + halfH;
    if (visMaxX <= visMinX || visMaxY <= visMinY) return;

    const a = this.area;
    const inside = !!a && visMinX >= a.x && visMinY >= a.y && visMaxX <= a.x + a.w && visMaxY <= a.y + a.h;
    if (inside && !this.dirty) {
      // `forZ`: a texture held back by the GPU's size limit is not drawn again at the same zoom.
      const soft = z > a.forZ * 1.02 && a.z < z * (opts?.moving ? MOVING_SHARPNESS : 0.999);
      if (a.bucketZ === bucketZ && !soft) return;
      if (deferUpsample && (soft || bucketZ > a.bucketZ)) return;
      if (targetZoom !== null && targetZoom < zoom) return;
    }

    const zoomOut = targetZoom !== null && targetZoom > 0 && targetZoom < zoom;
    const boundsZoom = zoomOut ? targetZoom : zoom;
    const chosenBucketZ =
      targetZoom !== null && targetZoom > 0 ? quantizeBakeScale(targetZoom * dpr) : bucketZ;
    const bHalfW = viewW / (2 * boundsZoom);
    const bHalfH = viewH / (2 * boundsZoom);
    let bx0 = Math.min(visMinX, cx - bHalfW * (1 + 2 * this.margin));
    let by0 = Math.min(visMinY, cy - bHalfH * (1 + 2 * this.margin));
    let bx1 = Math.max(visMaxX, cx + bHalfW * (1 + 2 * this.margin));
    let by1 = Math.max(visMaxY, cy + bHalfH * (1 + 2 * this.margin));
    if (hasWorld) {
      bx0 = Math.max(0, bx0);
      by0 = Math.max(0, by0);
      bx1 = Math.min(worldSize, bx1);
      by1 = Math.min(worldSize, by1);
    }
    const w = Math.max(1, bx1 - bx0);
    const h = Math.max(1, by1 - by0);
    const maxTex = maxBakeTextureSize(this.scene);
    // Clamp backing dimensions to MAX_TEXTURE_SIZE while scaling bakeZ proportionally so world coverage (w, h) never clips.
    const forZ = boundsZoom * dpr;
    const bakeZ = Math.min(chosenBucketZ, forZ * OVERSAMPLE, (maxTex - 1) / w, (maxTex - 1) / h);
    const pw = Math.max(1, Math.min(maxTex, Math.ceil(w * bakeZ)));
    const ph = Math.max(1, Math.min(maxTex, Math.ceil(h * bakeZ)));
    const x = Math.floor(bx0 * bakeZ) / bakeZ;
    const y = Math.floor(by0 * bakeZ) / bakeZ;
    this.area = { x, y, w: pw / bakeZ, h: ph / bakeZ, z: bakeZ, bucketZ: chosenBucketZ, forZ };
    this.dirty = false;
    this.draw(x, y, pw, ph, bakeZ);
  }

  private draw(x: number, y: number, pw: number, ph: number, z: number): void {
    let rt = this.rt;
    if (!rt) {
      // Phaser 4.2.1 allocates a texture at the creation size and never frees it: create tiny, then resize.
      rt = this.scene.make.renderTexture({ x, y, width: 2, height: 2 }, false);
      rt.setOrigin(0, 0).setDepth(this.depth);
      this.layer.add(rt);
      this.rt = rt;
    }
    if (rt.width !== pw || rt.height !== ph) rt.resize(pw, ph);
    rt.setPosition(x, y).setScale(1 / z);
    rt.camera.setOrigin(0, 0).setZoom(z).setScroll(x, y);
    rt.clear();
    const list = [...this.groups.values()]
      .flat()
      .filter((g) => g.visible)
      .sort((p, q) => p.depth - q.depth);
    if (list.length) rt.draw(list);
    rt.render();
  }

  destroy(): void {
    for (const list of this.groups.values()) for (const g of list) g.destroy();
    this.groups.clear();
    this.rt?.destroy();
    this.rt = null;
    this.area = null;
  }
}
