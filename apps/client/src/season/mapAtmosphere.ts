/**
 * World-map Cairo-time lighting, vignette, and torchlight pools (`M3`):
 * - `resolveMapMood(clock, nowMs, season)` classifies `'day' | 'dusk' | 'night'` from truce + Cairo/virtual hour.
 * - `MapAtmosphere` applies WebGL `ColorMatrix` + `Vignette` ONLY on `scene.cameras.main` (never `this.ui`!),
 *   falls back to an unzoomed HUD wash + vignette at `hud` index `0` on Canvas/headless, and spawns warm
 *   additive torch light pools + `fire2` braziers at capital gates & watchtowers during `dusk` / `night`.
 */
import Phaser from 'phaser';
import { GAME_TIME_ZONE, toLocal, truceAt, type SeasonClock } from '@mamalik/shared';
import { fxKey } from '../ui/tsAssets.ts';
import { playFrom } from './mapLife.ts';

export type MapMood = 'day' | 'dusk' | 'night';

export interface TorchAnchor {
  readonly x: number;
  readonly y: number;
  readonly kind: 'capital' | 'watchtower';
}

export interface MapAtmosphereHost {
  readonly scene: Phaser.Scene;
  readonly world: Phaser.GameObjects.Layer;
  readonly hud: Phaser.GameObjects.Layer;
  readonly viewSize: () => { w: number; h: number };
  readonly reduced: () => boolean;
}

const TORCH_POOL_KEY = 'mm:torch:pool';
const FALLBACK_VIGNETTE_KEY = 'season:vignette';

/** Cool moonlight 5×4 color-balance multiplier layered over `brightness(0.76).saturate(-0.22, true)`. */
export const NIGHT_MOON_TINT_MATRIX: readonly number[] = [
  0.86, 0, 0, 0, 0, 0, 0.96, 0, 0, 4, 0, 0, 1.08, 0, 12, 0, 0, 0, 1, 0,
];

function localCairoHour(clock: SeasonClock, nowMs: number, season?: { startsAt?: number }): number {
  if (clock.speed > 1 && season?.startsAt !== undefined && season.startsAt > 0) {
    const startLocal = toLocal(season.startsAt, GAME_TIME_ZONE);
    const anchor =
      Date.UTC(startLocal.year, startLocal.month - 1, startLocal.day, startLocal.hour, startLocal.minute) +
      (season.startsAt % 60_000);
    const gameMs = anchor + (nowMs - season.startsAt) * clock.speed;
    return toLocal(gameMs, 'UTC').hour;
  }
  return toLocal(nowMs, GAME_TIME_ZONE).hour;
}

/**
 * Classifies the world map's atmospheric mood from the season's truce and Cairo/virtual local hour:
 * - `'night'` during active truce (`01:00–09:00` when `clock.truce` is enabled)
 * - `'dusk'` from `18:00` cutoff through `21:59` (covering the `21:00` daily clash!)
 * - `'day'` otherwise.
 */
export function resolveMapMood(
  clock: SeasonClock,
  nowMs: number,
  season?: { startsAt?: number; dailyClash?: boolean },
): MapMood {
  if (truceAt(clock, nowMs)) return 'night';
  const hour = localCairoHour(clock, nowMs, season);
  if (hour >= 18 && hour < 22) return 'dusk';
  return 'day';
}

function hasWebGL(scene: Phaser.Scene): boolean {
  const renderer = scene.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
  const webglType = Phaser.WEBGL ?? 2;
  return Boolean(renderer && renderer.type === webglType && renderer.gl);
}

type TorchNode = {
  anchor: TorchAnchor;
  pool: Phaser.GameObjects.Image;
  brazier: Phaser.GameObjects.Sprite | null;
  baseAlpha: number;
  phase: number;
};

export class MapAtmosphere {
  private readonly webgl: boolean;
  private mood: MapMood | null = null;
  private close = true;
  private cmFilter: Phaser.Filters.ColorMatrix | null = null;
  private vigFilter: Phaser.Filters.Vignette | null = null;
  private fallbackWash: Phaser.GameObjects.Rectangle | null = null;
  private fallbackVignette: Phaser.GameObjects.Image | null = null;
  private torches: TorchNode[] = [];

