/**
 * The way of the net up to the beast: a net that lies hidden before a post, the signs of it, and whoever steps on it
 * first. The rules are the shared package's (`battle/corridor/net.ts`), this file is the film of them.
 */
import { den } from '@mamalik/shared';
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { powerIcon } from '../../powers/words.ts';
import { play, prepare } from '../../ui/sound.ts';
import { WayStage } from '../corridor/WayStage.ts';
import type { Foe } from '../den/camp.ts';
import {
  crew,
  outcome,
  post,
  SPOTS,
  standing,
  stands,
  troop,
  type Spot,
  type Struck,
  type Troop,
} from '../den/den.ts';
import type { Grade, Squad } from '../turns/duel.ts';
import { beats, type Point } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { NET_LOOK } from './look.ts';
import { ownNet, stepsIn, thrownAt, type Snares } from './net.ts';
import { EASE, Ground, type Ease, makeRopes, Nets, ROPE, type Place } from './ropes.ts';
import { heap } from './heap.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const FOE = '#ffb9a0';
/** No more of them than this run out together. */
const PACK = 11;

export class NetStage extends WayStage<Snares> {
  protected override readonly late = [0x86, 0x6c, 0x62] as const;
  protected override readonly gloom = 0.3;
  protected override readonly strict = true;
  private nets!: Nets;
  private ground_: Ground | null = null;
  /** The bandits who sit in their own net. */
  private pack: Foe[] = [];
  /** A lesson shows the signs before his turn has begun. */
  private reading = false;
  private fell = { theirs: 0, mine: 0 };
  /** The net they swing, and where a squad sits that had it thrown over it. */
  private swung: Phaser.GameObjects.Image | null = null;
  private seats = new Map<number, Point>();

  constructor() {
    super(NET_LOOK);
  }
  override create(): void {
    makeRopes(this);
    this.ground_ = null;
    this.pack = [];
    this.reading = false;
    super.create();
    this.called.ropes = false;
    this.nets = new Nets(this, this.fx, this.clock);
    this.seats = new Map();
    this.swung = new Phaser.GameObjects.Image(this, 0, 0, ROPE.spread).setVisible(false);
    this.fx.box.add(this.swung);
  }
  private get x_(): Snares {
    return this.walk.x;
  }

  /** Who was in a net when he left is in it again. */
  protected override recalled(): void {
    this.pack = [];
    this.seats?.clear();
    if (!this.nets) return;
    for (const key of this.nets.keys()) this.nets.free(key, false);
    const { x } = this.walk;
    x.held.forEach((n, id) => n && this.wrap(id, true));
    if (x.tied) {
      this.pack = this.packOf(x.tied);
      this.wrapPack(x.tied, true);
    }
  }
  protected override begins(): void {
    this.fell = { theirs: 0, mine: 0 };
    this.ground_?.destroy();
    this.ground_ = new Ground(this, this.fx, EASE[this.step] as Ease);
    prepare(['stakes', 'sandPit', 'burst', 'draw']);
  }
  protected override tally(mine: boolean): string {
    const { theirs, mine: lost } = this.fell;
    return `الشبك وقّع ${arDigits(theirs)} منهم${mine ? ' و' : '، و'}${arDigits(lost)} ${mine ? 'مني' : 'منك'}`;
  }

  /* ------------------------------------------------------------ frames */

