/** The bandits' side of the picture: the place, its three posts and the men on them, who run where the rules send them. */
import Phaser from 'phaser';
import { FX, type Effects } from '../turns/fx.ts';
import {
  crew,
  placeOf,
  post,
  SPOTS,
  stands,
  type Answer,
  type Part,
  type Kind,
  type Post,
  type Raid,
  type Spot,
} from './den.ts';

export type FoeKind = 'raider' | 'archer' | 'brute' | 'chief' | 'rider';
type Pose = 'idle' | 'run' | 'ready' | 'strike' | 'hit' | 'down' | 'laugh' | 'kneel';
const CELL: Record<FoeKind, Partial<Record<Pose, number>>> = {
  raider: { idle: 0, run: 1, ready: 2, strike: 3, hit: 4, down: 5 },
  archer: { idle: 0, run: 1, ready: 2, strike: 3, hit: 4, down: 5 },
  brute: { idle: 0, run: 1, ready: 2, strike: 3, hit: 4, down: 5 },
  chief: { idle: 0, run: 1, ready: 2, strike: 3, hit: 4, down: 5, laugh: 6, kneel: 7 },
  rider: { idle: 0, run: 1, ready: 1, strike: 2, hit: 3, down: 3 },
};
const SIZE: Record<FoeKind, number> = { raider: 54, archer: 54, brute: 62, chief: 96, rider: 82 };
export const foeArt = (k: FoeKind) => `den-${k}`;
export const kindArt = (k: Kind, broken = false) => `den-${k}${broken ? '-broken' : ''}`;
/** The same thing once its oil or its stones are gone, cut out of the painting. */
export const emptyArt = (k: Kind) => `den-${k}-empty`;
export function cutEmpty(scene: Phaser.Scene): void {
  const cut = (kind: Kind, draw: (c: CanvasRenderingContext2D, from: CanvasImageSource) => void) => {
    if (scene.textures.exists(emptyArt(kind))) return;
    const from = scene.textures.get(kindArt(kind)).getSourceImage() as HTMLImageElement;
    const to = scene.textures.createCanvas(emptyArt(kind), from.width, from.height);
    if (!to) return;
    to.context.drawImage(from, 0, 0);
    draw(to.context, from);
    to.refresh();
  };
  cut('gate', (c, from) => {
    // The roof beside the pot goes on where it stood.
    c.clearRect(150, 0, 192, 130);
    c.drawImage(from, 96, 84, 50, 46, 146, 84, 200, 46);
  });
  cut('ledge', (c) => {
    c.clearRect(40, 0, 262, 160);
    c.clearRect(100, 150, 200, 34);
  });
}
export const KINDS: readonly Kind[] = ['tower', 'ledge', 'barricade', 'gate', 'wall', 'fence', 'tent', 'pen'];
export const FOES: readonly FoeKind[] = ['raider', 'archer', 'brute', 'chief', 'rider'];
/** How wide each post stands, and how high up its men may stand on it. */
const BUILD: Record<Kind, { w: number; up: number; on: number }> = {
  tower: { w: 118, up: 74, on: 4 },
  ledge: { w: 126, up: 52, on: 4 },
  barricade: { w: 138, up: 0, on: 0 },
  gate: { w: 158, up: 92, on: 6 },
  wall: { w: 128, up: 0, on: 0 },
  fence: { w: 128, up: 0, on: 0 },
  tent: { w: 126, up: 0, on: 0 },
  pen: { w: 128, up: 0, on: 0 },
  chief: { w: 100, up: 0, on: 0 },
};

export interface Foe {
  readonly kind: FoeKind;
  readonly im: Phaser.GameObjects.Image;
  readonly shade: Phaser.GameObjects.Image;
  readonly nudge: number;
  spot: Spot;
  role: 'men' | 'hidden' | 'busy';
  x: number;
  y: number;
  /** How far above the ground: on a tower, or thrown. */
  z: number;
  goal: { x: number; y: number; z: number; speed: number } | null;
  pose: Pose;
  /** Keeps its pose until told otherwise. */
  held: boolean;
  alive: boolean;
  fly: { vx: number; vy: number; vz: number } | null;
  /** Drawn behind what stands on this line. */
  back: number;
  fade: number;
  /** Out of the fight: gone from sight once he is where he runs to. */
  leaving: boolean;
  jar: Phaser.GameObjects.Image | null;
}
interface View {
  readonly spot: Spot;
  readonly kind: Kind;
  readonly im: Phaser.GameObjects.Image | null;
  readonly x: number;
  readonly y: number;
  readonly high: number;
  jolt: number;
}

