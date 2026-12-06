/**
 * Arena lighting, mood grading, torch pools, and wave shader wiring (Phaser 4.2.1).
 * - Grading (`ColorMatrix` + `Vignette`) is applied ONLY to the world camera (`cameras.main`), never HUD/UI cameras.
 * - Canvas fallback uses a subtle world-only wash rectangle at `DEPTH_UI - 3`.
 * - Wave shaders (`FilterWaterRipple`, `FilterWindSway`) attach ONLY to bounded `Image`/`Sprite` targets with
 *   explicit FBO focus context / edge padding, and freeze cleanly when `reduced === true`.
 */
import Phaser from 'phaser';
import { toLocal } from '@mamalik/shared';
import { WaterRippleController, WindSwayController, registerWaveFilters } from '../ui/shaders/waveShaders.ts';

export type BattleMood = 'day' | 'dusk' | 'night';

const DEPTH_WORLD_WASH = 7997; // DEPTH_UI (8000) - 3: strictly below HUD camera split (DEPTH_UI - 2)
const TORCH_POOL_KEY = 'mm:fx:torchpool';
const RIVER_RIPPLE_KEY = 'mm:arena:riverripple';

/**
 * Cool-moonlight 5×4 ColorMatrix for `'night'` (21:00 daily clash):
 * ~0.76 brightness, -0.22 saturation, subtle `#2f4f4b` slate-blue balance (never `.night()` green or `0.03` blackout).
 */
export const NIGHT_COLOR_MATRIX: readonly number[] = [
  0.571, 0.049, 0.049, 0, 0, 0.053, 0.616, 0.053, 0, 0, 0.06, 0.06, 0.7, 0, 6, 0, 0, 0, 1, 0,
];

/** Pure battle mood resolver using `Africa/Cairo` wall-clock hour of `foughtAt` or explicit `override`. */
export function resolveBattleMood(foughtAt?: number | null, override?: BattleMood | null): BattleMood {
  if (override === 'day' || override === 'dusk' || override === 'night') return override;
  if (!foughtAt || foughtAt <= 0 || !Number.isFinite(foughtAt)) return 'day';
  const { hour } = toLocal(foughtAt);
  if (hour >= 17 && hour < 20) return 'dusk';
  if (hour >= 20 || hour < 5) return 'night';
  return 'day';
}

function isWebGLScene(scene: Phaser.Scene): boolean {
  const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
  const webglType = Phaser.WEBGL ?? 2;
  return Boolean(renderer && renderer.type === webglType && renderer.gl);
}

function ensureTorchPoolTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(TORCH_POOL_KEY)) return TORCH_POOL_KEY;
  if (typeof document !== 'undefined' && typeof scene.textures.addCanvas === 'function') {
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
      grad.addColorStop(0, 'rgba(255, 210, 120, 1)');
      grad.addColorStop(0.45, 'rgba(255, 170, 68, 0.55)');
      grad.addColorStop(1, 'rgba(255, 170, 68, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);
      scene.textures.addCanvas(TORCH_POOL_KEY, canvas);
      return TORCH_POOL_KEY;
    }
  }
  const g = scene.add.graphics();
  g.fillStyle(0xffaa44, 0.25).fillCircle(32, 32, 30);
  g.fillStyle(0xffcc66, 0.45).fillCircle(32, 32, 18);
  g.fillStyle(0xffe099, 0.7).fillCircle(32, 32, 8);
  g.generateTexture(TORCH_POOL_KEY, 64, 64);
  g.destroy();
  return TORCH_POOL_KEY;
}

function ensureRiverRippleTexture(scene: Phaser.Scene): string {
  if (scene.textures.exists(RIVER_RIPPLE_KEY)) return RIVER_RIPPLE_KEY;
  const g = scene.add.graphics();
  g.fillStyle(0x47aba9, 0.28).fillRect(0, 0, 48, 128);
  for (let y = 6; y < 126; y += 14) {
    const x = 6 + ((y * 7) % 18);
    g.fillStyle(0xdcf8f0, 0.45).fillRect(x, y, 12, 2);
    g.fillStyle(0x70c2b6, 0.55).fillRect(48 - x - 10, y + 6, 10, 2);
  }
  g.generateTexture(RIVER_RIPPLE_KEY, 48, 128);
  g.destroy();
  return RIVER_RIPPLE_KEY;
}

