/**
 * The scorpion in a season: a hundred men of any kinds against a part of the health she shares out over the whole room.
 * The film is the trial's (`TurnScene.ts`). Every turn is written down as an order: with those the server fights the same
 * fight again, and the phone goes on with it after it was closed.
 */
import { scorpion } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { setKitText } from '../../ui/kit/index.ts';
import { chooseArmy } from '../den/muster.ts';
import type { Begun, HuntFight } from '../hunt.ts';
import {
  DUEL,
  LIMBS,
  raging,
  type Army,
  type Blow,
  type Duel,
  type Grade,
  type Limb,
  type Order,
  type Squad,
  type Struck,
} from './duel.ts';
import { icon, type Lore, type Point } from './moves.ts';
import { WIDTH } from './theatre.ts';
import { TurnScene } from './TurnScene.ts';
import { COAT_NAMES, LIMB_NAMES } from './words.ts';
import { coatArt } from './rig.ts';

const LEARNED = 'beast-learned';
const HER = 'أم العقارب';

export class ScorpionScene extends TurnScene {
  protected override readonly crowded = true;
  private hunt!: HuntFight;
  private begun: Begun | null = null;
  private army: Army = [];
  private orders: Order[] = [];
  /** Whom Balsam's hand has reached in this turn, and how each of her blows was met. */
  private tended: Squad[] = [];
  private met_: Grade[] = [];

  constructor() {
    super('scorpion');
  }

  init(hunt?: HuntFight): void {
    if (!hunt?.coats) return;
    this.hunt = hunt;
    this.begun = hunt.begun ?? null;
    this.army = hunt.begun?.army ?? hunt.army;
  }

  protected override levy() {
    return this.army;
  }
  protected override worn() {
    const { coats } = this.hunt;
    return LIMBS.map((l) => ({ art: coatArt(coats[l]), name: LIMB_NAMES[l], note: COAT_NAMES[coats[l]] }));
  }

  /* ------------------------------------------------------------- pages */

  protected override title(): void {
    this.recall();
    this.makeRetreat(() => 'اللي نزّلته من دمها محسوب، بس المحاولة دي خلصت.');
    this.rig.up = 0;
    this.men.enlist(this.army);
    this.men.form(150);
    if (this.begun) {
      this.card(HER, ['المعركة دي لسه ما خلصتش. هتكمّل من مكانك.'], 'كمّل', undefined, () => void this.fight());
      return;
    }
    // Who has fought her before goes straight to his army.
    if (this.learned.has('sting') || this.learned.has('claw') || this.learned.has('dive')) {
      void this.prepare();
      return;
    }
    super.title();
    this.men.enlist(this.army);
    this.men.form(150);
  }

  protected override async prepare(): Promise<void> {
    const army = await chooseArmy(
      this,
      this.h,
      this.worn(),
      this.army,
      HER,
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      {},
      {},
      true,
      this.hunt.back,
    );
    this.army = army;
    const begun = await this.hunt.begin(army);
    if (!this.scene.isActive()) return;
    if (typeof begun === 'string') {
      this.card(HER, [begun], 'رجوع', undefined, this.hunt.back);
      return;
    }
    this.begun = begun;
    await this.fight();
  }

  private get setup(): scorpion.HuntSetup {
    return scorpion.setupOf(this.army, this.hunt.coats, this.begun?.health ?? DUEL.health);
  }

  /** As it stood after the last thing he did. */
  protected override meet(): Duel {
    const { begun } = this;
    if (!begun) throw new Error('no fight was begun');
    this.orders = [...begun.orders];
    const h = scorpion.replay(this.setup, begun.seed, this.orders);
    this.rng = h.rng;
    this.coming = h.attack;
    return h.d;
  }

  protected override async enter(): Promise<void> {
    const { duel, men, rig, shown } = this;
    // A fight that goes on: who fell lies there, what came off her is off, and nothing is counted down again.
    men.lead = duel.lead;
    this.army.forEach((t, i) =>
      men.lay(i, t.men - duel.men[t.squad], (m) => ({
        x: 30 + m.nudge * (WIDTH - 60),
        y: this.front + 90 + m.nudge * 30,
      })),
    );
    for (const l of LIMBS) if (duel.parts[l].life <= 0) rig.lost.add(l);
    shown.now = shown.trail = duel.health / DUEL.health;
    await super.enter();
    if (raging(duel)) await this.enrage();
    if (this.orders.length) await this.stance();
  }

