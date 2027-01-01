/**
 * Trial: the way of the storm up to the beast. Every step is a scene of the den with the sky over it; the rules are in
 * `storm.ts`, this file is the film of them.
 */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitText, setKitText } from '../../ui/kit/index.ts';
import { play, prepare } from '../../ui/sound.ts';
import { beastArt } from '../art.ts';
import { DenScene } from '../den/DenScene.ts';
import { foeArt, kindArt } from '../den/camp.ts';
import {
  crew,
  frontOf,
  outcome,
  post,
  standing,
  stands,
  total,
  type Attack,
  type End,
  type Muster,
  type Spot,
} from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import { DOES, ENDS, HANDS } from '../den/words.ts';
import { SQUADS } from '../turns/duel.ts';
import { beats } from '../turns/moves.ts';
import { askOpinion } from '../turns/opinion.ts';
import { coatArt } from '../turns/rig.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { NAMES } from '../turns/words.ts';
import { keepArmy, lastArmy } from './army.ts';
import { choosePath, keepWay, LAST, wayDone } from './path.ts';
import { BOLT, inLight, makeBolt, Sky, type Pool } from './sky.ts';
import {
  boltOnPost,
  boltOnRow,
  lit,
  newStage,
  ownStorm,
  shy,
  stageOf,
  wave,
  type Bolt,
  type Lit,
} from './storm.ts';
import { COMES, SAYS, SIDES, STAGES } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const FOE = '#ffb9a0';
const PALE = '#cfe4ff';

const CROWDS: readonly Lit[] = ['left', 'mid', 'right', 'row'];
/** The place each step is painted in. */
const PAINTED = ['road-pass', 'road-open', 'yard', 'entry'] as const;

export class StormStage extends DenScene {
  protected override readonly late = [0x5a, 0x68, 0xb4] as const;
  protected override readonly gloom = 1;
  protected override readonly homeward = false;
  /** Which step of the path. */
  private step = 0;
  /** The one marked on the path when its page opens. */
  private last = 0;
  private army: Muster = lastArmy();
  private sky!: Sky;
  /** How many stand on each post and in front: the crowds the bolt chooses from. */
  private counts!: { readonly back: Phaser.GameObjects.Graphics; readonly texts: Phaser.GameObjects.Text[] };
  /** Where the bolts of this round fall, once nothing moves them any more. */
  private aimed: Lit[] | null = null;
  private fighting = false;
  private cleared = false;
  /** The player's own storm: still to come, called for just now, and its button. */
  private power = false;
  private calling = false;
  private button: Phaser.GameObjects.Container | null = null;
  private struckBy = { theirs: 0, mine: 0 };

  constructor() {
    super('storm-stage');
  }

  override preload(): void {
    super.preload();
    // The shared art left its own folder set.
    this.load.setPath();
    // The beast waits behind the door: fetched here, so nobody stands before an empty page.
    for (const p of ['body', 'rage', 'claw_left', 'claw_right', 'segment', 'stinger'])
      this.load.image(`beast-${p}`, beastArt(p));
    this.load.image('turn-stage', beastArt('stage')).image('turn-storm', beastArt('storm'));
    for (const c of ['stone', 'fur', 'thorn'] as const) this.load.image(coatArt(c), beastArt(`coats/${c}`));
  }

  override create(): void {
    makeBolt(this);
    this.last = Math.min(LAST, wayDone());
    this.step = Math.min(this.last, LAST - 1);
    super.create();
    this.sky = new Sky(this, this.fx, this.clock, this.line - 178, this.h);
    const back = this.add.graphics();
    const texts = CROWDS.map(() =>
      kitText(this, 0, 0, ' ', { size: 17, bold: true, color: COLORS.cream, align: 'center' }),
    );
    this.world.add([back, ...texts]);
    this.counts = { back, texts };
  }