  /** The ground before a post, where a net may lie. */
  private site(spot: Spot): Point {
    const v = this.camp.view(spot);
    return { x: v.x * 0.88 + (WIDTH / 2) * 0.12, y: Math.min(v.y + 94, this.front - 44) };
  }
  override update(time: number, delta: number): void {
    if (this.nets && this.fighting) this.pin();
    super.update(time, delta);
    if (!this.nets) return;
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    const { ground_, nets, raid } = this;
    if (ground_) {
      const { nets: lie, fake } = this.x_;
      ground_.quiet = this.fighting && (this.marking || this.reading);
      ground_.show(
        this.fighting
          ? standing(raid).map(({ spot }): Place => {
              const net = lie.includes(spot);
              return { key: spot, at: this.site(spot), dug: net || fake === spot, net };
            })
          : [],
      );
      // The clock stands still in a lesson, the signs do not.
      ground_.step(this.reading ? Math.min(50, delta) : dt);
    }
    if (nets.has('own') && !raid.netted) nets.free('own');
    nets.step(dt);
    this.swing();
  }
  /** Ready to be thrown: it goes round over the heads of the ones who have it. */
  private swing(): void {
    const { swung, raid } = this;
    const { up } = this.x_;
    const on = this.fighting && (this.marking || this.reading) && !!up && stands(post(raid, up));
    swung?.setVisible(on);
    if (!on || !swung) return;
    const { x, y } = this.hands(up);
    const t = performance.now() / 260;
    swung
      .setPosition(x + Math.cos(t) * 13, y + Math.sin(t) * 5)
      .setDisplaySize(112, 62 + Math.sin(t) * 7)
      .setRotation(Math.cos(t) * 0.24);
  }
  private hands(spot: Spot): Point {
    const v = this.camp.view(spot);
    return { x: v.x, y: v.y - 14 };
  }
  /** Where this squad sits in a net: where it was caught, or in its own row. */
  private sits(id: number): Point {
    const spot = this.x_.where[id];
    if (spot) return this.site(spot);
    const known = this.seats.get(id);
    if (known) return known;
    const mine = this.men.of(id);
    const n = Math.max(1, mine.length);
    const at = {
      x: near(mine.reduce((k, m) => k + m.x, 0) / n, 74),
      y: Math.min(mine.reduce((k, m) => k + m.y, 0) / n, this.h - 196),
    };
    this.seats.set(id, at);
    return at;
  }
  /** Whoever sits in a net stays there, whatever the ranks do. */
  private pin(): void {
    this.x_.held.forEach((n, id) => {
      if (!n || !this.nets.has(`m${id}`)) return;
      const at = this.sits(id);
      const mine = this.men.of(id);
      mine.forEach((m, i) => {
        if (m.flying) return;
        const p = heap(i, mine.length, at, 1);
        m.goal = null;
        m.x += (p.x - m.x) * 0.3;
        m.y += (p.y - m.y) * 0.3;
        if (m.clip !== 'kneel') this.men.play([m], 'kneel', 0);
      });
    });
    const { tied } = this.x_;
    if (!tied || !this.nets.has('foes')) return;
    const at = this.site(tied);
    this.pack = this.pack.filter((f) => f.alive);
    this.pack.forEach((f, i) => {
      const p = heap(i, this.pack.length, at, -1);
      Object.assign(f, { goal: null, x: p.x, y: p.y, z: 0, back: 0, pose: 'hit', held: true });
    });
  }
  /** Whoever sits in a net does not get ready to strike. */
  protected override drawMarks(): void {
    const { raid } = this;
    const { raised } = raid;
    const tied = this.fighting ? this.x_.tied : null;
    if (tied) raid.raised = raised.filter((s) => s !== tied);
    super.drawMarks();
    raid.raised = raised;
  }

  private wrap(id: number, soon = false): void {
    const n = this.men.of(id).length;
    const at = this.sits(id);
    const [w, h] = heap.size(n);
    this.nets.over(`m${id}`, () => ({ x: at.x, y: at.y - 20 }), w, h, soon);
  }
  private wrapPack(spot: Spot, soon = false): void {
    const at = this.site(spot);
    const [w, h] = heap.size(this.pack.length);
    this.nets.over(
      'foes',
      () => ({ x: at.x, y: at.y - 22 }),
      w,
      h + (this.pack[0]?.kind === 'chief' ? 24 : 0),
      soon,
    );
  }
  /** Who runs out from there: their chief first. */
  private packOf(spot: Spot): Foe[] {
    const { camp } = this;
    const led = camp.chief && camp.view(spot).kind === 'chief' ? [camp.chief] : [];
    return [
      ...led,
      ...camp
        .of(spot)
        .filter((f) => f.role === 'men')
        .slice(0, PACK),
    ];
  }

  /* ------------------------------------------------------------- fight */

  protected override why(t: Troop): string | null {
    const n = this.x_.held[t.id];
    return n ? `${SAYS.off} ${arDigits(n)}` : null;
  }
  override foot(): Point {
    const { tied } = this.x_;
    return tied && tied === this.target ? this.site(tied) : super.foot();
  }
  override mark(): Point {
    const { tied } = this.x_;
    if (!tied || tied !== this.target) return super.mark();
    const { x, y } = this.site(tied);
    return { x, y: y - 24 };
  }

  protected override async myTurn(): Promise<void> {
    const [spot] = this.x_.nets;
    if (!this.learned.has('net') && spot) {
      this.reading = true;
      await this.clock.wait(900);
      const { x, y } = this.site(spot);
      await this.teach('net', { ...this.onGlass({ x, y }), r: 66 }, SAYS.lessonBig, SAYS.lessonSmall, 'tap');
      this.reading = false;
    }
    const { up } = this.x_;
    if (!this.learned.has('cast') && up) {
      this.reading = true;
      await this.clock.wait(700);
      await this.teach(
        'cast',
        { ...this.onGlass(this.hands(up)), r: 66 },
        SAYS.castBig,
        SAYS.castSmall,
        'tap',
      );
      this.reading = false;
    }
    await super.myTurn();
  }

