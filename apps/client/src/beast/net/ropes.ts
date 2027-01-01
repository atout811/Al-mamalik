/**
 * Everything of rope and sand in the net's corridor: a net that lies hidden, leaps up, comes down over whoever stood on
 * it and stays there; the signs of it on the ground, and the birds that will not sit on one.
 */
import Phaser from 'phaser';
import { play } from '../../ui/sound.ts';
import { inCubic, outBack, outCubic, type Clock } from '../turns/clock.ts';
import { FX, type Effects } from '../turns/fx.ts';
import type { Point } from '../turns/moves.ts';

const WIDTH = 390;
export const ROPE = {
  /** Thrown open in the air; draped over people; drawn tight round one thing. */
  spread: 'net-spread',
  drape: 'net-drape',
  wrap: 'net-wrap',
  sand: 'net-sand',
  end: 'net-end',
  bird: 'net-bird',
} as const;

/* ------------------------------------------------------------ painting */

type Ctx = CanvasRenderingContext2D;
type Warp = (u: number, v: number) => Point;

function stroke(c: Ctx, paths: readonly (readonly Point[])[], wide: number): void {
  for (const [w, color, lift] of [
    [wide + 4.5, '#2f1a0a', 0],
    [wide, '#b98645', 0],
    [wide * 0.42, '#f3dca8', -wide * 0.18],
  ] as const) {
    c.strokeStyle = color;
    c.lineWidth = w;
    for (const path of paths) {
      c.beginPath();
      for (const p of path) c.lineTo(p.x + lift, p.y + lift);
      c.stroke();
    }
  }
}
function ball(c: Ctx, { x, y }: Point, r: number, stone: boolean): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = '#2f1a0a';
  c.fill();
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r * 0.86);
  g.addColorStop(0, stone ? '#d9cfc0' : '#f7e2b0');
  g.addColorStop(1, stone ? '#6f6558' : '#a8733a');
  c.beginPath();
  c.arc(x, y, r * 0.8, 0, Math.PI * 2);
  c.fillStyle = g;
  c.fill();
}
/** Ropes knotted crosswise over a bent square, `n` meshes wide and `m` deep, with a rim and weights on it. */
function mesh(c: Ctx, warp: Warp, n: number, m: number, weights: 'all' | 'low' | 'few', thick = 4): void {
  c.lineJoin = c.lineCap = 'round';
  const paths: Point[][] = [];
  const way = (f: (s: number) => readonly [number, number]) => {
    const path: Point[] = [];
    for (let s = 0; s <= 40; s++) {
      const [u, v] = f(s / 40);
      if (u >= -0.001 && u <= 1.001 && v >= -0.001 && v <= 1.001) path.push(warp(u, v));
    }
    if (path.length > 1) paths.push(path);
  };
  for (let k = -m; k <= n; k++) {
    way((s) => [(k + s * m) / n, s]);
    way((s) => [(k + (1 - s) * m) / n, s]);
  }
  stroke(c, paths, thick);
  for (let a = 1; a < n * 2; a++)
    for (let b = 1; b < m * 2; b++)
      if ((a + b) % 2 === m % 2) ball(c, warp(a / 2 / n, b / 2 / m), thick * 1.25, false);
  const side = Array.from({ length: 25 }, (_, i) => i / 24);
  const rim = [
    ...side.map((u) => warp(u, 0)),
    ...side.map((v) => warp(1, v)),
    ...side.map((u) => warp(1 - u, 1)),
    ...side.map((v) => warp(0, 1 - v)),
  ];
  stroke(c, [[...rim, rim[0] as Point]], thick * 1.5);
  const count = weights === 'few' ? 3 : 7;
  for (let i = 0; i < count; i++) ball(c, warp(i / (count - 1), 1), thick * 2.5, true);
  if (weights !== 'all') return;
  for (let i = 1; i < 6; i++) ball(c, warp(i / 6, 0), thick * 2.1, true);
  for (const u of [0, 1]) for (const v of [0.34, 0.68]) ball(c, warp(u, v), thick * 2.3, true);
}
/** A square bent into a disc. */
const disc = (u: number, v: number): Point => {
  const [a, b] = [u * 2 - 1, v * 2 - 1];
  return { x: a * Math.sqrt(1 - (b * b) / 2), y: b * Math.sqrt(1 - (a * a) / 2) };
};

