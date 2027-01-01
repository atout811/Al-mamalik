/**
 * A stage of any corridor: a scene of the den with the path before it. The rules are the shared package's
 * (`battle/corridor`); a corridor's own scene is the film of what its rule adds (`between`, `met`, `closing`, `callIt`).
 * Whom it is played against is the host's business.
 */
import type Phaser from 'phaser';
import type { CorridorEnd, DoorKind } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { COLORS, kitText, setKitText } from '../../ui/kit/index.ts';
import { beastArt } from '../art.ts';
import { DenScene } from '../den/DenScene.ts';
import { foeArt, kindArt } from '../den/camp.ts';
import {
  crew,
  frontOf,
  post,
  stands,
  total,
  type End,
  type Muster,
  type Order as DenOrder,
  type Spot,
  type Struck,
  type Troop,
} from '../den/den.ts';
import type { DenFight } from '../den/fight.ts';
import { chooseArmy } from '../den/muster.ts';
import { DOES, ENDS, HANDS } from '../den/words.ts';
import { SQUADS } from '../turns/duel.ts';
import { askOpinion } from '../turns/opinion.ts';
import { coatArt } from '../turns/body.ts';
import { WIDTH } from '../turns/theatre.ts';
import { NAMES } from '../turns/words.ts';
import { FIRST } from './army.ts';
import { BEAST_STAGE, replay, wayOf, type Order, type Setup, type Walk, type Way } from './corridor.ts';
import { loadCreature } from './creature.ts';
import type { Begun, WalkHost } from './host.ts';
import { COMES, SIDES, type Look } from './look.ts';
import { choosePath, prizeText } from './path.ts';

type DenBlow = Extract<DenOrder, { id: number }>;
/** A crowd on the field: one of theirs, or the player's front row. */
export type Crowd = Spot | 'row';
const CROWDS: readonly Crowd[] = ['left', 'mid', 'right', 'row'];

/** The beast's parts, fetched while he is still on his way to it. */
export function loadBeast(scene: Phaser.Scene, { body }: Look): void {
  if (body) loadCreature(scene, body);
  else
    for (const p of ['body', 'rage', 'claw_left', 'claw_right', 'segment', 'stinger'])
      scene.load.image(`beast-${p}`, beastArt(p));
}

export abstract class WayStage<X extends object = object> extends DenScene {
  protected readonly look_: Look;
  protected readonly way: Way;
  protected host!: WalkHost;
  /** The fight as the rules know it; `walk.d` is the raid on the screen. */
  protected walk!: Walk<X>;
  /** Which step of the path. */
  protected step = 0;
  protected fighting = false;
  protected army: Muster = FIRST;
  private door: DoorKind | null = null;
  /** What he did, with the corridor's power among it. */
  private list: Order[] = [];
  private begun: Begun | null = null;
  private sent: Promise<CorridorEnd | string> | null = null;
  /** How many stand on each post and in front. */
  private counts: {
    readonly back: Phaser.GameObjects.Graphics;
    readonly texts: Phaser.GameObjects.Text[];
  } | null = null;

  constructor(look: Look) {
    super(`${look.power}-stage`);
    this.look_ = look;
    this.way = wayOf(look.power);
  }

  override init(data?: object): void {
    const host = (data as { host?: WalkHost } | undefined)?.host;
    if (!host) return;
    this.host = host;
    this.army = host.army();
    this.fighting = false;
    this.begun = null;
  }

  override preload(): void {
    super.preload();
    // The shared art left its own folder set.
    this.load.setPath();
    // The beast waits behind the door: fetched here, so nobody stands before an empty page.
    loadBeast(this, this.look_);
    this.load.image('turn-stage', beastArt('stage')).image('turn-storm', beastArt('storm'));
    for (const c of ['stone', 'fur', 'thorn'] as const) this.load.image(coatArt(c), beastArt(`coats/${c}`));
  }

  override create(): void {
    this.step = Math.min(this.host.stage(), BEAST_STAGE - 1);
    super.create();
    this.makeRetreat(() => 'المرحلة دي هتتحسب خسارة، ومكانك في الدهليز محفوظ.');
    const back = this.add.graphics();
    const texts = CROWDS.map(() =>
      kitText(this, 0, 0, ' ', { size: 17, bold: true, color: COLORS.cream, align: 'center' }),
    );
    this.world.add([back, ...texts]);
    this.counts = { back, texts };
  }

