/**
 * A monster in a season: a hundred men of any kinds against a part of the health it shares out over the whole room. The
 * film is the trial's, the scorpion's (`TurnScene.ts`) or the rukh's (`rukh/RukhScene.ts`). Every turn is written down as
 * an order: with those the server fights the same fight again, and the phone goes on with it after it was closed.
 */
import { BEAST_FOES, scorpion } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { setKitText } from '../../ui/kit/index.ts';
import { chooseArmy } from '../den/muster.ts';
import type { Begun, HuntFight } from '../hunt.ts';
import { KINDS, type KindWords } from '../kinds.ts';
import { RukhScene } from '../rukh/RukhScene.ts';
import {
  LIMBS,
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
import { TurnScene } from './TurnScene.ts';
import { COAT_NAMES } from './words.ts';
import { coatArt } from './body.ts';

/** What this phone has been shown: the hand once for both, each one's own blows apart. */
const LEARNED = { scorpion: 'beast-learned', rukh: 'rukh-learned' } as const;
const BLOWS: readonly Lore[] = ['sting', 'claw', 'dive'];

type Film = new (key?: string) => TurnScene;
const hunting = (Base: Film) =>
  class extends Base {
    protected override readonly crowded = true;
    private hunt!: HuntFight;
    private begun: Begun | null = null;
    private hundred: Army = [];
    private orders: Order[] = [];
    /** Whom Balsam's hand has reached in this turn, and how each of her blows was met. */
    private tended: Squad[] = [];
    private met_: Grade[] = [];

    private get foe(): scorpion.Foe {
      return BEAST_FOES[this.hunt.kind];
    }
    private get words(): KindWords {
      return KINDS[this.hunt.kind];
    }

    init(hunt?: HuntFight): void {
      if (!hunt?.coats) return;
      this.hunt = hunt;
      this.begun = hunt.begun ?? null;
      this.hundred = hunt.begun?.army ?? hunt.army;
    }

    protected override levy() {
      return this.hundred;
    }
    protected override worn() {
      const { coats } = this.hunt;
      return LIMBS.map((l) => ({
        art: coatArt(coats[l]),
        name: this.parts.names[l],
        note: COAT_NAMES[coats[l]],
      }));
    }

    /* ------------------------------------------------------------- pages */

    protected override title(): void {
      this.recall();
      this.makeRetreat(() => this.words.retreat);
      this.rig.up = 0;
      this.men.enlist(this.hundred);
      this.men.form(150);
      if (this.begun) {
        const text = 'المعركة دي لسه ما خلصتش. هتكمّل من مكانك.';
        this.card(this.words.name, [text], 'كمّل', undefined, () => void this.fight());
        return;
      }
      // Who has fought her before goes straight to his army.
      if (BLOWS.some((l) => this.learned.has(l))) {
        void this.prepare();
        return;
      }
      super.title();
      this.men.enlist(this.hundred);
      this.men.form(150);
    }

    protected override async prepare(): Promise<void> {
      const army = await chooseArmy(
        this,
        this.h,
        this.worn(),
        this.hundred,
        this.words.name,
        (chosen) => {
          this.men.enlist(chosen);
          this.men.form(520);
        },
        this.does,
        {},
        true,
        this.hunt.back,
      );
      this.hundred = army;
      const begun = await this.hunt.begin(army);
      if (!this.scene.isActive()) return;
      if (typeof begun === 'string') {
        this.card(this.words.name, [begun], 'رجوع', undefined, this.hunt.back);
        return;
      }
      this.begun = begun;
      await this.fight();
    }

    private get setup(): scorpion.HuntSetup {
      const { foe } = this;
      return scorpion.setupOf(this.hundred, this.hunt.coats, this.begun?.health ?? foe.health, foe);
    }

    /** As it stood after the last thing he did. */
    protected override meet(): Duel {
      const { begun } = this;
      if (!begun) throw new Error('no fight was begun');
      this.orders = [...begun.orders];
      const h = scorpion.replay(this.setup, begun.seed, this.orders, this.foe);
      this.rng = h.rng;
      this.coming = h.attack;
      return h.d;
    }

    protected override async enter(): Promise<void> {
      this.resume(this.hundred);
      await super.enter();
      if (this.wild) await this.enrage();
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
      const { d } = scorpion.replay(this.setup, this.begun.seed, this.orders, this.foe);
      if (JSON.stringify(d) !== JSON.stringify(this.duel))
        console.error('The fight on the screen went another way', d, this.duel, this.orders);
    }

    /* --------------------------------------------------------------- end */

    private sent: Promise<string> | null = null;
    protected override async finish(): Promise<void> {
      // Sent at once: he may close the game while he reads the result.
      this.sent = this.hunt.done(this.orders);
      this.check();
      this.flees = (this.begun?.health ?? 0) > this.foe.health;
      await super.finish();
    }

    protected override report(won: boolean, night: boolean): void {
      const { stats, duel, begun, sent, words, setup } = this;
      if (!begun) return;
      const { damage } = scorpion.resultOf(scorpion.replay(setup, begun.seed, this.orders, this.foe), setup);
      const title = won
        ? this.flees
          ? words.flees
          : words.beaten
        : this.gone
          ? 'انسحبت'
          : night
            ? 'الشمس غابت'
            : 'الجيش اتكسر';
      const texts = this.card(
        title,
        [
          { icon: icon('haddam'), text: words.dealt(arDigits(damage)) },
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
      const { kind } = this.hunt;
      for (const from of ['scorpion', 'rukh'] as const)
        try {
          const list = JSON.parse(localStorage.getItem(LEARNED[from]) ?? '[]') as Lore[];
          for (const l of list) if (from === kind || !BLOWS.includes(l)) this.learned.add(l);
        } catch {
          /* Shown again then. */
        }
    }
    private keepLearned(): void {
      try {
        localStorage.setItem(LEARNED[this.hunt.kind], JSON.stringify([...this.learned]));
      } catch {
        /* Full or private. */
      }
    }
  };

export class ScorpionHunt extends hunting(TurnScene) {
  constructor() {
    super('scorpion');
  }
}
export class RukhHunt extends hunting(RukhScene) {
  constructor() {
    super('rukh');
  }
}