/** Painted once, used by both fights. */
export function makeRopes(scene: Phaser.Scene): void {
  const canvas = (key: string, w: number, h: number, paint: (c: Ctx) => void) => {
    if (scene.textures.exists(key)) return;
    const t = scene.textures.createCanvas(key, w, h);
    if (!t) return;
    paint(t.getContext());
    t.refresh();
  };
  canvas(ROPE.spread, 340, 210, (c) =>
    mesh(
      c,
      (u, v) => {
        const p = disc(u, v);
        // Its middle hangs behind while it flies.
        return { x: 170 + p.x * 152, y: 112 + p.y * 82 - 16 * (1 - p.x ** 2 - p.y ** 2) };
      },
      6,
      4,
      'all',
    ),
  );
  canvas(ROPE.drape, 340, 240, (c) => {
    const warp: Warp = (u, v) => {
      const a = u * 2 - 1;
      const top = 24 + 74 * a * a + 7 * Math.sin(a * 10);
      const low = 208 - 24 * a * a + 7 * Math.sin(a * 13);
      // Over heads and shoulders.
      const hump = 8 * Math.sin(a * 11 + v * 2.4) * Math.sin(v * Math.PI);
      return {
        x: 170 + Math.sin((a * Math.PI) / 2) * (104 + 50 * v ** 0.8),
        y: top + (low - top) * v + hump,
      };
    };
    // The shade it throws on whoever is under it.
    c.beginPath();
    for (let i = 0; i <= 30; i++) c.lineTo(warp(i / 30, 0).x, warp(i / 30, 0).y);
    for (let i = 30; i >= 0; i--) c.lineTo(warp(i / 30, 1).x, warp(i / 30, 1).y);
    c.closePath();
    c.fillStyle = 'rgba(40,20,6,0.08)';
    c.fill();
    mesh(c, warp, 6, 4, 'low');
  });
  canvas(ROPE.wrap, 200, 200, (c) => {
    const warp: Warp = (u, v) => {
      const p = disc(u, v);
      // Round a ball: the meshes get narrow towards the rim.
      const r = Math.hypot(p.x, p.y);
      const k = r ? Math.sin((r * Math.PI) / 2) / r : 1;
      return { x: 100 + p.x * k * 84, y: 94 + p.y * k * 78 };
    };
    c.beginPath();
    c.ellipse(100, 92, 80, 72, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(40,20,6,0.26)';
    c.fill();
    mesh(c, warp, 5, 5, 'few', 4.5);
  });
  // Sand that was dug up and raked flat again.
  canvas(ROPE.sand, 260, 110, (c) => {
    const g = c.createRadialGradient(130, 55, 8, 130, 55, 120);
    g.addColorStop(0, 'rgba(92,52,22,0.85)');
    g.addColorStop(0.7, 'rgba(104,62,28,0.66)');
    g.addColorStop(1, 'rgba(104,62,28,0)');
    c.save();
    c.translate(0, 29);
    c.scale(1, 0.48);
    c.fillStyle = g;
    c.fillRect(0, -60, 260, 230);
    c.restore();
    c.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const y = 30 + i * 10;
      const half = 104 * Math.sqrt(Math.max(0, 1 - ((y - 55) / 34) ** 2));
      for (const [dy, color] of [
        [2.5, 'rgba(58,30,10,0.55)'],
        [0, 'rgba(240,196,130,0.6)'],
      ] as const) {
        c.strokeStyle = color;
        c.lineWidth = 2.4;
        c.beginPath();
        for (let x = -half; x <= half; x += 6) c.lineTo(130 + x, y + dy + Math.sin(x / 17 + i) * 2.4);
        c.stroke();
      }
    }
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const r = 3 + (i % 4) * 1.3;
      const [x, y] = [130 + Math.cos(a) * (104 + (i % 3) * 5), 56 + Math.sin(a) * (38 + (i % 2) * 3)];
      c.fillStyle = 'rgba(70,38,14,0.9)';
      c.beginPath();
      c.ellipse(x, y + 1.4, r + 1.2, r * 0.75 + 1, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#c98f52';
      c.beginPath();
      c.ellipse(x - 0.6, y, r, r * 0.7, 0, 0, Math.PI * 2);
      c.fill();
    }
  });
  // A loop of the net that the sand does not cover.
  canvas(ROPE.end, 96, 64, (c) => {
    c.lineCap = c.lineJoin = 'round';
    const loop = Array.from({ length: 30 }, (_, i) => {
      const t = i / 29;
      return { x: 14 + t * 60, y: 54 - Math.sin(t * Math.PI) * 34 + Math.sin(t * 9) * 3 };
    });
    const tail = Array.from({ length: 16 }, (_, i) => ({
      x: 46 + i * 2.6,
      y: 22 + Math.sin(i / 3) * 5 + i * 1.5,
    }));
    stroke(c, [loop, tail], 6);
    ball(c, { x: 45, y: 21 }, 8, false);
  });
  ([0, 1, 2, 3] as const).forEach((i) => canvas(`${ROPE.bird}-${i}`, 96, 88, (c) => paintBird(c, i)));
}

