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

/** Places in the painted body, told in its own pixels, in the creature's measure: `k` of it to a pixel, 0 at (x, y). */
export const grid = (k: number, x0: number, y0: number) => ({
  at: (x: number, y: number): Spot => ({ x: (x - x0) * k, y: (y - y0) * k }),
  /** A part as wide as it was painted, its joint told in its pixels. */
  part: (w: number, h: number, x: number, y: number, size = 1): Part => ({
    wide: w * k * size,
    joint: { x: x / w, y: y / h },
  }),
});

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
  /** From this share of its height down the trunk lies over the root of the chain, until that comes down. */
  readonly lip?: number;
  /** How far down it goes until the sand has it; a spirit thins out instead. */
  readonly sinks: number;
  readonly melts?: boolean;
  /** How far it rises and falls with its breath. */
  readonly bob: number;
  readonly heart: Spot;
  /** How wide the scar is once the middle is broken. */
  readonly scar: number;
  /** Half the width and height of what can be struck, round the middle. */
  readonly bulk: Spot;
  readonly arms: Readonly<Record<Side, Part & { readonly from: Spot; readonly mark: Spot }>>;
  readonly chain: {
    /** Where it grows from, and where it comes out once it is down; none: the same place. */
    readonly from: Spot;
    readonly mouth?: Spot;
    /** `edge`: every second link is seen from the side, and is so much narrower. */
    readonly link: {
      readonly wide: number;
      readonly last: number;
      readonly gap: number;
      readonly edge?: number;
    };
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
  /** How far the trunk sinks down when nothing holds it up in front any more. */
  readonly slump?: number;
  /** How much closer it comes to the line to sweep across it. */
  readonly lunge?: number;
  /** Where a limb that is drawn back gleams. */
  readonly gleam: Spot;
}

