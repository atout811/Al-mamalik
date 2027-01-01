/** The rukh on a page of its own (`rukh.html`): other coats every day, and nothing is saved on a server. */
import { scorpion } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { fair, FIRST } from '../corridor/army.ts';
import type { Muster } from '../den/den.ts';
import { chooseArmy } from '../den/muster.ts';
import { coatArt } from '../turns/body.ts';
import { coatsOf, LIMBS, SQUADS, total, type Duel } from '../turns/duel.ts';
import { askOpinion } from '../turns/opinion.ts';
import { season } from '../turns/TurnScene.ts';
import { COAT_NAMES } from '../turns/words.ts';
import { RukhScene } from './RukhScene.ts';
import { newSky, RUKH } from './rules.ts';

const KEY = 'rukh-army';

export class RukhTrial extends RukhScene {
  private army: Muster = FIRST;

  override create(): void {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (fair(kept)) this.army = kept;
    } catch {
      // The usual army, then.
    }
    super.create();
  }
  protected override worn() {
    const coats = this.coats();
    return LIMBS.map((l) => ({
      art: coatArt(coats[l]),
      name: this.parts.names[l],
      note: COAT_NAMES[coats[l]],
    }));
  }
  /** Never what the scorpion wears on the same day. */
  private coats() {
    return coatsOf(season() + 2);
  }
  protected override async prepare(): Promise<void> {
    this.army = await chooseArmy(
      this,
      this.h,
      this.worn(),
      this.army,
      this.called,
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      this.does,
      {},
      true,
    );
    try {
      localStorage.setItem(KEY, JSON.stringify(this.army));
    } catch {
      // He chooses again next time.
    }
    await this.fight();
  }
  protected override levy() {
    return this.army;
  }
  protected override meet(): Duel {
    const { squad: per, grow, most } = scorpion.HUNT;
    const men = Object.fromEntries(this.army.map((t) => [t.squad, t.men]));
    return newSky({ men, per, grow, most }, this.coats(), this.rng);
  }

  protected override report(won: boolean, night: boolean): void {
    const { duel, told } = this;
    const { caught, blows, early, late, turns } = this.stats;
    const end = won
      ? `رجع معاك ${arDigits(total(duel))} جندي من ${arDigits(scorpion.HUNT.army)}`
      : night
        ? `شلت ${arDigits(Math.floor((1 - duel.health / RUKH.health) * 100))} في المية من دمه`
        : `كان فاضل له ${arDigits(Math.ceil((duel.health / RUKH.health) * 100))} في المية`;
    const snatched = told.back + told.taken + this.caught.length;
    const hung = snatched ? `خطف ${arDigits(snatched)}، رجّعت منهم ${arDigits(told.back)}` : 'ما خطفش حد';
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: 'تجربة الرخ',
        picked: SQUADS.filter((s) => this.army.some((t) => t.squad === s)),
        won,
        night,
        end: `${end.replace('معاك', 'معايا')}\n${hung}`,
        caught,
        blows,
        early,
        late,
        tries: this.tries,
        turns,
      });
      await this.prepare();
    };
    this.card(
      won ? 'وقّعته!' : night ? 'الشمس غابت' : 'الجيش اتكسر',
      [
        ...(night ? ['رجع عشه، بس ضربك فيه محسوب للشلة.'] : []),
        `صدّات مظبوطة: ${arDigits(caught)} من ${arDigits(blows)}`,
        hung,
        `الأدوار: ${arDigits(turns)}`,
        end,
      ],
      'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