/** A dove from the side: on its feet, pecking, wings up, wings down. */
function paintBird(c: Ctx, frame: 0 | 1 | 2 | 3): void {
  c.lineJoin = c.lineCap = 'round';
  const shape = (fill: string, draw: () => void) => {
    c.beginPath();
    draw();
    c.closePath();
    c.strokeStyle = '#2f1a0a';
    c.lineWidth = 6;
    c.stroke();
    c.fillStyle = fill;
    c.fill();
  };
  const air = frame > 1;
  const wing = (up: boolean, far: boolean) =>
    shape(far ? '#8f8a92' : '#c9c4cc', () => {
      const [x, y] = [far ? 52 : 44, 46];
      c.moveTo(x - (up ? 12 : 14), y);
      if (up) {
        c.quadraticCurveTo(x - 22, y - 30, x - 2, y - 40);
        c.quadraticCurveTo(x + 14, y - 20, x + 12, y);
      } else {
        c.quadraticCurveTo(x - 20, y + 24, x - 6, y + 34);
        c.quadraticCurveTo(x + 12, y + 18, x + 12, y);
      }
    });
  if (air) wing(frame === 2, true);
  shape('#8f8a92', () => {
    c.moveTo(24, 50);
    c.lineTo(4, air ? 46 : 62);
    c.lineTo(9, air ? 56 : 70);
    c.lineTo(30, 58);
  });
  if (!air) {
    c.strokeStyle = '#a3452c';
    c.lineWidth = 4;
    for (const x of [42, 51]) {
      c.beginPath();
      c.moveTo(x, 66);
      c.lineTo(x + 1, 80);
      c.stroke();
    }
  }
  shape('#e9e4e6', () => c.ellipse(45, 52, 24, 15, air ? -0.05 : -0.25, 0, Math.PI * 2));
  const [hx, hy] = frame === 1 ? [70, 66] : [68, 34];
  shape('#d97b3a', () => {
    const d = frame === 1 ? 9 : 2;
    c.moveTo(hx + 6, hy - 3);
    c.lineTo(hx + 20, hy + d);
    c.lineTo(hx + 5, hy + 5);
  });
  shape('#e9e4e6', () => c.arc(hx, hy, 10.5, 0, Math.PI * 2));
  c.fillStyle = '#e9e4e6';
  c.beginPath();
  c.ellipse((hx + 50) / 2 + 2, (hy + 48) / 2, 11, 8, frame === 1 ? 0.6 : -0.8, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#2f1a0a';
  c.beginPath();
  c.arc(hx + 3, hy - 2, 2.4, 0, Math.PI * 2);
  c.fill();
  if (air) wing(frame === 2, false);
  else
    shape('#a7a1aa', () => {
      c.moveTo(58, 46);
      c.quadraticCurveTo(34, 38, 20, 58);
      c.quadraticCurveTo(44, 66, 58, 46);
    });
}

/* ------------------------------------------------------------ the nets */

interface Lying {
  readonly im: Phaser.GameObjects.Image;
  w: number;
  h: number;
  /** 0: still in the air. 1: it lies. */
  on: number;
  at: () => Point;
}

/** The nets that are to be seen: in the air, and over people. */
export class Nets {
  private readonly lying = new Map<string, Lying>();
  private time = 0;
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly fx: Effects,
    private readonly clock: Clock,
  ) {}

  private make(key: string): Phaser.GameObjects.Image {
    const im = new Phaser.GameObjects.Image(this.scene, 0, 0, key);
    this.fx.box.addAt(im, 0);
    return im;
  }

  /** Out of the ground under their feet: it leaps up open, hangs for a moment and comes down. */
  async spring(at: Point, w: number, jump = 92): Promise<void> {
    const { clock, fx } = this;
    play('stakes');
    play('arrows');
    fx.dust(at.x, at.y, 12, w * 0.7, 60);
    fx.ring(at.x, at.y, w * 2, 0xf3dca8, 380, 0.4);
    const im = this.make(ROPE.spread);
    const put = (wide: number, tall: number, y: number) =>
      im.setDisplaySize(Math.max(1, wide), Math.max(1, tall)).setPosition(at.x, y);
    await clock.tween(250, (t) => put(w * (0.4 + 0.85 * t), w * (0.1 + 0.62 * t), at.y - jump * t), outCubic);
    await clock.wait(90);
    await clock.tween(
      190,
      (t) => put(w * (1.25 - 0.12 * t), w * (0.72 - 0.1 * t), at.y - jump + (jump - 26) * t),
      inCubic,
    );
    im.destroy();
  }
  /** Thrown from one place to another. */
  async fly(from: Point, to: Point, w: number, ms = 620): Promise<void> {
    const im = this.make(ROPE.spread);
    this.fx.box.bringToTop(im);
    play('draw');
    await this.clock.tween(
      ms,
      (t) => {
        const open = 0.25 + 0.75 * Math.min(1, t * 1.5);
        im.setDisplaySize(w * 1.15 * open, w * 0.72 * open)
          .setPosition(
            from.x + (to.x - from.x) * t,
            from.y + (to.y - 20 - from.y) * t - Math.sin(t * Math.PI) * 60,
          )
          .setRotation((1 - t) * 2.4);
      },
      inCubic,
    );
    im.destroy();
  }

  /** It lies over them from now on. `soon`: it was there before the screen opened. */
  over(key: string, at: () => Point, w: number, h: number, soon = false, wrap = false): void {
    this.free(key, false);
    const lying: Lying = { im: this.make(wrap ? ROPE.wrap : ROPE.drape), w, h, on: soon ? 1 : 0, at };
    this.lying.set(key, lying);
    if (soon) return;
    play('sandPit');
    void this.clock.tween(240, (t) => (lying.on = t), outBack);
  }
  has(key: string): boolean {
    return this.lying.has(key);
  }
  keys(): string[] {
    return [...this.lying.keys()];
  }
  /** Cut or thrown off: it slides to the ground and is gone. */
  free(key: string, seen = true): void {
    const l = this.lying.get(key);
    if (!l) return;
    this.lying.delete(key);
    if (!seen) {
      l.im.destroy();
      return;
    }
    const { y, scaleY } = l.im;
    const { x } = l.im;
    for (let i = 0; i < 5; i++)
      this.fx.put(FX.splinters, x + (i - 2) * 20, y, { size: 34, life: 420, vy: -50 });
    void this.clock
      .tween(420, (t) =>
        l.im
          .setScale(l.im.scaleX, scaleY * (1 - 0.75 * t))
          .setPosition(x, y + 26 * t)
          .setAlpha(1 - t),
      )
      .then(() => l.im.destroy());
  }

  step(dt: number): void {
    this.time += dt;
    for (const l of this.lying.values()) {
      const { x, y } = l.at();
      // They pull at it from below.
      const tug = Math.sin(this.time / 130 + l.w) * Math.sin(this.time / 610) * 0.035;
      const on = Math.max(0.05, l.on);
      l.im
        .setDisplaySize(l.w * (1.2 - 0.2 * on + tug), l.h * (0.35 + 0.65 * on - tug))
        .setPosition(x + tug * 30, y)
        .setAlpha(Math.min(1, on * 1.6));
    }
  }
}

