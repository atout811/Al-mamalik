/** Painted effects (`battle-fx.webp`), sparks, rings and words over the fight in turns. All run on the fight's clock. */
import Phaser from 'phaser';
import { kitText } from '../../ui/kit/index.ts';
import type { Clock } from './clock.ts';

/** Cells of the painted sheet, eight to a row. */
export const FX = {
  flame: 0,
  blaze: 1,
  burst: 3,
  sand: 4,
  cloud: 5,
  rocks: 6,
  star: 7,
  scorch: 11,
  wind: 12,
  heal: 13,
  broken: 14,
  arrow: 20,
  pot: 21,
  smash: 22,
  pool: 23,
  stuck: 24,
  smoke: 25,
  splinters: 26,
  spears: 27,
  slash: 28,
  snapped: 29,
  spark: 30,
} as const;
export const FX_KEY = 'turn-fx';

export function makeTextures(scene: Phaser.Scene): void {
  const sheet = scene.textures.get(FX_KEY);
  for (let i = 0; i < 32; i++)
    if (!sheet.has(String(i))) sheet.add(String(i), 0, (i % 8) * 256, Math.floor(i / 8) * 256, 256, 256);
  const canvas = (key: string, size: number, paint: (c: CanvasRenderingContext2D, r: number) => void) => {
    if (scene.textures.exists(key)) return;
    const t = scene.textures.createCanvas(key, size, size);
    if (!t) return;
    paint(t.getContext(), size / 2);
    t.refresh();
  };
  const soft = (c: CanvasRenderingContext2D, r: number, stops: readonly (readonly [number, string])[]) => {
    const g = c.createRadialGradient(r, r, 0, r, r, r);
    for (const [at, color] of stops) g.addColorStop(at, color);
    c.fillStyle = g;
    c.fillRect(0, 0, r * 2, r * 2);
  };
  canvas('turn-glow', 128, (c, r) =>
    soft(c, r, [
      [0, 'rgba(255,255,255,1)'],
      [0.35, 'rgba(255,255,255,0.55)'],
      [1, 'rgba(255,255,255,0)'],
    ]),
  );
  canvas('turn-shadow', 64, (c, r) =>
    soft(c, r, [
      [0, 'rgba(50,24,8,0.6)'],
      [0.6, 'rgba(50,24,8,0.35)'],
      [1, 'rgba(50,24,8,0)'],
    ]),
  );
  canvas('turn-ring', 256, (c, r) => {
    c.strokeStyle = '#fff';
    c.lineWidth = 12;
    c.beginPath();
    c.arc(r, r, r - 8, 0, Math.PI * 2);
    c.stroke();
  });
  // A spear lying flat, its head to the right.
  canvas('turn-spear', 128, (c, r) => {
    const pole = (w: number, color: string) => {
      c.strokeStyle = color;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(8, r);
      c.lineTo(100, r);
      c.stroke();
    };
    pole(10, '#3a1c0a');
    pole(5, '#a5692f');
    c.beginPath();
    c.moveTo(124, r);
    c.lineTo(98, r - 11);
    c.lineTo(92, r);
    c.lineTo(98, r + 11);
    c.closePath();
    c.fillStyle = '#e4e8ea';
    c.strokeStyle = '#3a1c0a';
    c.lineWidth = 4;
    c.stroke();
    c.fill();
    c.fillStyle = '#f2c14e';
    c.fillRect(84, r - 7, 8, 14);
  });
  canvas('turn-edge', 256, (c, r) =>
    soft(c, r, [
      [0, 'rgba(0,0,0,0)'],
      [0.62, 'rgba(0,0,0,0)'],
      [1, 'rgba(20,6,0,0.85)'],
    ]),
  );
}

interface Bit {
  readonly o: Phaser.GameObjects.Image | Phaser.GameObjects.Text;
  readonly born: number;
  readonly life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  readonly fall: number;
  readonly spin: number;
  readonly from: number;
  readonly to: number;
  readonly alpha: number;
}
export interface BitOpts {
  readonly size: number;
  /** Size at the end of its life, as a share of `size`. */
  readonly grow?: number;
  readonly life?: number;
  readonly vx?: number;
  readonly vy?: number;
  readonly fall?: number;
  readonly turn?: number;
  readonly spin?: number;
  readonly alpha?: number;
  readonly tint?: number;
  readonly add?: boolean;
  readonly squash?: number;
}

