/**
 * The way of the reaper up to the beast: the fallen lie where they fell, and get up with whoever holds the place. The rules
 * are the shared package's (`battle/corridor/reaper.ts`), this file is the film of them.
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { play, prepare } from '../../ui/sound.ts';
import type { Order as WayOrder } from '../corridor/corridor.ts';
import { WayStage } from '../corridor/WayStage.ts';
import type { Foe } from '../den/camp.ts';
import {
  crew,
  outcome,
  post,
  SPOTS,
  standing,
  stands,
  type Attack,
  type Spot,
  type Struck,
} from '../den/den.ts';
import { FX } from '../turns/fx.ts';
import { beats, type Point } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { charge, Coins, pale, PALE, PALE_WORD, Plots, type Plot } from './dead.ts';
import { REAPER_LOOK, SCYTHE } from './look.ts';
import {
  harvest,
  rest,
  rise,
  rising,
  rowOf,
  strikeAt,
  tended,
  took,
  type Graves,
  type Laid,
  type Rush,
} from './reaper.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';

type DenBlow = Extract<WayOrder, { do: 'hit' | 'throw' | 'heal'; id: number }>;
/** A broken post, and which squads its player's men went back to. */
interface Turned extends Laid {
  readonly back: readonly number[];
}

export class ReaperStage extends WayStage<Graves> {
  protected override readonly late = [0x6c, 0x86, 0x88] as const;
  protected override readonly gloom = 0.85;
  protected override readonly strict = true;
  private plots!: Plots;
  private coins!: Coins;
  /** Which of the bandits on the screen have risen. */
  private readonly risen = new Set<Foe>();
  /** Broken posts whose dead have not been shown getting up yet. */
  private laid: Turned[] = [];
  /** What the rules already know and the eye does not: the dead on his side, and what they will do. */
  private unseen: { ghosts: number; rush: Rush[] } = { ghosts: 0, rush: [] };
  private told = { theirs: 0, mine: 0 };

  constructor() {
    super(REAPER_LOOK);
  }
  override create(): void {
    this.risen.clear();
    this.laid = [];
    this.unseen = { ghosts: 0, rush: [] };
    super.create();
    const box = new Phaser.GameObjects.Container(this, 0, 0);
    this.fx.low.add(box);
    this.plots = new Plots(this, this.fx, box);
    const top = this.add.container(0, 0);
    this.world.addAt(top, this.world.getIndex(this.fx.box));
    this.coins = new Coins(this, top);
  }
  protected override recalled(): void {
    this.laid = [];
    this.unseen = { ghosts: 0, rush: [] };
    this.risen.clear();
    this.plots?.clear();
  }
  protected override begins(): void {
    this.told = { theirs: 0, mine: 0 };
    prepare(['burst', 'breach', 'heal', 'horn', 'slash', 'charge']);
  }
  protected override tally(mine: boolean): string {
    const { theirs, mine: his } = this.told;
    return `قام معاهم ${arDigits(theirs)}، وقام ${mine ? 'معايا' : 'معاك'} ${arDigits(his)}`;
  }

  /* ----------------------------------------------------------- frames */

  override update(time: number, delta: number): void {
    const { raid, unseen } = this;
    if (!this.plots || !raid) {
      super.update(time, delta);
      return;
    }
    // What has not been shown yet is not drawn yet either.
    const late = unseen.rush.map((r) => [post(raid, r.at), r.damage] as const);
    raid.ghosts -= unseen.ghosts;
    for (const [p, n] of late) p.life += n;
    super.update(time, delta);
    raid.ghosts += unseen.ghosts;
    for (const [p, n] of late) p.life -= n;
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    this.paint();
    this.plots.step(dt, this.lying());
    this.count();
  }
  /** The bandits who are risen dead are green; the counts are the rules'. */
  private paint(): void {
    const { camp, risen, walk } = this;
    for (const spot of SPOTS) {
      const here = camp.of(spot);
      let n = this.fighting ? walk.x.pale[spot] : 0;
      const dead = here.filter((f) => risen.has(f));
      for (const f of dead.slice(n)) risen.delete(f);
      n -= dead.length;
      for (const f of here) {
        if (n <= 0) break;
        if (risen.has(f)) continue;
        risen.add(f);
        n -= 1;
      }
    }
    for (const f of camp.foes) pale(f.im, risen.has(f), f.im.tintTopLeft);
    for (const f of [...risen]) if (!camp.foes.includes(f)) risen.delete(f);
  }
  private plotAt(spot: Spot): Point {
    const v = this.camp.view(spot);
    return { x: v.x, y: v.y + 92 };
  }
  private lying(): ReadonlyMap<Spot, Plot> {
    const { raid, walk } = this;
    const { lie, held, taken } = walk.x;
    return new Map(
      SPOTS.map((s) => [
        s,
        {
          at: this.plotAt(s),
          wide: 50,
          foes: this.fighting ? lie[s] + (raid.fallen?.[s] ?? 0) : 0,
          mine: this.fighting ? held[s] + taken[s] : 0,
        },
      ]),
    );
  }
  private count(): void {
    const { raid, coins, walk } = this;
    coins.begin();
    if (this.fighting && this.hud.alpha > 0.5)
      for (const p of standing(raid)) {
        const v = this.camp.view(p.spot);
        const up = rising(walk, p.spot);
        const n = crew(p);
        const y = v.y + 66;
        if (n) coins.put(v.x + (up ? 19 : 0), y, n, false);
        if (up) coins.put(v.x - (n ? 19 : 0), y, up, true);
      }
    coins.end();
  }

