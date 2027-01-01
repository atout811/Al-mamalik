/**
 * The beast at the end of the reaper's path: risen dead stand before the limb it holds up, and whoever falls gets up with
 * whoever holds that ground. The rules it adds are the shared package's (`battle/corridor/reaper.ts`).
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { loadPowers } from '../../powers/words.ts';
import { play, prepare } from '../../ui/sound.ts';
import { beastArt } from '../art.ts';
import { WayBeast, type HerBlow } from '../corridor/WayBeast.ts';
import { foeArt } from '../den/camp.ts';
import { outcome, SQUADS, type Grade, type Limb, type Squad, type Struck } from '../turns/duel.ts';
import { FX } from '../turns/fx.ts';
import { beats, type Point } from '../turns/moves.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { charge, Coins, pale, PALE, PALE_WORD, Plots, type Plot } from './dead.ts';
import { REAPER_LOOK, SCYTHE } from './look.ts';
import { carve, gather, ground, saved, sweep, wake, type Court } from './reaper.ts';
import { CREATURE, SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
/** More of its guards than this are only a number. */
const ROWS = 18;

export class ReaperBeast extends WayBeast<Court> {
  protected override readonly late = 0x5f7f84;
  private court!: Phaser.GameObjects.Container;
  private plots!: Plots;
  private coins!: Coins;
  private guards: { readonly im: Phaser.GameObjects.Image; on: number }[] = [];
  private scythe!: Phaser.GameObjects.Image;
  /** What the eye has not been shown yet: guards who still stand for it, and dead who still lie. */
  private unseen = { guard: 0, lie: 0 };
  private live = false;
  private tick = 0;

  constructor() {
    super(REAPER_LOOK);
  }
  override preload(): void {
    super.preload();
    // The shared art left its own folder set.
    this.load.setPath();
    loadPowers(this);
    for (const k of ['raider', 'archer'] as const)
      this.load.spritesheet(foeArt(k), beastArt(`den/${k}`), { frameWidth: 160, frameHeight: 160 });
  }
  override create(): void {
    this.guards = [];
    this.live = false;
    this.unseen = { guard: 0, lie: 0 };
    super.create();
    const low = new Phaser.GameObjects.Container(this, 0, 0);
    this.fx.low.add(low);
    this.plots = new Plots(this, this.fx, low);
    this.court = new Phaser.GameObjects.Container(this, 0, 0);
    this.scythe = new Phaser.GameObjects.Image(this, 0, 0, SCYTHE).setVisible(false);
    const top = new Phaser.GameObjects.Container(this, 0, 0);
    this.world.addAt(this.court, this.world.getIndex(this.menBox));
    this.world.addAt(top, this.world.getIndex(this.fx.box));
    this.coins = new Coins(this, top);
    top.add(this.scythe);
  }
  protected override recalled(): void {
    this.unseen = { guard: 0, lie: 0 };
    this.live = true;
    prepare(['burst', 'breach', 'heal', 'horn', 'slash', 'charge']);
  }

  /* ----------------------------------------------------------- frames */