export class Camp {
  foes: Foe[] = [];
  chief: Foe | null = null;
  private views: View[] = [];
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly box: Phaser.GameObjects.Container,
    private readonly ground: Phaser.GameObjects.Container,
    private readonly fx: Effects,
    /** Where things stand. */
    private readonly line: number,
  ) {}

  view(spot: Spot): View {
    return this.views[SPOTS.indexOf(spot)] as View;
  }
  of(spot: Spot): Foe[] {
    return this.foes.filter((f) => f.alive && f.spot === spot);
  }
  /** Where a blow on this post is aimed. */
  aim(spot: Spot): { x: number; y: number } {
    const v = this.view(spot);
    return { x: v.x, y: v.y - Math.min(56, v.high * 0.45) };
  }
  /** What stands at this place of a post, as the eye sees it. */
  partAt(p: Post, at: { x: number; y: number }): Part | null {
    const v = this.view(p.spot);
    const [x, y] = [Math.abs(at.x - v.x), v.y - at.y];
    if (x > BUILD[v.kind].w / 2 + 8 || y < -28 || y > v.high + 10) return null;
    if (v.kind === 'chief') return x < 26 && y > 8 ? 'base' : 'men';
    const { up } = BUILD[v.kind];
    if (v.kind === 'gate' && !p.spent && y > 122 && x < 40) return 'load';
    if (v.kind === 'ledge' && !p.spent && y > 40) return 'load';
    if (up && y > up - 6) return 'men';
    return y > (up ? 22 : 30) ? 'base' : 'men';
  }
  /** Its oil or its stones are gone. */
  empty(spot: Spot): void {
    const v = this.view(spot);
    v.im?.setTexture(emptyArt(v.kind));
  }
  top(spot: Spot): number {
    const v = this.view(spot);
    return v.y - v.high;
  }

  /** Clears the stage and puts up the next place. */
  build(d: Raid): void {
    for (const f of this.foes) this.drop(f);
    if (this.chief) this.drop(this.chief);
    for (const v of this.views) v.im?.destroy();
    this.foes = [];
    this.chief = null;
    this.views = d.posts.map((p) => {
      const x = p.spot === 'left' ? 72 : p.spot === 'mid' ? 195 : 318;
      const y = this.line + (p.spot === 'mid' ? (p.kind === 'chief' ? 26 : -6) : 8);
      if (p.kind === 'chief') return { spot: p.spot, kind: p.kind, im: null, x, y, high: 92, jolt: 0 };
      const im = new Phaser.GameObjects.Image(this.scene, x, y, kindArt(p.kind)).setOrigin(0.5, 0.96);
      im.setScale(BUILD[p.kind].w / im.width);
      this.box.add(im);
      return { spot: p.spot, kind: p.kind, im, x, y, high: im.displayHeight * 0.92, jolt: 0 };
    });
    for (const p of d.posts) {
      for (let i = 0; i < p.men; i++) this.foes.push(this.make(this.sort(p, i), p.spot));
      if (p.kind === 'chief') this.chief = this.make('chief', p.spot);
    }
    for (const p of d.posts) {
      if (p.kind === 'chief') continue;
      if (!stands(p)) this.wreck(p.spot);
      else if (p.spent) this.empty(p.spot);
    }
    this.settle(d, 0);
    for (const f of this.foes) this.put(f);
    const { chief } = this;
    if (chief) [chief.x, chief.y] = [this.view('mid').x, this.view('mid').y];
  }

  private sort(p: Post, i: number): FoeKind {
    if (p.kind === 'pen') return i < 3 ? 'rider' : 'raider';
    if (p.onset === 'rocks') return i < 3 ? 'brute' : 'raider';
    return p.onset === 'arrows' ? 'archer' : 'raider';
  }

  private make(kind: FoeKind, spot: Spot): Foe {
    const { scene } = this;
    const im = new Phaser.GameObjects.Image(scene, 0, 0, foeArt(kind), 0).setOrigin(0.5, 0.9);
    const shade = new Phaser.GameObjects.Image(scene, 0, 0, 'turn-shadow');
    this.box.add(im);
    this.ground.add(shade);
    return {
      kind,
      im,
      shade,
      spot,
      nudge: Math.random(),
      role: 'men',
      x: 195,
      y: this.line - 40,
      z: 0,
      goal: null,
      pose: 'idle',
      held: false,
      alive: true,
      fly: null,
      back: 0,
      fade: 1,
      leaving: false,
      jar: null,
    };
  }
  private drop(f: Foe): void {
    f.im.destroy();
    f.shade.destroy();
    f.jar?.destroy();
    f.jar = null;
  }
  private put(f: Foe): void {
    if (f.goal) [f.x, f.y, f.z] = [f.goal.x, f.goal.y, f.goal.z];
    f.goal = null;
  }

  /** Man `i` of the `n` who stand on a post for all to see. */
  private slot(v: View, i: number, n: number): { x: number; y: number; z: number } {
    const { up, on } = BUILD[v.kind];
    if (v.kind === 'chief') {
      // Round their chief, most of them in front of him.
      const out = Math.min(n, 11);
      const [k, of, wide, deep] = i < out ? [i, out, 74, 30] : [i - out, n - out, 52, 12];
      const a = Math.PI * (0.02 + (0.96 * (k + 0.5)) / Math.max(1, of));
      return { x: v.x + Math.cos(a) * (wide - (k % 2) * 10), y: v.y - 6 + Math.sin(a) * deep, z: 0 };
    }
    const broken = v.im?.texture.key === kindArt(v.kind, true);
    if (i < on && !broken) return { x: v.x + (i - (Math.min(on, n) - 1) / 2) * 20, y: v.y - 2, z: up };
    const k = broken ? i : i - on;
    const left = broken ? n : Math.max(0, n - on);
    const cols = left > 18 ? 7 : left > 8 ? 5 : 4;
    // However many there are, they do not reach the player's own men.
    const deep = Math.min(12, 66 / Math.ceil(left / cols));
    const row = Math.floor(k / cols);
    const inRow = Math.min(cols, left - row * cols);
    return {
      x: v.x + ((k % cols) - (inRow - 1) / 2) * (cols > 5 ? 17 : cols > 4 ? 22 : 25) + (row % 2) * 6,
      y: v.y + 7 + row * deep,
      z: 0,
    };
  }

  /** Everybody goes to where the rules have him. Counts that differ are put right without a word. */
  settle(d: Raid, speed: number): void {
    for (const p of d.posts) {
      const v = this.view(p.spot);
      if (!stands(p)) for (const f of this.of(p.spot)) if (placeOf(d) === 'yard') f.spot = 'mid';
      const here = this.of(p.spot);
      while (here.length > crew(p)) {
        const f = here.pop() as Foe;
        f.alive = false;
        f.fade = 0;
      }
      while (here.length < crew(p)) {
        const f = this.make(this.sort(p, 2), p.spot);
        this.foes.push(f);
        here.push(f);
      }
      // The ones who shoot stand up on the post, as long as there are any.
      const rank = (f: Foe) => (f.role === 'men' ? 0 : 1) + (f.kind === 'raider' ? 0.5 : 0);
      here.sort((a, b) => rank(a) - rank(b));
      here.forEach((f, i) => {
        f.role = i < p.men ? 'men' : i < p.men + p.hidden ? 'hidden' : 'busy';
        f.held = false;
        f.back = f.role === 'hidden' ? -30 : 0;
        const k = i - p.men;
        const at =
          f.role === 'men'
            ? this.slot(v, i, p.men)
            : f.role === 'hidden'
              ? // Half of him shows beside the post.
                {
                  x: v.x + (k % 2 ? 1 : -1) * (BUILD[v.kind].w * 0.4 + (k >> 1) * 5),
                  y: v.y - 8 - (k >> 1) * 5,
                  z: 0,
                }
              : { x: v.x + (k - (p.busy - 1) / 2) * 30, y: v.y + 24, z: 0 };
        f.goal = { ...at, speed: speed || 400 };
      });
    }
  }

  /** Knocks down the ones nearest to the blow. */
  fell(spot: Spot, n: number, at: { x: number; y: number }, force = 1): void {
    const near = this.of(spot).sort((a, b) => {
      const far = (f: Foe) => (f.role === 'hidden' ? -200 : 0) + Math.hypot(f.x - at.x, f.y - f.z - at.y);
      return far(a) - far(b);
    });
    for (const f of near.slice(0, n)) {
      f.alive = false;
      f.goal = null;
      f.held = true;
      f.pose = 'hit';
      f.jar?.destroy();
      f.jar = null;
      const side = Math.sign(f.x - at.x) || (f.nudge < 0.5 ? -1 : 1);
      f.fly = {
        vx: side * (40 + f.nudge * 90) * force,
        vy: -(10 + f.nudge * 30),
        vz: (170 + f.nudge * 130) * force,
      };
    }
  }

  /** They run where the answer sends them; with a bluff they are out of sight halfway and creep back. */
  async go(a: Answer, d: Raid, wait: (ms: number) => Promise<void>): Promise<void> {
    if (!a.from) return;
    const from = this.view(a.from);
    const to = this.view(a.to);
    const side = Math.sign(to.x - from.x);
    const runners = this.of(a.from)
      .sort((p, q) => (q.x - p.x) * side + (p.kind === 'raider' ? -40 : 0) - (q.kind === 'raider' ? -40 : 0))
      .slice(0, a.men);
    for (const f of runners) {
      f.back = 0;
      if (a.kind === 'water') this.give(f);
      else if (a.kind === 'brace') f.spot = a.to;
    }
    if (a.kind === 'water') for (const f of runners) f.spot = a.to;
    if (a.kind !== 'bluff') {
      this.settle(d, 170);
      await wait(1150);
      return;
    }
    // Behind the rocks between the posts.
    runners.forEach((f, i) => {
      f.back = -60;
      f.goal = { x: from.x + (to.x - from.x) * 0.42, y: from.y - 34 - i * 2, z: 0, speed: 150 };
    });
    for (let i = 0; i < 9; i++) {
      await wait(110);
      if (i > 3) for (const f of runners) f.fade = Math.max(0, f.fade - 0.22);
    }
    this.settle(d, 90);
    await wait(150);
    for (const f of runners) f.fade = 1;
  }

  private give(f: Foe): void {
    f.jar?.destroy();
    f.jar = new Phaser.GameObjects.Image(this.scene, f.x, f.y, 'den-waterpot').setDisplaySize(24, 24);
    this.box.add(f.jar);
  }
  /** The jars are empty. */
  pour(): void {
    for (const f of this.foes)
      if (f.jar) {
        this.fx.put(FX.cloud, f.x, f.y - 30, { size: 60, grow: 2, vy: -50, life: 700, alpha: 0.8 });
        f.jar.destroy();
        f.jar = null;
      }
  }

  pose(foes: readonly Foe[], pose: Pose): void {
    for (const f of foes) {
      f.pose = pose;
      f.held = pose !== 'idle';
    }
  }

  /** What is left of a post that fell. */
  wreck(spot: Spot): void {
    const v = this.view(spot);
    if (!v.im) return;
    const { w } = BUILD[v.kind];
    v.im.setTexture(kindArt(v.kind, true));
    v.im.setScale(w / v.im.width).setTint(0xffffff);
    for (const f of this.of(spot)) if (f.goal) f.goal.z = 0;
  }
  /** Everybody who can still run is gone. */
  scatter(): void {
    for (const f of this.foes)
      if (f.alive && !f.fly) {
        f.back = -60;
        f.goal = { x: 195 + (f.x - 195) * 0.4, y: this.line - 46, z: 0, speed: 150 + f.nudge * 70 };
        f.held = false;
        f.leaving = true;
      }
  }

  jolt(spot: Spot, much = 1): void {
    this.view(spot).jolt = much;
  }

  step(dt: number, burning: (spot: Spot) => boolean, tint: number): void {
    const s = dt / 1000;
    this.time += dt;
    for (const v of this.views) {
      v.jolt = Math.max(0, v.jolt - s * 3.2);
      v.im?.setPosition(v.x + Math.sin(this.time / 16) * v.jolt * 5, v.y).setTint(tint);
      if (v.im && burning(v.spot) && Math.random() < dt / 70) {
        const x = v.x + (Math.random() - 0.5) * BUILD[v.kind].w * 0.7;
        const y = v.y - Math.random() * v.high * 0.8;
        this.fx.put(Math.random() < 0.6 ? FX.flame : FX.blaze, x, y, {
          size: 26 + Math.random() * 30,
          grow: 1.3,
          life: 420,
          vy: -46,
        });
        if (Math.random() < 0.25)
          this.fx.put(FX.smoke, x, y - 24, { size: 40, grow: 2, life: 1000, vy: -70, alpha: 0.55 });
      }
    }
    const all = this.chief ? [...this.foes, this.chief] : this.foes;
    for (const f of all) this.move(f, s, tint);
    this.foes = this.foes.filter((f) => {
      if (f.alive || f.fly || f.fade > 0) return true;
      this.drop(f);
      return false;
    });
    // By where they stand, whoever hides behind what he hides behind.
    const depth = new Map<unknown, number>();
    for (const v of this.views) if (v.im) depth.set(v.im, v.y);
    for (const f of all) {
      depth.set(f.im, f.y + f.back + (f.z > 0 && !f.fly ? 3 : 0));
      if (f.jar) depth.set(f.jar, f.y + 1);
    }
    this.box.list.sort((a, b) => (depth.get(a) ?? 0) - (depth.get(b) ?? 0));
  }

  private move(f: Foe, s: number, tint: number): void {
    let running = false;
    if (f.fly) {
      f.x += f.fly.vx * s;
      f.y += f.fly.vy * s;
      f.z += f.fly.vz * s;
      f.fly.vz -= 780 * s;
      f.im.rotation += (f.fly.vx > 0 ? 6 : -6) * s;
      if (f.z <= 0 && f.fly.vz < 0) {
        f.z = 0;
        f.fly = null;
        f.im.rotation = 0;
        f.pose = 'down';
        f.fade = 2.4;
        this.fx.dust(f.x, f.y, 3, 18, 28);
      }
    } else if (!f.alive || (f.leaving && !f.goal)) f.fade = Math.max(0, f.fade - s * (f.leaving ? 3 : 1));
    else if (f.goal) {
      const { goal } = f;
      const far = Math.hypot(goal.x - f.x, goal.y - f.y);
      const step = goal.speed * s;
      if (far <= step + 0.5) {
        [f.x, f.y] = [goal.x, goal.y];
        // Up the ladder.
        f.z += Math.sign(goal.z - f.z) * Math.min(Math.abs(goal.z - f.z), 260 * s);
        if (Math.abs(goal.z - f.z) < 0.5) f.goal = null;
      } else {
        running = far > 5;
        if (goal.z < f.z) f.z = Math.max(goal.z, f.z - 260 * s);
        f.x += ((goal.x - f.x) / far) * step;
        f.y += ((goal.y - f.y) / far) * step;
        if (running) f.im.setFlipX(goal.x < f.x);
      }
    }
    const beat = this.time / 1000 + f.nudge * 6;
    const pose: Pose = running && !f.held ? (Math.sin(beat * 19) > 0 ? 'run' : 'ready') : f.pose;
    const cells = CELL[f.kind];
    const striding = running && !f.held && f.kind !== 'rider';
    f.im.setFrame(String(striding ? cells.run : (cells[pose] ?? 0)));
    const size = SIZE[f.kind];
    const breath = running || f.fly || !f.alive ? 0 : Math.sin(beat * 3.4) * 0.018;
    const hop = running ? Math.abs(Math.sin(beat * 12)) * 5 : 0;
    const unit = size / f.im.width;
    f.im
      .setScale(unit, unit * (1 + breath))
      .setPosition(f.x, f.y - f.z - hop)
      .setTint(tint)
      .setAlpha(Math.min(1, f.fade));
    f.shade
      .setPosition(f.x, f.y + 1)
      .setDisplaySize(size * 0.62, size * 0.2)
      .setAlpha(f.z > 30 && !f.fly ? 0 : Math.min(0.8, f.fade));
    f.jar?.setPosition(f.x, f.y - f.z - size * 0.86 - hop);
  }

  /** Steel that catches the light where somebody hides. */
  glint(d: Raid): void {
    for (const spot of SPOTS) {
      const p = post(d, spot);
      if (!stands(p) || !p.hidden) continue;
      const hiding = this.of(spot).filter((f) => f.role === 'hidden');
      const f = hiding[Math.floor(Math.random() * hiding.length)];
      if (f) this.fx.put(FX.spark, f.x, f.y - 34, { size: 42, life: 420, spin: 3, add: true });
    }
  }

  /** Whether the chief is in this place. */
  static has(d: Raid): boolean {
    return placeOf(d) === 'yard';
  }
}