  /** They run into the net, or cut themselves out of it when nobody else is left. */
  protected override async waylaid(squad: Squad): Promise<boolean> {
    const { raid, men, fx, clock, acting: id } = this;
    const spot = this.target ?? 'mid';
    const mine = men.of(id);
    if (this.x_.held[id]) {
      play('slash');
      men.play(mine, 'attack');
      await clock.wait(450);
      const at = this.sits(id);
      this.blank(squad, spot);
      this.nets.free(`m${id}`);
      this.seats.delete(id);
      fx.word(near(at.x, 100), at.y - 70, SAYS.cut, GOOD, 36, 1200);
      await clock.wait(600);
      return true;
    }
    if (thrownAt(raid, this.x_, id, spot)) {
      const to = this.sits(id);
      men.play(mine, 'attack', 0);
      void this.look(to.x, to.y - 90, 1.14, 420);
      await clock.wait(300);
      await this.nets.fly(this.hands(spot), to, heap.size(mine.length)[0]);
      await this.caught(squad, id, spot, to);
      return true;
    }
    if (!stepsIn(raid, this.x_, id, spot)) return false;
    const at = this.site(spot);
    mine.forEach(
      (m, i) => (m.goal = { ...heap(i, mine.length, at, 1), speed: squad === 'barq' ? 420 : 330 }),
    );
    men.play(mine, 'walk');
    play('charge');
    void this.look(at.x, at.y - 30, 1.28, 520);
    const far = Math.max(1, ...mine.map((m) => Math.hypot(m.x - at.x, m.y - at.y)));
    await clock.wait(Math.min(760, (far / 330) * 1000 * 0.9));
    const [w] = heap.size(mine.length);
    await this.nets.spring(at, w);
    await this.caught(squad, id, spot, at);
    return true;
  }
  /** The net is over them: a few fall, the rest sit there, and somebody else stands in front. */
  private async caught(squad: Squad, id: number, spot: Spot, at: Point): Promise<void> {
    const { raid, men, fx, clock } = this;
    const before = troop(raid, id).men;
    this.blank(squad, spot);
    const lost = before - troop(raid, id).men;
    this.fell.mine += lost;
    this.wrap(id);
    play('breach');
    this.boom(20, 110, 0.3, 0xffd9a0);
    fx.dust(at.x, at.y, 10, 110, 54);
    men.fell(id, lost, { x: at.x, y: at.y }, 0.8);
    fx.word(near(at.x, 100), at.y - 92, SAYS.mine, BAD, 46, 1400);
    fx.word(near(at.x + 70, 40), at.y - 30, `-${arDigits(lost)}`, BAD, 34, 1200);
    await clock.wait(900);
  }
  /** The order of a blow that never falls. */
  private blank(squad: Squad, at: Spot): Struck {
    const { acting: id } = this;
    return squad === 'sakhr' || squad === 'shoela'
      ? this.fall(squad, { do: 'throw', id, at, part: null, ms: 0, pelts: 0 })
      : this.land(
          squad,
          squad === 'balsam' ? [] : Array.from({ length: den.beatsOf(squad) }, (): Grade => 'miss'),
        );
  }

  /** The ones in the net are out again, and whoever runs over one now is in it. */
  protected override async between(): Promise<void> {
    const { raid, walk, camp, clock, fx, nets } = this;
    const was = walk.x.tied;
    const { felled } = raid;
    this.way.stage.between?.(walk);
    if (was) {
      nets.free('foes');
      this.release();
      await clock.wait(250);
    }
    const at = walk.x.tied;
    if (!at) return;
    const foes = raid.felled - felled;
    const to = this.site(at);
    this.pack = this.packOf(at);
    camp.pose(this.pack, 'ready');
    play('horn');
    void this.look(to.x, to.y - 40, 1.2, 420);
    await clock.wait(320);
    camp.pose(this.pack, 'idle');
    this.pack.forEach((f, i) => (f.goal = { ...heap(i, this.pack.length, to, -1), z: 0, speed: 210 }));
    play('charge');
    await clock.wait(560);
    const [w] = heap.size(this.pack.length);
    await nets.spring(to, w);
    this.fell.theirs += foes;
    camp.fell(at, foes, to, 0.9);
    // The first ones fell; whoever is left of them sits under it.
    this.pack = this.packOf(at);
    this.wrapPack(at);
    play('breach');
    this.boom(22, 130, 0.35, 0xffe7a8);
    fx.dust(to.x, to.y, 10, 120, 56);
    fx.word(near(to.x, 130), to.y - 104, SAYS.theirs, GOOD, 40, 1500);
    if (foes) fx.word(near(to.x + 64, 50), to.y - 44, `-${arDigits(foes)}`, GOOD, 34, 1200);
    await clock.wait(1050);
    void this.wide(280);
  }
  private release(): void {
    const { camp, raid } = this;
    const { chief } = camp;
    camp.pose(
      this.pack.filter((f) => f.alive),
      'idle',
    );
    if (chief && this.pack.includes(chief)) {
      const v = camp.view('mid');
      chief.goal = { x: v.x, y: v.y, z: 0, speed: 190 };
    }
    this.pack = [];
    camp.settle(raid, 190);
  }