export class Effects {
  private bits: Bit[] = [];
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly clock: Clock,
    readonly box: Phaser.GameObjects.Container,
    readonly low: Phaser.GameObjects.Container,
  ) {}

  put(what: number | string, x: number, y: number, o: BitOpts, box = this.box): void {
    const im =
      typeof what === 'number'
        ? new Phaser.GameObjects.Image(this.scene, x, y, FX_KEY, String(what))
        : new Phaser.GameObjects.Image(this.scene, x, y, what);
    box.add(im);
    const base = o.size / im.width;
    im.setScale(base, base * (o.squash ?? 1)).setRotation(o.turn ?? 0);
    if (o.tint !== undefined) im.setTint(o.tint);
    if (o.add) im.setBlendMode(Phaser.BlendModes.ADD);
    this.bits.push({
      o: im,
      born: this.clock.now,
      life: o.life ?? 420,
      x,
      y,
      vx: o.vx ?? 0,
      vy: o.vy ?? 0,
      fall: o.fall ?? 0,
      spin: o.spin ?? 0,
      from: base,
      to: base * (o.grow ?? 1.25),
      alpha: o.alpha ?? 1,
    });
  }

  dust(x: number, y: number, n: number, spread: number, size = 46): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random();
      this.put(FX.cloud, x + Math.cos(a) * spread * 0.3, y + Math.sin(a) * spread * 0.12, {
        size: size * (0.6 + Math.random() * 0.6),
        grow: 1.9,
        life: 520 + Math.random() * 380,
        vx: Math.cos(a) * spread * 1.5,
        vy: Math.sin(a) * spread * 0.4 - 26,
        spin: (Math.random() - 0.5) * 1.6,
        alpha: 0.85,
      });
    }
  }

  sparks(x: number, y: number, n: number, color = 0xffe08a): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 120 + Math.random() * 260;
      this.put('turn-glow', x, y, {
        size: 9 + Math.random() * 9,
        grow: 0.2,
        life: 320 + Math.random() * 320,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 80,
        fall: 520,
        tint: color,
        add: true,
      });
    }
  }

  ring(x: number, y: number, size: number, color: number, life = 420, squash = 0.5): void {
    this.put('turn-ring', x, y, { size: size * 0.2, grow: 5, life, tint: color, squash });
  }

  word(x: number, y: number, text: string, color: string, size: number, life = 900): void {
    const t = kitText(this.scene, x, y, text, {
      size,
      font: 'display',
      color,
      align: 'center',
      stroke: '#2a1206',
    });
    this.box.add(t);
    this.bits.push({
      o: t,
      born: this.clock.now,
      life,
      x,
      y,
      vx: 0,
      vy: -34,
      fall: 0,
      spin: 0,
      from: 1,
      to: 1,
      alpha: 1,
    });
  }

  /** The strip of the field that is on the screen now. */
  private seen(): { left: number; right: number } {
    const m = this.box.getWorldTransformMatrix();
    return { left: (4 - m.tx) / m.a, right: (386 - m.tx) / m.a };
  }

  step(dt: number): void {
    const now = this.clock.now;
    this.bits = this.bits.filter((b) => {
      const t = (now - b.born) / b.life;
      if (t >= 1) {
        b.o.destroy();
        return false;
      }
      b.vy += (b.fall * dt) / 1000;
      b.x += (b.vx * dt) / 1000;
      b.y += (b.vy * dt) / 1000;
      b.vx *= 1 - Math.min(0.5, dt / 500);
      const words = b.o instanceof Phaser.GameObjects.Text;
      // Words stay whole on the screen wherever the camera looks, so the wide ones open less.
      const seen = words ? this.seen() : null;
      const pop = seen
        ? Math.min(1 + Math.max(0, 1 - t * 7) * 0.9, (seen.right - seen.left) / b.o.width)
        : (b.from + (b.to - b.from) * (1 - (1 - t) ** 2)) / b.o.scaleX;
      const half = (b.o.width * pop) / 2;
      const x = seen ? Math.min(seen.right - half, Math.max(seen.left + half, b.x)) : b.x;
      b.o.setPosition(x, b.y).setAlpha(b.alpha * (t < 0.55 ? 1 : 1 - (t - 0.55) / 0.45));
      if (words) b.o.setScale(pop);
      else b.o.setScale(b.o.scaleX * pop, b.o.scaleY * pop);
      b.o.rotation += (b.spin * dt) / 1000;
      return true;
    });
  }
}
