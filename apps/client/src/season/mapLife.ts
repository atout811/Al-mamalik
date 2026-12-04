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
type Smoke = {
  puffs: Phaser.GameObjects.Arc[];
  x: number;
  y: number;
  phase: number;
  rise: number;
  size: number;
};
type Walker = {
  s: Phaser.GameObjects.Sprite;
  shadow: Phaser.GameObjects.Image | null;
  home: [number, number];
  room: number;
  idle: string;
  move: string;
  target: [number, number] | null;
  until: number;
  speed: number;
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
  private smokes = new Map<LifeGroup, Smoke[]>();
  private walkers: Walker[] = [];
  private lastCull = -1e9;
  private lastTime = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly world: Phaser.GameObjects.Layer,
    private readonly reduced: () => boolean,
  ) {}

  /** Register a looping sheet (texture key = animation key) standing at world (x, y). */
  loop(s: Phaser.GameObjects.Sprite, x: number, y: number, group: LifeGroup = 'world') {
    const list = this.loops.get(group) ?? [];
    list.push({ s, x, y });
    this.loops.set(group, list);
    s.setData('start', Math.floor(Math.abs(x * 7 + y * 3)) % 8);
    this.lastCull = -1e9;
  }

  /** Rising puffs: pale chimney smoke or dark smoke over a fire. Returns the puffs (caller owns them). */
  smoke(x: number, y: number, kind: 'chimney' | 'fire', phase: number, group: LifeGroup) {
    const chimney = kind === 'chimney';
    const puffs = [0, 1, 2].map((k) =>
      this.scene.add
        .circle(
          x,
          y - k * 8,
          chimney ? 3 + k : 5 + k * 2,
          chimney ? 0xf0e2c0 : 0x3a2210,
          chimney ? 0.5 : 0.45,
        )
        .setDepth(3200 + y),
    );
    this.world.add(puffs);
    const list = this.smokes.get(group) ?? [];
    list.push({ puffs, x, y, phase, rise: chimney ? 22 : 30, size: chimney ? 2.5 : 4 });
    this.smokes.set(group, list);
    return puffs;
  }

  /** Forget a group's loops and smoke (their objects are destroyed by the caller). */
  clear(group: LifeGroup) {
    this.loops.delete(group);
    this.smokes.delete(group);
    if (group === 'walkers') {
      for (const w of this.walkers) {
        w.s.destroy();
        w.shadow?.destroy();
      }
      this.walkers = [];
    }
  }

  /** A sheep or pawn that wanders within `room` of `home`. Both keys are looping sheets. */
  walker(idle: string, move: string, home: [number, number], room: number, scale: number, speed: number) {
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
    this.walkers.push({ s, shadow, home, room, idle, move, target: null, until: 0, speed });
    if (!this.reduced() && this.scene.anims.exists(idle)) s.play(idle);
  }

  walkerObjects(): Phaser.GameObjects.GameObject[] {
    return this.walkers.flatMap((w) => (w.shadow ? [w.s, w.shadow] : [w.s]));
  }

  tick(time: number, view: Phaser.Geom.Rectangle, close: boolean) {
    const dt = Math.min(0.1, Math.max(0, (time - this.lastTime) / 1000));
    this.lastTime = time;
    if (this.reduced()) return;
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
    for (const list of this.smokes.values())
      for (const sm of list) {
        if (!seen(sm.x, sm.y)) continue;
        sm.puffs.forEach((p, k) => {
          const t = (time / 2400 + sm.phase + k / 3) % 1;
          p.setPosition(sm.x + Math.sin(t * 6 + k) * 3, sm.y - t * sm.rise).setAlpha(0.55 * (1 - t));
          p.setRadius(sm.size + t * sm.size * 1.8);
        });
      }
    for (const w of this.walkers) {
      if (!seen(w.s.x, w.s.y)) continue;
      if (!w.target) {
        if (time < w.until) continue;
        const a = Math.random() * Math.PI * 2;
        const d = w.room * (0.25 + Math.random() * 0.5);
        w.target = [w.home[0] + Math.cos(a) * d, w.home[1] + Math.sin(a) * d * 0.7];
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
        w.until = time + 2500 + Math.random() * 5000;
        if (this.scene.anims.exists(w.idle)) w.s.play(w.idle);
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
      else if (this.scene.anims.exists(w.idle)) w.s.play(w.idle);
    }
    for (const list of this.smokes.values())
      for (const sm of list)
        sm.puffs.forEach((p, k) => p.setPosition(sm.x, sm.y - k * 8).setAlpha(reduced ? 0.35 : 0.5));
    this.lastCull = -1e9;
  }
}
