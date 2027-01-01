/**
 * The body of a corridor's own beast, put together from its painted parts: a trunk, a long chain with a head at its end,
 * and two limbs. What makes one creature move unlike another is in its `Anatomy`; nothing here knows which one it is.
 */
import Phaser from 'phaser';
import { beastArt } from '../art.ts';
import { Figure, type Layer, type PartWords, type Poses, type Shard, type Tips } from '../turns/body.ts';
import type { Limb } from '../turns/duel.ts';
import { FX, FX_KEY } from '../turns/fx.ts';
import { cubic, runOf, spread } from '../turns/shape.ts';

type Point = { x: number; y: number };
type Spot = Readonly<Point>;
type Side = 'left' | 'right';

/** One painted picture: how wide it stands in the creature's own measure, and where its joint is, 0..1. */
export interface Part {
  readonly wide: number;
  readonly joint: Spot;
}
export interface Anatomy {
  /** The folder of its pictures under `assets/beast`. */
  readonly art: string;
  readonly words: PartWords;
  readonly poses: Poses;
  readonly tips: Tips;
  /** From the back to the front. */
  readonly order: readonly [Layer, Layer, Layer];
  readonly trunk: Part;
  /** How far down it goes until the sand has it; a spirit thins out instead. */
  readonly sinks: number;
  readonly melts?: boolean;
  /** How far it rises and falls with its breath. */
  readonly bob: number;
  readonly heart: Spot;
  /** Half the width and height of what can be struck, round the middle. */
  readonly bulk: Spot;
  readonly arms: Readonly<Record<Side, Part & { readonly from: Spot; readonly mark: Spot }>>;
  readonly chain: {
    readonly from: Spot;
    readonly link: { readonly wide: number; readonly last: number; readonly gap: number };
    /** The two points that bend it, for where its end is and how far it has come down. */
    bend(end: Spot, strike: number): readonly [Spot, Spot];
  };
  /** At rest, and as it comes down. `tall` is from the joint to what touches the sand; `mid` where it is struck. */
  readonly head: {
    readonly up: Part & { readonly mid: Spot };
    readonly down: Part & { readonly tall: number; readonly mid: Spot };
    /** It has a picture with its mouth shut, for as long as it means no harm. */
    readonly shuts?: boolean;
  };
  /** Where the pieces of a coat lie: along the chain, on a limb from its joint, over the middle. */
  readonly coats: {
    readonly size: Readonly<Record<Limb, number>>;
    readonly chain: readonly number[];
    readonly arms: Readonly<Record<Side, readonly Spot[]>>;
    readonly middle: readonly Spot[];
  };
  /** What it loses it draws in under its shell instead of leaving it on the sand. */
  readonly hides?: boolean;
  /** Where a limb that is drawn back gleams. */
  readonly gleam: Spot;
}

const LINKS = 26;
const key = (art: string, part: string) => `beast-${art}-${part}`;
const PARTS = ['body', 'rage', 'arm_left', 'arm_right', 'segment', 'head', 'head_up'] as const;
export function loadCreature(scene: Phaser.Scene, { art, head }: Anatomy): void {
  for (const p of head.shuts ? [...PARTS, 'head_shut'] : PARTS)
    scene.load.image(key(art, p), beastArt(`${art}/${p}`));
}

const sideOf = (side: -1 | 1): Side => (side < 0 ? 'left' : 'right');

export class Creature extends Figure {
  readonly body: Phaser.GameObjects.Container;
  readonly tail: Phaser.GameObjects.Container;
  readonly arms: Phaser.GameObjects.Container;
  readonly order: Anatomy['order'];
  private readonly trunk: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly wound: Phaser.GameObjects.Image;
  private readonly links: Phaser.GameObjects.Image[];
  private readonly head: Phaser.GameObjects.Image;
  private readonly limbs: readonly [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  /** How much of what it has lost is still out. */
  private readonly out = { tail: 1, claws: 1 };

  constructor(
    scene: Phaser.Scene,
    private readonly a: Anatomy,
  ) {
    super(scene, a.poses, a.tips, a.coats.size);
    this.order = a.order;
    const make = (part: string, { wide, joint }: Part) => {
      const im = new Phaser.GameObjects.Image(scene, 0, 0, key(a.art, part)).setOrigin(joint.x, joint.y);
      return im.setScale(wide / im.width);
    };
    this.trunk = make('body', a.trunk);
    this.glow = new Phaser.GameObjects.Image(scene, a.heart.x, a.heart.y, 'turn-glow')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffd75e);
    this.wound = new Phaser.GameObjects.Image(scene, a.heart.x, a.heart.y, FX_KEY, String(FX.scorch))
      .setDisplaySize(92, 92)
      .setVisible(false);
    this.body = scene.add.container(0, 0, [this.trunk, this.wound, this.glow]);
    this.limbs = [make('arm_left', a.arms.left), make('arm_right', a.arms.right)];
    this.arms = scene.add.container(0, 0, [...this.limbs]);
    this.links = Array.from({ length: LINKS }, () =>
      make('segment', { wide: a.chain.link.wide, joint: { x: 0.5, y: 0.5 } }),
    );
    this.head = make('head_up', a.head.up);
    this.tail = scene.add.container(0, 0, [...this.links, this.head]);
  }

