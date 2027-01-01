/**
 * The way of the storm up to the beast: the sky over each stage, and the bolt that falls on the thickest crowd. The rules
 * are the shared package's (`battle/corridor/storm.ts`), this file is the film of them.
 */
import { arDigits } from '../../digits.ts';
import { play, prepare } from '../../ui/sound.ts';
import { WayStage } from '../corridor/WayStage.ts';
import { outcome, post, standing, stands, type Attack, type Spot } from '../den/den.ts';
import { beats } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { STORM_LOOK } from './look.ts';
import { BOLT, inLight, makeBolt, Sky, type Pool } from './sky.ts';
import {
  boltOnPost,
  boltOnRow,
  lit,
  ownStorm,
  shy,
  stageOf,
  wave,
  type Aimed,
  type Bolt,
  type Lit,
} from './storm.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const FOE = '#ffb9a0';
const PALE = '#cfe4ff';

export class StormStage extends WayStage<Aimed> {
  protected override readonly late = [0x5a, 0x68, 0xb4] as const;
  protected override readonly gloom = 1;
  private sky!: Sky;
  /** Where the bolts of this round fall, once nothing moves them any more. */
  private aimed: Lit[] | null = null;
  private struckBy = { theirs: 0, mine: 0 };

  constructor() {
    super(STORM_LOOK);
  }
  override create(): void {
    makeBolt(this);
    super.create();
    this.sky = new Sky(this, this.fx, this.clock, this.line - 178, this.h);
  }
  protected override recalled(): void {
    const { d, x } = this.walk;
    this.aimed = d.theirs ? [...x.aimed] : null;
  }
  protected override begins(): void {
    this.struckBy = { theirs: 0, mine: 0 };
    prepare(['storm', 'burst', 'breach']);
  }
  protected override tally(mine: boolean): string {
    const { theirs, mine: lost } = this.struckBy;
    return `الصواعق وقّعت ${arDigits(theirs)} منهم${mine ? ' و' : '، و'}${arDigits(lost)} ${mine ? 'مني' : 'منك'}`;
  }
  private get bolted(): readonly Lit[] {
    return this.aimed ?? lit(this.raid, stageOf(this.step).bolts);
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    // Before `create` has made it there is no sky yet.
    if (!this.sky) return;
    const at = this.fighting ? this.bolted : [];
    this.sky.aim(at.map((l) => this.pool(l)));
    this.drawCounts(at);
    const color = inLight(this.clock.now);
    for (const l of at)
      for (const { im } of l === 'row' ? this.men.of(this.men.ahead) : this.camp.of(l)) im.setTint(color);
    this.sky.step(this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale);
  }
  private pool(at: Lit): Pool {
    if (at === 'row') return { x: WIDTH / 2, y: this.front + 14, r: 104 };
    const v = this.camp.view(at);
    return { x: v.x, y: v.y + 6, r: at === 'mid' ? 72 : 60 };
  }

  /* ------------------------------------------------------------- fight */

  protected override async myTurn(): Promise<void> {
    this.aimed = null;
    if (!this.learned.has('sky')) {
      play('storm');
      await this.clock.wait(700);
      const { x, y } = this.pool(this.bolted[0] ?? 'row');
      await this.teach(
        'sky',
        { ...this.onGlass({ x, y: y - 20 }), r: 84 },
        'الصاعقة هتنزل هنا!',
        'دي أكبر زحمة دلوقتي',
        'tap',
      );
    }
    await super.myTurn();
  }

  /** Some run from the light; then it falls on the posts, and what is meant for the row waits for them. */
  protected override async between(): Promise<void> {
    const { raid } = this;
    const row = stageOf(this.step);
    if (row.shy) await this.flight();
    const at = lit(raid, row.bolts);
    this.aimed = at;
    for (const l of at) {
      if (l === 'row' || outcome(raid)) continue;
      await this.onPost(l);
      this.aimed = this.aimed.filter((x) => x !== l);
    }
  }
  /** Both have struck: the bolt on the row, and more of them. */
  protected override async closing(): Promise<void> {
    if (this.due) await this.onRow(null);
    const { raid, camp, fx, clock } = this;
    const more = stageOf(this.step).wave;
    if (!more || outcome(raid)) return;
    const to = wave(raid, more);
    if (!to) return;
    play('horn');
    camp.settle(raid, 200);
    fx.word(near(camp.view(to).x, 90), camp.top(to) - 6, SAYS.more, FOE, 28, 1500);
    await clock.wait(1000);
  }
  protected override async met(attack: Attack, open: boolean): Promise<void> {
    if (open && this.due && attack.onset === 'charge') await this.onRow(attack.spot);
  }
  private get due(): boolean {
    return !!this.aimed?.includes('row');
  }

