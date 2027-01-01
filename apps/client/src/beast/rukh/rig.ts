/**
 * The rukh's painted parts: wings behind her, the body, talons before it and a head that may come down over the soldiers.
 * She answers to the scorpion's names, so every move of an army works on her: `belly` is her wings, `claws` (left, right)
 * her talons and `tail` (tip, strike) her beak.
 */
import Phaser from 'phaser';
import { coatArt, Figure, type Layer, type Piece, type Poses, type Shard } from '../turns/body.ts';
import type { Coat, Duel, Limb } from '../turns/duel.ts';
import { FX, FX_KEY } from '../turns/fx.ts';
import { placeOn } from '../turns/shape.ts';

export interface WingPose {
  /** Degrees up from how it is painted; down against her side it is folded. */
  turn: number;
  /** How far it is stretched. */
  spread: number;
}
export const FOLDED: Readonly<WingPose> = { turn: -84, spread: 0.62 };
export const SPREAD: Readonly<WingPose> = { turn: 4, spread: 0.96 };
export const RAISED: Readonly<WingPose> = { turn: 24, spread: 1 };
/** Thrown forward and down: the wind. */
export const BEATEN: Readonly<WingPose> = { turn: -48, spread: 1.04 };
/** Caught: it lies open on the sand. */
export const SPENT: Readonly<WingPose> = { turn: -58, spread: 0.98 };
export const mixWing = (a: Readonly<WingPose>, b: Readonly<WingPose>, t: number): WingPose => ({
  turn: a.turn + (b.turn - a.turn) * t,
  spread: a.spread + (b.spread - a.spread) * t,
});

const BODY = { w: 82, h: 142, top: -54 };
const WING = { w: 138, x: 33, y: -27 };
const TALON = { w: 50, x: 25, y: 10 };
const HEAD = { w: 88, y: -29 };
/** Her beak ends so far above the joint of her neck. */
const BEAK = 14;
/** Where the beak is while she only looks. */
export const PERCH = { x: 0, y: HEAD.y - BEAK } as const;
/** Along the front edge of a wing, and across it, in shares of its picture from the shoulder. */
const ON_WING = [
  { x: 0.2, y: -0.12 },
  { x: 0.4, y: -0.34 },
  { x: 0.61, y: -0.56 },
] as const;
const ON_TALON = [6, 24, 43] as const;
const ON_HEAD = [
  { x: 0, y: -46, size: 42 },
  { x: -27, y: -12, size: 36 },
  { x: 27, y: -12, size: 36 },
] as const;

type Point = { x: number; y: number };

/** Her scene moves her by poses of its own (`RukhScene.ts`): none of the scorpion's are ever asked for. */
const STILL = { dx: 0, dy: 0, turn: 0, size: 1 } as const;
const POSES: Poses = {
  rest: STILL,
  shut: STILL,
  wide: STILL,
  limp: STILL,
  lifted: STILL,
  brace: STILL,
  high: STILL,
  drawn: STILL,
  hit: STILL,
  past: STILL,
  off: STILL,
  low: STILL,
  hang: STILL,
  reel: [STILL, STILL],
  dead: [STILL, STILL],
};

/** `left` and `right` are her talons, `tip` is the end of her beak and `strike` how far she has thrown her head there. */
export class RukhRig extends Figure {
  wings: WingPose = { ...FOLDED };
  /** How high above the sand she is, and how hard she beats her wings to stay there. */
  air = 0;
  fly = 0;
  /** Her beak is open. */
  cry = false;
  /** The wings: behind her, where the scorpion has her tail. */
  readonly tail: Phaser.GameObjects.Container;
  readonly body: Phaser.GameObjects.Container;
  readonly arms: Phaser.GameObjects.Container;
  readonly head: Phaser.GameObjects.Container;
  readonly order: readonly [Layer, Layer, Layer] = ['tail', 'body', 'arms'];
  private readonly image: Phaser.GameObjects.Image;
  private readonly stinger: Phaser.GameObjects.Image;
  private readonly flaps: Phaser.GameObjects.Image[];
  private readonly talons: Phaser.GameObjects.Image[];
  private readonly glow: Phaser.GameObjects.Image;
  private readonly wound: Phaser.GameObjects.Image;
  private beat = 0;