  constructor(private readonly h: MapAtmosphereHost) {
    this.webgl = hasWebGL(h.scene);
    this.ensureTextures();
    if (this.webgl) {
      const cam = h.scene.cameras.main;
      if (cam?.filters?.internal && cam?.filters?.external) {
        this.cmFilter = cam.filters.internal.addColorMatrix();
        this.vigFilter = cam.filters.external.addVignette(
          0.5,
          0.5,
          0.75,
          0.14,
          0x2b2118,
          Phaser.BlendModes?.MULTIPLY ?? 1,
        );
      }
    } else {
      this.initCanvasFallback();
    }
    this.setMood('day');
  }

  private ensureTextures(): void {
    const { textures } = this.h.scene;
    if (typeof document === 'undefined') return;
    if (!textures.exists(TORCH_POOL_KEY)) {
      const size = 128;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0, 'rgba(255, 210, 120, 0.92)');
        g.addColorStop(0.45, 'rgba(255, 170, 68, 0.45)');
        g.addColorStop(1, 'rgba(255, 140, 40, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        textures.addCanvas(TORCH_POOL_KEY, canvas);
      }
    }
    if (!this.webgl && !textures.exists(FALLBACK_VIGNETTE_KEY)) {
      const size = 256;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        g.addColorStop(0, 'rgba(20, 32, 30, 0)');
        g.addColorStop(0.55, 'rgba(20, 32, 30, 0.31)');
        g.addColorStop(1, 'rgba(20, 32, 30, 0.62)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, size, size);
        textures.addCanvas(FALLBACK_VIGNETTE_KEY, canvas);
      }
    }
  }

  private initCanvasFallback(): void {
    const { scene, hud } = this.h;
    const wash = scene.add.rectangle(0, 0, 10, 10, 0x2f4f4b, 0.28).setOrigin(0, 0);
    const vig = scene.textures.exists(FALLBACK_VIGNETTE_KEY)
      ? scene.add.image(0, 0, FALLBACK_VIGNETTE_KEY).setOrigin(0, 0)
      : null;
    if (vig) hud.addAt(vig, 0);
    hud.addAt(wash, vig ? 1 : 0);
    this.fallbackWash = wash;
    this.fallbackVignette = vig;
    this.resize();
  }

  get currentMood(): MapMood {
    return this.mood ?? 'day';
  }

  setMood(mood: MapMood): void {
    if (this.mood === mood) return;
    this.mood = mood;
    if (this.webgl && this.cmFilter && this.vigFilter) {
      const cm = this.cmFilter.colorMatrix;
      cm.reset();
      if (mood === 'day') {
        cm.brightness(1.03).saturate(0.06, true);
        this.vigFilter.radius = 0.75;
        this.vigFilter.strength = 0.14;
        this.vigFilter.setColor(0x2b2118);
      } else if (mood === 'dusk') {
        cm.sepia(false);
        cm.alpha = 0.22;
        this.vigFilter.radius = 0.65;
        this.vigFilter.strength = 0.34;
        this.vigFilter.setColor(0x2a1810);
      } else {
        cm.brightness(0.76)
          .saturate(-0.22, true)
          .multiply([...NIGHT_MOON_TINT_MATRIX], true);
        this.vigFilter.radius = 0.6;
        this.vigFilter.strength = 0.48;
        this.vigFilter.setColor(0x14201e);
      }
    } else if (this.fallbackWash) {
      if (mood === 'day') {
        this.fallbackWash.setVisible(false);
        this.fallbackVignette?.setVisible(false);
      } else if (mood === 'dusk') {
        this.fallbackWash.setFillStyle(0x6b3a18, 0.18).setVisible(true);
        this.fallbackVignette?.setAlpha(0.55).setVisible(true);
      } else {
        this.fallbackWash.setFillStyle(0x2f4f4b, 0.28).setVisible(true);
        this.fallbackVignette?.setAlpha(1).setVisible(true);
      }
      this.resize();
    }
    this.applyTorchState();
  }

  setClose(close: boolean): void {
    if (this.close === close) return;
    this.close = close;
    this.applyTorchState();
  }

  resize(): void {
    if (!this.fallbackWash) return;
    const { w, h } = this.h.viewSize();
    this.fallbackWash.setSize(w, h);
    this.fallbackVignette?.setPosition(-w * 0.15, -h * 0.12).setDisplaySize(w * 1.3, h * 1.24);
  }

  /** Rebuilds warm additive light pools & `fire2` braziers for capitals and watchtowers. */
  syncTorches(anchors: readonly TorchAnchor[]): void {
    for (const t of this.torches) {
      t.pool.destroy();
      t.brazier?.destroy();
    }
    this.torches = [];

    const { scene, world } = this.h;
    const fireKey = fxKey('fire2');
    const hasFire = scene.textures.exists(fireKey);
    const hasPool = scene.textures.exists(TORCH_POOL_KEY);
    if (!hasPool && !hasFire) return;

    anchors.forEach((anchor, idx) => {
      const baseAlpha = anchor.kind === 'capital' ? 0.34 : 0.26;
      const poolScale = anchor.kind === 'capital' ? 0.85 : 0.56;
      const pool = hasPool
        ? scene.add
            .image(anchor.x, anchor.y + 4, TORCH_POOL_KEY)
            .setBlendMode(Phaser.BlendModes?.ADD ?? 1)
            .setTint(0xffaa44)
            .setScale(poolScale)
            .setDepth(10.6 + anchor.y)
        : scene.add.image(anchor.x, anchor.y + 4, fireKey, 0).setAlpha(0);
      world.add(pool);

      let brazier: Phaser.GameObjects.Sprite | null = null;
      if (anchor.kind === 'capital' && hasFire) {
        brazier = scene.add
          .sprite(anchor.x - 16, anchor.y + 6, fireKey, 0)
          .setOrigin(0.5, 0.85)
          .setScale(0.28)
          .setDepth(10.8 + anchor.y);
        world.add(brazier);
      }
      this.torches.push({ anchor, pool, brazier, baseAlpha, phase: idx * 1.37 });
    });
    this.applyTorchState();
  }

  private applyTorchState(): void {
    const lit = this.currentMood !== 'day';
    const reduced = this.h.reduced();
    for (const t of this.torches) {
      const showPool = lit && this.close;
      t.pool.setVisible(showPool).setAlpha(showPool ? t.baseAlpha : 0);
      if (t.brazier) {
        const showBrazier = lit && this.close;
        t.brazier.setVisible(showBrazier);
        if (!showBrazier || reduced) {
          t.brazier.stop().setFrame(0);
        } else if (this.h.scene.anims?.exists(t.brazier.texture.key) && !t.brazier.anims?.isPlaying) {
          playFrom(t.brazier, t.brazier.texture.key, t.anchor.x + t.phase * 10);
        }
      }
    }
  }

  tick(time: number): void {
    if (this.currentMood === 'day' || !this.close || this.h.reduced()) return;
    for (const t of this.torches) {
      const wave = Math.sin(time / 190 + t.phase) * 0.04 + Math.cos(time / 310 + t.phase * 1.7) * 0.025;
      t.pool.setAlpha(Math.max(0.14, t.baseAlpha + wave));
    }
  }

  motionChanged(): void {
    this.applyTorchState();
  }

  destroy(): void {
    for (const t of this.torches) {
      t.pool.destroy();
      t.brazier?.destroy();
    }
    this.torches = [];
    this.fallbackWash?.destroy();
    this.fallbackVignette?.destroy();
    this.fallbackWash = null;
    this.fallbackVignette = null;
    if (this.webgl) {
      const cam = this.h.scene.cameras.main;
      if (this.cmFilter) cam?.filters?.internal?.remove(this.cmFilter);
      if (this.vigFilter) cam?.filters?.external?.remove(this.vigFilter);
      this.cmFilter?.destroy();
      this.vigFilter?.destroy();
      this.cmFilter = null;
      this.vigFilter = null;
    }
  }
}
