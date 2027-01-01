/**
 * The beast at the end of the storm's path: the scorpion fight under a sky that takes sides. The rules it adds are the
 * shared package's (`battle/corridor`); what she loses stays lost for the next try.
 */
import type Phaser from 'phaser';
import type { CorridorEnd } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { setKitText } from '../../ui/kit/index.ts';
import { play, prepare } from '../../ui/sound.ts';
import type { Muster } from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import {
  coatsOf,
  DUEL,
  outcome,
  raging,
  type Blow,
  type Duel,
  type Grade,
  type Limb,
  type Squad,
  type Struck,
} from '../turns/duel.ts';
import { beats, icon, type Point } from '../turns/moves.ts';
import { askOpinion } from '../turns/opinion.ts';
import { near, WIDTH } from '../turns/theatre.ts';
import { season, TurnScene } from '../turns/TurnScene.ts';
import { NAMES } from '../turns/words.ts';
import { FIRST } from './army.ts';
import type { Begun, WalkHost } from './host.ts';
import {
  boltOnHer,
  boltOnLine,
  brew,
  chargedLoss,
  grounds,
  replay,
  STORM,
  unleash,
  type Order,
  type Tempest,
} from './storm.ts';
import { LAST } from './path.ts';
import { endText } from './StormStage.ts';
import { BOLT, inLight, makeBolt, Sky, type Pool } from './sky.ts';
import { SAYS } from './words.ts';

const GOOD = '#ffe27a';
const BAD = '#ff9a7a';
const PALE = '#cfe4ff';

