/** The scorpion's painted parts, moved by the fight in turns. The scene sets the pose; `draw` puts every part in place. */
import Phaser from 'phaser';
import type { Coat, Duel, Limb } from './duel.ts';
import { FX, FX_KEY } from './fx.ts';
import { onHer, placeOn, tailPoints } from './shape.ts';

export interface ClawPose {
  dx: number;
  dy: number;
  /** Degrees; positive opens the claw outwards on both sides. */
  turn: number;
  size: number;
}
export const REST: Readonly<ClawPose> = { dx: 0, dy: 0, turn: 4, size: 1 };
/** Both claws folded over her chest. */
export const SHUT: Readonly<ClawPose> = { dx: 14, dy: 2, turn: -36, size: 1.02 };
/** Thrown wide: the chest is bare. */
export const WIDE: Readonly<ClawPose> = { dx: -4, dy: -8, turn: 82, size: 1.02 };

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixClaw = (a: Readonly<ClawPose>, b: Readonly<ClawPose>, t: number): ClawPose => ({
  dx: mix(a.dx, b.dx, t),
  dy: mix(a.dy, b.dy, t),
  turn: mix(a.turn, b.turn, t),
  size: mix(a.size, b.size, t),
});

/** A caught claw hangs. */
export const LIMP: Readonly<ClawPose> = { dx: 2, dy: 14, turn: 2, size: 1 };
/** Up and drawn back: she will strike with it. */
export const LIFTED: Readonly<ClawPose> = { dx: -4, dy: -10, turn: 112, size: 1.1 };

export const coatArt = (coat: Coat) => `turn-coat-${coat}`;
/** Where the pieces of a coat lie: along the tail, along a claw, over the chest. The last one falls first. */
const ON_TAIL = [0.5, 0.68, 0.86] as const;
/** From its shoulder, by side: the left claw is a pincer, the right one a blade. */
const ON_CLAW = {
  left: [
    { x: -27, y: 53 },
    { x: 17, y: 49 },
    { x: -17, y: 22 },
  ],
  right: [
    { x: 35, y: 62 },
    { x: 41, y: 37 },
    { x: 37, y: 12 },
  ],
} as const;
const CLAW_MIDDLE = { left: { x: -17, y: 43 }, right: { x: 40, y: 38 } } as const;
const ON_BELLY = [
  { x: 0, y: 47 },
  { x: 0, y: 30 },
  { x: 0, y: 13 },
] as const;
interface Piece {
  readonly limb: Limb;
  /** Its place in the coat, from the one that falls last. */
  readonly layer: number;
  readonly side: -1 | 0 | 1;
  readonly im: Phaser.GameObjects.Image;
}

const SEGMENTS = 15;
/** Stretched out, the tail shows more plates, so they never part. */
const PLATES = 30;
const PLATE_GAP = 15;
const BODY = 200;
export const REST_TIP = { x: 92, y: -52 } as const;

/** Whatever a scene can move like her. */
export type Puppet = { [K in keyof Rig]: Rig[K] };

export class Rig {
  x = 0;
  y = 0;
  size = 1.45;
  /** 1 = all of her above the sand, 0 = gone. */
  up = 1;
  /** Degrees: 180 lies on her back. */
  roll = 0;
  left: ClawPose = { ...REST };
  right: ClawPose = { ...REST };
  /** Where the sting is, from her middle, in her own measure. */
  tip = { x: REST_TIP.x as number, y: REST_TIP.y as number };
  strike = 0;
  /** How bare and bright the chest is, 0..1. */
  chest = 0;
  /** Limbs that are off for good. */
  readonly lost = new Set<Limb>();
  /** The claw that is aimed at. */
  side: -1 | 1 = 1;
  jolt = 0;
  readonly body: Phaser.GameObjects.Container;
  readonly tail: Phaser.GameObjects.Container;
  readonly arms: Phaser.GameObjects.Container;
  readonly image: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly parts: Phaser.GameObjects.Image[];
  readonly stinger: Phaser.GameObjects.Image;
  private readonly claws: Phaser.GameObjects.Image[];
  /** The wound where her chest was. */
  private readonly wound: Phaser.GameObjects.Image;
  private pieces: Piece[] = [];

