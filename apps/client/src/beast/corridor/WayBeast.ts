/**
 * The beast at the end of any corridor: the scorpion fight, and what the corridor's rule adds to it. The rules are the
 * shared package's (`battle/corridor`); what it loses stays lost for the next try. A corridor's own scene is the film of
 * its rule (`dawned`, `after`, `fallen`, `callIt`).
 */
import type Phaser from 'phaser';
import type { CorridorEnd } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import type { Muster } from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import {
  DUEL,
  raging,
  type Blow,
  type Duel,
  type Grade,
  type Limb,
  type Squad,
  type Struck,
} from '../turns/duel.ts';
import type { Figure, PartWords } from '../turns/body.ts';
import type { Point } from '../turns/moves.ts';
import { SCORPION_WORDS } from '../turns/rig.ts';
import { askOpinion } from '../turns/opinion.ts';
import { TurnScene } from '../turns/TurnScene.ts';
import { NAMES } from '../turns/words.ts';
import { FIRST } from './army.ts';
import { Creature } from './creature.ts';
import { BEAST_STAGE, replay, wayOf, type Bout, type Order, type Way } from './corridor.ts';
import type { Begun, WalkHost } from './host.ts';
import type { Look } from './look.ts';
import { endText, loadBeast } from './WayStage.ts';

export type HerBlow = Extract<Order, { do: 'hit'; squad: Squad }>;
/** One blow of his, what it did, and what she held up before it. */
interface Blown {
  readonly o: HerBlow;
  readonly hit: Struck;
  readonly raised: Limb | null;
}

export abstract class WayBeast<X extends object = object> extends TurnScene {
  protected readonly look_: Look;
  protected readonly way: Way;
  protected override readonly called: string;
  protected override readonly parts: PartWords;
  protected override readonly crowded = true;
  protected host!: WalkHost;
  /** The fight as the rules know it; `bout.d` is the duel on the screen. */
  protected bout!: Bout<X>;
  protected army: Muster = FIRST;
  /** He left this fight half way. */
  private left = false;
  private begun: Begun | null = null;
  /** What he did; whom Balsam's hand has reached in this turn, and how each of her blows was met. */
  private list: Order[] = [];
  private tended: Squad[] = [];
  protected met_: Grade[] = [];
  private sent: Promise<CorridorEnd | string> | null = null;
  /** A new round has to begin before his turn. */
  private stale = false;
  /** The blow of this turn. */
  private struck: Blown | null = null;
  private button: Phaser.GameObjects.Container | null = null;

  constructor(look: Look) {
    super(`${look.power}-beast`);
    this.look_ = look;
    this.way = wayOf(look.power);
    this.called = look.beast;
    this.parts = look.body?.words ?? SCORPION_WORDS;
  }

  init({ host, left }: { host: WalkHost; left: boolean }): void {
    this.host = host;
    this.left = left;
    this.begun = null;
    this.army = host.army();
    this.button = null;
  }
  protected override loadRig(): void {
    loadBeast(this, this.look_);
  }
  protected override makeRig(): Figure {
    const { body } = this.look_;
    return body ? new Creature(this, body) : super.makeRig();
  }
  protected override levy() {
    return this.army;
  }
  override create(): void {
    super.create();
    this.makeRetreat(() => 'اللي نزّلته من دمه محسوب، بس المحاولة دي خلصت.');
  }
  protected override day(): number {
    return Math.max(1, super.day());
  }

  /* ------------------------------------------------- for the corridor */

  /** What its rule remembers is known now: a fresh fight, or the one he comes back to. */
  protected recalled(): void {}
  /** A new round, before his turn. */
  protected dawned(): void {
    this.way.beast.dawn?.(this.bout);
  }
  /** His turn begins. */
  protected shown_(): void {}
  /** After his blow; `o` null when Balsam went to the fallen. */
  protected after(o: HerBlow | null, hit: Struck | null, raised: Limb | null): Promise<void> {
    this.way.beast.between?.(this.bout, o, hit, raised);
    return Promise.resolve();
  }
  /** Her turn is over, or she lost it. `open`: the limb his front line caught. */
  protected fallen(open: Limb | null): Promise<void> {
    this.way.beast.met?.(this.bout, open);
    return Promise.resolve();
  }
  /** Once, and his turn is still to come: the scene plays it and asks the rules; the grades are noted for it. */
  protected abstract callIt(limb: Limb | null): Promise<readonly Grade[]>;
  /** True: `bout.x` on the screen must be what the orders make of it, too. */
  protected readonly strict: boolean = false;