  protected skin(angry: boolean): void {
    this.trunk.setTexture(key(this.a.art, angry ? 'rage' : 'body'));
  }

  shards(limb: Limb, at: Point): readonly Shard[] {
    const { a } = this;
    if (a.hides || limb === 'belly') return [];
    if (limb === 'claws')
      return (['left', 'right'] as const).map((s) => {
        const from = this.at(a.arms[s].from.x, a.arms[s].from.y);
        return { key: key(a.art, `arm_${s}`), ...from, size: a.arms[s].wide * this.size };
      });
    const links = Array.from({ length: 8 }, (_, i) => ({
      key: key(a.art, 'segment'),
      x: at.x + (i - 4) * 9,
      y: at.y - 16 - i * 9,
      size: a.chain.link.wide * this.size,
    }));
    return [...links, { key: key(a.art, 'head'), ...at, size: a.head.down.wide * this.size }];
  }

  chestAt(): Point {
    return this.at(this.a.heart.x, this.a.heart.y);
  }
  /** A place on a limb, given from its joint, in its own measure. */
  private onArm(side: -1 | 1, on: Spot): Point {
    const pose = side < 0 ? this.left : this.right;
    const { from } = this.a.arms[sideOf(side)];
    const turn = (-side * pose.turn * Math.PI) / 180;
    const [cos, sin] = [Math.cos(turn) * pose.size, Math.sin(turn) * pose.size];
    // `dx` runs towards the middle on both sides.
    return {
      x: from.x - side * pose.dx + on.x * cos - on.y * sin,
      y: from.y + pose.dy + on.x * sin + on.y * cos,
    };
  }
  limbAt(limb: Limb): Point {
    const { a } = this;
    if (limb === 'belly') return this.chestAt();
    if (limb === 'claws') {
      const p = this.onArm(this.side, a.arms[sideOf(this.side)].mark);
      return this.at(p.x, p.y);
    }
    const { up, down } = a.head;
    const end = this.end();
    const mid = this.strike > 0.15 ? down.mid : up.mid;
    return { x: this.x + (end.x + mid.x) * this.size, y: this.y + (end.y + mid.y) * this.size };
  }
  gleamAt(side: -1 | 1): Point {
    const { gleam } = this.a;
    return { x: this.x + side * gleam.x * this.size, y: this.y + gleam.y * this.size };
  }
  holds(p: Point): boolean {
    const { heart, bulk } = this.a;
    const d = this.toLocal(p);
    if (Math.hypot((d.x - heart.x) / bulk.x, (d.y - heart.y * 0.4) / bulk.y) <= 1) return true;
    const near = (q: Point, r: number) => Math.hypot(p.x - q.x, p.y - q.y) <= r * this.size;
    const head = !this.lost.has('tail') && near(this.limbAt('tail'), this.a.head.up.wide * 0.55);
    if (head || this.lost.has('claws')) return head;
    return ([-1, 1] as const).some((side) => {
      const q = this.onArm(side, this.a.arms[sideOf(side)].mark);
      return near(this.at(q.x, q.y), 34);
    });
  }

  /** Where the head hangs on the chain: what touches the sand is its far end. */
  private end(tip: Spot = this.tip): Point {
    return { x: tip.x, y: tip.y - this.strike * this.a.head.down.tall };
  }

  draw(now: number, dt: number): void {
    const { a, up, lost, out } = this;
    this.jolt = Math.max(0, this.jolt - dt / 260);
    for (const l of ['tail', 'claws'] as const)
      out[l] = lost.has(l) ? (a.hides ? Math.max(0, out[l] - dt / 380) : 0) : 1;
    const breath = Math.sin(now / (a.melts ? 620 : 460));
    const kick = Math.sin(now / 16) * this.jolt * 5;
    const sunk = a.sinks * (1 - up);
    const shown = up > 0.03;
    const all = [this.body, this.tail, this.arms];
    for (const c of all) c.setVisible(shown).setAlpha(a.melts ? Math.min(1, up) : 1);
    if (!shown) return;

    const x = this.x + kick;
    const y = this.y + (sunk + breath * a.bob) * this.size;
    for (const c of [this.body, this.arms])
      c.setPosition(x, y)
        .setScale(this.size * (1 + this.jolt * 0.03), this.size * (1 - this.jolt * 0.04))
        .setAngle(this.roll + kick * 0.3);
    const { trunk } = this;
    trunk.setCrop(0, 0, trunk.width, a.melts ? trunk.height : trunk.height * (0.12 + 0.88 * Math.min(1, up)));
    const pulse = 0.75 + Math.sin(now / 70) * 0.25;
    this.glow
      .setAlpha(this.chest * pulse)
      .setDisplaySize(84 + this.chest * 34, 84 + this.chest * 34)
      .setVisible(this.chest > 0.02);
    this.wound.setVisible(lost.has('belly'));
    this.drawArms(breath);
    this.drawChain(now, x, y);
  }