  constructor(scene: Phaser.Scene) {
    super(
      scene,
      POSES,
      { rest: PERCH, high: PERCH, ready: PERCH, dead: PERCH },
      { tail: 36, belly: 46, claws: 31 },
    );
    const make = (key: string, width: number, ox = 0.5, oy = 0.5) => {
      const im = new Phaser.GameObjects.Image(scene, 0, 0, key).setOrigin(ox, oy);
      return im.setScale(width / im.width);
    };
    this.flaps = [make('rukh-wing', WING.w, 0.1, 0.81), make('rukh-wing', WING.w, 0.1, 0.81)];
    this.tail = scene.add.container(0, 0, this.flaps);
    this.image = make('rukh-body', BODY.w, 0.5, 0).setPosition(0, BODY.top);
    this.glow = make('turn-glow', 120).setBlendMode(Phaser.BlendModes.ADD).setTint(0xffd75e);
    this.body = scene.add.container(0, 0, [this.image, this.glow]);
    this.talons = [make('rukh-talon', TALON.w, 0.5, 0.18), make('rukh-talon', TALON.w, 0.5, 0.18)];
    this.arms = scene.add.container(0, 0, this.talons);
    this.stinger = make('rukh-head_shut', HEAD.w, 0.5, 0.76);
    this.wound = new Phaser.GameObjects.Image(scene, 0, -16, FX_KEY, String(FX.scorch))
      .setDisplaySize(44, 44)
      .setVisible(false);
    this.head = scene.add.container(0, 0, [this.stinger, this.wound]);
  }

  override calm(): void {
    super.calm();
    Object.assign(this, { air: 0, fly: 0, cry: false, wings: { ...FOLDED } });
  }
  /** In her rage she is only redder: `draw` sees to it. */
  protected skin(): void {}
  /** Feathers fly, which her scene throws. */
  shards(): readonly Shard[] {
    return [];
  }
  gleamAt(): Point {
    return this.tipAt();
  }

