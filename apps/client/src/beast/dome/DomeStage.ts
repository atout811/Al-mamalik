/**
 * The way of the dome up to the beast: the shell that closes over the place he has just struck. The rules are the shared
 * package's (`battle/corridor/dome.ts`), this file is the film of them.
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { play, prepare } from '../../ui/sound.ts';
import { WayStage } from '../corridor/WayStage.ts';
import { outcome, standing, troop, type Order as DenOrder, type Spot, type Struck } from '../den/den.ts';
import type { Grade } from '../turns/duel.ts';
import type { Point } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { Bubble, makeShells, TEAL, VIOLET, type Foot } from './bubble.ts';
import { close, domed, domeRow, gather, onward, ownDome, type Domes } from './dome.ts';
import { DOME_LOOK } from './look.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const FOE = '#ffb9a0';
const PALE = '#c9fff7';
const SURE: readonly Grade[] = ['perfect', 'perfect', 'perfect'];

export class DomeStage extends WayStage<Domes> {
  protected override readonly strict = true;
  protected override readonly late = [0x6a, 0x8c, 0xa0] as const;
  /** The one that follows his blows, the one that walks, and his own. */
  private follow!: Bubble;
  private walker!: Bubble;
  private mine!: Bubble;
  /** Where the next step of the walking one is shown. */
  private trail!: Phaser.GameObjects.Graphics;
  /** Where they are on the screen: the rules are ahead of it by a leap. */
  private seen: Pick<Domes, 'at' | 'roam'> = { at: null, roam: null };
  /** The blow of this turn rang on a dome, and threw down so many of his. */
  private rang: number | null = null;
  private tally_ = { rang: 0, shut: 0 };

  constructor() {
    super(DOME_LOOK);
  }
  override create(): void {
    makeShells(this);
    super.create();
    const { fx, clock } = this;
    this.follow = new Bubble(this, fx, clock, TEAL);
    this.walker = new Bubble(this, fx, clock, VIOLET);
    this.mine = new Bubble(this, fx, clock, TEAL);
    this.trail = new Phaser.GameObjects.Graphics(this);
    fx.box.add(this.trail);
  }
  protected override recalled(): void {
    const { at, roam } = this.walk.x;
    this.seen = { at, roam };
  }
  protected override begins(): void {
    this.tally_ = { rang: 0, shut: 0 };
    prepare(['brace', 'clash', 'breach', 'stakes', 'burst']);
  }
  protected override tally(): string | null {
    const { rang, shut } = this.tally_;
    if (!rang && !shut) return null;
    return `القبة حبستهم: ${arDigits(shut)} · رنّت فيكم: ${arDigits(rang)}`;
  }

  /* ------------------------------------------------------------ frames */

  /** The foot of a dome that stands on this place. */
  private stand(spot: Spot, more = 1): Foot {
    const v = this.camp.view(spot);
    const w = (spot === 'mid' ? 168 : 138) * more;
    return { x: v.x, y: v.y + 34, w, h: (Math.max(104, Math.min(150, v.high + 6)) + 34) * more };
  }
  override update(time: number, delta: number): void {
    super.update(time, delta);
    // Before `create` has made them there are none yet.
    if (!this.mine) return;
    const { at, roam } = this.seen;
    const up = this.fighting;
    this.follow.hold(up && at ? this.stand(at) : null);
    // Where both lie on one place the walking one stands over the other.
    this.walker.hold(up && roam ? this.stand(roam, roam === at ? 1.1 : 1) : null);
    // Once it has come down, the camp draws it as it draws that power in every den (`den/called.ts`).
    this.mine.hold(null);
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    for (const b of [this.follow, this.walker, this.mine]) b.step(dt);
    this.drawTrail();
    if (this.raid.cull !== undefined) this.drawCounts(at ? [at] : [], 0x17877e, 0xc9fff7);
  }
  /** Small lights that run from the walking dome to the place it goes to next, while he chooses. */
  private drawTrail(): void {
    const g = this.trail.clear();
    const { roam } = this.seen;
    const next = this.marking && roam ? onward(this.raid, this.walk.x) : null;
    if (!roam || !next) return;
    const [a, b] = [this.stand(roam), this.stand(next)];
    const top = Math.min(a.y - a.h, b.y - b.h) - 10;
    const run = (performance.now() / 900) % 1;
    for (let i = 0; i < 9; i++) {
      const t = (i + run) / 9;
      const x = a.x + (b.x - a.x) * t;
      // Over the domes, not through them.
      const from = a.y - a.h * 0.9;
      const to = b.y - b.h * 0.35;
      const y = (1 - t) ** 2 * from + 2 * t * (1 - t) * (top - 34) + t * t * to;
      const r = 3.2 + 2.6 * t;
      g.fillStyle(0x3a2410, 0.7).fillCircle(x, y, r + 1.8);
      g.fillStyle(VIOLET, 1).fillCircle(x, y, r);
    }
    const beat = 0.5 + 0.5 * Math.sin(performance.now() / 260);
    g.lineStyle(7, 0x3a2410, 0.45).strokeEllipse(b.x, b.y, b.w * 0.96, b.w * 0.27);
    g.lineStyle(3.5, VIOLET, 0.55 + 0.4 * beat).strokeEllipse(b.x, b.y, b.w * 0.96, b.w * 0.27);
  }

  /* ------------------------------------------------------------- fight */

  protected override async myTurn(): Promise<void> {
    this.rang = null;
    const { at } = this.seen;
    if (!this.learned.has('dome') && at) {
      play('brace');
      await this.clock.wait(500);
      const f = this.stand(at);
      await this.teach(
        'dome',
        { ...this.onGlass({ x: f.x, y: f.y - f.h * 0.5 }), r: 88 },
        'القبة هنا!',
        'مفيش ضربة تدخل، ومفيش ضربة تطلع',
        'tap',
      );
    }
    await super.myTurn();
  }

  protected override blow(o: Extract<DenOrder, { id: number }>): Struck {
    const on = o.do !== 'heal' && domed(this.walk.x, o.at);
    const before = troop(this.raid, o.id).men;
    const hit = super.blow(o);
    this.rang = on ? before - troop(this.raid, o.id).men - hit.burst - hit.swatted : null;
    return hit;
  }
  /** On a dome there is no number: it rings, and throws them back. */
  override async hurt(damage: number, grade: Grade, word?: string | null, at?: Point): Promise<void> {
    const { rang: back } = this;
    if (back === null) return super.hurt(damage, grade, word, at);
    this.landed = null;
    const p = at ?? this.mark();
    const { fx, men, acting, clock } = this;
    this.tally_.rang += 1;
    (this.seen.at === this.target ? this.follow : this.walker).ring(p);
    play('brace');
    play('clash');
    this.boom(14, 110, 0.22, TEAL);
    fx.word(near(p.x, 130), p.y - 54, SAYS.rang, PALE, 34, 1300);
    await clock.wait(260);
    if (back > 0) {
      men.fell(acting, back, { x: p.x, y: this.front - 20 }, 1);
      men.shove({ x: p.x, y: this.front - 20 }, 130, 16);
      fx.word(near(p.x + 60, 40), this.front - 30, `-${arDigits(back)}`, BAD, 34, 1100);
    }
    await clock.wait(560);
  }

  /** The dome leaps to the place he has struck, the other one walks on; whoever they close over is shut in. */
  protected override async between(): Promise<void> {
    const { walk, camp, fx, clock, raid } = this;
    const c = close(walk);
    const { roam } = walk.x;
    const jobs: Promise<void>[] = [];
    const from = { ...this.seen };
    this.seen = { at: c.to, roam };
    if (c.to && c.to !== from.at) {
      play('aimed');
      jobs.push(this.land_(this.follow, c.to));
    } else if (!c.to && from.at) {
      this.follow.burst();
      play('burst');
      fx.word(near(camp.view(from.at).x, 90), camp.top(from.at) + 6, SAYS.gone, PALE, 30, 1200);
      jobs.push(clock.wait(500));
    }
    if (roam && roam !== from.roam) jobs.push(this.land_(this.walker, roam, roam === c.to ? 1.1 : 1, 160));
    else if (!roam && from.roam) {
      this.walker.burst();
      play('burst');
      jobs.push(clock.wait(400));
    }
    // Also when it lay there already: a side has fallen and the chief has its dome.
    if (c.crowned) {
      fx.word(WIDTH / 2, camp.top('mid') - 22, SAYS.crowned, FOE, 30, 1500);
      jobs.push(clock.wait(700));
    }
    await Promise.all(jobs);
    if (outcome(raid)) return;
    for (const spot of c.shut) {
      this.tally_.shut += 1;
      const v = camp.view(spot);
      const foes = camp.of(spot).filter((f) => f.role === 'men');
      (spot === c.to ? this.follow : this.walker).ring({ x: v.x, y: v.y - 10 });
      camp.pose(foes, 'hit');
      play('hitHeavy');
      this.boom(8, 60, 0.12, TEAL);
      fx.word(near(v.x, 96), v.y - 34, SAYS.shut, GOOD, 32, 1300);
      await clock.wait(520);
      camp.pose(foes, 'idle');
    }
    await clock.wait(c.shut.length ? 200 : 260);
  }
  private async land_(b: Bubble, spot: Spot, more = 1, late = 0): Promise<void> {
    if (late) await this.clock.wait(late);
    await b.leap(this.stand(spot, more));
    play('stakes');
    play('brace');
    this.boom(9, 30);
    this.camp.jolt(spot, 0.7);
  }

  /** Both have struck: more of them, under the dome. */
  protected override async closing(): Promise<void> {
    const { raid, camp, fx, clock } = this;
    const more = domeRow(this.step).wave;
    if (!more || outcome(raid)) return;
    const to = gather(this.walk, more);
    if (!to) return;
    play('horn');
    camp.settle(raid, 200);
    const words = this.seen.at ? SAYS.more : SAYS.moreOut;
    fx.word(near(camp.view(to).x, 110), camp.top(to) - 6, words, FOE, 28, 1500);
    await clock.wait(1000);
  }

  /* ------------------------------------------------------ his own dome */

  protected override async callIt(): Promise<void> {
    this.walk.own = false;
    const { raid, fx, clock } = this;
    const at = standing(raid).find((p) => p.spot === this.target)?.spot ?? standing(raid)[0]?.spot ?? 'mid';
    this.note({ do: 'own', at, grades: [...SURE] });
    play('confirm');
    void this.look(WIDTH / 2, this.front, 1.08, 260);
    await this.mine.rise({ x: WIDTH / 2, y: this.front + 76, w: WIDTH - 14, h: 176 });
    ownDome(raid);
    play('breach');
    play('brace');
    this.boom(12, 60, 0.25, TEAL);
    fx.word(WIDTH / 2, this.front - 66, SAYS.mine, PALE, 38, 1300);
    await clock.wait(700);
    await this.wide(260);
  }
}
