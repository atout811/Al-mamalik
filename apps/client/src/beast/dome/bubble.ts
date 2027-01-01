/** A dome of light: a shell that stands over a crowd, rings when it is struck, and leaps from place to place. */
import Phaser from 'phaser';
import type { Clock } from '../turns/clock.ts';
import { FX, type Effects } from '../turns/fx.ts';
import type { Point } from '../turns/moves.ts';

const SHELL = 'dome-shell';
const ORB = 'dome-orb';
export const TEAL = 0x7dfff0;
/** The one that walks by itself: far from the sand and the evening sky, where amber was lost. */
export const VIOLET = 0xc08aff;

/** Where a dome stands: the middle of its foot, how wide and how high. */
export interface Foot extends Point {
  readonly w: number;
  readonly h: number;
}

/** The two shells, pale: every dome has a colour of its own. */
export function makeShells(scene: Phaser.Scene): void {
  const S = 384;
  const make = (key: string, paint: (c: CanvasRenderingContext2D) => void) => {
    if (scene.textures.exists(key)) return;
    const t = scene.textures.createCanvas(key, S, S);
    if (!t) return;
    paint(t.getContext());
    t.refresh();
  };
  /** The inside of `path`: thin in the middle, thick at the rim, with the light from the upper left. */
  const glass = (c: CanvasRenderingContext2D, path: () => void, cy: number, r: number) => {
    const mid = S / 2;
    c.save();
    path();
    c.clip();
    const g = c.createRadialGradient(mid, cy, r * 0.25, mid, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.16)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.28)');
    g.addColorStop(0.84, 'rgba(255,255,255,0.56)');
    g.addColorStop(1, 'rgba(255,255,255,0.9)');
    c.fillStyle = g;
    c.fillRect(0, 0, S, S);
    const shine = c.createRadialGradient(
      mid - r * 0.42,
      cy - r * 0.5,
      2,
      mid - r * 0.42,
      cy - r * 0.5,
      r * 0.62,
    );
    shine.addColorStop(0, 'rgba(255,255,255,0.75)');
    shine.addColorStop(0.35, 'rgba(255,255,255,0.22)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = shine;
    c.fillRect(0, 0, S, S);
  };
  const ribs = (c: CanvasRenderingContext2D, draw: (c: CanvasRenderingContext2D) => void) => {
    c.strokeStyle = 'rgba(255,255,255,0.42)';
    c.lineWidth = 2.5;
    draw(c);
    c.restore();
  };
  make(SHELL, (c) => {
    const [mid, foot, rx, high, low] = [S / 2, 318, 182, 300, 50];
    /** Steep at the foot and round above, like a dome of stone. */
    const arch = (k: number) => {
      c.moveTo(mid - rx * k, foot);
      c.bezierCurveTo(mid - rx * k, foot - high * 0.72, mid - rx * k * 0.66, foot - high, mid, foot - high);
      c.bezierCurveTo(mid + rx * k * 0.66, foot - high, mid + rx * k, foot - high * 0.72, mid + rx * k, foot);
    };
    const path = () => {
      c.beginPath();
      arch(1);
      c.ellipse(mid, foot, rx, low, 0, 0, Math.PI);
      c.closePath();
    };
    // Its own rim is not a circle: the glass is painted round and pressed into shape by the clip.
    glass(c, path, foot - 90, 232);
    ribs(c, () => {
      // Like the ribs of a stone dome, and two bands round it.
      for (const k of [0.34, 0.7]) {
        c.beginPath();
        arch(k);
        c.stroke();
      }
      for (const [up, wide] of [
        [0.4, 0.965],
        [0.74, 0.76],
      ] as const) {
        c.beginPath();
        c.ellipse(mid, foot - high * up, rx * wide, low * wide, 0, 0, Math.PI);
        c.stroke();
      }
    });
    path();
    c.strokeStyle = 'rgba(40,40,40,0.6)';
    c.lineWidth = 16;
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 9;
    c.stroke();
  });
  make(ORB, (c) => {
    const mid = S / 2;
    const r = 180;
    const path = () => {
      c.beginPath();
      c.arc(mid, mid, r, 0, Math.PI * 2);
    };
    glass(c, path, mid, r);
    ribs(c, () => {
      for (const k of [0.36, 0.74]) {
        c.beginPath();
        c.ellipse(mid, mid, r * k, r, 0.35, 0, Math.PI * 2);
        c.stroke();
      }
    });
    path();
    c.strokeStyle = 'rgba(40,40,40,0.6)';
    c.lineWidth = 20;
    c.stroke();
    c.strokeStyle = 'rgba(255,255,255,0.95)';
    c.lineWidth = 11;
    c.stroke();
  });
}

