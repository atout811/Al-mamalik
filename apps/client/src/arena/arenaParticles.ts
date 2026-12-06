/**
 * Deterministic, reduced-motion-aware arena particle effects (Phaser 4 ParticleEmitters).
 * Generates tiny pixel textures once per scene (`mm:px:*`), pools burst emitters, caps persistent
 * smoke emitters at `MAX_SMOKE_EMITTERS = 4`, and destroys every emitter cleanly on `clear()` / `shutdown()`.
 */
import type Phaser from 'phaser';

export const PARTICLE_KEYS = {
  leaf: 'mm:px:leaf',
  spark: 'mm:px:spark',
  dust: 'mm:px:dust',
  water: 'mm:px:water',
  smoke: 'mm:px:smoke',
} as const;

export const MAX_SMOKE_EMITTERS = 4;

const DEPTH_PARTICLES = 4010;
const DEPTH_SMOKE = 3990;

/** Deterministic 0..1 hash (never Math.random()). */
export function particleHash01(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Generates the 5 tiny pixel textures idempotently on `scene`. */
export function ensureParticleTextures(scene: Phaser.Scene): void {
  const specs: readonly {
    key: string;
    w: number;
    h: number;
    draw: (g: Phaser.GameObjects.Graphics) => void;
  }[] = [
    {
      key: PARTICLE_KEYS.leaf,
      w: 5,
      h: 4,
      draw: (g) => {
        g.fillStyle(0x6ab04c, 1).fillRect(1, 0, 3, 2).fillRect(0, 1, 4, 2);
        g.fillStyle(0x4f9a3c, 1).fillRect(2, 2, 2, 2);
      },
    },
    {
      key: PARTICLE_KEYS.spark,
      w: 4,
      h: 4,
      draw: (g) => {
        g.fillStyle(0xfff0a0, 1).fillRect(1, 0, 2, 4).fillRect(0, 1, 4, 2);
        g.fillStyle(0xffffff, 1).fillRect(1, 1, 2, 2);
      },
    },
    {
      key: PARTICLE_KEYS.dust,
      w: 4,
      h: 4,
      draw: (g) => {
        g.fillStyle(0xd9c08a, 1).fillRect(1, 0, 2, 4).fillRect(0, 1, 4, 2);
        g.fillStyle(0xb89d68, 1).fillRect(2, 2, 2, 1);
      },
    },
    {
      key: PARTICLE_KEYS.water,
      w: 4,
      h: 4,
      draw: (g) => {
        g.fillStyle(0x7cc4f0, 1).fillRect(1, 0, 2, 4).fillRect(0, 1, 4, 2);
        g.fillStyle(0xdcf8f0, 1).fillRect(1, 1, 1, 1);
      },
    },
    {
      key: PARTICLE_KEYS.smoke,
      w: 6,
      h: 6,
      draw: (g) => {
        g.fillStyle(0x6b6058, 0.9).fillRect(1, 1, 4, 4);
        g.fillStyle(0x3a2210, 0.7).fillRect(2, 0, 2, 6).fillRect(0, 2, 6, 2);
      },
    },
  ];
  for (const spec of specs) {
    if (scene.textures.exists(spec.key)) continue;
    const g = scene.add.graphics();
    spec.draw(g);
    g.generateTexture(spec.key, spec.w, spec.h);
    g.destroy();
  }
}

export function buildSmokeConfig(seedBase = 1): Phaser.Types.GameObjects.Particles.ParticleEmitterConfig {
  let seq = seedBase;
  return {
    emitting: true,
    frequency: 260,
    quantity: 1,
    lifespan: 1150,
    speedX: {
      onEmit: () => (particleHash01(++seq, 17) - 0.5) * 18,
    },
    speedY: {
      onEmit: () => -14 - particleHash01(++seq, 31) * 14,
    },
    scale: { start: 0.9, end: 1.9 },
    alpha: { start: 0.35, end: 0 },
    tint: [0x3a2210, 0x6b6058],
  };
}

export class ArenaParticles {
  private reduced: boolean;
  private seq = 1;
  private dustDir: 1 | -1 = 1;
  private dustHeavy = false;
  private sparkHeavy = false;
  private leafSpreadX = 16;
  private leafSpreadY = 16;

  private leafEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
  private dustEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
  private sparkEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
  private waterEmitter: Phaser.GameObjects.Particles.ParticleEmitter | undefined;
  private smokeEmitters: Phaser.GameObjects.Particles.ParticleEmitter[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    reduced: boolean,
  ) {
    this.reduced = reduced;
    if (!reduced) ensureParticleTextures(scene);
  }

  setReduced(reduced: boolean): void {
    this.reduced = reduced;
    if (reduced) {
      this.clear();
    } else {
      ensureParticleTextures(this.scene);
    }
  }

  get activeSmokeCount(): number {
    return this.smokeEmitters.length;
  }

  private next01(salt: number): number {
    this.seq += 1;
    return particleHash01(this.seq, salt);
  }

  private ensureBurstEmitters(): boolean {
    if (this.reduced || !this.scene.add?.particles) return false;
    ensureParticleTextures(this.scene);

    if (!this.leafEmitter) {
      const palette = [0x4f9a3c, 0x6ab04c, 0x8fb54a];
      this.leafEmitter = this.scene.add
        .particles(0, 0, PARTICLE_KEYS.leaf, {
          emitting: false,
          lifespan: 420,
          gravityY: 42,
          speedX: { onEmit: () => (this.next01(11) - 0.5) * Math.max(24, this.leafSpreadX * 1.4) },
          speedY: { onEmit: () => -18 - this.next01(13) * Math.max(16, this.leafSpreadY * 0.6) },
          rotate: { onEmit: () => this.next01(15) * 360 },
          scale: { start: 1.05, end: 0.7 },
          alpha: { start: 0.95, end: 0 },
          tint: { onEmit: () => palette[Math.floor(this.next01(19) * palette.length)] ?? 0x6ab04c },
        })
        .setDepth(DEPTH_PARTICLES);
    }

    if (!this.dustEmitter) {
      const palette = [0xd9c08a, 0xb89d68];
      this.dustEmitter = this.scene.add
        .particles(0, 0, PARTICLE_KEYS.dust, {
          emitting: false,
          lifespan: 340,
          gravityY: -18,
          speedX: {
            onEmit: () => {
              const base = this.dustHeavy ? 42 : 25;
              const span = this.dustHeavy ? 36 : 24;
              return -this.dustDir * (base + this.next01(23) * span);
            },
          },
          speedY: { onEmit: () => -8 - this.next01(29) * (this.dustHeavy ? 28 : 16) },
          scale: { start: 0.9, end: 1.45 },
          alpha: { start: 0.75, end: 0 },
          tint: { onEmit: () => palette[Math.floor(this.next01(31) * palette.length)] ?? 0xd9c08a },
        })
        .setDepth(DEPTH_PARTICLES - 2);
    }

    if (!this.sparkEmitter) {
      const palette = [0xfff0a0, 0xf2c14e, 0xff9f43];
      this.sparkEmitter = this.scene.add
        .particles(0, 0, PARTICLE_KEYS.spark, {
          emitting: false,
          lifespan: 280,
          gravityY: 220,
          speedX: {
            onEmit: () => {
              const spd = this.sparkHeavy ? 95 : 65;
              return (this.next01(37) - 0.5) * 2 * spd;
            },
          },
          speedY: {
            onEmit: () => {
              const up = this.sparkHeavy ? 115 : 85;
              return -20 - this.next01(41) * up;
            },
          },
          scale: { start: 1.1, end: 0.35 },
          alpha: { start: 1, end: 0 },
          tint: { onEmit: () => palette[Math.floor(this.next01(43) * palette.length)] ?? 0xf2c14e },
        })
        .setDepth(DEPTH_PARTICLES + 2);
    }

    if (!this.waterEmitter) {
      const palette = [0x7cc4f0, 0xdcf8f0];
      this.waterEmitter = this.scene.add
        .particles(0, 0, PARTICLE_KEYS.water, {
          emitting: false,
          lifespan: 380,
          gravityY: 240,
          speedX: { onEmit: () => (this.next01(47) - 0.5) * 90 },
          speedY: { onEmit: () => -45 - this.next01(53) * 65 },
          scale: { start: 1.05, end: 0.45 },
          alpha: { start: 0.95, end: 0 },
          tint: { onEmit: () => palette[Math.floor(this.next01(59) * palette.length)] ?? 0x7cc4f0 },
        })
        .setDepth(DEPTH_PARTICLES + 1);
    }

    return true;
  }

  emitLeafScatter(x: number, y: number, cellW: number, cellH: number): void {
    if (!this.ensureBurstEmitters() || !this.leafEmitter) return;
    this.leafSpreadX = cellW * 0.45;
    this.leafSpreadY = cellH * 0.35;
    const count = 5 + Math.floor(this.next01(61) * 3); // 5..7
    const ox = (this.next01(67) - 0.5) * cellW * 0.25;
    const oy = (this.next01(71) - 0.5) * cellH * 0.2;
    this.leafEmitter.explode(count, x + ox, y + oy);
  }

  emitHoofDust(x: number, y: number, dir: 1 | -1, isCharge: boolean): void {
    if (!this.ensureBurstEmitters() || !this.dustEmitter) return;
    this.dustDir = dir;
    this.dustHeavy = isCharge;
    const count = isCharge ? 9 + Math.floor(this.next01(73) * 2) : 6 + Math.floor(this.next01(79) * 2);
    this.dustEmitter.explode(count, x - dir * 4, y);
  }

  emitMetalSparks(x: number, y: number, isHeavy: boolean): void {
    if (!this.ensureBurstEmitters() || !this.sparkEmitter) return;
    this.sparkHeavy = isHeavy;
    const count = isHeavy ? 10 + Math.floor(this.next01(83) * 3) : 7 + Math.floor(this.next01(89) * 2);
    this.sparkEmitter.explode(count, x, y);
  }

  emitRiverSplash(x: number, y: number): void {
    if (!this.ensureBurstEmitters() || !this.waterEmitter) return;
    const count = 6 + Math.floor(this.next01(97) * 4); // 6..9
    this.waterEmitter.explode(count, x, y);
  }

  attachPersistentSmoke(x: number, y: number): boolean {
    if (this.reduced || !this.scene.add?.particles) return false;
    if (this.smokeEmitters.length >= MAX_SMOKE_EMITTERS) return false;
    if (this.smokeEmitters.some((e) => Math.hypot(e.x - x, e.y - y) < 8)) return false;
    ensureParticleTextures(this.scene);
    const emitter = this.scene.add
      .particles(x, y, PARTICLE_KEYS.smoke, buildSmokeConfig(this.seq + Math.round(x + y)))
      .setDepth(Math.max(DEPTH_SMOKE, y + 8));
    this.smokeEmitters.push(emitter);
    return true;
  }

  /** Stops/clears transient particles and destroys all persistent smoke emitters (e.g., on skip / round 0). */
  clear(): void {
    for (const e of [this.leafEmitter, this.dustEmitter, this.sparkEmitter, this.waterEmitter]) {
      e?.stop(true);
    }
    for (const s of this.smokeEmitters) {
      s.stop(true);
      s.destroy();
    }
    this.smokeEmitters = [];
  }

  /** Destroys every pooled and persistent emitter (call on scene shutdown). */
  shutdown(): void {
    this.clear();
    for (const e of [this.leafEmitter, this.dustEmitter, this.sparkEmitter, this.waterEmitter]) {
      e?.destroy();
    }
    this.leafEmitter = undefined;
    this.dustEmitter = undefined;
    this.sparkEmitter = undefined;
    this.waterEmitter = undefined;
  }
}