  /** Both sides on the ground of this step, before a blow has fallen. */
  private camped(): void {
    const seed = Math.floor(Math.random() * 1e9);
    this.raid = newStage(this.army, this.step, seed);
    this.orders = [];
    this.aimed = null;
    this.triumph = STAGES[this.step]?.won ?? '';
    this.place();
    this.men.enlist(this.army);
    this.men.first = null;
    this.men.form(520);
  }
  protected override painting(): string {
    return `${PAINTED[this.step]}`;
  }
  protected override nameOf(): string {
    return STAGES[this.step]?.name ?? '';
  }
  /** Nobody keeps these fights: there is nothing to compare with. */
  protected override check(): void {
    this.keepLearned();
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
  private drawCounts(at: readonly Lit[]): void {
    const { back, texts } = this.counts;
    back.clear();
    const { cull } = this.raid;
    const [tab] = this.names;
    if (cull !== undefined && tab) {
      const left = `فاضل ${arDigits(Math.max(0, cull - this.raid.felled))}`;
      if (this.fighting && tab.text !== left) setKitText(tab, left);
    }
    CROWDS.forEach((spot, i) => {
      const text = texts[i] as Phaser.GameObjects.Text;
      const p = spot === 'row' ? null : post(this.raid, spot);
      const n = p ? (stands(p) ? crew(p) : 0) : frontOf(this.raid).men;
      const shown = this.fighting && this.hud.alpha > 0.5 && n > 0;
      text.setVisible(shown);
      if (!shown) return;
      const v = spot === 'row' ? null : this.camp.view(spot);
      const x = v ? v.x : 24;
      const y = v ? v.y + 66 : this.front - 44;
      const on = at.includes(spot);
      back.fillStyle(0x1b0f08, 0.9).fillCircle(x, y, on ? 18 : 16);
      back.fillStyle(on ? 0x3f6cff : v ? 0x8a2b20 : 0x1f6f66, 1).fillCircle(x, y, on ? 16 : 14);
      back.lineStyle(2, on ? 0xdcecff : 0xf2c14e, 1).strokeCircle(x, y, on ? 16 : 14);
      const words = arDigits(n);
      if (text.text !== words) setKitText(text, words);
      text.setPosition(x, y);
    });
  }
  private pool(at: Lit): Pool {
    if (at === 'row') return { x: WIDTH / 2, y: this.front + 14, r: 104 };
    const v = this.camp.view(at);
    return { x: v.x, y: v.y + 6, r: at === 'mid' ? 72 : 60 };
  }

  /* ------------------------------------------------------------- pages */

  protected override opened(): void {
    this.fight = {
      setup: { shape: { road: 'pass', entry: 'gate', yard: 'ring' }, size: 0, troops: this.army },
      seed: 0,
      orders: [],
      title: SAYS.path,
      back: { label: '', go: () => undefined },
    };
    this.camped();
    void this.prepare();
  }

  protected override async prepare(): Promise<void> {
    this.over_ = false;
    this.last = await choosePath(this, this.h, this.last, (n) => {
      this.step = Math.min(n, LAST - 1);
      this.camped();
    });
    if (this.last === LAST) {
      this.scene.start('storm-beast');
      return;
    }
    const { posts } = stageOf(this.step);
    this.army = await chooseArmy(
      this,
      this.h,
      posts
        .map(([kind, onset], i) => ({
          art: kind === 'chief' ? foeArt('chief') : kindArt(kind),
          name: kind === 'chief' ? 'الزعيم' : SIDES[i as 0 | 1 | 2],
          note: COMES[onset],
        }))
        .reverse(),
      this.army,
      this.raid.size,
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      { ...DOES, shoela: SAYS.rain },
      HANDS,
      true,
    );
    keepArmy(this.army);
    this.camped();
    this.struckBy = { theirs: 0, mine: 0 };
    this.power = !!stageOf(this.step).power;
    this.fighting = true;
    prepare(['storm', 'burst', 'breach']);
    await this.storm();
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
    if (!more || outcome(raid) || raid.turn + 1 >= raid.sunset) return;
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

  protected override async choose(): Promise<number | null> {
    for (;;) {
      const chosen = super.choose();
      if (this.power) this.offer();
      const id = await chosen;
      this.button?.destroy();
      this.button = null;
      if (!this.calling) return id;
      this.calling = false;
      await this.unleash();
      if (outcome(this.raid)) return null;
    }
  }
  private offer(): void {
    const c = this.add.container(44, this.h - 232);
    const pic = this.add.image(0, 0, BOLT).setDisplaySize(64, 64);
    const zone = this.add.zone(0, 0, 76, 76).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => {
      if (this.button !== c || !this.cards || !this.away) return;
      play('confirm');
      this.power = false;
      this.calling = true;
      this.away();
    });
    c.add([pic, zone]).setScale(0.4);
    this.tweens.add({ targets: c, scale: 1, duration: 280, ease: 'Back.easeOut' });
    this.button = c;
  }
  /** Three bolts on the post he has marked, each called down by hand. His turn is still to come. */
  private async unleash(): Promise<void> {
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
    const before = raid.raised.length;
    await this.shatter(spot, ownStorm(raid, spot, grades), at);
    if (raid.raised.length < before) fx.word(WIDTH / 2, this.front - 60, SAYS.dazed, GOOD, 38, 1000);
  }

  /* --------------------------------------------------------------- end */

  protected override async finish(end: End): Promise<void> {
    this.fighting = false;
    await super.finish(end);
  }

  protected override result(end: End): void {
    const { raid, stats, struckBy } = this;
    const mine = raid.troops.map((t) => `${NAMES[t.squad]} ${arDigits(t.full)}`).join('، ');
    const won = end === 'won';
    this.cleared = won;
    const words = STAGES[this.step];
    if (won) {
      keepWay(this.step + 1);
      this.last = this.step + 1;
    }
    const home = `فاضل معاك ${arDigits(total(raid))} جندي من ${arDigits(raid.army)}`;
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: `${SAYS.path}: ${words?.name ?? ''}`,
        result: won ? (words?.won ?? '') : ENDS[end],
        picked: SQUADS.filter((s) => raid.troops.some((t) => t.squad === s)),
        won,
        night: end === 'night',
        end: `الجيش: ${mine}\n${home}. الصواعق وقّعت ${arDigits(struckBy.theirs)} منهم و${arDigits(struckBy.mine)} مني`,
        caught: stats.caught,
        blows: stats.blows,
        early: stats.early,
        late: stats.late,
        tries: this.tries,
        turns: stats.turns,
      });
      await this.prepare();
    };
    this.card(
      won ? 'عدّيت!' : ENDS[end],
      [
        ...(won && this.last < LAST && stageOf(this.last).power
          ? [{ icon: BOLT, text: 'العاصفة بقت معاك: مرة واحدة في كل معركة.' }]
          : []),
        `الصواعق وقّعت ${arDigits(struckBy.theirs)} منهم، و${arDigits(struckBy.mine)} منك`,
        `الأدوار: ${arDigits(stats.turns)}`,
        home,
      ],
      won ? 'كمّل' : 'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