interface Wave {
  readonly at: Point;
  readonly born: number;
}

export class Bubble {
  private readonly shell: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly lines: Phaser.GameObjects.Graphics;
  /** Its light on the sand, under everybody. */
  private readonly foot: Phaser.GameObjects.Graphics;
  private waves: Wave[] = [];
  private now: Foot | null = null;
  private on = 0;
  /** What is left of a stroke that rings in it, and of the landing. */
  private ringing = 0;
  private squash = 0;
  private time = Math.random() * 900;
  /** It is in the air: nobody moves it but the leap. */
  private leaping = false;
  private gone = true;

  constructor(
    scene: Phaser.Scene,
    private readonly fx: Effects,
    private readonly clock: Clock,
    private readonly color: number,
    /** Round, over a limb; else it stands on the ground. */
    private readonly round = false,
  ) {
    this.foot = new Phaser.GameObjects.Graphics(scene);
    this.shell = new Phaser.GameObjects.Image(scene, 0, 0, round ? ORB : SHELL)
      .setTint(color)
      .setVisible(false);
    this.shell.setOrigin(0.5, round ? 0.5 : 318 / 384);
    this.glow = new Phaser.GameObjects.Image(scene, 0, 0, 'turn-glow')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(color)
      .setVisible(false);
    this.lines = new Phaser.GameObjects.Graphics(scene);
    fx.low.add(this.foot);
    fx.box.addAt(this.glow, 0);
    fx.box.addAt(this.shell, 1);
    fx.box.addAt(this.lines, 2);
  }

  /** Where it is; null: nowhere. Followed every frame, without a leap. */
  hold(f: Foot | null): void {
    if (this.leaping) return;
    if (!f) {
      this.gone = true;
      return;
    }
    this.gone = false;
    this.now = { ...f };
  }
  get shown(): boolean {
    return this.on > 0.3;
  }

  /** Up, over and down on this place. */
  async leap(to: Foot, ms = 460): Promise<void> {
    const from = this.now && !this.gone && this.on > 0.3 ? this.now : { ...to, y: to.y - 190 };
    this.leaping = true;
    this.gone = false;
    const high = this.round ? 46 : 84;
    await this.clock.tween(
      ms,
      (t) => {
        const mix = (a: number, b: number) => a + (b - a) * t;
        this.now = {
          x: mix(from.x, to.x),
          y: mix(from.y, to.y) - Math.sin(t * Math.PI) * high,
          w: mix(from.w, to.w) * (1 - 0.12 * Math.sin(t * Math.PI)),
          h: mix(from.h, to.h),
        };
      },
      (t) => t * t * (3 - 2 * t),
    );
    this.leaping = false;
    this.squash = 1;
    const { fx } = this;
    const low = this.round ? to.y : to.y;
    fx.ring(to.x, low, to.w * 1.9, this.color, 420, this.round ? 1 : 0.36);
    if (!this.round) fx.dust(to.x, to.y + 4, 9, to.w * 0.62, 44);
  }
  /** It comes down where nothing was. */
  rise(to: Foot): Promise<void> {
    this.now = null;
    return this.leap(to, 320);
  }