  /** The ground before it: halfway from its feet to his front row. */
  private get yard(): Point {
    return { x: this.home.x, y: this.front - 92 };
  }
  override update(time: number, delta: number): void {
    super.update(time, delta);
    if (!this.coins) return;
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    this.tick += dt;
    const x = this.live ? this.bout?.x : null;
    const { guard, lie } = this.unseen;
    const stood = x ? x.guard + guard : 0;
    const foes = x ? Math.max(0, x.lie + x.fresh - lie) : 0;
    const mine = x ? x.held + x.taken : 0;
    this.stand(stood, dt);
    const { yard } = this;
    const plot: Plot = { at: { x: yard.x, y: yard.y + 34 }, wide: 118, foes, mine };
    this.plots.step(dt, new Map([['yard', plot]]));
    this.coins.begin();
    if (x && this.hud.alpha > 0.5) {
      if (stood) this.coins.put(WIDTH - 57, yard.y - 14, stood, false, CREATURE.guard);
      // Those of this round lie there a round longer.
      const up = Math.max(0, x.lie + x.held - lie);
      if (up) this.coins.put(57, yard.y - 14, up, true, SAYS.soon);
    }
    this.coins.end();
    this.hang(x?.scythe === 'up');
  }
  /** Its guards, in rows before it. */
  private stand(n: number, dt: number): void {
    const { guards, court, yard, fx } = this;
    const want = Math.min(ROWS, n);
    while (guards.length > want) guards.pop()?.im.destroy();
    while (guards.length < want) {
      const i = guards.length;
      const im = new Phaser.GameObjects.Image(this, 0, 0, foeArt(i % 4 === 3 ? 'archer' : 'raider'), 0);
      im.setOrigin(0.5, 0.9).setDisplaySize(50, 50).setAlpha(0);
      pale(im, true);
      // Those behind are drawn first.
      if (i < 9) court.add(im);
      else court.addAt(im, 0);
      guards.push({ im, on: 0 });
    }
    guards.forEach((g, i) => {
      const row = i < 9 ? 0 : 1;
      const k = i % 9;
      const side = (k % 2 ? 1 : -1) * Math.ceil(k / 2);
      const at = { x: yard.x + side * 27 + row * 13, y: yard.y + 8 - row * 19 - (Math.abs(side) % 2) * 4 };
      if (!g.on) fx.put('turn-glow', at.x, at.y - 18, { size: 66, life: 700, tint: PALE, add: true });
      g.on = Math.min(1, g.on + dt / 420);
      g.im
        .setPosition(at.x, at.y + (1 - g.on) * 10 + Math.sin(this.tick / 300 + i) * 0.8)
        .setAlpha(g.on * (0.9 + 0.1 * Math.sin(this.tick / 420 + i)));
    });
  }
  /** The scythe over it for the whole round it takes to fall. */
  private hang(up: boolean): void {
    const at = this.rig.chestAt();
    const beat = 0.5 + 0.5 * Math.sin(this.tick / 200);
    this.scythe
      .setVisible(up)
      .setPosition(near(at.x + 128, 46), at.y - 56 + beat * 5)
      .setDisplaySize(76 + beat * 8, 76 + beat * 8)
      .setRotation(-0.25 + beat * 0.16);
    if (!up || Math.random() > 0.05) return;
    this.fx.sparks(this.scythe.x, this.scythe.y, 1, PALE);
  }

  /* ------------------------------------------------------------- turns */

  protected override dawned(): void {
    if (!wake(this.bout)) return;
    const at = this.rig.chestAt();
    play('beastRoar');
    play('horn');
    this.boom(14, 60, 0.3, PALE);
    this.fx.word(at.x, at.y + 30, CREATURE.scythe, BAD, 40, 1700);
    this.fx.word(at.x, at.y + 74, CREATURE.coming, PALE_WORD, 24, 1900);
  }
  protected override async myTurn(): Promise<void> {
    if (!this.learned.has('court')) {
      await this.clock.wait(500);
      const at = this.onGlass({ x: this.yard.x, y: this.yard.y - 14 });
      await this.teach(
        'court',
        { ...at, r: 84 },
        'دول واقفين قدامها!',
        'بيصدّوا عن المكان اللي رافعاه',
        'tap',
      );
    }
    await super.myTurn();
  }

  /** His blow goes through its guards first: they fall when it lands. */
  protected override blow(squad: Squad, limb: Limb | null, grades: readonly Grade[]): Struck {
    if (squad === 'balsam') return super.blow(squad, limb, grades);
    const stood = limb === this.duel.raised ? this.bout.x.guard : 0;
    const hit = carve(this.bout, { do: 'hit', squad, limb, grades });
    this.unseen.guard += hit.kills;
    this.unseen.lie += hit.kills;
    this.cut = { kills: hit.kills, blocked: stood >= 9 };
    return hit;
  }
  private cut: { kills: number; blocked: boolean } | null = null;
  override land(squad: Squad, grades: readonly Grade[]): Struck {
    this.cut = null;
    const hit = super.land(squad, grades);
    const cut = this.cut as { kills: number; blocked: boolean } | null;
    const was = this.landed;
    this.landed = (at) => {
      was?.(at);
      if (!cut) return;
      this.fellGuards(cut.kills);
      if (cut.blocked) this.fx.word(WIDTH / 2, this.yard.y + 40, CREATURE.blocked, BAD, 25, 1300);
    };
    return hit;
  }
  private fellGuards(n: number): void {
    const { guards, fx, yard } = this;
    this.unseen = { guard: 0, lie: 0 };
    if (!n) return;
    play('clash');
    for (const { im } of guards.slice(-n)) {
      const away = im.x < yard.x ? -1 : 1;
      fx.put(FX.smoke, im.x, im.y - 20, {
        size: 46,
        grow: 1.6,
        life: 560,
        vx: away * 60,
        vy: -50,
        tint: PALE,
      });
      fx.sparks(im.x, im.y - 20, 3, PALE);
    }
    fx.word(WIDTH - 74, yard.y - 46, `-${arDigits(n)}`, PALE_WORD, 34, 1100);
  }

