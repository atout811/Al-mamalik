/**
 * Trial: the first stage of the storm's path. A scene of the den with one rule more, and that rule is in `storm.ts`:
 * the bolt takes the thickest crowd. This file is the film of it.
 */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitText, setKitText } from '../../ui/kit/index.ts';
import { play, prepare } from '../../ui/sound.ts';
import { beastArt } from '../beastLayer.ts';
import { DenScene } from '../den/DenScene.ts';
import { kindArt } from '../den/camp.ts';
import {
  crew,
  frontOf,
  outcome,
  post,
  stands,
  total,
  type Attack,
  type End,
  type Raid,
  type Spot,
} from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import { DOES, ENDS, FALLS, HANDS } from '../den/words.ts';
import { SQUADS } from '../turns/duel.ts';
import { icon } from '../turns/moves.ts';
import { askOpinion } from '../turns/opinion.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { coatArt } from '../turns/rig.ts';
import { NAMES } from '../turns/words.ts';
import { keepArmy, lastArmy } from './army.ts';
import { boltOnPost, boltOnRow, lit, newStage, type Lit } from './storm.ts';
import { BOLT, inLight, makeBolt, Sky, type Pool } from './sky.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';

const CROWDS: readonly Lit[] = ['left', 'mid', 'right', 'row'];

export class StormStage extends DenScene {
  protected override readonly late = [0x5a, 0x68, 0xb4] as const;
  protected override readonly gloom = 1;
  protected override readonly triumph = SAYS.open;
  private sky!: Sky;
  /** How many stand on each post and in front: the crowds the bolt chooses from. */
  private counts!: { readonly back: Phaser.GameObjects.Graphics; readonly texts: Phaser.GameObjects.Text[] };
  /** The bolt is on its way to the row: nothing moves it any more. */
  private due = false;
  private fighting = false;
  private cleared = false;
  private struckBy = { theirs: 0, mine: 0 };

  constructor() {
    super('storm-stage');
  }

  override preload(): void {
    super.preload();
    // The beast waits behind the door: fetched here, so nobody stands before an empty page.
    for (const p of ['body', 'rage', 'claw_left', 'claw_right', 'segment', 'stinger'])
      this.load.image(`beast-${p}`, beastArt(p));
    this.load.image('turn-stage', beastArt('stage')).image('turn-storm', beastArt('storm'));
    for (const c of ['stone', 'fur', 'thorn'] as const) this.load.image(coatArt(c), beastArt(`coats/${c}`));
  }

  override create(): void {
    makeBolt(this);
    this.army = lastArmy();
    super.create();
    this.sky = new Sky(this, this.fx, this.clock, this.line - 178, this.h);
    const back = this.add.graphics();
    const texts = CROWDS.map(() =>
      kitText(this, 0, 0, ' ', { size: 17, bold: true, color: COLORS.cream, align: 'center' }),
    );
    this.world.add([back, ...texts]);
    this.counts = { back, texts };
  }