  /* ------------------------------------------------------------- fight */

  protected override async myTurn(): Promise<void> {
    const at = standing(this.raid).find((p) => rising(this.walk, p.spot) > 0);
    if (at && !this.learned.has('risen')) {
      const { x, y } = this.camp.view(at.spot);
      await this.teach(
        'risen',
        { ...this.onGlass({ x, y: y + 74 }), r: 58 },
        'دول هيقوموا تاني!',
        rowOf(this.step).runs ? 'آخر الدور، ويجروا على الزعيم' : 'آخر الدور، لو المكان لسه واقف',
        'tap',
      );
    }
    await super.myTurn();
  }

  /** The blow, and at once whose the ground is; it is shown when the post comes down. */
  protected override blow(o: DenBlow): Struck {
    const hit = strikeAt(this.walk, o);
    this.lay();
    return hit;
  }
  private lay(): void {
    const { raid, walk } = this;
    const [men, ghosts] = [raid.troops.map((t) => t.men), raid.ghosts];
    const laid = rest(walk);
    const back = raid.troops.map((t, i) => t.men - (men[i] ?? 0));
    laid.forEach((l, i) => this.laid.push({ ...l, back: i ? [] : back }));
    this.unseen.ghosts += raid.ghosts - ghosts;
    for (const { rush } of laid) if (rush) this.unseen.rush.push(rush);
  }
  protected override async topple(spot: Spot): Promise<void> {
    await super.topple(spot);
    await this.turn();
  }
  /** The dead of every broken post get up on his side. */
  private async turn(): Promise<void> {
    for (const l of this.laid.splice(0)) await this.withMe(this.plotAt(l.spot), l.foes, l.rush, l);
  }
  private async withMe(from: Point, n: number, rush: Rush | null, l: Turned | null): Promise<void> {
    const { raid, camp, men, fx, clock } = this;
    this.told.mine += n;
    const back = l?.back.reduce((a, b) => a + b, 0) ?? 0;
    if (back) {
      play('heal');
      l?.back.forEach((k, id) => k > 0 && men.raise(id, k));
      fx.word(WIDTH / 2, this.front + 72, `${arDigits(back)} ${SAYS.back}`, GOOD, 28, 1400);
      men.form(150);
    }
    if (n) {
      play('heal');
      this.boom(6, 0, 0.25, PALE);
      fx.word(near(from.x, 130), from.y - 70, `${arDigits(n)} ${SAYS.withMe}`, PALE_WORD, 36, 1500);
      const to = rush && camp.view(rush.at);
      const run = charge(this, clock, fx, fx.box, n, { ...from, wide: 46 }, to && { x: to.x, y: to.y + 14 });
      await clock.wait(620);
      play('charge');
      await run;
      if (rush && to) {
        camp.jolt(rush.at, 1);
        play('breach');
        this.boom(18, 90, 0.3, PALE);
        fx.put(FX.burst, to.x, to.y - 30, { size: 160, life: 380, tint: PALE });
        fx.sparks(to.x, to.y - 30, 20, PALE);
        fx.word(to.x, to.y - 56, arDigits(rush.damage), PALE_WORD, 50, 1100);
        this.unseen.rush = this.unseen.rush.filter((r) => r !== rush);
      }
      this.unseen.ghosts = Math.max(0, this.unseen.ghosts - n);
      await clock.wait(450);
    }
    if (rush && !stands(post(raid, rush.at))) await super.topple(rush.at);
    camp.settle(raid, 160);
  }

