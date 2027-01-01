/**
 * What the fight in turns needs of a body, whatever creature it is. Every one has the rules' three places to strike: a
 * long thing that comes down on the line (`tail`), two limbs that sweep across it (`claws`), and a soft middle (`belly`).
 * The scene moves the pose; `draw` puts the painted parts in place.
 */
import Phaser from 'phaser';
import type { Coat, Duel, Limb } from './duel.ts';
import { placeOn } from './shape.ts';

type Point = { x: number; y: number };
type Spot = Readonly<Point>;

export interface ClawPose {
  dx: number;
  dy: number;
  /** Degrees; positive opens the claw outwards on both sides. */
  turn: number;
  size: number;
}
type Held = Readonly<ClawPose>;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const mixClaw = (a: Held, b: Held, t: number): ClawPose => ({
  dx: mix(a.dx, b.dx, t),
  dy: mix(a.dy, b.dy, t),
  turn: mix(a.turn, b.turn, t),
  size: mix(a.size, b.size, t),
});

/** How its two limbs are held in everything it does. */
export interface Poses {
  readonly rest: Held;
  /** Folded over the middle, and thrown wide so that it lies bare. */
  readonly shut: Held;
  readonly wide: Held;
  /** Caught: they hang. */
  readonly limp: Held;
  /** Up and drawn back: it will strike with them. */
  readonly lifted: Held;
  /** While the long one rises. */
  readonly brace: Held;
  /** A sweep: up, pulled right back, on the line, past it, and thrown off by the shields. */
  readonly high: Held;
  readonly drawn: Held;
  readonly hit: Held;
  readonly past: Held;
  readonly off: Held;
  /** Brought down to whoever strikes from close by. */
  readonly low: Held;
  /** It is stopped, it reels, it dies: left and right. */
  readonly hang: Held;
  readonly reel: readonly [Held, Held];
  readonly dead: readonly [Held, Held];
}
/** Where the end of the long one is, from the middle of the body, in its own measure. */
export interface Tips {
  readonly rest: Spot;
  /** Up and forward: it will strike with it. */
  readonly high: Spot;
  /** Over the line, before it comes down. */
  readonly ready: Spot;
  readonly dead: Spot;
}
/** What the player reads of its parts. */
export interface PartWords {
  readonly names: Readonly<Record<Limb, string>>;
  readonly caught: Readonly<Record<Limb, string>>;
  readonly broken: Readonly<Record<Limb, string>>;
  /** Over the first long blow and the first sweep. */
  readonly sting: string;
  readonly claw: string;
}
export type Layer = 'tail' | 'body' | 'arms';
export interface Shard {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

export const coatArt = (coat: Coat) => `turn-coat-${coat}`;
export interface Piece {
  readonly limb: Limb;
  /** Its place in the coat, from the one that falls last. */
  readonly layer: number;
  readonly side: -1 | 0 | 1;
  readonly im: Phaser.GameObjects.Image;
}

export abstract class Figure {
  x = 0;
  y = 0;
  size = 1.45;
  /** 1 = all of it above the sand, 0 = gone. */
  up = 1;
  /** Degrees: 180 lies on its back. */
  roll = 0;
  left: ClawPose;
  right: ClawPose;
  tip: Point;
  strike = 0;
  /** How bare and bright the middle is, 0..1. */
  chest = 0;
  /** Limbs that are off for good. */
  readonly lost = new Set<Limb>();
  /** The claw that is aimed at. */
  side: -1 | 1 = 1;
  jolt = 0;
  /** How much closer than the scorpion it comes to the line to sweep across it. */
  readonly lunge: number = 0;
  /** In its rage it has another skin. */
  angry = false;
  abstract readonly body: Phaser.GameObjects.Container;
  abstract readonly tail: Phaser.GameObjects.Container;
  abstract readonly arms: Phaser.GameObjects.Container;
  /** From the back to the front, while nothing of it is over the soldiers. */
  abstract readonly order: readonly [Layer, Layer, Layer];
  protected pieces: Piece[] = [];

  constructor(
    protected readonly scene: Phaser.Scene,
    readonly poses: Poses,
    readonly tips: Tips,
    private readonly coats: Readonly<Record<Limb, number>>,
  ) {
    this.left = { ...poses.rest };
    this.right = { ...poses.rest };
    this.tip = { ...tips.rest };
  }

  /** As it stands before a fight, still under the sand. */
  calm(): void {
    const { poses, tips } = this;
    Object.assign(this, { up: 0, roll: 0, chest: 0, strike: 0, tip: { ...tips.rest } });
    [this.left, this.right] = [{ ...poses.rest }, { ...poses.rest }];
    this.skin((this.angry = false));
  }
  rage(): void {
    this.skin((this.angry = true));
  }
  protected abstract skin(angry: boolean): void;

  /** Whole again, each limb in its coat. */
  dress(parts: Duel['parts']): void {
    for (const p of this.pieces) p.im.destroy();
    this.pieces = [];
    this.lost.clear();
    const add = (limb: Limb, layer: number, side: Piece['side'], to: Phaser.GameObjects.Container) => {
      const im = new Phaser.GameObjects.Image(this.scene, 0, 0, coatArt(parts[limb].coat));
      const size = this.coats[limb];
      to.add(im.setDisplaySize(size, size));
      this.pieces.push({ limb, layer, side, im });
    };
    for (let i = 0; i < parts.tail.layers; i++) add('tail', i, 0, this.tail);
    for (let i = 0; i < parts.belly.layers; i++) add('belly', i, 0, this.middle());
    for (const side of [-1, 1] as const)
      for (let i = 0; i < parts.claws.layers; i++) add('claws', i, side, this.arms);
  }

  /** Pieces of the coat fall until so many layers are left; tells where they were, on the field. */
  shed(limb: Limb, left: number): Point[] {
    const gone = this.pieces.filter((p) => p.limb === limb && p.layer >= left);
    this.pieces = this.pieces.filter((p) => !gone.includes(p));
    return gone.map(({ im }) => {
      const m = im.getWorldTransformMatrix();
      const world = this.body.parentContainer.getWorldTransformMatrix().invert();
      const at = world.transformPoint(m.tx, m.ty);
      im.destroy();
      return { x: at.x, y: at.y };
    });
  }

  /** What the coat of its middle hangs on. */
  protected middle(): Phaser.GameObjects.Container {
    return this.body;
  }

  /** What flies when a limb comes off at this place. */
  abstract shards(limb: Limb, at: Point): readonly Shard[];

  /** A point on the field, in its own measure. */
  toLocal(p: Point): Point {
    return { x: (p.x - this.x) / this.size, y: (p.y - this.y) / this.size };
  }
  /** A place on its body, on the field, however it lies. */
  at(x: number, y: number): Point {
    return placeOn(this, x, y);
  }
  tipAt(): Point {
    return { x: this.x + this.tip.x * this.size, y: this.y + this.tip.y * this.size };
  }
  /** The soft middle, on the field. */
  abstract chestAt(): Point;
  /** Where to strike this limb, on the field. */
  abstract limbAt(limb: Limb): Point;
  /** Where a limb that is drawn back gleams, on the field. */
  abstract gleamAt(side: -1 | 1): Point;
  /** Whether this place on the field is on it. */
  abstract holds(p: Point): boolean;
  abstract draw(now: number, dt: number): void;
}