  protected override meet(): Raid {
    return newStage(this.army, this.rng);
  }
  protected override painting(): string {
    return 'road-pass';
  }
  protected override nameOf(): string {
    return SAYS.stage;
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    // Before `create` has made it there is no sky yet.
    if (!this.sky) return;
    const at = this.due ? 'row' : lit(this.raid);
    this.sky.aim(this.fighting ? [this.pool(at)] : []);
    this.drawCounts(at);
    if (this.fighting) {
      const color = inLight(this.clock.now);
      const bathed = at === 'row' ? this.men.of(this.men.ahead) : this.camp.of(at);
      for (const { im } of bathed) im.setTint(color);
    }
    this.sky.step(this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale);
  }
  private drawCounts(at: Lit): void {
    const { back, texts } = this.counts;
    back.clear();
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
      const on = spot === at;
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

  protected override title(): void {
    this.men.enlist(this.army);
    this.men.form(150);
    this.card(
      'دهليز العاصفة',
      [
        { icon: BOLT, text: 'الصاعقة بتنزل على أكبر زحمة: عندهم أو عندك.' },
        { icon: icon('haddam'), text: 'اكسر الباب اللي في النص قبل الغروب.' },
        { icon: icon('watar'), text: 'لو عدّيت، تاخد العاصفة معاك للوحش.' },
      ],
      'يلا',
    );
  }

  protected override async prepare(): Promise<void> {
    if (this.cleared) {
      this.scene.start('storm-beast');
      return;
    }
    this.over_ = false;
    this.raid = this.meet();
    this.place();
    this.army = await chooseArmy(
      this,
      this.h,
      [
        { art: kindArt('ledge'), name: 'شمال', note: 'صخور' },
        { art: kindArt('barricade'), name: 'الباب', note: 'هجوم' },
        { art: kindArt('tower'), name: 'يمين', note: 'سهام' },
      ].reverse(),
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
    this.struckBy = { theirs: 0, mine: 0 };
    this.due = false;
    this.fighting = true;
    prepare(['storm', 'burst', 'breach']);
    await this.fight();
  }

  /* ------------------------------------------------------------- fight */

  protected override async myTurn(): Promise<void> {
    const { raid, clock } = this;
    if (!this.learned.has('sky')) {
      play('storm');
      await clock.wait(700);
      const { x, y } = this.pool(lit(raid));
      await this.teach(
        'sky',
        { ...this.onGlass({ x, y: y - 20 }), r: 84 },
        'الصاعقة هتنزل هنا!',
        'دي أكبر زحمة دلوقتي',
        'tap',
      );
    }
    await super.myTurn();
    if (outcome(raid)) return;
    const at = lit(raid);
    this.due = at === 'row';
    if (at !== 'row') await this.onPost(at);
    else if (raid.stopped) await this.onRow(null);
  }

  protected override async theirTurn(): Promise<void> {
    await super.theirTurn();
    if (this.due && !outcome(this.raid)) await this.onRow(null);
  }
  protected override async met(attack: Attack, open: boolean): Promise<void> {
    if (open && this.due && attack.onset === 'charge') await this.onRow(attack.spot);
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
    const { raid, camp, fx, clock } = this;
    const { x, y } = await this.crack(spot);
    const b = boltOnPost(raid, spot);
    this.struckBy.theirs += b.foes;
    camp.jolt(spot, 1);
    camp.fell(spot, b.foes, { x, y: y - 10 }, 1.3);
    const v = camp.view(spot);
    fx.word(near(v.x, 110), v.y - v.high - 4, `وقّعت ${arDigits(b.foes)}!`, GOOD, 44, 1300);
    fx.word(near(v.x, 60), v.y - 10, arDigits(b.damage), '#cfe4ff', 36, 1000);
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
    this.due = false;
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

  /** The door has no name of its own in the den. */
  protected override async topple(spot: Spot): Promise<void> {
    if (spot !== 'mid') await super.topple(spot);
    else {
      this.boom(24, 130, 0.5);
      this.camp.wreck(spot);
      play('burst');
      const v = this.camp.view(spot);
      this.fx.dust(v.x, v.y, 14, 110, 80);
      this.fx.word(v.x, v.y - 96, FALLS.barricade, GOOD, 38, 1000);
      await this.clock.wait(350);
    }
  }

  /* --------------------------------------------------------------- end */

  protected override async finish(end: End): Promise<void> {
    this.fighting = false;
    await super.finish(end);
  }

  protected override report(end: End): void {
    const { raid, stats, struckBy } = this;
    const mine = raid.troops.map((t) => `${NAMES[t.squad]} ${arDigits(t.full)}`).join('، ');
    const won = end === 'won';
    this.cleared = won;
    const home = `فاضل معاك ${arDigits(total(raid))} جندي من ${arDigits(raid.army)}`;
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: 'دهليز العاصفة، أول مرحلة',
        result: won ? SAYS.open : ENDS[end],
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
        ...(won ? [{ icon: BOLT, text: 'العاصفة بقت معاك، لمعركة واحدة.' }] : []),
        `الصواعق وقّعت ${arDigits(struckBy.theirs)} منهم، و${arDigits(struckBy.mine)} منك`,
        `الأدوار: ${arDigits(stats.turns)}`,
        home,
      ],
      won ? 'على الوحش' : 'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
