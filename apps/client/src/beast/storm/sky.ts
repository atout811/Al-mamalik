/** The storm over a fight: a dark cloud that leans over whoever the bolt will take, the light under it, and the bolt. */
import Phaser from 'phaser';
import { play } from '../../ui/sound.ts';
import type { Clock } from '../turns/clock.ts';
import { FX, type Effects } from '../turns/fx.ts';
import type { Point } from '../turns/moves.ts';

const WIDTH = 390;
const PALE = 0xbfe0ff;
const BLUE = 0x6fa8ff;
export const BOLT = 'storm-bolt';

/** Where the light falls, and how wide. */
export interface Pool extends Point {
  readonly r: number;
}
interface Shaft {
  x: number;
  y: number;
  r: number;
  /** 0: gone. 1: all there. */
  on: number;
}

/** The sign of the storm, for the button and the cards. */
export function makeBolt(scene: Phaser.Scene): void {
  if (scene.textures.exists(BOLT)) return;
  const t = scene.textures.createCanvas(BOLT, 128, 128);
  if (!t) return;
  const c = t.getContext();
  const g = c.createRadialGradient(64, 58, 6, 64, 64, 62);
  g.addColorStop(0, '#5d7fd0');
  g.addColorStop(1, '#1d2450');
  c.fillStyle = g;
  c.strokeStyle = '#f2c14e';
  c.lineWidth = 6;
  c.beginPath();
  c.arc(64, 64, 58, 0, Math.PI * 2);
  c.fill();
  c.stroke();
  c.beginPath();
  for (const [x, y] of [
    [76, 14],
    [36, 70],
    [60, 70],
    [48, 114],
    [92, 52],
    [67, 52],
  ] as const)
    c.lineTo(x, y);
  c.closePath();
  c.fillStyle = '#fff3b8';
  c.strokeStyle = '#2a1206';
  c.lineWidth = 6;
  c.lineJoin = 'round';
  c.stroke();
  c.fill();
  t.refresh();
}

/** The colour of whoever stands in the light, now brighter, now darker. */
export const inLight = (now: number): number => {
  const k = 0.5 + 0.5 * Math.sin(now / 170);
  return Phaser.Display.Color.GetColor(150 + 50 * k, 190 + 40 * k, 255);
};

export class Sky {
  private readonly pools: Phaser.GameObjects.Graphics;
  private readonly light: Phaser.GameObjects.Graphics;
  private readonly roof: Phaser.GameObjects.Image[];
  private readonly clouds: Phaser.GameObjects.Container[];
  private readonly shafts: Shaft[] = [0, 1].map(() => ({ x: WIDTH / 2, y: 0, r: 60, on: 0 }));
  private goals: readonly Pool[] = [];
  private bolts: { path: Point[]; twigs: Point[][]; born: number }[] = [];
  private rain = 0;
  private time = 0;

  constructor(
    scene: Phaser.Scene,
    private readonly fx: Effects,
    private readonly clock: Clock,
    /** How high the cloud hangs, and where the rain ends. */
    private readonly top: number,
    private readonly bottom: number,
  ) {
    this.pools = new Phaser.GameObjects.Graphics(scene);
    this.light = new Phaser.GameObjects.Graphics(scene).setBlendMode(Phaser.BlendModes.ADD);
    // A roof of clouds that shuts out the evening sun, behind everybody.
    this.roof = Array.from({ length: 9 }, (_, i) =>
      new Phaser.GameObjects.Image(
        scene,
        (i * WIDTH) / 8,
        top - 26 + (i % 3) * 22,
        'turn-fx',
        String(FX.smoke),
      )
        .setDisplaySize(190, 120)
        .setFlipX(i % 2 > 0)
        .setTint(i % 2 ? 0x2c3560 : 0x3a4474)
        .setAlpha(0.92),
    );
    fx.low.add([...this.roof, this.pools]);
    this.clouds = this.shafts.map(() => {
      const puffs = [
        [-46, 4, 92],
        [44, 6, 88],
        [0, -10, 120],
        [-14, 12, 84],
        [24, 14, 72],
      ] as const;
      return new Phaser.GameObjects.Container(
        scene,
        0,
        top,
        puffs.map(([x, y, size], i) =>
          new Phaser.GameObjects.Image(scene, x, y, 'turn-fx', String(FX.smoke))
            .setDisplaySize(size, size * 0.7)
            .setTint(i > 2 ? 0x4b5688 : 0x343c66),
        ),
      ).setAlpha(0);
    });
    fx.box.add([this.light, ...this.clouds]);
  }

  /** Lights these places from now on; none: the sky is quiet. */
  aim(goals: readonly Pool[]): void {
    this.goals = goals;
  }