  /* ------------------------------------------------------------- pages */

  protected override title(): void {
    this.rig.up = 0;
    this.men.enlist(this.army);
    this.men.form(150);
    if (this.left) {
      void this.enterFight();
      return;
    }
    this.card(this.look_.beast, [...this.look_.warns], 'يلا');
  }

  /** As it stood after the last thing he did. */
  protected override meet(): Duel {
    const { begun } = this;
    const bout = begun && replay(begun.setup, begun.seed, begun.orders).bout;
    if (!bout) throw new Error('no fight was begun');
    this.list = [...begun.orders];
    this.bout = bout as Bout<X>;
    this.rng = bout.rng;
    this.coming = bout.attack;
    // Between her blow and his the new round has begun already.
    this.stale = false;
    this.recalled();
    return bout.d;
  }
  protected override async enter(): Promise<void> {
    this.resume(this.army.map((t) => ({ squad: t.squad, men: t.men })));
    await super.enter();
    if (raging(this.duel)) await this.enrage();
    if (this.list.length) await this.stance();
  }
  protected override async prepare(): Promise<void> {
    const { look_: look } = this;
    const army = await new Promise<Muster | null>((done) => {
      void chooseArmy(
        this,
        this.h,
        this.worn(),
        this.army,
        look.foe,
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
      this.home_();
      return;
    }
    this.army = army;
    await this.enterFight();
  }
  private home_(): void {
    this.scene.start(`${this.look_.power}-stage`, { host: this.host });
  }
  private async enterFight(): Promise<void> {
    const begun = await this.host.begin(BEAST_STAGE, null, this.army);
    if (!this.scene.isActive()) return;
    if (typeof begun === 'string') {
      this.card(this.look_.beast, [begun], 'الدهليز', undefined, () => this.home_());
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
    const { begun, bout } = this;
    if (!import.meta.env.DEV || !begun) return;
    const truth = replay(begun.setup, begun.seed, this.list).bout;
    // The next round begins at his turn on the screen, at once in the rules.
    const told = (b: Bout | null) => JSON.stringify([b?.d, b?.own, this.strict ? b?.x : 0]);
    if (told(truth) !== told(bout))
      console.error('corridor: the screen and the orders tell two stories', truth, bout, this.list);
  }

  /* ------------------------------------------------------------- turns */

  protected override async myTurn(): Promise<void> {
    const { duel } = this;
    if (this.stale) this.dawned();
    this.stale = true;
    this.struck = null;
    this.shown_();
    const was = this.list.length;
    const { own } = this.bout;
    await super.myTurn();
    if (this.gone) {
      this.note({ do: 'leave' });
      return;
    }
    // Whom Balsam reached is known only now.
    if (this.list.length === was + (own && !this.bout.own ? 1 : 0))
      this.note({ do: 'heal', men: this.tended });
    if (duel.health <= 0) return;
    const struck = this.struck as Blown | null;
    await this.after(struck?.o ?? null, struck?.hit ?? null, struck?.raised ?? null);
    if (duel.stopped) await this.fallen(null);
  }

  /** His blow goes by the corridor's rule, where it has one. */
  protected override blow(squad: Squad, limb: Limb | null, grades: readonly Grade[]): Struck {
    const { blow } = this.way.beast;
    return blow && squad !== 'balsam'
      ? blow(this.bout, { do: 'hit', squad, limb, grades })
      : super.blow(squad, limb, grades);
  }
  protected override idle(squad: Squad): boolean {
    return super.idle(squad) || !(this.way.beast.may?.(this.bout, squad) ?? true);
  }
  override land(squad: Squad, grades: readonly Grade[]): Struck {
    const { raised } = this.duel;
    const limb = this.target;
    const hit = super.land(squad, grades);
    this.tended = [];
    if (squad === 'balsam') return hit;
    const o: HerBlow = { do: 'hit', squad, limb, grades: [...grades] };
    this.note(o);
    this.struck = { o, hit, raised };
    return hit;
  }

  protected override async met(open: Limb | null): Promise<void> {
    this.note({ do: 'guard', grades: this.met_ });
    await this.fallen(open);
  }
  protected override async herTurn(): Promise<void> {
    this.met_ = [];
    await super.herTurn();
    this.ended();
    this.check();
  }
  /** Her turn is behind them. */
  protected ended(): void {}
  protected override suffer(blow: Blow, grade: Grade): Record<Squad, number> {
    const lost = super.suffer(blow, grade);
    const sum = Object.values(lost).reduce((n, k) => n + k, 0);
    const before = { ...this.duel.men };
    this.way.beast.lost?.(this.bout, sum);
    for (const s of Object.keys(before) as Squad[]) lost[s] += Math.max(0, before[s] - this.duel.men[s]);
    return lost;
  }

  /* --------------------------------------------------------- the power */

  protected override async choose(): Promise<Squad | null> {
    const chosen = super.choose();
    if (this.bout.own) this.offer();
    const squad = await chosen;
    this.button?.destroy();
    this.button = null;
    return squad;
  }
  private offer(): void {
    const c = this.add.container(44, this.h - 232);
    const pic = this.add.image(0, 0, this.look_.sign).setDisplaySize(64, 64);
    const zone = this.add.zone(0, 0, 76, 76).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => {
      if (this.button !== c || !this.cards) return;
      this.button = null;
      c.destroy();
      play('confirm');
      void this.power();
    });
    c.add([pic, zone]).setScale(0.4);
    this.tweens.add({ targets: c, scale: 1, duration: 280, ease: 'Back.easeOut' });
    this.button = c;
  }
  /** The squads wait meanwhile. */
  private async power(): Promise<void> {
    const { cards, onPress } = this;
    const limb = this.target;
    this.marking = false;
    cards?.setVisible(false);
    this.retreat?.setVisible(false);
    const grades = await this.callIt(limb);
    this.bout.own = false;
    this.note({ do: 'own', at: limb, grades: [...grades] });
    this.marking = true;
    this.onPress = onPress;
    cards?.setVisible(true);
    this.retreat?.setVisible(true);
  }

  /* --------------------------------------------------------------- end */

  protected override async finish(): Promise<void> {
    this.sent = this.host.done(this.list);
    await super.finish();
  }

  protected override report(won: boolean, night: boolean): void {
    const { duel, stats, host, sent, begun, look_: look } = this;
    const share = (n: number) => arDigits(Math.max(1, Math.round((n / DUEL.health) * 100)));
    const off = (begun?.setup.health ?? DUEL.health) - duel.health;
    const men = Object.values(duel.men).reduce((n, m) => n + m, 0);
    const line = won
      ? `رجع معاك ${arDigits(men)} جندي من ${arDigits(this.army.reduce((n, t) => n + t.men, 0))}`
      : `فاضل من صحة الوحش ${share(duel.health)} في المية`;
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: `${look.path}، الوحش`,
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
      this.home_();
    };
    const texts = this.card(
      won ? look.triumph : this.gone ? 'انسحبت' : night ? 'الشمس غابت' : 'الجيش اتكسر',
      [
        ...(won ? [{ icon: look.sign, text: look.owned }] : []),
        ...(!won && off > 0 ? [look.worn] : []),
        line,
        ...(host.trial ? [] : ['بنبعت النتيجة…']),
      ],
      'الدهليز',
      host.trial ? { label: 'قول رأيك', go: () => void opinion() } : undefined,
      () => void Promise.resolve(sent).then(() => this.scene.isActive() && this.home_()),
    );
    const told = host.trial ? null : texts.at(-1);
    void sent?.then((r) => told?.active && setKitText(told, endText(r)));
  }
}
