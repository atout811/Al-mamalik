/**
 * Small life on the season map (docs/visual-language.md "Motion principles": motion has a source):
 * - looping pack sheets (trees sway, sheep graze, gold glints, fire burns) that only play while on screen;
 * - a few sheep and pawns wandering inside your own land, only updated while on screen;
 * - smoke from castle chimneys and from burned sites.
 * Everything stops on its first frame under reduced motion. Per-frame work is plain maths over a handful of
 * objects; the on-screen check for the loops runs twice a second.
 */
import type Phaser from 'phaser';
import { T_SHADOW } from '../ui/tsAssets.ts';

type Loop = { s: Phaser.GameObjects.Sprite; x: number; y: number };
type Sway = { s: Phaser.GameObjects.Sprite; x: number; y: number; phase: number; amp: number };
type Glint = {
  obj: Phaser.GameObjects.Image | Phaser.GameObjects.Arc;
  x: number;
  y: number;
  baseScale: number;
  phase: number;
  drift: number;
};
type Smoke = {
  puffs: Phaser.GameObjects.Arc[];
  x: number;
  y: number;
  phase: number;
  rise: number;
  size: number;
};
type CloudShadow = {
  obj: Phaser.GameObjects.Ellipse;
  x: number;
  y: number;
  vx: number;
  vy: number;
  bounds: number;
};
type BirdFlock = {
  g: Phaser.GameObjects.Graphics;
  x: number;
  y: number;
  vx: number;
  vy: number;
  phase: number;
  bounds: number;
};
type Walker = {
  s: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Image | null;
  home: [number, number];
  dest: [number, number] | null;
  goingToDest: boolean;
  room: number;
  idle: string;
  move: string;
  graze: string | null;
  target: [number, number] | null;
  until: number;
  speed: number;
  stepCount: number;
};

/** A group of objects that belong to one owner (cleared together). */
export type LifeGroup = 'world' | 'castles' | 'marks' | 'walkers' | 'builds';

const CULL_MS = 500;

/** Play a looping sheet from a frame picked by `seed` (wrapped to the sheet's length), so neighbours differ. */
export function playFrom(s: Phaser.GameObjects.Sprite, key: string, seed: number): void {
  const anim = s.scene.anims.get(key);
  const n = anim?.frames.length ?? 0;
  if (!n) return;
  s.play({ key, startFrame: Math.abs(Math.floor(seed)) % n });
}
const PAD = 90;