  /* ------------------------------------------------- for the corridor */

  /** What its rule remembers is on the screen again: a fight he comes back to, or a fresh one. */
  protected recalled(): void {}
  /** What is told of the rule once it is over, in one line; of him, it is said in the first person for the opinion. */
  protected tally(_mine: boolean): string | null {
    return null;
  }
  /** Before the first blow of a fight: counters, sounds. */
  protected begins(): void {}
  /** True: `walk.x` on the screen must be what the orders make of it, too. */
  protected readonly strict: boolean = false;

  /* ------------------------------------------------------------- orders */

  /** Both sides on the ground of this step, before a blow has fallen. */
  private camped(): void {
    this.face(
      { version: '', power: this.look_.power, stage: this.step, troops: this.army },
      Math.floor(Math.random() * 1e9),
    );
    this.men.form(520);
  }
  /** As it stands after these orders. */
  private face(setup: Setup, seed: number, orders: readonly Order[] = []): void {
    const { walk } = replay(setup, seed, orders);
    if (!walk) throw new Error('not a stage');
    this.list = [...orders];
    this.walk = walk as Walk<X>;
    this.raid = walk.d;
    this.triumph = this.look_.stages[this.step]?.won ?? '';
    this.place();
    const { raid, men } = this;
    men.enlist(raid.troops.map((t) => ({ squad: t.squad, men: t.full })));
    for (const t of raid.troops)
      men.lay(t.id, t.full - t.men, (m) => ({
        x: 30 + m.nudge * (WIDTH - 60),
        y: this.front + 90 + m.nudge * 30,
      }));
    men.first = orders.length ? raid.lead : null;
    men.form(orders.length ? 520 : 150);
    this.recalled();
  }
  protected override painting(): string {
    return `${this.look_.painted[this.step]}`;
  }
  protected override nameOf(): string {
    return this.look_.stages[this.step]?.name ?? '';
  }
  protected override note(o: Order): void {
    this.list.push(o);
  }
  /** His blow goes by the corridor's rule, where it has one. */
  protected override blow(o: DenBlow): Struck {
    return this.way.stage.blow?.(this.walk, o) ?? super.blow(o);
  }
  protected override idle(t: Troop): boolean {
    return super.idle(t) || !(this.way.stage.may?.(this.walk, t.id) ?? true);
  }
  /** What the screen shows is what the server will find. */
  protected override check(): void {
    const { begun, walk } = this;
    if (!begun) return;
    const truth = replay(begun.setup, begun.seed, this.list).walk;
    const told = (w: Walk | null) => JSON.stringify([w?.d, w?.own, this.strict ? w?.x : 0]);
    if (told(truth) !== told(walk))
      console.error('corridor: the screen and the orders tell two stories', truth, walk);
    this.host.save(this.list);
    this.keepLearned();
  }