  /** Whom Balsam got up, and what the fire broke. */
  protected override async between(): Promise<void> {
    tended(this.walk);
    this.lay();
    await this.turn();
  }
  /** Whoever fell to this post lies there now. */
  protected override met(attack: Attack): Promise<void> {
    took(this.walk, attack);
    return Promise.resolve();
  }
  /** The round is over: the dead get up where their post still stands. */
  protected override async closing(): Promise<void> {
    const { raid, camp, fx, clock, walk } = this;
    if (outcome(raid)) return;
    const ups = rise(walk);
    if (!ups.length) return;
    const before = new Set(camp.foes);
    camp.settle(raid, 120);
    const fresh = camp.foes.filter((f) => !before.has(f));
    const goals = fresh.map((f) => f.goal);
    let i = 0;
    play('horn');
    play('heal');
    for (const r of ups) {
      const at = this.plotAt(r.from);
      this.told.theirs += r.men;
      for (const f of fresh.slice(i, i + r.men)) {
        [f.x, f.y, f.z] = [at.x + (f.nudge - 0.5) * 100, at.y + ((f.nudge * 37) % 14), 0];
        f.goal = null;
        f.fade = 0;
        f.pose = 'down';
        f.held = true;
        this.risen.add(f);
        fx.put('turn-glow', f.x, f.y - 16, { size: 64, life: 800, tint: PALE, add: true });
      }
      i += r.men;
      fx.ring(at.x, at.y, 200, PALE, 620);
      fx.word(near(at.x, 40), at.y - 100, `+${arDigits(r.men)}`, PALE_WORD, 38, 1500);
    }
    const mine = ups.reduce((n, r) => n + r.mine, 0);
    fx.word(WIDTH / 2, this.line - 120, rowOf(this.step).runs ? SAYS.run : SAYS.again, PALE_WORD, 32, 1600);
    if (mine) fx.word(WIDTH / 2, this.front + 50, `${arDigits(mine)} ${SAYS.turned}`, BAD, 28, 1700);
    await clock.tween(560, (t) => {
      for (const f of fresh) {
        f.fade = Math.min(1, t * 1.6);
        if (t > 0.55) f.pose = 'ready';
      }
    });
    await clock.wait(180);
    fresh.forEach((f, k) => {
      f.held = false;
      f.pose = 'idle';
      f.goal = goals[k] ?? null;
      f.fade = 1;
    });
    await clock.wait(650);
  }

  /* -------------------------------------------------- the own harvest */

  /** Three strokes over the post he has marked. His turn is still to come. */
  protected override async callIt(): Promise<void> {
    this.walk.own = false;
    const { raid, camp, fx, pad } = this;
    const spot = standing(raid).find((p) => p.spot === this.target)?.spot ?? 'mid';
    const v = camp.view(spot);
    pad.show(SCYTHE, 'دوس لما الدايرة تقفل');
    void this.look(v.x, v.y - 10, 1.14, 300);
    play('horn');
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (b, grade) => {
        play('slash');
        const side = b % 2 ? -1 : 1;
        const off = grade === 'miss' ? 70 * side : 0;
        fx.put(FX.slash, near(v.x + off, 30), v.y - 8, {
          size: grade === 'perfect' ? 220 : 170,
          grow: 1.3,
          life: 420,
          turn: side * 0.5,
          tint: PALE,
          add: true,
        });
        this.boom(grade === 'miss' ? 6 : 15, grade === 'perfect' ? 70 : 20, 0.25, PALE);
        if (!off) camp.jolt(spot, 0.8);
      },
    );
    pad.hide();
    this.note({ do: 'own', at: spot, grades: [...grades] });
    const before = raid.raised.length;
    const ghosts = raid.ghosts;
    const { men, rush } = harvest(this.walk, spot, grades);
    this.unseen.ghosts += raid.ghosts - ghosts;
    if (rush) this.unseen.rush.push(rush);
    camp.settle(raid, 160);
    if (raid.raised.length < before) fx.word(WIDTH / 2, this.front - 60, SAYS.stopped, GOOD, 36, 1100);
    void this.wide(300);
    await this.withMe(this.plotAt(spot), men, rush, null);
  }
}