export class MapLife {
  private loops = new Map<LifeGroup, Loop[]>();
  private sways = new Map<LifeGroup, Sway[]>();
  private glints = new Map<LifeGroup, Glint[]>();
  private smokes = new Map<LifeGroup, Smoke[]>();
  private walkers: Walker[] = [];
  private cloudShadows: CloudShadow[] = [];
  private flocks: BirdFlock[] = [];
  private lastCull = -1e9;
  private lastTime = 0;
  private paused = false;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: Phaser.GameObjects.Layer,
    private readonly reduced: () => boolean,
  ) {}

  /**
   * Add an entry to its group until its picture is destroyed. A redraw can remove a picture without clearing the
   * group (a building's flag), and animating a destroyed one throws, which stops the whole map.
   */
  private keep<T>(
    groups: Map<LifeGroup, T[]>,
    group: LifeGroup,
    entry: T,
    pictures: readonly Phaser.GameObjects.GameObject[],
  ) {
    const list = groups.get(group) ?? [];
    list.push(entry);
    groups.set(group, list);
    const forget = () => {
      const at = list.indexOf(entry);
      if (at >= 0) list.splice(at, 1);
    };
    for (const o of pictures) o.once('destroy', forget);
  }

  /** Register a looping sheet (texture key = animation key) standing at world (x, y). */
  loop(s: Phaser.GameObjects.Sprite, x: number, y: number, group: LifeGroup = 'world') {
    this.keep(this.loops, group, { s, x, y }, [s]);
    s.setData('start', Math.floor(Math.abs(x * 7 + y * 3)) % 8);
    this.lastCull = -1e9;
  }

  /** Smooth sub-pixel GPU breeze sway around a sprite's anchored base (zero pixel slicing). */
  sway(
    s: Phaser.GameObjects.Sprite,
    x: number,
    y: number,
    phase: number,
    amp = 0.045,
    group: LifeGroup = 'world',
  ) {
    this.keep(this.sways, group, { s, x, y, phase, amp }, [s]);
  }

  /** Rising puffs: warm visible chimney smoke or dark smoke over a fire. Returns the puffs (caller owns them). */
  smoke(x: number, y: number, kind: 'chimney' | 'fire', phase: number, group: LifeGroup) {
    const chimney = kind === 'chimney';
    const puffs = [0, 1, 2, 3].map((k) =>
      this.scene.add
        .circle(
          x + k * 2,
          y - k * 9,
          chimney ? 4.2 + k * 1.4 : 5.5 + k * 2,
          chimney ? 0xfff6e2 : 0x3a2210,
          chimney ? 0.58 : 0.48,
        )
        .setDepth(3200 + y),
    );
    this.world.add(puffs);
    const smoke = { puffs, x, y, phase, rise: chimney ? 38 : 42, size: chimney ? 3.8 : 4.5 };
    this.keep(this.smokes, group, smoke, puffs);
    return puffs;
  }

  /** Soft drifting cloud shadows gliding slowly across the island for depth and living-sky feel. */
  addCloudShadows(worldSize: number, count = 6) {
    if (typeof this.scene.add.ellipse !== 'function') return;
    for (let k = 0; k < count; k++) {
      const rx = 95 + ((k * 37) % 75);
      const ry = rx * 0.52;
      const x = ((k * 0.618 + 0.12) % 1) * worldSize;
      const y = ((k * 0.381 + 0.18) % 1) * worldSize;
      const obj = this.scene.add.ellipse(x, y, rx * 2, ry * 2, 0x1b3a3a, 0.085).setDepth(2500);
      this.world.add(obj);
      this.cloudShadows.push({
        obj,
        x,
        y,
        vx: 9 + (k % 3) * 2.5,
        vy: 3.5 + (k % 2) * 1.5,
        bounds: worldSize,
      });
    }
  }

  /** Small V-formation flocks of tiny pixel birds gliding gently over the island. */
  addBirdFlocks(worldSize: number, count = 4) {
    for (let k = 0; k < count; k++) {
      const x = ((k * 0.29 + 0.2) % 1) * worldSize;
      const y = ((k * 0.47 + 0.15) % 1) * worldSize;
      const g = this.scene.add.graphics().setPosition(x, y).setDepth(2650);
      this.world.add(g);
      const flock: BirdFlock = {
        g,
        x,
        y,
        vx: 16 + (k % 3) * 4,
        vy: -5 + (k % 2) * 10,
        phase: k * 1.7,
        bounds: worldSize,
      };
      this.drawFlock(flock, 0);
      this.flocks.push(flock);
    }
  }

  private drawFlock(f: BirdFlock, flap: number) {
    const g = f.g;
    g.clear();
    const wingY = Math.sin(flap) * 2.2;
    const offsets: readonly [number, number][] = [
      [0, 0],
      [-7, -5],
      [-7, 5],
      [-14, -9],
    ];
    for (const [ox, oy] of offsets) {
      g.lineStyle(1.6, 0x2a1f18, 0.72);
      g.lineBetween(ox - 3, oy + wingY, ox, oy);
      g.lineBetween(ox, oy, ox + 3, oy + wingY);
    }
  }

  /** Register a subtle periodic resource/water glint standing at world (x, y). */
  glint(
    obj: Phaser.GameObjects.Image | Phaser.GameObjects.Arc,
    x: number,
    y: number,
    phase: number,
    drift = 0,
    group: LifeGroup = 'world',
  ) {
    this.keep(this.glints, group, { obj, x, y, baseScale: obj.scaleX || 1, phase, drift }, [obj]);
  }

  /** Forget a group's loops, glints and smoke (their objects are destroyed by the caller). */
  clear(group: LifeGroup) {
    this.loops.delete(group);
    this.sways.delete(group);
    this.glints.delete(group);
    this.smokes.delete(group);
    if (group === 'walkers') {
      for (const w of this.walkers) {
        w.s.destroy();
        w.shadow?.destroy();
      }
      this.walkers = [];
    }
  }

  /** A sheep or pawn that wanders within `room` of `home` (or commutes to `dest` if given). */
  walker(
    idle: string,
    move: string,
    home: [number, number],
    room: number,
    scale: number,
    speed: number,
    graze?: string,
    dest?: [number, number],
  ) {
    if (!this.scene.textures.exists(idle) || !this.scene.textures.exists(move)) return;
    const s = this.scene.add
      .sprite(home[0], home[1], idle, 0)
      .setOrigin(0.5, 0.78)
      .setScale(scale)
      .setDepth(10 + home[1]);
    const shadow = this.scene.textures.exists(T_SHADOW)
      ? this.scene.add
          .image(home[0], home[1], T_SHADOW)
          .setScale(scale * 0.5, scale * 0.22)
          .setAlpha(0.3)
          .setDepth(4.6)
      : null;
    this.world.add(shadow ? [shadow, s] : [s]);
    this.walkers.push({
      s,
      shadow,
      home,
      dest: dest ?? null,
      goingToDest: true,
      room,
      idle,
      move,
      graze: graze ?? null,
      target: null,
      until: 0,
      speed,
      stepCount: 0,
    });
    if (!this.reduced() && !this.paused && this.scene.anims.exists(idle)) s.play(idle);
  }

  setAmbientPaused(paused: boolean) {
    if (this.paused === paused) return;
    this.paused = paused;
    if (paused) {
      for (const list of this.loops.values())
        for (const l of list) if (l.s.anims?.isPlaying) l.s.anims.pause();
      for (const w of this.walkers) if (w.s.anims?.isPlaying) w.s.anims.pause();
    } else {
      this.lastCull = -1e9;
      if (!this.reduced()) {
        for (const w of this.walkers) {
          if (w.s.anims?.isPaused) w.s.anims.resume();
          else if (!w.s.anims?.isPlaying) {
            const key = w.target ? w.move : w.idle;
            if (this.scene.anims.exists(key)) w.s.play(key);
          }
        }
      }
    }
  }

  walkerObjects(): Phaser.GameObjects.GameObject[] {
    return this.walkers.flatMap((w) => (w.shadow ? [w.s, w.shadow] : [w.s]));
  }

  tick(time: number, view: Phaser.Geom.Rectangle, close: boolean) {
    const dt = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    if (this.reduced() || this.paused) return;
    const seen = (x: number, y: number) =>
      close && x > view.x - PAD && x < view.right + PAD && y > view.y - PAD && y < view.bottom + PAD;
    if (time - this.lastCull > CULL_MS) {
      this.lastCull = time;
      for (const list of this.loops.values())
        for (const l of list) {
          const on = seen(l.x, l.y);
          const a = l.s.anims;
          if (on && !a.isPlaying) {
            if (a.isPaused) a.resume();
            else if (this.scene.anims.exists(l.s.texture.key))
              playFrom(l.s, l.s.texture.key, l.s.getData('start') as number);
          } else if (!on && a.isPlaying) a.pause();
        }
    }
    for (const list of this.sways.values())
      for (const sw of list) {
        if (!seen(sw.x, sw.y)) continue;
        sw.s.setRotation(Math.sin(time / 1050 + sw.phase) * sw.amp);
      }
    for (const list of this.glints.values())
      for (const gl of list) {
        if (!seen(gl.x, gl.y)) continue;
        const wave = Math.sin(time / 1600 + gl.phase);
        const pulse = Math.max(0, wave);
        gl.obj.setAlpha(0.18 + pulse * 0.62);
        gl.obj.setScale(gl.baseScale * (0.85 + pulse * 0.3));
        if (gl.drift > 0) gl.obj.setPosition(gl.x + Math.cos(time / 2400 + gl.phase) * gl.drift, gl.y);
      }
    for (const list of this.smokes.values())
      for (const sm of list) {
        if (!seen(sm.x, sm.y)) continue;
        const n = sm.puffs.length;
        sm.puffs.forEach((p, k) => {
          const t = (time / 3000 + sm.phase + k / n) % 1;
          p.setPosition(sm.x + t * 14 + Math.sin(t * 5 + k) * 3.5, sm.y - t * sm.rise).setAlpha(
            0.62 * (1 - t) * Math.min(1, t * 4),
          );
          p.setRadius(sm.size + t * sm.size * 1.9);
        });
      }
    for (const cs of this.cloudShadows) {
      cs.x = (cs.x + cs.vx * dt + cs.bounds) % cs.bounds;
      cs.y = (cs.y + cs.vy * dt + cs.bounds) % cs.bounds;
      cs.obj.setPosition(cs.x, cs.y);
    }
    for (const f of this.flocks) {
      f.x = (f.x + f.vx * dt + f.bounds) % f.bounds;
      f.y = (f.y + f.vy * dt + f.bounds) % f.bounds;
      const vis =
        f.x > view.x - PAD && f.x < view.right + PAD && f.y > view.y - PAD && f.y < view.bottom + PAD;
      f.g.setVisible(vis);
      if (vis) {
        f.g.setPosition(f.x, f.y);
        this.drawFlock(f, time / 160 + f.phase);
      }
    }
    for (const w of this.walkers) {
      if (!seen(w.s.x, w.s.y)) continue;
      if (!w.target) {
        if (time < w.until) continue;
        if (w.dest) {
          w.target = w.goingToDest ? w.dest : w.home;
          w.goingToDest = !w.goingToDest;
        } else {
          const hash = (salt: number) => {
            const v =
              Math.sin((w.home[0] * 0.13 + w.home[1] * 0.07 + w.stepCount * 11.3 + salt) * 12.9898) *
              43758.5453;
            return v - Math.floor(v);
          };
          const a = hash(1) * Math.PI * 2;
          const d = w.room * (0.25 + hash(2) * 0.5);
          w.target = [w.home[0] + Math.cos(a) * d, w.home[1] + Math.sin(a) * d * 0.7];
        }
        if (this.scene.anims.exists(w.move)) w.s.play(w.move);
      }
      const [tx, ty] = w.target;
      const dx = tx - w.s.x;
      const dy = ty - w.s.y;
      const dist = Math.hypot(dx, dy);
      const step = w.speed * dt;
      if (dist <= step) {
        w.s.setPosition(tx, ty);
        w.target = null;
        w.stepCount += 1;
        w.until = time + 2600 + ((w.stepCount * 1733) % 4200);
        const rest = w.graze && w.stepCount % 2 === 1 && this.scene.anims.exists(w.graze) ? w.graze : w.idle;
        if (this.scene.anims.exists(rest)) w.s.play(rest);
      } else {
        w.s.setPosition(w.s.x + (dx / dist) * step, w.s.y + (dy / dist) * step).setFlipX(dx < 0);
      }
      w.s.setDepth(10 + w.s.y);
      w.shadow?.setPosition(w.s.x, w.s.y);
    }
  }

  motionChanged() {
    const reduced = this.reduced();
    for (const list of this.loops.values())
      for (const l of list) {
        if (reduced) l.s.stop().setFrame(0);
      }
    for (const w of this.walkers) {
      if (reduced) w.s.stop().setFrame(0);
      else if (!this.paused && this.scene.anims.exists(w.idle)) w.s.play(w.idle);
    }
    for (const list of this.sways.values())
      for (const sw of list) {
        if (reduced) sw.s.setRotation(0);
      }
    for (const list of this.glints.values())
      for (const gl of list) {
        gl.obj.setAlpha(reduced ? 0.35 : 0.45).setScale(gl.baseScale);
        if (gl.drift > 0) gl.obj.setPosition(gl.x, gl.y);
      }
    for (const list of this.smokes.values())
      for (const sm of list)
        sm.puffs.forEach((p, k) => p.setPosition(sm.x, sm.y - k * 8).setAlpha(reduced ? 0.35 : 0.5));
    this.lastCull = -1e9;
  }
}