const LINKS = 26;
const SHADE = [0x1c0d06, 0x3f2413, 0x74502f, 0xa98258, 0xd9bd98] as const;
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
  override readonly lunge: number;
  private readonly trunk: Phaser.GameObjects.Image;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly wound: Phaser.GameObjects.Image;
  private readonly links: Phaser.GameObjects.Image[];
  private readonly lip: Phaser.GameObjects.Image | null;
  /** The coat of the middle, over the lip and under the head; under the whole chain once that comes down. */
  private readonly bib: Phaser.GameObjects.Container | null;
  private readonly head: Phaser.GameObjects.Image;
  private readonly limbs: readonly [Phaser.GameObjects.Image, Phaser.GameObjects.Image];
  /** How much of what it has lost is not drawn in yet, and how much of each is out. */
  private readonly kept = { tail: 1, claws: 1 };
  private readonly out = { tail: 1, claws: 1 };

  constructor(
    scene: Phaser.Scene,
    private readonly a: Anatomy,
  ) {
    super(scene, a.poses, a.tips, a.coats.size);
    this.order = a.order;
    this.lunge = a.lunge ?? 0;
    const make = (part: string, { wide, joint }: Part) => {
      const im = new Phaser.GameObjects.Image(scene, 0, 0, key(a.art, part)).setOrigin(joint.x, joint.y);
      return im.setScale(wide / im.width);
    };
    this.trunk = make('body', a.trunk);
    this.glow = new Phaser.GameObjects.Image(scene, a.heart.x, a.heart.y, 'turn-glow')
      .setBlendMode(Phaser.BlendModes.ADD)
      .setTint(0xffd75e);
    this.wound = new Phaser.GameObjects.Image(scene, a.heart.x, a.heart.y, FX_KEY, String(FX.scorch))
      .setDisplaySize(a.scar, a.scar)
      .setVisible(false);
    this.body = scene.add.container(0, 0, [this.trunk, this.wound, this.glow]);
    this.limbs = [make('arm_left', a.arms.left), make('arm_right', a.arms.right)];
    this.arms = scene.add.container(0, 0, [...this.limbs]);
    this.links = Array.from({ length: LINKS }, () =>
      make('segment', { wide: a.chain.link.wide, joint: { x: 0.5, y: 0.5 } }),
    );
    this.head = make('head_up', a.head.up);
    this.lip = a.lip === undefined ? null : make('body', a.trunk);
    this.bib = this.lip && new Phaser.GameObjects.Container(scene);
    const over = this.lip && this.bib ? [this.lip, this.bib] : [];
    this.tail = scene.add.container(0, 0, [...this.links, ...over, this.head]);
  }

  protected skin(angry: boolean): void {
    for (const im of [this.trunk, this.lip]) im?.setTexture(key(this.a.art, angry ? 'rage' : 'body'));
  }

  protected override middle(): Phaser.GameObjects.Container {
    return this.bib ?? this.body;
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
    const { a, up, lost, kept, out } = this;
    this.jolt = Math.max(0, this.jolt - dt / 260);
    for (const l of ['tail', 'claws'] as const)
      kept[l] = lost.has(l) && a.hides ? Math.max(0, kept[l] - dt / 380) : 1;
    // Coming up, the trunk is first, and the rest grows out of it.
    const grown = a.melts ? 1 : Math.max(0, Math.min(1, (up - 0.7) / 0.3));
    Object.assign(out, { tail: kept.tail * grown, claws: kept.claws * grown });
    const breath = Math.sin(now / (a.melts ? 620 : 460));
    const kick = Math.sin(now / 16) * this.jolt * 5;
    const sunk = a.sinks * (1 - up);
    const shown = up > 0.03;
    const all = [this.body, this.tail, this.arms];
    for (const c of all) c.setVisible(shown).setAlpha(a.melts ? Math.min(1, up) : 1);
    if (!shown) return;

    const x = this.x + kick;
    const y = this.y + (sunk + breath * a.bob + (a.slump ?? 0) * (1 - kept.claws)) * this.size;
    for (const c of [this.body, this.arms])
      c.setPosition(x, y)
        .setScale(this.size * (1 + this.jolt * 0.03), this.size * (1 - this.jolt * 0.04))
        .setAngle(this.roll + kick * 0.3);
    const { trunk } = this;
    // The sand closes where its foot stood.
    const left = a.melts ? trunk.height : Math.max(0, trunk.height - sunk / (a.trunk.wide / trunk.width));
    trunk.setCrop(0, 0, trunk.width, left);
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
    this.arms.setVisible(out.claws > 0.02 && (a.hides || !this.lost.has('claws')));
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
    const { a, out, lost, strike } = this;
    const { link, bend, mouth } = a.chain;
    const root = a.chain.from;
    const low = mouth ? Math.min(1, strike * 3) : 0;
    const from = mouth
      ? { x: root.x + (mouth.x - root.x) * low, y: root.y + (mouth.y - root.y) * low }
      : root;
    const sway = 1 - strike;
    this.tail.setPosition(x, y).setScale(this.size);
    const neck = Math.abs(this.roll) < 40 && out.tail > 0.02;
    if (this.bib) {
      this.bib.setAngle(this.roll);
      const under = strike > 0.15;
      if (under !== this.tail.getIndex(this.bib) < 1)
        this.tail.moveTo(this.bib, under ? 0 : this.links.length + 1);
    }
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
    const cut = lost.has('tail') && !a.hides;
    const keep = cut ? Math.ceil(count * 0.35) : count;
    const along = (i: number) => {
      const p = points[Math.min(i, count - 1)] ?? end;
      const q = points[Math.min(i, count - 1) + 1] ?? end;
      return Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2;
    };
    this.links.forEach((im, i) => {
      const p = points[i];
      im.setVisible(neck && i < keep && !!p);
      if (!p) return;
      const wide = (link.wide + ((link.last - link.wide) * i) / count) / im.width;
      im.setScale(i % 2 ? wide * (link.edge ?? 1) : wide, wide)
        .setPosition(p.x + Math.sin(now / 340 + i * 0.5) * 1.2 * sway, p.y)
        .setRotation(along(i));
      // Under the rim of its shell it is dark.
      if (a.lip !== undefined) im.setTint(strike < 0.15 || i > 4 ? 0xffffff : (SHADE[i] ?? 0xffffff));
    });
    if (this.lip && a.lip !== undefined) {
      const from_ = this.lip.height * a.lip;
      this.lip
        .setVisible(neck && strike < 0.15 && end.y < from.y && this.up > 0.98)
        .setCrop(0, from_, this.lip.width, this.lip.height - from_);
    }
    this.drawHead(now, end, cut || !neck, along(count - 1));
    for (const p of this.pieces) {
      if (p.limb !== 'tail') continue;
      const i = Math.round((a.coats.chain[p.layer] ?? 0.5) * count);
      const at = points[i] ?? end;
      p.im.setPosition(at.x, at.y).setRotation(along(i)).setVisible(neck);
    }
  }

  private drawHead(now: number, end: Point, gone: boolean, lean: number): void {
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
      .setVisible(!gone)
      .setScale((part.wide / this.head.width) * (0.4 + 0.6 * this.out.tail))
      .setPosition(end.x, end.y)
      .setRotation(turn);
  }
}