export class StormBeast extends TurnScene {
  protected override readonly late = 0x5a68b4;
  protected override readonly called = SAYS.beast;
  protected override readonly crowded = true;
  private host!: WalkHost;
  /** He left this fight half way. */
  private left = false;
  private begun: Begun | null = null;
  /** What he did; whom Balsam's hand has reached in this turn, and how each of her blows was met. */
  private list: Order[] = [];
  private tended: Squad[] = [];
  private met_: Grade[] = [];
  private sent: Promise<CorridorEnd | string> | null = null;
  private army: Muster = FIRST;
  private sky!: Sky;
  private storm: Tempest = { lit: [], charged: false, power: true };
  /** The sky has to choose again before his turn. */
  private stale = false;
  private lighted = false;
  private due = false;
  /** How the blow of this turn meets the bolt on her. */
  private how: Grade = 'miss';
  private hum = 0;
  private button: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('storm-beast');
  }

  init({ host, left }: { host: WalkHost; left: boolean }): void {
    this.host = host;
    this.left = left;
    this.begun = null;
    this.army = host.army();
    this.lighted = this.due = false;
    this.button = null;
  }
  protected override levy() {
    return this.army;
  }

  override create(): void {
    makeBolt(this);
    super.create();
    this.makeRetreat(() => 'اللي نزّلته من دمها محسوب، بس المحاولة دي خلصت.');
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
    if (this.left) {
      void this.enterFight();
      return;
    }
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

  /** As it stood after the last thing he did. */
  protected override meet(): Duel {
    const { begun } = this;
    const bout = begun && replay(begun.setup, begun.seed, begun.orders).bout;
    if (!bout) throw new Error('no fight was begun');
    this.list = [...begun.orders];
    this.rng = bout.rng;
    this.coming = bout.attack;
    this.storm = bout.t;
    // Between her blow and his the light has chosen already.
    this.stale = false;
    this.due = !!bout.attack;
    this.lighted = !!bout.attack;
    prepare(['storm', 'burst', 'breach']);
    return bout.d;
  }
  protected override async enter(): Promise<void> {
    this.resume(this.army.map((t) => ({ squad: t.squad, men: t.men })));
    await super.enter();
    if (raging(this.duel)) await this.enrage();
    if (this.list.length) await this.stance();
  }
  protected override async prepare(): Promise<void> {
    const { host } = this;
    const army = await new Promise<Muster | null>((done) => {
      void chooseArmy(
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
        () => done(null),
      ).then(done);
    });
    if (!army) {
      this.scene.start('storm-stage', { host });
      return;
    }
    this.army = army;
    await this.enterFight();
  }
  private async enterFight(): Promise<void> {
    const { host } = this;
    const begun = await host.begin(LAST, null, this.army);
    if (!this.scene.isActive()) return;
    if (typeof begun === 'string') {
      this.card(SAYS.beast, [begun], 'الدهليز', undefined, () => this.scene.start('storm-stage', { host }));
      return;
    }
    this.begun = begun;
    this.army = begun.setup.troops;
    await this.fight();
  }

  /* --------------------------------------------------------- the orders */

  private note(o: Order): void {
    this.list.push(o);
    this.host.save(this.list);
  }
  override tend(squad: Squad): boolean {
    const up = super.tend(squad);
    if (up) this.tended.push(squad);
    return up;
  }
  protected override picking(cards: Promise<number>): Promise<number | null> {
    return this.orHome(cards);
  }
  protected override impact(blow: Blow, grade: Grade, at: Point, spread: number, early: boolean): void {
    this.met_.push(grade);
    super.impact(blow, grade, at, spread, early);
  }
  /** What the phone shows and what the server will work out are the same fight. */
  private check(): void {
    const { begun } = this;
    if (!import.meta.env.DEV || !begun) return;
    const d = replay(begun.setup, begun.seed, this.list).bout?.d;
    if (JSON.stringify(d) !== JSON.stringify(this.duel))
      console.error('corridor: the screen and the orders tell two stories', d, this.duel, this.list);
  }

  /* ----------------------------------------------------------- my turn */

  protected override async myTurn(): Promise<void> {
    const { duel, storm } = this;
    if (this.stale) brew(duel, storm, this.rng);
    this.stale = true;
    this.how = 'miss';
    this.due = false;
    this.lighted = true;
    const was = this.list.length;
    const own = storm.power;
    await super.myTurn();
    if (this.gone) {
      this.note({ do: 'leave' });
      return;
    }
    // Whom Balsam reached is known only now.
    if (this.list.length === was + (own && !storm.power ? 1 : 0)) this.note({ do: 'heal', men: this.tended });
    if (duel.health <= 0) return;
    if (storm.lit.includes('her')) await this.onHer();
    this.due = true;
    if (duel.stopped) await this.fallen(false);
  }

  override land(squad: Squad, grades: readonly Grade[]): Struck {
    const { raised } = this.duel;
    const limb = this.target;
    const hit = super.land(squad, grades);
    this.tended = [];
    if (squad !== 'balsam') this.note({ do: 'hit', squad, limb, grades: [...grades] });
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
    this.note({ do: 'guard', grades: this.met_ });
    await this.fallen(open !== null);
  }
  private async fallen(open: boolean): Promise<void> {
    const { duel, storm, fx, men, clock } = this;
    if (!storm.lit.includes('row') || outcome(duel)) return;
    const { x, y } = this.pool('row');
    await this.thunder({ x, y });
    const b = boltOnLine(duel, open);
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
    this.met_ = [];
    await super.herTurn();
    this.storm.charged = false;
    this.check();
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
    this.retreat?.setVisible(false);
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
    this.note({ do: 'own', at: limb, grades: [...grades] });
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
    this.retreat?.setVisible(true);
  }

  /* --------------------------------------------------------------- end */

  protected override async finish(): Promise<void> {
    this.lighted = false;
    this.storm.charged = false;
    this.sent = this.host.done(this.list);
    await super.finish();
  }

  protected override report(won: boolean, night: boolean): void {
    const { duel, stats, host, sent, begun } = this;
    const share = (n: number) => arDigits(Math.max(1, Math.round((n / DUEL.health) * 100)));
    const off = (begun?.setup.health ?? DUEL.health) - duel.health;
    const line = won
      ? `رجع معاك ${arDigits(Object.values(duel.men).reduce((n, m) => n + m, 0))} جندي من ${arDigits(STORM.army)}`
      : `فاضل من صحتها ${share(duel.health)} في المية`;
    const home = () => this.scene.start('storm-stage', { host });
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: `${SAYS.path}، الوحش`,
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
      home();
    };
    const texts = this.card(
      won ? 'وقّعتها!' : this.gone ? 'انسحبت' : night ? 'الشمس غابت' : 'الجيش اتكسر',
      [
        ...(won ? [{ icon: BOLT, text: 'قدرة العاصفة بقت بتاعتك لآخر الموسم.' }] : []),
        ...(!won && off > 0 ? ['اللي نقص منها هيفضل ناقص المرة الجاية.'] : []),
        line,
        ...(host.trial ? [] : ['بنبعت النتيجة…']),
      ],
      'الدهليز',
      host.trial ? { label: 'قول رأيك', go: () => void opinion() } : undefined,
      () => void Promise.resolve(sent).then(() => this.scene.isActive() && home()),
    );
    const told = host.trial ? null : texts.at(-1);
    void sent?.then((r) => told?.active && setKitText(told, endText(r)));
  }
}