  constructor(private readonly scene: Phaser.Scene) {
    const make = (key: string, width: number, ox = 0.5, oy = 0.5) => {
      const im = new Phaser.GameObjects.Image(scene, 0, 0, key).setOrigin(ox, oy);
      return im.setScale(width / im.width);
    };
    this.parts = Array.from({ length: PLATES }, () => make('beast-segment', 31));
    this.stinger = make('beast-stinger', 21, 0.5, 0.1);
    this.tail = scene.add.container(0, 0, [...this.parts, this.stinger]);
    this.image = make('beast-body', BODY);
    this.glow = make('turn-glow', 120).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffd75e);
    this.wound = new Phaser.GameObjects.Image(scene, 0, 24, FX_KEY, String(FX.scorch))
      .setDisplaySize(112, 112)
      .setVisible(false);
    this.body = scene.add.container(0, 0, [this.image, this.wound, this.glow]);
    this.claws = [make('beast-claw_left', 74, 0.6, 0.08), make('beast-claw_right', 68, 0.17, 0.1)];
    this.arms = scene.add.container(0, 0, this.claws);
  }

  rage(): void {
    this.image.setTexture('beast-rage');
  }
  get mad(): boolean {
    return this.image.texture.key === 'beast-rage';
  }

  /** Whole again, each limb in its coat. */
  dress(parts: Duel['parts']): void {
    for (const p of this.pieces) p.im.destroy();
    this.pieces = [];
    this.lost.clear();
    const add = (
      limb: Limb,
      layer: number,
      side: Piece['side'],
      size: number,
      to: Phaser.GameObjects.Container,
    ) => {
      const im = new Phaser.GameObjects.Image(this.scene, 0, 0, coatArt(parts[limb].coat));
      to.add(im.setDisplaySize(size, size));
      this.pieces.push({ limb, layer, side, im });
    };
    for (let i = 0; i < parts.tail.layers; i++) add('tail', i, 0, 42, this.tail);
    for (let i = 0; i < parts.belly.layers; i++) add('belly', i, 0, 60, this.body);
    for (const side of [-1, 1] as const)
      for (let i = 0; i < parts.claws.layers; i++) add('claws', i, side, 38, this.arms);
  }

  /** Pieces of the coat fall until so many layers are left; tells where they were, on the field. */
  shed(limb: Limb, left: number): { x: number; y: number }[] {
    const gone = this.pieces.filter((p) => p.limb === limb && p.layer >= left);
    this.pieces = this.pieces.filter((p) => !gone.includes(p));
    return gone.map(({ im }) => {
      const m = im.getWorldTransformMatrix();
      const world = im.parentContainer.parentContainer.getWorldTransformMatrix().invert();
      const at = world.transformPoint(m.tx, m.ty);
      im.destroy();
      return { x: at.x, y: at.y };
    });
  }

  /** A point on the field, in her own measure. */
  toLocal(p: { x: number; y: number }): { x: number; y: number } {
    return { x: (p.x - this.x) / this.size, y: (p.y - this.y) / this.size };
  }
  /** A place on her body, on the field, however she lies. */
  at(x: number, y: number): { x: number; y: number } {
    return placeOn(this, x, y);
  }
  /** The middle of her chest, on the field. */
  chestAt(): { x: number; y: number } {
    return this.at(0, 22);
  }
  /** A place on a claw, given from its shoulder, in her own measure. */
  private onClaw(side: -1 | 1, on: { readonly x: number; readonly y: number }): { x: number; y: number } {
    const pose = side < 0 ? this.left : this.right;
    const a = (-side * pose.turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a) * pose.size, Math.sin(a) * pose.size];
    return {
      x: side * 54 - side * pose.dx + on.x * cos - on.y * sin,
      y: 23 + pose.dy + on.x * sin + on.y * cos,
    };
  }
  /** Where to strike this limb, on the field. */
  limbAt(limb: Limb): { x: number; y: number } {
    if (limb === 'belly') return this.chestAt();
    if (limb === 'claws') {
      const p = this.onClaw(this.side, this.side < 0 ? CLAW_MIDDLE.left : CLAW_MIDDLE.right);
      return this.at(p.x, p.y);
    }
    const p = this.along(this.strike > 0.5 ? 0.84 : 0.93);
    return { x: this.x + p.x * this.size, y: this.y + p.y * this.size };
  }
  /** A place on her tail, 0 at the root and 1 at the sting, in her own measure. */
  private along(share: number): { x: number; y: number } {
    const points = tailPoints({ x: 0, y: 0, tip: this.tip, strike: this.strike }, 20);
    return points[Math.round(share * 20)] ?? this.tip;
  }
  /** Whether this place on the field is on her: body, legs or claws. */
  holds(p: { x: number; y: number }): boolean {
    return onHer(this, p);
  }
  tipAt(): { x: number; y: number } {
    return { x: this.x + this.tip.x * this.size, y: this.y + this.tip.y * this.size };
  }

  draw(now: number, dt: number): void {
    this.jolt = Math.max(0, this.jolt - dt / 260);
    const breath = Math.sin(now / 420);
    const kick = Math.sin(now / 16) * this.jolt * 5;
    const sunk = 116 * (1 - this.up);
    const shown = this.up > 0.03;
    for (const c of [this.body, this.tail, this.arms]) c.setVisible(shown);
    if (!shown) return;
    this.body
      .setPosition(this.x + kick, this.y + (sunk + breath * 1.2) * this.size)
      .setScale(this.size * (1 + this.jolt * 0.03), this.size * (1 - this.jolt * 0.04))
      .setAngle(this.roll + kick * 0.3);
    this.image.setCrop(0, 0, this.image.width, this.image.height * (0.12 + 0.88 * this.up));
    const pulse = 0.75 + Math.sin(now / 70) * 0.25;
    this.glow
      .setPosition(0, 24)
      .setAlpha(this.chest * pulse)
      .setDisplaySize(96 + this.chest * 34, 104 + this.chest * 34)
      .setVisible(this.chest > 0.02);

    this.arms
      .setPosition(this.body.x, this.body.y)
      .setScale(this.body.scaleX, this.body.scaleY)
      .setAngle(this.body.angle);
    this.wound.setVisible(this.lost.has('belly'));
    this.arms.setVisible(this.up > 0.55 && !this.lost.has('claws'));
    [this.left, this.right].forEach((pose, i) => {
      const side = i ? 1 : -1;
      const from = { x: side * 54, y: 23 };
      // `dx` runs towards her middle on both sides.
      const at = { x: from.x - side * pose.dx, y: from.y + pose.dy + breath * side };
      const claw = this.claws[i];
      claw
        ?.setPosition(at.x, at.y)
        .setAngle(-side * pose.turn)
        .setScale(((i ? 68 : 74) / claw.width) * pose.size);
    });

    for (const p of this.pieces) {
      if (p.limb === 'belly') {
        const at = ON_BELLY[p.layer] ?? ON_BELLY[0];
        p.im.setPosition(at.x, at.y).setVisible(this.up > 0.6);
      } else if (p.limb === 'claws' && p.side) {
        const at = this.onClaw(
          p.side,
          (p.side < 0 ? ON_CLAW.left : ON_CLAW.right)[p.layer] ?? CLAW_MIDDLE.left,
        );
        const pose = p.side < 0 ? this.left : this.right;
        p.im.setPosition(at.x, at.y + breath * p.side).setAngle(-p.side * pose.turn);
      }
    }

    this.tail
      .setPosition(this.x + kick, this.y + sunk * this.size)
      .setScale(this.size)
      .setVisible(this.up > 0.55 && Math.abs(this.roll) < 40);
    const sway = 1 - this.strike;
    const tip = {
      x: this.tip.x + Math.sin(now / 520) * 5 * sway,
      y: this.tip.y + Math.cos(now / 430) * 3 * sway,
    };
    const curve = { x: 0, y: 0, tip, strike: this.strike };
    const rough = tailPoints(curve, 12);
    const run = rough.reduce((sum, p, i) => {
      const q = rough[i - 1];
      return q ? sum + Math.hypot(p.x - q.x, p.y - q.y) : 0;
    }, 0);
    const count = Math.max(SEGMENTS, Math.min(PLATES, Math.round(run / PLATE_GAP)));
    const points = tailPoints(curve, count);
    const cut = this.lost.has('tail');
    const keep = cut ? Math.round(count * 0.45) : count;
    this.parts.forEach((s, i) => {
      const p = points[i];
      const q = points[i + 1];
      s.setVisible(i < keep);
      if (!p || !q) return;
      s.setScale((31 - (12 * i) / count) / s.width)
        .setPosition(p.x + Math.sin(now / 300 + i * 0.5) * 1.6 * sway, p.y)
        .setRotation(Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2);
    });
    const end = points[count] ?? tip;
    const before = points[count - 1] ?? tip;
    this.stinger
      .setVisible(!cut)
      .setPosition(end.x, end.y - this.strike * 24)
      .setRotation((Math.atan2(end.y - before.y, end.x - before.x) - Math.PI / 2) * (1 - this.strike * 0.7));
    for (const p of this.pieces) {
      if (p.limb !== 'tail') continue;
      const i = Math.round((ON_TAIL[p.layer] ?? 0.5) * count);
      const [at, next] = [points[i] ?? end, points[i + 1] ?? end];
      p.im.setPosition(at.x, at.y).setRotation(Math.atan2(next.y - at.y, next.x - at.x) + Math.PI / 2);
    }
  }
}