  /** Both have struck: more of them, the caught ones work themselves free, and the sand is raked anew. */
  protected override async closing(): Promise<void> {
    const { raid, walk, camp, clock, fx, nets, men } = this;
    if (outcome(raid)) return;
    const { x } = walk;
    const before = { held: [...x.held], nets: x.nets.join(), up: x.up, crew: raid.posts.map(crew) };
    this.way.stage.closing?.(walk);
    const grown = SPOTS.find((s, i) => crew(post(raid, s)) > (before.crew[i] as number));
    if (grown) {
      play('horn');
      camp.settle(raid, 200);
      fx.word(near(camp.view(grown).x, 90), camp.top(grown) - 6, SAYS.more, FOE, 28, 1500);
      await clock.wait(900);
    }
    const out = before.held.flatMap((n, id) => (n && !x.held[id] && nets.has(`m${id}`) ? [id] : []));
    for (const id of out) {
      nets.free(`m${id}`);
      this.seats.delete(id);
      men.play(men.of(id), 'idle');
    }
    if (out.length) {
      play('confirm');
      fx.word(WIDTH / 2, this.front - 30, SAYS.free, '#8ffbea', 30, 1200);
      men.form(190);
      await clock.wait(450);
    }
    if (x.up) {
      // Somebody struck over it: they dig it out and take it in their hands.
      const at = this.site(x.up);
      this.ground_?.clear(x.up);
      play('sandPit');
      fx.dust(at.x, at.y, 8, 90, 50);
      fx.word(near(at.x, 132), at.y + 6, SAYS.up, FOE, 30, 1300);
      await nets.fly(at, this.hands(x.up), 96, 480);
      await clock.wait(450);
      return;
    }
    if (!x.nets.length || (x.nets.join() === before.nets && !before.up)) return;
    // Sand flies before every post that stands: where it lies now has to be seen from the signs.
    play('sandPit');
    for (const p of standing(raid)) {
      const at = this.site(p.spot);
      fx.dust(at.x, at.y, 5, 60, 40);
    }
    fx.word(WIDTH / 2, this.line + 62, SAYS.laid, FOE, 30, 1100);
    await clock.wait(600);
  }

  /* ----------------------------------------------------------- his net */

  /** Thrown over the post he has marked, and pegged down with three blows. His turn is still to come. */
  protected override async callIt(): Promise<void> {
    this.walk.own = false;
    const { raid, camp, fx, pad, nets, clock } = this;
    const spot = standing(raid).find((p) => p.spot === this.target)?.spot ?? 'mid';
    const { high, ...there } = camp.view(spot);
    // Whoever sits in their own net before it gets this one on top.
    const tied = this.x_.tied === spot;
    const v = tied ? this.site(spot) : there;
    const [w, h] = tied ? [190, 118] : [158, Math.min(150, high + 54)];
    pad.show(powerIcon('net'), 'دوس لما الدايرة تقفل');
    void this.look(v.x, v.y - 10, 1.16, 420);
    await nets.fly({ x: WIDTH / 2, y: this.front - 20 }, { x: v.x, y: v.y - 20 }, w);
    nets.over('own', () => ({ x: v.x, y: v.y - h * 0.3 }), w, h);
    // As if it lay there already; the rules have the last word.
    raid.netted ??= spot;
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (i, grade) => {
        const at = { x: v.x + (i - 1) * 62, y: v.y + 34 };
        play(grade === 'miss' ? 'hit' : 'stakes');
        this.boom(grade === 'miss' ? 4 : 12, grade === 'perfect' ? 70 : 20);
        fx.dust(at.x, at.y, grade === 'miss' ? 2 : 5, 44, 36);
        if (grade !== 'miss') {
          fx.sparks(at.x, at.y - 6, 10);
          fx.ring(at.x, at.y, 110, 0xffe7a8, 300);
        }
      },
    );
    pad.hide();
    this.note({ do: 'own', at: spot, grades: [...grades] });
    raid.netted = null;
    if (ownNet(raid, spot, grades)) {
      play('horn');
      camp.settle(raid, 150);
      fx.word(near(v.x, 100), v.y + 62, SAYS.tied, GOOD, 40, 1300);
    } else {
      nets.free('own');
      play('error');
      fx.word(near(v.x, 110), v.y + 62, SAYS.slipped, BAD, 34, 1300);
    }
    await clock.wait(650);
    void this.wide(300);
  }

  /** What is left of a post that fell before its net did. */
  protected override async topple(spot: Spot): Promise<void> {
    await super.topple(spot);
    if (!stands(post(this.raid, spot))) this.ground_?.clear(spot);
  }
}