  /* --------------------------------------------------------- the orders */

  private note(o: Order): void {
    this.orders.push(o);
    this.hunt.save(this.orders);
    this.keepLearned();
  }

  override land(squad: Squad, grades: readonly Grade[]): Struck {
    const limb = this.target;
    const hit = super.land(squad, grades);
    this.tended = [];
    if (squad !== 'balsam') this.note({ do: 'hit', squad, limb, grades: [...grades] });
    return hit;
  }
  override tend(squad: Squad): boolean {
    const up = super.tend(squad);
    if (up) this.tended.push(squad);
    return up;
  }
  protected override async myTurn(): Promise<void> {
    const was = this.orders.length;
    await super.myTurn();
    if (this.gone) this.note({ do: 'leave' });
    // Whom she reached is known only now.
    else if (this.orders.length === was) this.note({ do: 'heal', men: this.tended });
  }
  protected override picking(cards: Promise<number>): Promise<number | null> {
    return this.orHome(cards);
  }

  protected override async herTurn(): Promise<void> {
    this.met_ = [];
    await super.herTurn();
    this.check();
  }
  protected override impact(blow: Blow, grade: Grade, at: Point, spread: number, early: boolean): void {
    this.met_.push(grade);
    super.impact(blow, grade, at, spread, early);
  }
  protected override met(open: Limb | null): Promise<void> {
    this.note({ do: 'guard', grades: this.met_ });
    return super.met(open);
  }

  /** What the phone shows and what the server will work out are the same fight. */
  private check(): void {
    if (!import.meta.env.DEV || !this.begun) return;
    const { d } = scorpion.replay(this.setup, this.begun.seed, this.orders);
    if (JSON.stringify(d) !== JSON.stringify(this.duel))
      console.error('The fight on the screen went another way', d, this.duel, this.orders);
  }

  /* --------------------------------------------------------------- end */

  private sent: Promise<string> | null = null;
  protected override async finish(): Promise<void> {
    // Sent at once: he may close the game while he reads the result.
    this.sent = this.hunt.done(this.orders);
    this.check();
    this.flees = (this.begun?.health ?? 0) > DUEL.health;
    await super.finish();
  }

  protected override report(won: boolean, night: boolean): void {
    const { stats, duel, begun, sent } = this;
    if (!begun) return;
    const { damage } = scorpion.resultOf(scorpion.replay(this.setup, begun.seed, this.orders), this.setup);
    const title = won
      ? this.flees
        ? 'هربت منكم!'
        : 'وقّعتها!'
      : this.gone
        ? 'انسحبت'
        : night
          ? 'الشمس غابت'
          : 'الجيش اتكسر';
    const texts = this.card(
      title,
      [
        { icon: icon('haddam'), text: `نزّلت ${arDigits(damage)} من دمها` },
        ...(stats.blows
          ? [
              {
                icon: icon('sanad'),
                text: `صدّات مظبوطة: ${arDigits(stats.caught)} من ${arDigits(stats.blows)}`,
              },
            ]
          : []),
        `فضل معاك ${arDigits(scorpion.total(duel))} جندي. كلهم بيرجعوا سالمين.`,
        'بنبعت النتيجة…',
      ],
      'رجوع',
      undefined,
      this.hunt.back,
    );
    const told = texts.at(-1);
    void sent?.then((text) => told?.active && setKitText(told, text));
  }

  /** The hand is shown how only once on this phone. */
  private recall(): void {
    try {
      const list = JSON.parse(localStorage.getItem(LEARNED) ?? '[]') as Lore[];
      for (const l of list) this.learned.add(l);
    } catch {
      /* Shown again then. */
    }
  }
  private keepLearned(): void {
    try {
      localStorage.setItem(LEARNED, JSON.stringify([...this.learned]));
    } catch {
      /* Full or private. */
    }
  }
}
