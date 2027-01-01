/**
 * Trial: the beast at the end of the storm's path: the scorpion fight under a sky that takes sides. The rules it adds
 * are in `storm.ts`; what she loses stays lost for the next try, as long as the page is open.
 */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { play, prepare } from '../../ui/sound.ts';
import type { Muster } from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import {
  coatsOf,
  DUEL,
  outcome,
  type Blow,
  type Duel,
  type Grade,
  type Limb,
  type Squad,
  type Struck,
} from '../turns/duel.ts';
import { beats, icon } from '../turns/moves.ts';
import { askOpinion } from '../turns/opinion.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { season, TurnScene } from '../turns/TurnScene.ts';
import { NAMES } from '../turns/words.ts';
import { keepArmy, lastArmy } from './army.ts';
import {
  boltOnHer,
  boltOnLine,
  brew,
  calm,
  chargedLoss,
  grounds,
  newBeast,
  STORM,
  unleash,
  type Tempest,
} from './storm.ts';
import { keepWay, LAST } from './path.ts';
import { BOLT, inLight, makeBolt, Sky, type Pool } from './sky.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const PALE = '#cfe4ff';

export class StormBeast extends TurnScene {
  protected override readonly late = 0x5a68b4;
  protected override readonly called = SAYS.beast;
  protected override readonly crowded = true;
  private army: Muster = lastArmy();
  private sky!: Sky;
  private storm: Tempest = calm(true);
  /** What is left of her from the last try. */
  private left: number = DUEL.health;
  private lighted = false;
  private due = false;
  /** How the blow of this turn meets the bolt on her. */
  private how: Grade = 'miss';
  private beaten = false;
  private hum = 0;
  private button: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('storm-beast');
  }

  /** Whoever opened the door comes along. */
  init(): void {
    this.army = lastArmy();
  }
  protected override levy() {
    return this.army;
  }

  override create(): void {
    makeBolt(this);
    super.create();
    this.sky = new Sky(this, this.fx, this.clock, 84, this.h);
  }

  protected override day(): number {
    return Math.max(1, super.day());
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    if (!this.sky) return;
    const { rig, storm } = this;
    const pools: Pool[] = [];
    if (this.lighted) {
      if (storm.lit.includes('her') && !this.due) pools.push(this.pool('her'));
      if (storm.lit.includes('row')) pools.push(this.pool('row'));
    }
    this.sky.aim(pools);
    if (this.lighted && storm.lit.includes('row'))
      for (const { im } of this.men.of(this.men.front)) im.setTint(inLight(this.clock.now));
    const dt = this.clock.paused ? 0 : Math.min(50, delta) * this.clock.scale;
    this.sky.step(dt);
    this.hum += dt;
    // The bolt she drank runs over her until she has struck.
    if (!storm.charged || this.hum < 70 || rig.up < 0.6) return;
    this.hum = 0;
    const at = this.duel.raised ? rig.limbAt(this.duel.raised) : rig.chestAt();
    this.fx.put('turn-glow', at.x, at.y, { size: 110, life: 160, tint: 0x7fb4ff, add: true, alpha: 0.7 });
    this.fx.sparks(at.x + (Math.random() - 0.5) * 60, at.y + (Math.random() - 0.5) * 40, 2, 0x9fd0ff);
  }
  private pool(at: 'her' | 'row'): Pool {
    if (at === 'row') return { x: WIDTH / 2, y: this.front + 12, r: 104 };
    return { x: this.home.x, y: this.home.y + 104, r: 112 };
  }

  protected override title(): void {
    this.rig.up = 0;
    this.men.enlist(this.army);
    this.men.form(150);
    this.card(
      SAYS.beast,
      [
        { icon: BOLT, text: 'لو السما منوّرة عليها، اضرب اللي رافعاه من قريب، وإلا هتشرب الصاعقة.' },
        { icon: icon('sanad'), text: 'لو منوّرة عليك، امسكها عندك والصاعقة تيجي فيها.' },
        { icon: BOLT, text: 'معاك عاصفة واحدة. الزرار على الشمال.' },
      ],
      'يلا',
    );
  }

  protected override meet(): Duel {
    const d = newBeast(this.army, coatsOf(season()), this.rng);
    d.health = this.left;
    this.storm = calm(true);
    this.due = false;
    this.lighted = false;
    prepare(['storm', 'burst', 'breach']);
    return d;
  }
  protected override async prepare(): Promise<void> {
    // Back to the path.
    if (this.beaten) {
      location.reload();
      return;
    }
    this.army = await chooseArmy(
      this,
      this.h,
      this.worn(),
      this.army,
      SAYS.her,
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      {},
      {},
      true,
    );
    keepArmy(this.army);
    await this.fight();
  }

  /* ----------------------------------------------------------- my turn */

  protected override async myTurn(): Promise<void> {
    const { duel, storm } = this;
    brew(duel, storm, this.rng);
    this.how = 'miss';
    this.due = false;
    this.lighted = true;
    await super.myTurn();
    if (outcome(duel)) return;
    if (storm.lit.includes('her')) await this.onHer();
    this.due = true;
    if (duel.stopped && !outcome(duel)) await this.met(null);
  }

  override land(squad: Squad, grades: readonly Grade[]): Struck {
    const { raised } = this.duel;
    const hit = super.land(squad, grades);
    this.how = grounds(squad, this.target, raised, hit, grades);
    return hit;
  }

  private async thunder(at: { x: number; y: number }): Promise<void> {
    play('aimed');
    // Not past the edge of the painting.
    const lean = Math.max(-40, Math.min(40, (at.x - WIDTH / 2) / 2));
    void this.look(WIDTH / 2 + lean, at.y + 40, 1.14, 240);
    await this.clock.wait(380);
    this.sky.strike(at);
    this.boom(26, 120, 0.75, 0xcfe4ff);
  }

  /** Back into her, or she drinks it. */
  private async onHer(): Promise<void> {
    const { duel, storm, rig, fx, clock } = this;
    const { raised } = duel;
    const at = raised ? rig.limbAt(raised) : rig.chestAt();
    await this.thunder(at);
    const n = boltOnHer(duel, storm, this.how);
    this.due = true;
    if (n > 0) {
      if (raised) this.strip(raised, null);
      rig.jolt = 1;
      play('beastHurt');
      fx.word(at.x, at.y - 34, arDigits(n), PALE, 52, 1100);
      fx.word(WIDTH / 2, this.home.y + 130, SAYS.back, GOOD, 28, 1300);
    } else {
      play('beastRoar');
      this.shown.now = duel.health / DUEL.health;
      this.shown.trail = this.shown.now;
      fx.word(WIDTH / 2, this.home.y + 130, SAYS.drank, BAD, 32, 1400);
      if (n < 0) fx.word(near(at.x, 60), at.y - 34, `+${arDigits(-n)}`, BAD, 40, 1200);
    }
    await clock.wait(800);
    await this.wide(260);
  }

  /** On the row, once her blow is over: whoever is held there takes it. */
  protected override async met(open: Limb | null): Promise<void> {
    const { duel, storm, fx, men, clock } = this;
    if (!storm.lit.includes('row') || outcome(duel)) return;
    const { x, y } = this.pool('row');
    await this.thunder({ x, y });
    const b = boltOnLine(duel, open !== null);
    storm.lit = [];
    if (open) {
      this.rig.jolt = 1;
      play('beastHurt');
      fx.word(x, y - 70, arDigits(b.damage), PALE, 54, 1100);
      fx.word(WIDTH / 2, this.home.y + 150, SAYS.grabbed, GOOD, 28, 1300);
    } else {
      men.fell(b.squad, b.mine, { x, y }, 1.2);
      men.shove({ x, y }, 150, 26);
      fx.word(WIDTH / 2, this.front - 74, SAYS.mine, BAD, 32, 1300);
      fx.word(WIDTH / 2 + 90, this.front - 20, `-${arDigits(b.mine)}`, BAD, 38, 1200);
    }
    await clock.wait(750);
    men.form(150);
  }

  protected override async herTurn(): Promise<void> {
    await super.herTurn();
    this.storm.charged = false;
  }
  protected override suffer(blow: Blow, grade: Grade): Record<Squad, number> {
    const lost = super.suffer(blow, grade);
    const sum = Object.values(lost).reduce((n, k) => n + k, 0);
    const { front } = this.men;
    const s = this.duel.men[front] > 0 ? front : this.duel.lead;
    lost[s] += chargedLoss(this.duel, this.storm, sum);
    return lost;
  }

  /* --------------------------------------------------- the own storm */

  protected override async choose(): Promise<Squad | null> {
    const chosen = super.choose();
    if (this.storm.power) this.offer();
    const squad = await chosen;
    this.button?.destroy();
    this.button = null;
    return squad;
  }

  private offer(): void {
    const c = this.add.container(44, this.h - 232);
    const pic = this.add.image(0, 0, BOLT).setDisplaySize(64, 64);
    const zone = this.add.zone(0, 0, 76, 76).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => {
      if (this.button !== c || !this.cards) return;
      this.button = null;
      c.destroy();
      play('confirm');
      void this.unleash();
    });
    c.add([pic, zone]).setScale(0.4);
    this.tweens.add({ targets: c, scale: 1, duration: 280, ease: 'Back.easeOut' });
    this.button = c;
  }

  /** Three bolts, each called down by hand. The squads wait meanwhile. */
  private async unleash(): Promise<void> {
    const { duel, storm, rig, fx, pad, clock, cards, onPress } = this;
    const limb = this.target;
    this.marking = false;
    cards?.setVisible(false);
    pad.show(BOLT, 'دوس لما الدايرة تقفل');
    void this.look(this.home.x, this.home.y + 60, 1.14, 300);
    play('storm');
    const grades = await beats(
      this,
      () => undefined,
      () => undefined,
      (_, grade) => {
        const at = this.mark();
        const wide = grade === 'miss' ? 130 : 0;
        const to = { x: near(at.x + (Math.random() < 0.5 ? -wide : wide), 20), y: at.y + wide * 0.8 };
        this.sky.strike(to, true);
        this.boom(grade === 'miss' ? 8 : 18, grade === 'perfect' ? 80 : 20, 0.45, 0xcfe4ff);
        if (!wide) rig.jolt = 1;
      },
    );
    pad.hide();
    const n = unleash(duel, storm, limb, grades);
    if (limb) this.strip(limb, null);
    const at = this.mark();
    fx.word(at.x, at.y - 40, arDigits(n), PALE, 56, 1200);
    if (duel.stopped) {
      play('beastHurt');
      fx.word(WIDTH / 2, this.home.y + 130, SAYS.dazed, GOOD, 40, 1200);
    }
    await clock.wait(700);
    await this.wide(260);
    this.marking = true;
    this.onPress = onPress;
    cards?.setVisible(true);
  }

  /* --------------------------------------------------------------- end */

  protected override async finish(): Promise<void> {
    this.lighted = false;
    this.storm.charged = false;
    await super.finish();
  }

  protected override report(won: boolean, night: boolean): void {
    const { duel, stats } = this;
    this.beaten = won;
    if (won) keepWay(LAST + 1);
    const share = (n: number) => arDigits(Math.max(1, Math.round((n / DUEL.health) * 100)));
    const off = this.left - duel.health;
    this.left = won ? DUEL.health : duel.health;
    const line = won
      ? `رجع معاك ${arDigits(Object.values(duel.men).reduce((n, m) => n + m, 0))} جندي من ${arDigits(STORM.army)}`
      : `فاضل من صحتها ${share(duel.health)} في المية`;
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: 'دهليز العاصفة، الوحش',
        picked: duel.picked,
        won,
        night,
        end: `الجيش: ${this.army.map((t) => `${NAMES[t.squad]} ${arDigits(t.men)}`).join('، ')}\n${line.replace('معاك', 'معايا')}`,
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
      won ? 'وقّعتها!' : night ? 'الشمس غابت' : 'الجيش اتكسر',
      [
        ...(won ? [{ icon: BOLT, text: 'قوة العاصفة بقت بتاعتك لآخر الموسم.' }] : []),
        ...(!won && off > 0 ? ['اللي نقص منها هيفضل ناقص المرة الجاية.'] : []),
        line,
        `الأدوار: ${arDigits(stats.turns)}`,
      ],
      won ? 'الدهليز' : 'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