  step(dt: number): void {
    this.time += dt;
    const { time } = this;
    const g = this.pools.clear();
    const l = this.light.clear();
    this.roof.forEach((im, i) => im.setX((i * WIDTH) / 8 + Math.sin(time / 2600 + i * 1.7) * 14));
    this.shafts.forEach((s, i) => {
      const goal = this.goals[i];
      const pull = Math.min(1, dt / 170);
      if (goal) {
        // It comes up where it belongs, and glides from one place to the next.
        if (s.on < 0.05) [s.x, s.y, s.r] = [goal.x, goal.y, goal.r];
        s.x += (goal.x - s.x) * pull;
        s.y += (goal.y - s.y) * pull;
        s.r += (goal.r - s.r) * pull;
      }
      s.on += ((goal ? 1 : 0) - s.on) * Math.min(1, dt / 220);
      const cloud = this.clouds[i];
      cloud?.setPosition(s.x, this.top + Math.sin(time / 700 + i) * 3).setAlpha(0.95 * s.on);
      if (s.on < 0.02) return;
      const beat = 0.5 + 0.5 * Math.sin(time / 170);
      g.fillStyle(BLUE, (0.2 + 0.16 * beat) * s.on).fillEllipse(s.x, s.y, s.r * 2, s.r * 0.72);
      g.lineStyle(7, 0x16204a, 0.55 * s.on).strokeEllipse(s.x, s.y, s.r * 2, s.r * 0.72);
      g.lineStyle(3.5, PALE, (0.7 + 0.3 * beat) * s.on).strokeEllipse(s.x, s.y, s.r * 2, s.r * 0.72);
      const from = this.top + 14;
      l.fillStyle(BLUE, (0.1 + 0.07 * beat) * s.on);
      l.fillPoints(
        [
          { x: s.x - 26, y: from },
          { x: s.x + 26, y: from },
          { x: s.x + s.r * 0.95, y: s.y },
          { x: s.x - s.r * 0.95, y: s.y },
        ] as Phaser.Math.Vector2[],
        true,
      );
      if (Math.random() < (dt / 240) * s.on)
        this.fx.sparks(s.x + (Math.random() - 0.5) * s.r, s.y - 4, 1, 0x9fd0ff);
    });
    this.bolts = this.bolts.filter((b) => {
      const t = (this.clock.now - b.born) / 300;
      if (t >= 1) return false;
      const a = t < 0.2 ? 1 : t < 0.32 ? 0.25 : 1 - (t - 0.32) / 0.68;
      const draw = (path: readonly Point[], w: number) => {
        for (const [wide, color, much] of [
          [w * 4.4, 0x3f6cff, 0.35],
          [w * 2, 0x9ccaff, 0.8],
          [w, 0xffffff, 1],
        ] as const)
          l.lineStyle(wide, color, much * a).strokePoints(path as Phaser.Math.Vector2[]);
      };
      draw(b.path, 6);
      for (const twig of b.twigs) draw(twig, 2.5);
      return true;
    });
    this.rain += dt;
    if (this.rain < 34) return;
    this.rain = 0;
    this.fx.put('turn-glow', Math.random() * (WIDTH + 80), Math.random() * this.bottom * 0.7, {
      size: 46,
      squash: 0.035,
      turn: 1.75,
      grow: 1.1,
      life: 330,
      vx: -110,
      vy: 640,
      alpha: 0.32,
      tint: PALE,
    });
  }

  /** The bolt comes down on this place. `slight`: one of several. */
  strike(at: Point, slight = false): void {
    const from = { x: at.x + (Math.random() - 0.5) * 40, y: this.top - 10 };
    const jag = (a: Point, b: Point, n: number, wild: number): Point[] =>
      Array.from({ length: n + 1 }, (_, i) => ({
        x: a.x + ((b.x - a.x) * i) / n + (i && i < n ? (Math.random() - 0.5) * wild : 0),
        y: a.y + ((b.y - a.y) * i) / n,
      }));
    const path = jag(from, at, 8, 50);
    const twigs = [2, 4, 5].map((i) => {
      const p = path[i] as Point;
      const side = Math.random() < 0.5 ? -1 : 1;
      return jag(p, { x: p.x + side * (36 + Math.random() * 40), y: p.y + 50 + Math.random() * 30 }, 3, 18);
    });
    this.bolts.push({ path, twigs, born: this.clock.now });
    const { fx } = this;
    play('burst');
    if (!slight) play('breach');
    fx.put('turn-glow', at.x, at.y - 8, { size: slight ? 170 : 300, life: 420, tint: 0x9fd0ff, add: true });
    fx.put(
      FX.scorch,
      at.x,
      at.y,
      { size: slight ? 80 : 150, life: 2600, grow: 1, alpha: 0.75, squash: 0.5 },
      fx.low,
    );
    fx.ring(at.x, at.y, slight ? 240 : 420, PALE);
    fx.sparks(at.x, at.y - 10, slight ? 14 : 34, 0xbfe0ff);
    if (!slight) fx.dust(at.x, at.y, 9, 90, 60);
  }
}
