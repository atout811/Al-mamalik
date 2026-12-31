/** The den on a page of its own: the player says how large his kingdom is and draws up an army; nothing is saved. */
import { arDigits } from '../../digits.ts';
import { SQUADS } from '../turns/duel.ts';
import { icon } from '../turns/moves.ts';
import { askOpinion } from '../turns/opinion.ts';
import { NAMES } from '../turns/words.ts';
import { kindArt } from './camp.ts';
import {
  banditsFor,
  DEN,
  denOf,
  placeOf,
  redraw,
  share,
  total,
  type End,
  type Muster,
  type Shape,
} from './den.ts';
import { DenScene } from './DenScene.ts';
import { chooseLand, type March } from './lands.ts';
import { chooseArmy } from './muster.ts';
import { DOES, ENDS, HANDS, lookOf, PLACE_NAMES } from './words.ts';

/** Everybody who plays today meets the same den; the next one comes when it has fallen. */
const today = (): number => {
  const asked = new URLSearchParams(location.search).get('d');
  return asked === null ? Math.floor(Date.now() / 86_400_000) : Number(asked) || 0;
};

export class TrialScene extends DenScene {
  private going: March = { lands: 0, riches: 'normal' };
  private army: Muster = share(['sanad', 'haddam', 'watar'], banditsFor(0));
  private fallen = 0;

  private get shape(): Shape {
    return denOf(today() + this.fallen);
  }
  private camped(): void {
    const { lands, riches } = this.going;
    const setup = { shape: this.shape, size: banditsFor(lands, riches), troops: this.army };
    this.meet(setup, Math.floor(Math.random() * 1e9));
  }
  // Whoever opens the page again is shown again.
  protected override recall(): void {}
  protected override keepLearned(): void {}

  protected override opened(): void {
    this.camped();
    this.card(
      'وكر قطاع الطرق',
      [
        { icon: icon('haddam'), text: 'اكسر أي نقطة وادخل منها، لحد ما توصل للزعيم.' },
        { icon: icon('watar'), text: 'قطاع الطرق بيتصرفوا على حسب اللي بتعمله.' },
        { icon: icon('sanad'), text: 'اللي يضرب من قريب يقف قدام. وقدامك لحد الغروب.' },
      ],
      'يلا',
    );
  }

  protected override async prepare(): Promise<void> {
    this.going = await chooseLand(this, this.h, this.going);
    this.army = redraw(this.army, banditsFor(this.going.lands));
    this.camped();
    const ahead = this.raid.places.map((p) => {
      const { art, note } = lookOf(this.shape, p);
      return { art: kindArt(art), name: PLACE_NAMES[p], note };
    });
    this.army = await chooseArmy(
      this,
      this.h,
      ahead,
      this.army,
      this.raid.size,
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      DOES,
      HANDS,
    );
    this.camped();
    await this.storm();
  }

  protected override result(end: End): void {
    const { raid, stats } = this;
    const { lands } = this.going;
    const won = end === 'won' || end === 'fled';
    if (won) {
      this.fallen += 1;
      this.going = { ...this.going, lands: Math.min(DEN.held.whole, lands + 1) };
    }
    const line = won
      ? `رجع معاك ${arDigits(total(raid))} جندي من ${arDigits(raid.army)}`
      : `وصلت لحد ${PLACE_NAMES[placeOf(raid)]}`;
    const opinion = async () => {
      await askOpinion(this, this.h, {
        trial: 'تجربة الوكر',
        result: ENDS[end],
        picked: SQUADS.filter((s) => raid.troops.some((t) => t.squad === s)),
        won: end === 'won',
        night: end === 'night',
        end: `الجيش: ${raid.troops.map((t) => `${NAMES[t.squad]} ${arDigits(t.full)}`).join('، ')}\n${line.replace('معاك', 'معايا')}. الوكر: ${arDigits(raid.size)} (${raid.places.map((p) => lookOf(raid.shape, p).note).join('، ')})، والأقاليم: ${arDigits(lands)}`,
        ...stats,
        tries: this.tries,
      });
      await this.prepare();
    };
    this.card(
      ENDS[end],
      [...this.facts(end), ...(won ? [`أقاليمك: ${arDigits(this.going.lands)}`] : [])],
      won ? 'الوكر الجاي' : 'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