  /** A blow glances off it here. */
  ring(at: Point): void {
    const f = this.now;
    if (!f) return;
    this.ringing = 1;
    this.squash = 0.7;
    this.waves.push(
      { at: this.onShell(at), born: this.clock.now },
      { at: this.onShell(at), born: this.clock.now + 110 },
    );
    const p = this.onShell(at);
    this.fx.sparks(p.x, p.y, 20, this.color);
    this.fx.put(FX.star, p.x, p.y, { size: 120, grow: 1.5, life: 260, tint: 0xe8fffb });
  }
  /** It bursts, and the pieces fall. */
  burst(): void {
    const f = this.now;
    if (!f) return;
    const cy = this.round ? f.y : f.y - f.h * 0.5;
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      this.fx.put(SHELL, f.x + Math.cos(a) * f.w * 0.4, cy + Math.sin(a) * f.h * 0.38, {
        size: 16 + Math.random() * 18,
        grow: 0.5,
        life: 620 + Math.random() * 300,
        vx: Math.cos(a) * (110 + Math.random() * 120),
        vy: Math.sin(a) * 120 - 90,
        fall: 620,
        spin: (Math.random() - 0.5) * 12,
        tint: this.color,
      });
    }
    this.fx.sparks(f.x, cy, 24, this.color);
    this.on = 0;
    this.gone = true;
    this.leaping = false;
  }

  /** The nearest place on its skin to this one, on the side the blows come from. */
  private onShell(p: Point): Point {
    const f = this.now as Foot;
    const cy = this.round ? f.y : f.y - f.h * 0.42;
    const [rx, ry] = [f.w * 0.36, f.h * 0.34];
    const [dx, dy] = [(p.x - f.x) / rx, (p.y - cy) / ry];
    const far = Math.max(1, Math.hypot(dx, dy));
    return { x: f.x + (dx / far) * rx, y: cy + (dy / far) * ry };
  }

  step(dt: number): void {
    this.time += dt;
    this.on += ((this.gone ? 0 : 1) - this.on) * Math.min(1, dt / 150);
    this.ringing = Math.max(0, this.ringing - dt / 650);
    this.squash = Math.max(0, this.squash - dt / 380);
    const g = this.lines.clear();
    const low = this.foot.clear();
    const f = this.now;
    const shown = !!f && this.on > 0.02;
    this.shell.setVisible(shown);
    this.glow.setVisible(shown);
    if (!f || !shown) return;
    const { on, time } = this;
    const beat = 0.5 + 0.5 * Math.sin(time / 420);
    const wob = Math.sin(this.squash * Math.PI * 3) * this.squash * 0.07;
    const shake = Math.sin(time / 15) * this.ringing * 3.5;
    const w = f.w * (1 + wob);
    const h = f.h * (1 - wob);
    const x = f.x + shake;
    // The picture has a margin of its own round the shell.
    this.shell
      .setPosition(x, f.y)
      .setDisplaySize(w * (this.round ? 1.066 : 1.055), h * (this.round ? 1.066 : 1.28))
      .setAlpha(on * (0.78 + 0.12 * beat + 0.1 * this.ringing));
    const cy = this.round ? f.y : f.y - h * 0.42;
    this.glow
      .setPosition(x, cy)
      .setDisplaySize(w * 1.35, h * 1.3)
      .setAlpha(on * (0.2 + 0.1 * beat + 0.5 * this.ringing));
    if (!this.round) {
      low.fillStyle(0x10242a, 0.28 * on).fillEllipse(f.x, f.y + 3, w * 1.12, w * 0.34);
      low.fillStyle(this.color, 0.3 * on).fillEllipse(f.x, f.y, w * 1.06, w * 0.3);
    }
    // A glint that runs up over it.
    const t = (time % 2600) / 2600;
    if (t < 0.5) {
      const a = Math.PI * (1.08 + t * 1.68);
      const [rx, ry] = [w * 0.44, this.round ? h * 0.44 : h * 0.9];
      const base = this.round ? f.y : f.y;
      for (let k = 0; k < 7; k++) {
        const b = a - k * 0.05;
        if (!this.round && (b < Math.PI || b > Math.PI * 2)) continue;
        g.fillStyle(0xffffff, 0.8 * on * (1 - k / 7)).fillCircle(
          x + Math.cos(b) * rx,
          base + Math.sin(b) * ry,
          3.4 - k * 0.35,
        );
      }
    }
    const now = this.clock.now;
    this.waves = this.waves.filter((v) => {
      const k = (now - v.born) / 520;
      if (k >= 1) return false;
      if (k < 0) return true;
      g.lineStyle(5 * (1 - k) + 1, 0xffffff, 0.85 * (1 - k) * on);
      g.strokeEllipse(v.at.x + shake, v.at.y, w * 0.72 * k, h * 0.56 * k);
      return true;
    });
  }
}