  private async flight(): Promise<void> {
    const { raid, camp, fx, clock } = this;
    const f = shy(raid);
    if (!f) return;
    const runners = camp
      .of(f.from)
      .filter((m) => m.role === 'men')
      .slice(0, f.men);
    for (const m of runners) m.spot = f.to;
    play('charge');
    fx.word(near(camp.view(f.from).x, 100), camp.top(f.from) - 6, SAYS.runs, FOE, 28, 1500);
    camp.settle(raid, 190);
    await clock.wait(1050);
  }

  /** The air stands still for a moment, then it falls. */
  private async crack(at: Lit): Promise<Pool> {
    const pool = this.pool(at);
    play('aimed');
    void this.look((pool.x + WIDTH / 2) / 2, pool.y - 40, 1.14, 260);
    await this.clock.wait(420);
    this.sky.strike(pool);
    this.boom(26, 120, 0.75, 0xcfe4ff);
    return pool;
  }

  private async onPost(spot: Spot): Promise<void> {
    const at = await this.crack(spot);
    await this.shatter(spot, boltOnPost(this.raid, spot), at);
  }
  /** What a bolt has done to a post, from the sky or from the player. */
  private async shatter(spot: Spot, b: Bolt, { x, y }: { x: number; y: number }): Promise<void> {
    const { raid, camp, fx, clock } = this;
    this.struckBy.theirs += b.foes;
    camp.jolt(spot, 1);
    camp.fell(spot, b.foes, { x, y: y - 10 }, 1.3);
    const v = camp.view(spot);
    if (b.foes) fx.word(near(v.x, 140), v.y - v.high - 4, `وقّعت ${arDigits(b.foes)}!`, GOOD, 44, 1300);
    fx.word(near(v.x, 60), v.y - 10, arDigits(b.damage), PALE, 36, 1000);
    await clock.wait(750);
    void this.wide(300);
    if (!stands(post(raid, spot))) await this.topple(spot);
    camp.settle(raid, 190);
    await clock.wait(250);
  }

  /** `held`: the bandits who are held there, and take it in the player's place. */
  private async onRow(held: Spot | null): Promise<void> {
    const { raid, camp, men, fx, clock } = this;
    const { x, y } = await this.crack('row');
    const b = boltOnRow(raid, held);
    this.aimed = [];
    if (held) {
      this.struckBy.theirs += b.foes;
      camp.fell(held, b.foes, { x, y: y - 20 }, 1.3);
      fx.word(WIDTH / 2, this.line + 60, SAYS.held, GOOD, 28, 1300);
    } else {
      this.struckBy.mine += b.mine;
      men.fell(b.squad, b.mine, { x, y }, 1.2);
      men.shove({ x, y }, 150, 26);
      fx.word(WIDTH / 2, this.front - 74, SAYS.mine, BAD, 32, 1300);
      fx.word(WIDTH / 2 + 90, this.front - 20, `-${arDigits(b.mine)}`, BAD, 38, 1200);
    }
    await clock.wait(800);
    men.form(150);
    await this.wide(300);
  }

  /* --------------------------------------------------- the own storm */

  /** Three bolts on the post he has marked, each called down by hand. His turn is still to come. */
  protected override async callIt(): Promise<void> {
    this.walk.own = false;
    const { raid, camp, fx, pad } = this;
    const spot = standing(raid).find((p) => p.spot === this.target)?.spot ?? 'mid';
    const v = camp.view(spot);
    const at = { x: v.x, y: v.y + 6 };
    pad.show(BOLT, 'دوس لما الدايرة تقفل');
    void this.look(v.x, v.y - 10, 1.14, 300);
    play('storm');
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (_, grade) => {
        const wide = grade === 'miss' ? 84 : 0;
        this.sky.strike(
          { x: near(at.x + (Math.random() < 0.5 ? -wide : wide), 20), y: at.y + wide * 0.5 },
          true,
        );
        this.boom(grade === 'miss' ? 8 : 18, grade === 'perfect' ? 80 : 20, 0.45, 0xcfe4ff);
        if (!wide) camp.jolt(spot, 1);
      },
    );
    pad.hide();
    this.note({ do: 'own', at: spot, grades: [...grades] });
    const before = raid.raised.length;
    await this.shatter(spot, ownStorm(raid, spot, grades), at);
    if (raid.raised.length < before) fx.word(WIDTH / 2, this.front - 60, SAYS.dazed, GOOD, 38, 1000);
  }
}