  protected override async after(o: HerBlow | null): Promise<void> {
    // A blow that never landed has felled them all the same.
    if (o && this.unseen.guard) this.fellGuards(this.unseen.guard);
    saved(this.bout);
    const men = { ...this.duel.men };
    const won = ground(this.bout);
    if (!won) return;
    const { fx, clock, yard } = this;
    fx.word(WIDTH / 2, yard.y - 70, SAYS.open, GOOD, 30, 1400);
    this.back(men, won.mine);
    await this.withMe(won.dead, won.damage);
    await clock.wait(200);
  }
  /** His own who came back to him, squad by squad. */
  private back(before: Readonly<Record<Squad, number>>, n: number): void {
    if (!n) return;
    play('heal');
    for (const s of SQUADS) {
      const up = this.duel.men[s] - before[s];
      if (up > 0) this.men.raise(s, up);
    }
    this.men.form(150);
    this.fx.word(WIDTH / 2, this.front + 72, `${arDigits(n)} ${SAYS.back}`, GOOD, 28, 1400);
  }
  private async withMe(n: number, damage: number): Promise<void> {
    if (!n) return;
    const { fx, clock, yard, rig } = this;
    play('heal');
    this.boom(6, 0, 0.25, PALE);
    fx.word(WIDTH / 2, yard.y + 76, `${arDigits(n)} ${SAYS.withMe}`, PALE_WORD, 36, 1500);
    const at = this.mark();
    const run = charge(
      this,
      clock,
      fx,
      fx.box,
      n,
      { x: yard.x, y: yard.y + 30, wide: 104 },
      { x: at.x, y: at.y + 26 },
    );
    await clock.wait(620);
    play('charge');
    await run;
    rig.jolt = 1;
    play('beastHurt');
    this.boom(20, 110, 0.35, PALE);
    fx.put(FX.burst, at.x, at.y, { size: 180, life: 400, tint: PALE });
    fx.sparks(at.x, at.y, 24, PALE);
    fx.word(at.x, at.y - 34, arDigits(damage), PALE_WORD, 54, 1200);
    await clock.wait(650);
  }

  /** The round is over: the dead get up before it, his own among them. */
  protected override async fallen(): Promise<void> {
    const { duel, fx, clock, yard } = this;
    if (outcome(duel)) return;
    const { scythe } = this.bout.x;
    if (scythe === 'up') {
      const at = this.rig.chestAt();
      play('slash');
      fx.word(at.x, at.y + 30, CREATURE.falls, BAD, 46, 1400);
      fx.put(FX.slash, yard.x, yard.y, { size: 360, grow: 1.3, life: 520, tint: PALE, add: true });
      this.boom(24, 120, 0.5, PALE);
      await clock.wait(500);
    }
    const g = gather(this.bout);
    if (!g.up) return;
    play('horn');
    fx.ring(yard.x, yard.y + 10, 330, PALE, 640);
    fx.word(WIDTH / 2, yard.y - 64, `${arDigits(g.up)} ${CREATURE.up}`, PALE_WORD, 32, 1500);
    if (g.mine) fx.word(WIDTH / 2, this.front + 50, `${arDigits(g.mine)} ${CREATURE.turned}`, BAD, 27, 1600);
    await clock.wait(950);
  }

  /* -------------------------------------------------- the own harvest */

  /** Three strokes through its guards, and whoever fell there gets up with him. */
  protected override async callIt(): Promise<readonly Grade[]> {
    const { bout, duel, rig, fx, pad, clock, yard } = this;
    pad.show(SCYTHE, 'دوس لما الدايرة تقفل');
    void this.look(this.home.x, yard.y - 30, 1.14, 300);
    play('horn');
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (b, grade) => {
        play('slash');
        const side = b % 2 ? -1 : 1;
        fx.put(FX.slash, yard.x + side * (grade === 'miss' ? 120 : 30), yard.y - 8, {
          size: grade === 'perfect' ? 260 : 190,
          grow: 1.3,
          life: 420,
          turn: side * 0.5,
          tint: PALE,
          add: true,
        });
        this.boom(grade === 'miss' ? 6 : 15, grade === 'perfect' ? 70 : 20, 0.25, PALE);
        if (grade !== 'miss') rig.jolt = 0.6;
      },
    );
    pad.hide();
    const { dead, damage } = sweep(bout, grades);
    await this.withMe(dead, damage);
    if (!dead && damage) fx.word(this.mark().x, this.mark().y - 34, arDigits(damage), PALE_WORD, 46, 1100);
    if (duel.stopped) fx.word(WIDTH / 2, yard.y - 70, SAYS.stopped, GOOD, 36, 1200);
    await clock.wait(400);
    await this.wide(260);
    return grades;
  }

  protected override async finish(): Promise<void> {
    this.live = false;
    await super.finish();
  }
}
