/**
 * The season map's still vector layers (territory wash and fog, seams, borders, roads) drawn once into a texture.
 *
 * Phaser rebuilds a Graphics object from its command list on every frame: the territory fill alone was ~19k
 * commands, triangulated (earcut) again 60 times a second, and these few layers were ~85% of the map's frame
 * time. Here they are drawn at the camera's exact scale into a texture that covers the screen plus a margin,
 * and only that one image is drawn per frame. The picture is the same pixels as before (same zoom, no
 * resampling: one texel per device pixel). It is drawn again only when the layers change, the zoom changes
 * (a pinch or a flight costs what every frame used to) or the view pans past the margin.
 */
import Phaser from 'phaser';

const SCALE_STEP = 1.4;
const MIN_SCALE = 0.05;
const DEFAULT_MAX_TEX = 2048;
const MAX_TEX_CAP = 4096;

/**
 * Quantize effective bake scale (`zoom * dpr`) into discrete buckets (`<= 1.4x` ratio) so continuous zoom
 * flights and pinches only re-bake at tier boundaries instead of every frame.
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

type Area = { x: number; y: number; w: number; h: number; z: number; bucketZ: number };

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
  update(cx: number, cy: number, zoom: number, viewW: number, viewH: number, dpr: number): void {
    if (zoom <= 0 || viewW <= 0 || viewH <= 0 || dpr <= 0) return;
    const z = zoom * dpr;
    const bucketZ = quantizeBakeScale(z);
    const halfW = viewW / (2 * zoom);
    const halfH = viewH / (2 * zoom);
    const a = this.area;
    const inside =
      !!a &&
      a.bucketZ === bucketZ &&
      cx - halfW >= a.x &&
      cy - halfH >= a.y &&
      cx + halfW <= a.x + a.w &&
      cy + halfH <= a.y + a.h;
    if (inside && !this.dirty) return;
    const w = 2 * halfW * (1 + 2 * this.margin);
    const h = 2 * halfH * (1 + 2 * this.margin);
    const maxTex = maxBakeTextureSize(this.scene);
    // Clamp backing dimensions to MAX_TEXTURE_SIZE while scaling bakeZ proportionally so world coverage (w, h) never clips.
    const bakeZ = Math.min(bucketZ, (maxTex - 1) / w, (maxTex - 1) / h);
    const pw = Math.max(1, Math.min(maxTex, Math.ceil(w * bakeZ)));
    const ph = Math.max(1, Math.min(maxTex, Math.ceil(h * bakeZ)));
    const x = Math.floor((cx - w / 2) * bakeZ) / bakeZ;
    const y = Math.floor((cy - h / 2) * bakeZ) / bakeZ;
    this.area = { x, y, w: pw / bakeZ, h: ph / bakeZ, z: bakeZ, bucketZ };
    this.dirty = false;
    this.draw(x, y, pw, ph, bakeZ);
  }

  private draw(x: number, y: number, pw: number, ph: number, z: number): void {
    let rt = this.rt;
    if (!rt) {
      rt = this.scene.make.renderTexture({ x, y, width: pw, height: ph }, false);
      rt.setOrigin(0, 0).setDepth(this.depth);
      this.layer.add(rt);
      this.rt = rt;
    } else if (rt.width !== pw || rt.height !== ph) rt.resize(pw, ph);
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