interface TorchEntry {
  readonly pool: Phaser.GameObjects.Image;
  readonly tween?: Phaser.Tweens.Tween;
  broken: boolean;
}

export class ArenaAtmosphere {
  private readonly isWebGL: boolean;
  private cameraFilters: Phaser.Filters.Controller[] = [];
  private washRect: Phaser.GameObjects.Rectangle | undefined;
  private pieceTorches = new Map<number, TorchEntry>();
  private extraPools: TorchEntry[] = [];
  private rippleControllers: WaterRippleController[] = [];
  private swayControllers: WindSwayController[] = [];
  private waveNodes: Phaser.GameObjects.Image[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    readonly mood: BattleMood,
    private readonly reduced: boolean,
  ) {
    this.isWebGL = isWebGLScene(scene);
    if (this.isWebGL && !reduced) {
      registerWaveFilters(scene);
    }
  }

  /**
   * Applies mood color grading & vignette ONLY to `scene.cameras.main` (never `uiCam` / `hudCamera`).
   * On Canvas fallback, adds a subtle world-only wash rectangle at `DEPTH_UI - 3`.
   */
  applyCameraGrading(worldW = 640, worldH = 960): void {
    const cam = this.scene.cameras.main;
    if (!cam) return;

    if (this.isWebGL && cam.filters) {
      const cm = cam.filters.internal.addColorMatrix();
      if (this.mood === 'day') {
        cm.colorMatrix.brightness(1.03).saturate(0.06, true);
      } else if (this.mood === 'dusk') {
        cm.colorMatrix.sepia(false);
        cm.colorMatrix.alpha = 0.22;
      } else {
        cm.colorMatrix.set([...NIGHT_COLOR_MATRIX]);
      }
      this.cameraFilters.push(cm);

      const vignetteCfg =
        this.mood === 'day'
          ? { radius: 0.78, strength: 0.14, color: 0x2b2118 }
          : this.mood === 'dusk'
            ? { radius: 0.76, strength: 0.28, color: 0x2a1810 }
            : { radius: 0.74, strength: 0.4, color: 0x14201e };
      const vig = cam.filters.external.addVignette(
        0.5,
        0.5,
        vignetteCfg.radius,
        vignetteCfg.strength,
        vignetteCfg.color,
        Phaser.BlendModes.MULTIPLY,
      );
      this.cameraFilters.push(vig);
      return;
    }

    // Canvas fallback: subtle wash on world camera only (depth < DEPTH_UI - 2).
    if (this.mood === 'day') return;
    const color = this.mood === 'dusk' ? 0xff9a3c : 0x162438;
    const alpha = this.mood === 'dusk' ? 0.09 : 0.22;
    this.washRect = this.scene.add
      .rectangle(-worldW * 0.5, -worldH * 0.5, worldW * 2, worldH * 2, color, alpha)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setDepth(DEPTH_WORLD_WASH);
  }

  private torchAlpha(): number {
    return this.mood === 'day' ? 0.16 : this.mood === 'dusk' ? 0.28 : 0.38;
  }

  private createPool(x: number, y: number, radius: number, depth: number, seed: number): TorchEntry {
    const key = ensureTorchPoolTexture(this.scene);
    const baseAlpha = this.torchAlpha();
    const pool = this.scene.add
      .image(x, y, key)
      .setDisplaySize(radius * 2, radius * 1.45)
      .setAlpha(baseAlpha)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(depth);

    if (this.reduced) {
      return { pool, broken: false };
    }

    const tween = this.scene.tweens.add({
      targets: pool,
      alpha: { from: baseAlpha * 0.84, to: Math.min(0.55, baseAlpha * 1.15) },
      scaleX: { from: pool.scaleX * 0.96, to: pool.scaleX * 1.05 },
      scaleY: { from: pool.scaleY * 0.96, to: pool.scaleY * 1.05 },
      duration: 420 + (seed % 4) * 90,
      delay: (seed % 5) * 70,
      ease: 'Sine.easeInOut',
      yoyo: true,
      repeat: -1,
    });
    return { pool, tween, broken: false };
  }