  override dress(parts: Duel['parts']): void {
    for (const p of this.pieces) p.im.destroy();
    this.pieces = [];
    this.lost.clear();
    const add = (limb: Limb, layer: number, side: Piece['side'], size: number, coat: Coat) => {
      const im = new Phaser.GameObjects.Image(this.scene, 0, 0, coatArt(coat)).setDisplaySize(size, size);
      (limb === 'tail' ? this.head : limb === 'claws' ? this.arms : this.tail).add(im);
      this.pieces.push({ limb, layer, side, im });
    };
    for (let i = 0; i < parts.tail.layers; i++) add('tail', i, 0, ON_HEAD[i]?.size ?? 36, parts.tail.coat);
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < parts.belly.layers; i++) add('belly', i, side, 46, parts.belly.coat);
      for (let i = 0; i < parts.claws.layers; i++) add('claws', i, side, 31, parts.claws.coat);
    }
  }

  private get lying() {
    return { x: this.x, y: this.y - this.air, size: this.size, roll: this.roll };
  }
  override toLocal(p: Point): Point {
    const { x, y, size } = this.lying;
    return { x: (p.x - x) / size, y: (p.y - y) / size };
  }
  override at(x: number, y: number): Point {
    return placeOn(this.lying, x, y);
  }
  chestAt(): Point {
    return this.at(0, 8);
  }
  /** A place on a wing, in her own measure. */
  private onWing(side: number, on: Point, { turn, spread } = this.posed()): Point {
    const a = (-side * turn * Math.PI) / 180;
    const p = { x: side * on.x * WING.w * spread, y: on.y * WING.w * 0.69 };
    return {
      x: side * WING.x + p.x * Math.cos(a) - p.y * Math.sin(a),
      y: WING.y + p.x * Math.sin(a) + p.y * Math.cos(a),
    };
  }
  private onTalon(side: -1 | 1, down: number): Point {
    const pose = side < 0 ? this.left : this.right;
    const a = (-side * pose.turn * Math.PI) / 180;
    return {
      x: side * (TALON.x - pose.dx) - Math.sin(a) * down * pose.size,
      y: TALON.y + pose.dy + Math.cos(a) * down * pose.size,
    };
  }
  /** What a talon holds hangs here. */
  grip(side: -1 | 1): Point {
    const p = this.onTalon(side, 58);
    return this.at(p.x, p.y);
  }
  /** Where to strike it. A wing beats, but the place to aim for stays still. */
  limbAt(limb: Limb): Point {
    if (limb === 'tail') {
      const p = this.headAt();
      return this.at(p.x, p.y - 20);
    }
    const p =
      limb === 'claws'
        ? this.onTalon(this.side, 42)
        : this.onWing(this.side, { x: 0.45, y: -0.34 }, this.wings);
    return this.at(p.x, p.y);
  }
  holds(p: Point): boolean {
    const d = this.toLocal(p);
    return Math.hypot(d.x / 62, (d.y + 6) / 92) <= 1 || Math.hypot(Math.abs(d.x) - 72, d.y + 40) <= 48;
  }
  override tipAt(): Point {
    return this.at(this.tip.x, this.tip.y);
  }
  /** Her neck: at rest on her shoulders, thrown out behind the beak when she strikes. */
  private headAt(): Point {
    const s = this.strike;
    return { x: this.tip.x * s, y: HEAD.y + (this.tip.y + BEAK - HEAD.y) * s };
  }
  /** The wing as it is now: beating while she flies, a stump when it is broken. */
  private posed(): WingPose {
    if (this.lost.has('belly')) return { turn: -96, spread: 0.42 };
    return {
      turn: this.wings.turn + Math.sin(this.beat) * 15 * this.fly,
      spread: this.wings.spread - Math.max(0, -Math.cos(this.beat)) * 0.08 * this.fly,
    };
  }

  draw(now: number, dt: number): void {
    this.jolt = Math.max(0, this.jolt - dt / 260);
    this.beat += dt / (150 - 40 * this.fly);
    const breath = Math.sin(now / 460);
    const kick = Math.sin(now / 16) * this.jolt * 5;
    // She sinks as the wings go up, and rises as they come down.
    const bob = Math.cos(this.beat) * 5 * this.fly;
    const all = [this.tail, this.body, this.arms, this.head];
    const shown = this.up > 0.03;
    for (const c of all) c.setVisible(shown);
    if (!shown) return;
    const fade = Math.min(1, this.up * 1.4);
    for (const c of all)
      c.setPosition(this.x + kick, this.y - this.air + bob + breath * 1.2 * this.size)
        .setScale(this.size * (1 + this.jolt * 0.03), this.size * (1 - this.jolt * 0.04))
        .setAngle(this.roll + kick * 0.3)
        .setAlpha(fade);

    const tint = this.angry ? 0xffc0a0 : 0xffffff;
    this.image.setTint(tint);
    const pulse = 0.75 + Math.sin(now / 70) * 0.25;
    this.glow
      .setPosition(0, 4)
      .setDisplaySize(130, 150)
      .setAlpha(this.chest * pulse * 0.7)
      .setVisible(this.chest > 0.02);

    const pose = this.posed();
    const wing = this.lost.has('belly') ? 0x9a7a66 : tint;
    this.flaps.forEach((im, i) => {
      const side = i ? 1 : -1;
      const base = WING.w / im.width;
      im.setPosition(side * WING.x, WING.y)
        .setScale(side * base * pose.spread, base)
        .setAngle(-side * (pose.turn + breath * 1.6))
        .setTint(wing);
    });
    const bare = this.lost.has('claws');
    [this.left, this.right].forEach((p, i) => {
      const side = i ? 1 : -1;
      const im = this.talons[i];
      // Without its claws only the feathered leg is left.
      im?.setPosition(side * (TALON.x - p.dx), TALON.y + p.dy)
        .setAngle(-side * p.turn + Math.sin(now / 300 + i) * 3 * this.fly)
        .setScale((side * TALON.w * p.size) / im.width, (TALON.w * p.size) / im.width)
        .setCrop(0, 0, im.width, im.height * (bare ? 0.5 : 1))
        .setTint(bare ? 0xb08a70 : tint);
    });

    const broken = this.lost.has('tail');
    const neck = this.headAt();
    this.stinger
      .setTexture(this.cry && !broken ? 'rukh-head' : 'rukh-head_shut')
      .setPosition(neck.x, neck.y + breath * 0.8)
      .setAngle(this.strike * -this.tip.x * 0.4 + Math.sin(now / 700) * 2 * (1 - this.strike))
      .setTint(broken ? 0xb8a090 : this.angry ? 0xffb090 : 0xffffff);
    this.wound.setVisible(broken).setPosition(neck.x, neck.y - 14);

    for (const p of this.pieces) {
      if (p.limb === 'tail') {
        const on = ON_HEAD[p.layer] ?? ON_HEAD[0];
        p.im.setPosition(neck.x + on.x, neck.y + on.y).setAngle(this.stinger.angle);
      } else if (p.side && p.limb === 'claws') {
        const at = this.onTalon(p.side, ON_TALON[p.layer] ?? 6);
        p.im.setPosition(at.x, at.y).setAngle(this.talons[p.side > 0 ? 1 : 0]?.angle ?? 0);
      } else if (p.side) {
        const at = this.onWing(p.side, ON_WING[p.layer] ?? ON_WING[0]);
        p.im.setPosition(at.x, at.y).setAngle(-p.side * (pose.turn + 30));
      }
    }
  }
}