  override update(time: number, delta: number): void {
    super.update(time, delta);
    const [tab] = this.names;
    const { cull } = this.raid ?? {};
    if (cull === undefined || !tab || !this.fighting) return;
    const left = `فاضل ${arDigits(Math.max(0, cull - this.raid.felled))}`;
    if (tab.text !== left) setKitText(tab, left);
  }
  /** The size of every crowd in a coin beside it, `on` the ones that matter now. Called from `update`. */
  protected drawCounts(on: readonly Crowd[], color = 0x3f6cff, edge = 0xdcecff): void {
    if (!this.counts) return;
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
      const lit = on.includes(spot);
      back.fillStyle(0x1b0f08, 0.9).fillCircle(x, y, lit ? 18 : 16);
      back.fillStyle(lit ? color : v ? 0x8a2b20 : 0x1f6f66, 1).fillCircle(x, y, lit ? 16 : 14);
      back.lineStyle(2, lit ? edge : 0xf2c14e, 1).strokeCircle(x, y, lit ? 16 : 14);
      const words = arDigits(n);
      if (text.text !== words) setKitText(text, words);
      text.setPosition(x, y);
    });
  }

  /* ------------------------------------------------------------- pages */

  protected override opened(): void {
    // The den's own page knows nothing of a path: only its title and the clock are asked for.
    this.fight = { title: this.look_.path, back: { label: '', go: () => undefined } } as unknown as DenFight;
    this.camped();
    void this.prepare();
  }

  /** The path, the army, and into the fight; or back into the one he left. */
  protected override async prepare(): Promise<void> {
    const { host, look_: look } = this;
    this.over_ = false;
    for (;;) {
      const way = await choosePath(this, this.h, host, look, (n) => {
        this.step = Math.min(n, BEAST_STAGE - 1);
        this.camped();
      });
      this.door = way.door;
      const left = host.open() !== null;
      if (way.stage === BEAST_STAGE) {
        this.scene.start(`${look.power}-beast`, { host, left });
        return;
      }
      if (!left && !(await this.muster())) continue;
      const begun = await host.begin(this.step, this.door, this.army);
      if (!this.scene.isActive()) return;
      if (typeof begun !== 'string') {
        this.begun = begun;
        break;
      }
      await new Promise<void>((ok) => this.card(look.path, [begun], 'تمام', undefined, ok));
    }
    const { setup, seed, orders } = this.begun;
    this.step = setup.stage;
    this.face(setup, seed, orders);
    this.fighting = true;
    this.begins();
    await this.storm();
  }
  /** False: he went back to the path. */
  private async muster(): Promise<boolean> {
    const posts = this.way.numbers.stages[this.step]?.posts ?? [];
    const army = await new Promise<Muster | null>((done) => {
      void chooseArmy(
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
        { ...DOES, ...this.look_.does },
        HANDS,
        true,
        () => done(null),
      ).then(done);
    });
    if (army) this.army = army;
    return !!army;
  }

  /* --------------------------------------------------------- the power */

  protected override powerArt(): string | null {
    return this.walk.own ? this.look_.sign : null;
  }
  protected override patient(): boolean {
    return false;
  }
  /** Once, and his turn is still to come: the scene plays it, asks the rules and notes the order. */
  protected abstract override callIt(): Promise<void>;

  /* --------------------------------------------------------------- end */

  protected override async finish(end: End): Promise<void> {
    this.fighting = false;
    this.sent = this.host.done(this.list);
    await super.finish(end);
  }

  protected override result(end: End): void {
    const { raid, stats, host, sent, look_: look } = this;
    const won = end === 'won';
    const words = look.stages[this.step];
    const home = `فاضل معاك ${arDigits(total(raid))} جندي من ${arDigits(raid.army)}`;
    const opinion = async () => {
      const mine = raid.troops.map((t) => `${NAMES[t.squad]} ${arDigits(t.full)}`).join('، ');
      const tally = this.tally(true);
      await askOpinion(this, this.h, {
        trial: `${look.path}: ${words?.name ?? ''}`,
        result: won ? (words?.won ?? '') : ENDS[end],
        picked: SQUADS.filter((s) => raid.troops.some((t) => t.squad === s)),
        won,
        night: end === 'night',
        end: `الجيش: ${mine}\n${home}.${tally ? ` ${tally}` : ''}`,
        caught: stats.caught,
        blows: stats.blows,
        early: stats.early,
        late: stats.late,
        tries: this.tries,
        turns: stats.turns,
      });
      await this.prepare();
    };
    const gives = won && !!this.way.numbers.stages[this.step + 1]?.power;
    const tally = this.tally(false);
    const texts = this.card(
      won ? 'عدّيت!' : ENDS[end],
      [
        ...(gives ? [{ icon: look.sign, text: host.trial ? look.lent : look.tried }] : []),
        ...(tally ? [tally] : []),
        home,
        ...(host.trial ? [] : ['بنبعت النتيجة…']),
      ],
      won ? 'كمّل' : 'الدهليز',
      host.trial ? { label: 'قول رأيك', go: () => void opinion() } : undefined,
      // The path is drawn from what the server said.
      () => void Promise.resolve(sent).then(() => (this.scene.isActive() ? this.prepare() : undefined)),
    );
    const told = host.trial ? null : texts.at(-1);
    void sent?.then((r) => told?.active && setKitText(told, endText(r)));
  }
}

/** What the server made of it, in one line. */
export function endText(r: CorridorEnd | string): string {
  if (typeof r === 'string') return r;
  const paid = prizeText(r.paid);
  if (r.result.won) return `${paid ? `كسبت ${paid}` : 'الطريق قدامك'}${r.chests ? '، ومعاهم صندوق' : ''}.`;
  return r.back ? 'الخسارة خدت محاولة واحدة بس.' : 'مكانك في الدهليز محفوظ.';
}