  /** Attaches a warm radial glow pool to a fort piece torch (hidden automatically when the piece breaks). */
  addTorchPool(pieceId: number, x: number, y: number, depth: number, radius = 26): void {
    const entry = this.createPool(x, y, radius, depth, pieceId + 1);
    this.pieceTorches.set(pieceId, entry);
  }

  setPieceBroken(pieceId: number, broken: boolean): void {
    const entry = this.pieceTorches.get(pieceId);
    if (!entry) return;
    entry.broken = broken;
    entry.pool.setVisible(!broken);
  }

  /** Adds warm camp lanterns at left/right flank camps during dusk & night battles. */
  addCampLantern(x: number, y: number, depth = -7.2, seed = 1): void {
    if (this.mood === 'day') return;
    this.extraPools.push(this.createPool(x, y, 24, depth, seed + 11));
  }

  /**
   * Attaches a bounded water-ripple shader overlay onto a river column (`Image` with `setFiltersFocusContext(true)`).
   * Safe no-op on Canvas or when `reduced === true`.
   */
  attachRiverRipple(centerX: number, top: number, bottom: number, cellW: number): void {
    if (!this.isWebGL || this.reduced) return;
    const h = Math.max(16, bottom - top);
    const w = Math.max(12, cellW * 0.56);
    const key = ensureRiverRippleTexture(this.scene);
    const img = this.scene.add
      .image(centerX, (top + bottom) / 2, key)
      .setDisplaySize(w, h)
      .setAlpha(0.32)
      .setDepth(-8.9);
    img.enableFilters();
    img.setFiltersFocusContext(true);
    if (img.filters?.internal) {
      const ctrl = new WaterRippleController(this.scene.cameras.main, {
        amplitude: 0.004,
        frequency: 24,
        speed: 2.2,
        reduced: this.reduced,
      });
      img.filters.internal.add(ctrl);
      this.rippleControllers.push(ctrl);
    }
    this.waveNodes.push(img);
  }

  /**
   * Attaches `FilterWindSway` ONLY to a bounded `Image`/`Sprite` banner with `setPaddingOverride(-4, 0, 4, 0)`.
   * Safe no-op on Canvas or when `reduced === true`.
   */
  attachBannerSway(banner: Phaser.GameObjects.Image | Phaser.GameObjects.Sprite, phase = 0): void {
    if (!this.isWebGL || this.reduced) return;
    banner.enableFilters();
    if (!banner.filters?.internal) return;
    const ctrl = new WindSwayController(this.scene.cameras.main, {
      amplitude: 0.022,
      speed: 2.6,
      phase,
      reduced: this.reduced,
    });
    ctrl.setPaddingOverride(-4, 0, 4, 0);
    banner.filters.internal.add(ctrl);
    this.swayControllers.push(ctrl);
  }

  /** Advances wave shader uniforms each frame (frozen when `reduced === true`). */
  update(deltaMs: number): void {
    if (this.reduced) return;
    const dt = deltaMs / 1000;
    for (const r of this.rippleControllers) r.time += dt;
    for (const s of this.swayControllers) s.time += dt;
  }

  destroy(): void {
    const cam = this.scene.cameras?.main;
    for (const f of this.cameraFilters) {
      cam?.filters?.internal.remove(f);
      cam?.filters?.external.remove(f);
      f.destroy();
    }
    this.cameraFilters = [];
    this.washRect?.destroy();
    this.washRect = undefined;

    for (const entry of [...this.pieceTorches.values(), ...this.extraPools]) {
      entry.tween?.remove();
      entry.pool.destroy();
    }
    this.pieceTorches.clear();
    this.extraPools = [];

    for (const ctrl of [...this.rippleControllers, ...this.swayControllers]) {
      ctrl.destroy();
    }
    this.rippleControllers = [];
    this.swayControllers = [];

    for (const node of this.waveNodes) {
      node.filters?.internal.clear();
      node.destroy();
    }
    this.waveNodes = [];
  }
}
