/**
 * The camps over the map: the page, the army, and the fight, which is one place of a bandits' den with a goal of its own.
 * The film is the den's; the server plays every fight again and says what it paid.
 */
import type { CampEnd, CampGoal, CampOffer, CampOpening } from '@mamalik/shared';
import { foeArt, kindArt } from '../beast/den/camp.ts';
import { start, type End, type Muster } from '../beast/den/den.ts';
import { DenScene } from '../beast/den/DenScene.ts';
import { chooseArmy } from '../beast/den/muster.ts';
import { DOES, HANDS } from '../beast/den/words.ts';
import { near } from '../beast/turns/theatre.ts';
import { arDigits } from '../digits.ts';
import { setKitText } from '../ui/kit/index.ts';
import { play } from '../ui/sound.ts';
import { keepArmy, lastArmy } from './army.ts';
import type { CampsHost } from './host.ts';
import { chooseCamp, preview, ruleOf } from './page.ts';
import { COMES, endLines, ENDS, GOALS, SIDES } from './words.ts';

const PAINTED: Record<CampGoal, string> = {
  convoy: 'road-open',
  shields: 'yard',
  swarm: 'entry',
  carts: 'road-pass',
};
const TOLD = 'camps-told';

export class CampsScene extends DenScene {
  protected override readonly homeward = false;
  private host!: CampsHost;
  private camp_: Pick<CampOffer, 'goal' | 'kind'> = { goal: 'convoy', kind: 'small' };
  private army: Muster = lastArmy();
  private message = '';
  private fighting = false;

  constructor() {
    super('camps');
  }
  override init(host?: unknown): void {
    if (host && typeof host === 'object' && 'view' in host) this.host = host as CampsHost;
  }

  protected override painting(): string {
    return PAINTED[this.camp_.goal];
  }
  protected override nameOf(): string {
    return GOALS[this.camp_.goal].name;
  }
  protected override endName(end: End): string {
    return ENDS[end];
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    const cull = this.raid?.cull;
    const [tab] = this.names;
    if (!this.fighting || cull === undefined || !tab) return;
    const left = `فاضل ${arDigits(Math.max(0, cull - this.raid.felled))}`;
    if (tab.text !== left) setKitText(tab, left);
  }

  /** The place behind the pages: both sides, and nothing that counts. */
  private scout(): void {
    const setup = preview(this.camp_, this.army);
    this.orders = [];
    this.raid = start(setup, 1);
    this.place();
    this.men.enlist(this.army);
    this.men.first = null;
    this.men.form(520);
  }

  protected override opened(): void {
    const view = this.host.view();
    const inside = view?.open ? view.camps[view.open.slot] : undefined;
    if (inside) this.camp_ = inside;
    this.scout();
    // He left in the middle of one: that one first. Asking for it again costs nothing.
    if (inside) void this.enter(inside);
    else void this.prepare();
  }

  protected override async prepare(): Promise<void> {
    this.over_ = false;
    this.fighting = false;
    const camp = await chooseCamp(this, this.h, this.host, this.message);
    this.message = '';
    this.camp_ = camp;
    this.scout();
    const { posts } = this.raid;
    this.army = await chooseArmy(
      this,
      this.h,
      posts
        .map((p, i) => ({
          art: p.kind === 'chief' ? foeArt('chief') : kindArt(p.kind),
          name: p.kind === 'chief' ? 'الزعيم' : SIDES[i as 0 | 1 | 2],
          note: COMES[p.onset],
        }))
        .reverse(),
      this.army,
      posts.reduce((n, p) => n + p.men, 0),
      (chosen) => {
        this.men.enlist(chosen);
        this.men.form(520);
      },
      DOES,
      HANDS,
      true,
      () => void this.prepare(),
    );
    keepArmy(this.army);
    await this.enter(camp);
  }

  private async enter(camp: Pick<CampOffer, 'slot' | 'goal'>): Promise<void> {
    let it: CampOpening;
    try {
      it = await this.host.start(camp.slot, camp.goal, this.army);
    } catch (err) {
      this.message = this.host.problem(err);
      await this.host.refresh().catch(() => undefined);
      return this.prepare();
    }
    if (!this.sys.isActive()) return;
    this.camp_ = it;
    this.triumph = GOALS[it.goal].won;
    let end: Promise<CampEnd> | null = null;
    this.fight = {
      setup: it.setup,
      seed: it.seed,
      orders: it.orders,
      title: GOALS[it.goal].name,
      closesAt: it.closesAt,
      save: (orders) => this.host.save(it.fightId, orders),
      done: (orders) => {
        end ??= this.host.finish(it.fightId, orders);
        return end.then(
          (e) => JSON.stringify(e),
          (err: unknown) => Promise.reject(err instanceof Error ? err : new Error(String(err))),
        );
      },
      back: { label: 'المعسكرات', go: () => void this.prepare() },
    };
    this.meet(it.setup, it.seed, it.orders);
    this.fighting = true;
    const go = () => void this.storm();
    if (it.orders.length || this.told(it.goal)) return go();
    this.card(
      GOALS[it.goal].name,
      [ruleOf(it), `معاك ${arDigits(this.raid.sunset)} أدوار`],
      'يلا',
      undefined,
      go,
    );
  }
  /** The rule of each goal is read once on this phone. */
  private told(goal: CampGoal): boolean {
    try {
      const all = JSON.parse(localStorage.getItem(TOLD) ?? '[]') as string[];
      if (all.includes(goal)) return true;
      localStorage.setItem(TOLD, JSON.stringify([...all, goal]));
    } catch {
      /* Read again next time. */
    }
    return false;
  }

  /** Those who came after the last round walk in. */
  protected override async myTurn(): Promise<void> {
    const { raid, camp, fx, clock } = this;
    if (raid.wave && raid.turn > 0) {
      play('horn');
      camp.settle(raid, 200);
      fx.word(
        near(camp.view('mid').x, 90),
        Math.max(120, camp.top('mid') - 62),
        'جالهم ناس زيادة!',
        '#ffb9a0',
        28,
        1300,
      );
      await clock.wait(700);
    }
    await super.myTurn();
  }

  protected override async finish(end: End): Promise<void> {
    this.fighting = false;
    await super.finish(end);
  }

  protected override result(end: End, sent: Promise<string> | undefined): void {
    const { felled } = this.raid;
    const texts = this.card(
      ENDS[end],
      ['بنحسب الغنيمة…', ' ', ' ', ' '],
      this.fight.back.label,
      undefined,
      this.fight.back.go,
    );
    const say = (lines: readonly string[]) =>
      texts.forEach((t, i) => {
        if (t.active) setKitText(t, lines[i] ?? ' ');
      });
    void sent
      ?.then(
        (raw) => {
          const e = JSON.parse(raw) as CampEnd;
          if (e.won) play('confirm');
          say(endLines(e, felled));
        },
        (err: unknown) => say([this.host.problem(err), 'اللي عملته محفوظ، والغنيمة هتوصل لوحدها']),
      )
      .finally(() => void this.host.refresh().catch(() => undefined));
  }
}