/* ------------------------------------------------------------ the signs */

export interface Place {
  readonly key: string;
  readonly at: Point;
  /** The sand was dug up here; and there is a net in it. */
  readonly dug: boolean;
  readonly net: boolean;
}
/** How much of it can be seen, stage by stage: always fair, never said. */
export interface Ease {
  readonly sand: number;
  /** A loop of rope shows for so long, every so often; both equal: all the time. */
  readonly loop: readonly [show: number, every: number];
  readonly size: number;
  readonly birds: number;
}
export const EASE: readonly Ease[] = [
  { sand: 1, loop: [1, 1], size: 40, birds: 2 },
  { sand: 0.85, loop: [1200, 2600], size: 34, birds: 2 },
  { sand: 0.8, loop: [650, 3600], size: 28, birds: 2 },
  { sand: 0.72, loop: [480, 5200], size: 24, birds: 1 },
];

interface Mark {
  readonly sand: Phaser.GameObjects.Image;
  readonly loop: Phaser.GameObjects.Image;
  /** Each net pulls at its own time. */
  readonly late: number;
  on: number;
}
type Mood = 'away' | 'comes' | 'sits' | 'shies';
interface Bird {
  readonly im: Phaser.GameObjects.Image;
  readonly nudge: number;
  mood: Mood;
  to: string | null;
  x: number;
  y: number;
  from: Point;
  goal: Point;
  /** How long this has to go, and when it began. */
  since: number;
  ms: number;
}