  private drawArms(breath: number): void {
    const { a, out } = this;
    this.arms.setVisible((a.melts || this.up > 0.55) && out.claws > 0.02);
    ([-1, 1] as const).forEach((side, i) => {
      const s = sideOf(side);
      const pose = side < 0 ? this.left : this.right;
      const at = this.onArm(side, { x: 0, y: 0 });
      const limb = this.limbs[i as 0 | 1];
      limb
        .setPosition(at.x, at.y + breath * side)
        .setAngle(-side * pose.turn)
        .setScale((a.arms[s].wide / limb.width) * pose.size * out.claws);
    });
    for (const p of this.pieces) {
      if (p.limb === 'belly') {
        const at = a.coats.middle[p.layer] ?? a.heart;
        p.im.setPosition(at.x, at.y).setVisible(this.up > 0.6);
      } else if (p.limb === 'claws' && p.side) {
        const s = sideOf(p.side);
        const at = this.onArm(p.side, a.coats.arms[s][p.layer] ?? a.arms[s].mark);
        const pose = p.side < 0 ? this.left : this.right;
        p.im.setPosition(at.x, at.y + breath * p.side).setAngle(-p.side * pose.turn);
      }
    }
  }

  private drawChain(now: number, x: number, y: number): void {
    const { a, out, strike } = this;
    const { from, link, bend } = a.chain;
    const sway = 1 - strike;
    this.tail
      .setPosition(x, y)
      .setScale(this.size)
      .setVisible((a.melts || this.up > 0.55) && Math.abs(this.roll) < 40 && out.tail > 0.02);
    const far = this.end({
      x: this.tip.x + Math.sin(now / 620) * 4 * sway,
      y: this.tip.y + Math.cos(now / 480) * 2.5 * sway,
    });
    // Drawn in, its end comes back to where it grows from.
    const end = { x: from.x + (far.x - from.x) * out.tail, y: from.y + (far.y - from.y) * out.tail };
    const [b, c] = bend(end, strike);
    const curve = cubic(from, b, c, end);
    const count = Math.max(4, Math.min(LINKS, Math.round(runOf(spread(curve, 12)) / link.gap)));
    const points = spread(curve, count);
    // Cut off, a stump stays.
    const cut = this.lost.has('tail') && !a.hides;
    const keep = cut ? Math.ceil(count * 0.35) : count;
    const along = (i: number) => {
      const p = points[Math.min(i, count - 1)] ?? end;
      const q = points[Math.min(i, count - 1) + 1] ?? end;
      return Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2;
    };
    this.links.forEach((im, i) => {
      const p = points[i];
      im.setVisible(i < keep && !!p);
      if (!p) return;
      im.setScale((link.wide + ((link.last - link.wide) * i) / count) / im.width)
        .setPosition(p.x + Math.sin(now / 340 + i * 0.5) * 1.2 * sway, p.y)
        .setRotation(along(i));
    });
    this.drawHead(now, end, cut, along(count - 1));
    for (const p of this.pieces) {
      if (p.limb !== 'tail') continue;
      const i = Math.round((a.coats.chain[p.layer] ?? 0.5) * count);
      const at = points[i] ?? end;
      p.im.setPosition(at.x, at.y).setRotation(along(i));
    }
  }

  private drawHead(now: number, end: Point, cut: boolean, lean: number): void {
    const { a, strike, tip } = this;
    const { up, down, shuts } = a.head;
    const falls = strike > 0.15;
    const calm = Math.hypot(tip.x - a.tips.rest.x, tip.y - a.tips.rest.y) < 14 && this.jolt < 0.05;
    const part = falls ? down : up;
    const name = falls ? 'head' : shuts && calm ? 'head_shut' : 'head_up';
    // Coming down it follows its chain, and straightens as it strikes.
    const turn = falls
      ? Phaser.Math.Angle.Wrap(lean - Math.PI) * (1 - strike) * 0.7
      : Math.sin(now / 620) * 0.05;
    this.head
      .setTexture(key(a.art, name))
      .setOrigin(part.joint.x, part.joint.y)
      .setVisible(!cut)
      .setScale((part.wide / this.head.width) * (0.4 + 0.6 * this.out.tail))
      .setPosition(end.x, end.y)
      .setRotation(turn);
  }
}