/** What lies on the ground before the posts, and the birds over it. */
export class Ground {
  private readonly marks = new Map<string, Mark>();
  private readonly birds: Bird[] = [];
  private places: readonly Place[] = [];
  private time = 0;
  private on = 0;
  /** Nobody fights just now: the signs are there to be read. */
  quiet = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly fx: Effects,
    private readonly ease: Ease,
  ) {
    for (let i = 0; i < ease.birds; i++) {
      const im = new Phaser.GameObjects.Image(scene, -40, 0, `${ROPE.bird}-0`)
        .setOrigin(0.5, 0.9)
        .setAlpha(0);
      fx.box.add(im);
      const off = { x: -40, y: 120 };
      this.birds.push({
        im,
        nudge: i,
        mood: 'away',
        to: null,
        ...off,
        from: off,
        goal: off,
        since: 0,
        ms: 600 + i * 900,
      });
    }
  }

  show(places: readonly Place[]): void {
    this.places = places;
    for (const p of places) {
      if (this.marks.has(p.key)) continue;
      const sand = new Phaser.GameObjects.Image(this.scene, 0, 0, ROPE.sand)
        .setDisplaySize(132, 56)
        .setAlpha(0);
      const loop = new Phaser.GameObjects.Image(this.scene, 0, 0, ROPE.end).setOrigin(0.3, 0.86).setAlpha(0);
      this.fx.low.add([sand, loop]);
      this.marks.set(p.key, { sand, loop, late: this.marks.size * 1370, on: 0 });
    }
  }
  destroy(): void {
    for (const m of this.marks.values()) [m.sand, m.loop].forEach((im) => im.destroy());
    this.marks.clear();
    for (const b of this.birds.splice(0)) b.im.destroy();
  }
  /** It was trodden on, or dug out: nothing is to be seen there at once. */
  clear(key: string): void {
    const m = this.marks.get(key);
    if (m) m.on = 0;
  }

  step(dt: number): void {
    this.time += dt;
    this.on += ((this.quiet ? 1 : 0) - this.on) * Math.min(1, dt / 260);
    const { ease, time } = this;
    for (const [key, m] of this.marks) {
      const p = this.places.find((q) => q.key === key);
      m.on += ((p?.dug ? 1 : 0) - m.on) * Math.min(1, dt / 300);
      if (p) {
        m.sand.setPosition(p.at.x, p.at.y);
        m.loop.setPosition(p.at.x + 34, p.at.y + 4);
      }
      m.sand.setAlpha(ease.sand * m.on);
      const [show, every] = ease.loop;
      const t = show === every ? 0.5 : ((time + m.late) % every) / show;
      const out = t < 1 ? Math.min(1, Math.sin(t * Math.PI) * 2.2) : 0;
      // It stirs as if somebody pulled at the other end.
      const pull = Math.sin(time / 46) * (Math.sin(time / 420 + m.late) > 0.35 || show !== every ? 1 : 0.1);
      const size = ease.size * (0.35 + 0.65 * out);
      m.loop
        .setDisplaySize(size, size * 0.67 * (1 + 0.1 * pull))
        .setRotation(pull * 0.07)
        .setAlpha(p?.net ? out * m.on : 0);
    }
    for (const b of this.birds) this.fly(b, dt);
  }

  private perch(b: Bird, p: Place): Point {
    return { x: p.at.x - 18 + b.nudge * 30 + (Math.random() - 0.5) * 16, y: p.at.y + 4 + Math.random() * 8 };
  }
  private set(b: Bird, mood: Mood, goal: Point, ms: number): void {
    Object.assign(b, { mood, goal, ms, from: { x: b.x, y: b.y }, since: this.time });
  }
  private leave(b: Bird): void {
    b.to = null;
    this.set(b, 'away', { x: b.x < WIDTH / 2 ? -50 : WIDTH + 50, y: 110 + b.nudge * 40 }, 620);
  }
  private next(b: Bird): void {
    const all = this.places.filter((p) => p.key !== b.to);
    const taken = this.birds.filter((o) => o !== b && o.mood !== 'away').map((o) => o.to);
    const open = all.filter((p) => !taken.includes(p.key));
    const pool = open.length ? open : all.length ? all : this.places;
    const p = pool[Math.floor(Math.random() * pool.length)];
    if (!p) return this.leave(b);
    b.to = p.key;
    this.set(b, 'comes', this.perch(b, p), 760);
  }
  private fly(b: Bird, dt: number): void {
    const t = Math.min(1, (this.time - b.since) / b.ms);
    const here = this.places.find((p) => p.key === b.to);
    if (!this.quiet && b.mood !== 'away') this.leave(b);
    let frame = Math.sin(this.time / 38 + b.nudge) > 0 ? 2 : 3;
    if (b.mood === 'sits') {
      frame = Math.sin(this.time / 190 + b.nudge * 2) > 0.25 ? 1 : 0;
      // It hops a little.
      if (Math.random() < dt / 900) b.x += b.im.flipX ? -5 : 5;
      if (here?.net) this.set(b, 'shies', { x: b.x + 20, y: b.y - 70 }, 420);
      else if (t >= 1 || !here) this.next(b);
    } else {
      const k = t * t * (3 - 2 * t);
      b.x = b.from.x + (b.goal.x - b.from.x) * k;
      b.y = b.from.y + (b.goal.y - b.from.y) * k - Math.sin(t * Math.PI) * (b.mood === 'comes' ? 46 : 12);
      if (Math.abs(b.goal.x - b.from.x) > 6) b.im.setFlipX(b.goal.x < b.from.x);
      if (b.mood === 'comes' && here?.net && t > 0.8)
        // So low that it nearly sits, and up again.
        this.set(b, 'shies', { x: b.x + (b.x < WIDTH / 2 ? 34 : -34), y: b.y - 84 }, 520);
      else if (t >= 1) {
        if (b.mood === 'comes') this.set(b, 'sits', b.goal, 2300 + Math.random() * 1600);
        else if (b.mood === 'shies' || this.quiet) this.next(b);
      }
    }
    b.im.setTexture(`${ROPE.bird}-${frame}`).setDisplaySize(33, 30).setPosition(b.x, b.y).setAlpha(this.on);
  }
}
