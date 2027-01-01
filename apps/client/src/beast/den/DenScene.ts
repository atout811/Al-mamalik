/**
 * A bandits' den stormed in turns, seen from behind the army. The rules are the shared package's (`den.ts`); this file
 * is the film of them: the player's blows on a post, the men who run to answer them, their own blows, and the way from
 * place to place. Every turn is written down as an order: with those the server fights the same raid again.
 */
import Phaser from 'phaser';
import { soldiers } from '../../assault/words.ts';
import { arDigits } from '../../digits.ts';
import { loadPowers, POWER_ABOUT, POWER_NAME, powerIcon } from '../../powers/words.ts';
import type { SkillId } from '@mamalik/shared';
import { SKILL_SHOUT, skillIcon, skillList, loadSkills } from '../../skills/words.ts';
import { gameNow } from '../../season/gameClock.ts';
import { loadGameArt } from '../../ui/gameArt.ts';
import { COLORS, kitText, prepareKit, setKitText } from '../../ui/kit/index.ts';
import { play, prepare, setBattleMusic, setMusicPace } from '../../ui/sound.ts';
import { beastArt } from '../art.ts';
import { inCubic, linear } from '../turns/clock.ts';
import { SQUADS, type Grade, type Squad } from '../turns/duel.ts';
import { Effects, FX, FX_KEY, makeTextures } from '../turns/fx.ts';
import { Men } from '../turns/men.ts';
import { charge, healing, icon, type Body, type Lore, type Point } from '../turns/moves.ts';
import type { PadState } from '../turns/pad.ts';
import { near, Theatre, WIDTH } from '../turns/theatre.ts';
import { ACTS, NAMES } from '../turns/words.ts';
import { pots, spears, type Field } from './aim.ts';
import { melee, shoot, volley } from './blows.ts';
import { Called, GLOW } from './called.ts';
import { Camp, cutEmpty, foeArt, FOES, kindArt, KINDS } from './camp.ts';
import {
  advance,
  answer,
  blow,
  burnTick,
  burstAt,
  callPower,
  calls,
  DEN,
  endAttack,
  endRound,
  frontOf,
  HAND,
  judge,
  lockAfter,
  mayAct,
  nextAttacks,
  nurse,
  outcome,
  price,
  pelt,
  placeOf,
  post,
  reap,
  replay,
  standing,
  stands,
  suited,
  takeBlow,
  tend,
  through,
  thrown,
  total,
  troop,
  type Attack,
  type Blow,
  type End,
  type Order,
  type Part,
  type Place,
  type Raid,
  type Setup,
  type Spot,
  type Struck,
  type Troop,
} from './den.ts';
import type { DenFight } from './fight.ts';
import { ENDS, FALLS, HELP, PLACE_NAMES, SIGNS, SPENT } from './words.ts';

/** The painted picture of what a squad does. */
const ICONS: Record<Squad, string> = {
  sanad: 'shieldbearer',
  sakhr: 'halberdier',
  haddam: 'swordsman',
  barq: 'cavalry',
  balsam: 'hakim',
  shoela: 'sapper',
  watar: 'archer',
};
const GOOD = '#ffe27a';
const FAIR = '#ffffff';
const BAD = '#ff9a7a';
const FOE = '#ffb9a0';
const ROAD = { towers: 'road-open', pass: 'road-pass' } as const;
/** The painting is a little wider than the glass, so the camera has room. */
const PAINT = { w: 440, h: 660, ground: 0.47 };
const sum = (list: readonly number[]) => list.reduce((n, k) => n + k, 0);
type Guard = (blow: Blow, at: Point) => Promise<Grade>;

const LEARNED = 'den-learned';
/** With so little left of the server's time the player is told. */
const HURRY = 120_000;

export class DenScene extends Theatre implements Field {
  fight!: DenFight;
  /** What was done so far, as the server gets it. */
  protected orders: Order[] = [];
  raid!: Raid;
  men!: Men;
  fx!: Effects;
  camp!: Camp;
  /** What his power left on the place. */
  protected called!: Called;
  /** The power's button, while he chooses; and that he touched it. */
  private button: Phaser.GameObjects.Container | null = null;
  private calling = false;
  /** The post under attack, as the moves see it. */
  readonly rig: Body = {
    x: WIDTH / 2,
    y: 300,
    size: 1,
    strike: 0,
    tip: { x: 0, y: 0 },
    tipAt: () => ({ x: this.rig.x, y: this.rig.y }),
    toLocal: (p) => p,
    holds: (p) => {
      const v = this.camp.view(this.target ?? 'mid');
      return Math.abs(p.x - v.x) < 58 && p.y > v.y - v.high - 10 && p.y < v.y + 26;
    },
  };
  readonly says = {
    ridden: 'دهستهم!',
    lit: 'ولّعت فيهم!',
    moved: 'اتحركوا! اسبقهم',
    singed: 'النار مسكت',
    ahead: 'اسبق حركتهم وسيب',
  };
  readonly wild = false;
  target: Spot | null = null;
  protected marking = false;
  protected line = 300;
  protected backdrop: Phaser.GameObjects.Image[] = [];
  protected hud!: Phaser.GameObjects.Container;
  protected bar!: Phaser.GameObjects.Graphics;
  /** What each post still takes, on the sand before it. */
  protected lives!: Phaser.GameObjects.Graphics;
  protected marks!: Phaser.GameObjects.Graphics;
  protected names: Phaser.GameObjects.Text[] = [];
  protected tags!: Record<'raised' | 'second' | 'open' | 'flee' | 'flee2', Phaser.GameObjects.Text>;
  protected curtain!: Phaser.GameObjects.Rectangle;
  protected landed: ((at: Point) => void) | null = null;
  /** The squad whose turn it is. */
  protected acting = 0;
  protected stepped: Squad | null = null;
  protected slipped = false;
  /** Whom Balsam's hand has reached in this turn. */
  protected tended: number[] = [];
  /** Life of each post as its bar shows it. */
  protected shown: [number, number, number] = [1, 1, 1];
  protected evening = 0;
  protected gleam = 0;
  protected tries = 0;
  protected stats = { blows: 0, caught: 0, early: 0, late: 0, turns: 0 };

  /** He may give up and go home. */
  protected readonly homeward: boolean = true;
  /** The light of the day's end, and how much of it lies over the place from the start. */
  protected readonly late: readonly [number, number, number] = [0x72, 0x68, 0xa8];
  protected readonly gloom: number = 0;
  /** Said when the fight is won. */
  protected triumph: string = FALLS.chief;

  constructor(key = 'den') {
    super(key);
  }

  init(fight?: DenFight): void {
    if (fight?.setup) this.fight = fight;
  }

  preload(): void {
    this.load.image('turn-medal', beastArt('turns/medal'));
    this.load.image('turn-hand', beastArt('turns/hand'));
    this.load.image(FX_KEY, '/assets/v6/battle-fx.webp');
    for (const s of SQUADS)
      this.load
        .atlas(`v6c:${s}`, `/assets/v6/characters/${s}.webp`, `/assets/v6/characters/${s}.json`)
        .image(icon(s), `/assets/ui/painted/battle/skills/${ICONS[s]}.webp`);
    for (const p of ['road-open', 'road-pass', 'entry', 'yard'])
      this.load.image(`den-${p}`, beastArt(`den/${p}`));
    for (const k of KINDS)
      this.load.image(kindArt(k), beastArt(`den/${k}`)).image(kindArt(k, true), beastArt(`den/${k}-broken`));
    for (const f of FOES) {
      const cell = f === 'chief' || f === 'rider' ? 224 : 160;
      this.load.spritesheet(foeArt(f), beastArt(`den/${f}`), { frameWidth: cell, frameHeight: cell });
    }
    this.load.image('den-boulder', beastArt('den/boulder'));
    this.load.image('den-waterpot', beastArt('den/waterpot'));
    loadPowers(this);
    loadSkills(this);
    loadGameArt(this, { groups: ['ui'] });
  }

  create(): void {
    prepareKit(this);
    makeTextures(this);
    cutEmpty(this);
    const zoom = this.scale.width / WIDTH;
    this.h = this.scale.height / zoom;
    this.cameras.main.setOrigin(0, 0).setZoom(zoom).setBackgroundColor('#a86a38');
    const tall = Math.max(0, this.h - 640);
    this.front = this.h - 262 - Math.min(40, tall * 0.2);
    // The place slides down on a tall phone, so the army stands close to it.
    this.line = Math.min(this.front - 104, 262 + tall * 0.55);
    this.world = this.add.container(0, 0);
    this.stage();
    const low = this.add.container(0, 0);
    const campBox = this.add.container(0, 0);
    const menBox = this.add.container(0, 0);
    const high = this.add.container(0, 0);
    this.fx = new Effects(this, this.clock, high, low);
    this.lives = this.add.graphics();
    const deadBox = this.add.container(0, 0);
    this.world.add([low, campBox, this.lives, deadBox, menBox, high]);
    this.called = new Called(this, this.fx, this.clock, this.front, deadBox);
    this.men = new Men(this, menBox, low, this.fx, { w: WIDTH, front: this.front }, 0, true);
    this.camp = new Camp(this, campBox, low, this.fx, this.line);
    this.add.image(WIDTH / 2, this.h / 2, 'turn-edge').setDisplaySize(WIDTH * 1.5, this.h * 1.25);
    this.flash = this.add.rectangle(0, 0, WIDTH, this.h, 0xffffff).setOrigin(0).setAlpha(0);
    this.makeHud();
    this.curtain = this.add.rectangle(0, 0, WIDTH, this.h, 0x140a06).setOrigin(0).setAlpha(0);
    this.cam.y = this.h / 2;
    this.listen(zoom);
    this.recall();
    this.opened();
  }

  /** The page this fight begins with. */
  protected opened(): void {
    const { setup, seed, orders, title } = this.fight;
    this.meet(setup, seed, orders);
    const { raid } = this;
    const on = orders.length > 0;
    this.card(
      title,
      on
        ? [`وصلت لحد ${PLACE_NAMES[placeOf(raid)]}، ومعاك ${arDigits(total(raid))} جندي. اللي عملته محفوظ.`]
        : [
            { icon: icon('haddam'), text: 'اكسر أي نقطة وادخل منها، لحد ما توصل للزعيم.' },
            { icon: icon('watar'), text: 'قطاع الطرق بيتصرفوا على حسب اللي بتعمله.' },
            { icon: icon('sanad'), text: 'اللي يضرب من قريب يقف قدام. وقدامك لحد الغروب.' },
          ],
      on ? 'كمّل' : 'يلا',
    );
  }

  /** Both sides as they stand after these orders. */
  protected meet(setup: Setup, seed: number, orders: readonly Order[] = []): void {
    this.fight = { ...this.fight, setup, seed };
    this.orders = [...orders];
    this.raid = replay(setup, seed, orders);
    const { raid, men } = this;
    this.place();
    men.enlist(raid.troops.map((t) => ({ squad: t.squad, men: t.full })));
    for (const t of raid.troops)
      men.lay(t.id, t.full - t.men, (m) => ({
        x: 30 + m.nudge * (WIDTH - 60),
        y: this.front + 90 + m.nudge * 30,
      }));
    men.first = orders.length ? raid.lead : null;
    men.form(orders.length ? 520 : 150);
  }

  /** The hand is shown how only once on this phone. */
  protected recall(): void {
    try {
      const list = JSON.parse(localStorage.getItem(LEARNED) ?? '[]') as Lore[];
      for (const l of list) this.learned.add(l);
    } catch {
      /* Shown again then. */
    }
  }
  protected keepLearned(): void {
    try {
      localStorage.setItem(LEARNED, JSON.stringify([...this.learned]));
    } catch {
      /* Full or private. */
    }
  }

  /** The painting, with the same ground upside down under it for tall phones and the same sky over it. */
  protected stage(): void {
    const { w, h, ground } = PAINT;
    const top = this.line - h * ground;
    const x = WIDTH / 2;
    const make = (y: number, oy: number, flip: boolean) =>
      this.add.image(x, y, 'den-road-open').setOrigin(0.5, oy).setDisplaySize(w, h).setFlipY(flip);
    this.backdrop = [make(top + 1, 1, true), make(top + h - 1, 0, true), make(top, 0, false)];
    this.world.add(this.backdrop);
  }

  /** The place the army stands before now. */
  protected place(): void {
    const { raid } = this;
    const key = this.painting();
    for (const im of this.backdrop) im.setTexture(`den-${key}`).setDisplaySize(PAINT.w, PAINT.h);
    this.names.forEach((name, i) => {
      const p = raid.places[i];
      name.setVisible(!!p).setX(this.tabAt(i));
      if (p) setKitText(name, this.nameOf(p));
    });
    this.camp.build(raid);
    this.called.place(raid);
    this.shown = [1, 1, 1];
    this.target = null;
  }

  /** Which painting it is, and what the place is called. */
  protected painting(): string {
    const where = placeOf(this.raid);
    return where === 'road' ? ROAD[this.raid.shape.road] : where;
  }
  protected nameOf(p: Place): string {
    return PLACE_NAMES[p];
  }

  protected makeHud(): void {
    this.hud = this.add.container(0, 0);
    this.bar = this.add.graphics();
    this.marks = this.add.graphics();
    this.names = [0, 1, 2].map(() =>
      kitText(this, 0, 24, ' ', {
        size: 17,
        font: 'display',
        color: COLORS.cream,
        align: 'center',
      }),
    );
    this.hud.add([this.bar, ...this.names]).setAlpha(0);
    const tag = (words: string, color: string) =>
      kitText(this, 0, 0, words, { size: 17, font: 'display', color, align: 'center' }).setVisible(false);
    this.tags = {
      raised: tag('هيضربوا', COLORS.cream),
      second: tag('وراهم', COLORS.cream),
      open: tag('مكشوفين', '#2a1206'),
      flee: tag(' ', COLORS.cream),
      flee2: tag(' ', COLORS.cream),
    };
    this.makeRetreat(() => `هتخسر ${arDigits(soldiers(price(this.raid)))} في الطريق، والإقليم يفضل معاهم.`);
    this.makeGlass();
  }

  /* ---------------------------------------------------- for the moves */

  get home(): Point {
    const v = this.camp.view(this.target ?? 'mid');
    return { x: v.x, y: v.y - 50 };
  }
  get held(): boolean {
    return this.raid.open !== null;
  }
  get calls(): number {
    return calls(this.raid, troop(this.raid, this.acting).men);
  }
  get wounded(): number {
    return this.raid.wounded;
  }
  tend(_: Squad, unit: number): boolean {
    if (!tend(this.raid, unit)) return false;
    this.tended.push(unit);
    return true;
  }
  get bang(): number {
    return burstAt(this.raid);
  }
  partAt(p: Point): Part | null {
    return this.camp.partAt(post(this.raid, this.target ?? 'mid'), p);
  }
  /** The rules now, the arrows after. */
  async pelt(): Promise<number> {
    const { raid, camp, men, fx, clock, acting } = this;
    const gone = pelt(raid, acting);
    const left = troop(raid, acting).men;
    const crew = camp.foes.filter((f) => f.alive && f.role === 'men');
    const mine = men.of(acting);
    if (!crew.length || !mine.length) return left;
    const [some] = [...mine].sort((a, b) => a.nudge - b.nudge);
    const at = { x: some?.x ?? WIDTH / 2, y: some?.y ?? this.front };
    play('arrows');
    const shots = Math.min(12, 3 + Math.round(crew.length / 3));
    for (let i = 0; i < shots; i++) {
      const f = crew[Math.floor(Math.random() * crew.length)];
      if (f)
        void shoot(
          this,
          { x: f.x, y: f.y - f.z - 30 },
          { x: at.x + (Math.random() - 0.5) * 120, y: at.y - 6 + Math.random() * 30 },
          300 + Math.random() * 80,
          46,
          true,
          0xff8a6a,
        );
    }
    await clock.wait(340);
    if (gone) {
      play('arrowsHit');
      men.fell(acting, gone, at, 0.7);
      fx.word(near(at.x, 40), at.y - 30, `-${arDigits(gone)}`, BAD, 30, 800);
      this.boom(6, 0);
    }
    return left;
  }
  mark(): Point {
    return this.camp.aim(this.target ?? 'mid');
  }
  foot(): Point {
    const v = this.camp.view(this.target ?? 'mid');
    return { x: v.x, y: v.y + 30 };
  }
  lower(): Promise<void> {
    return Promise.resolve();
  }
  jar(much: number): void {
    if (this.target) this.camp.jolt(this.target, much);
  }
  stick(im: Phaser.GameObjects.Image): void {
    im.destroy();
  }

  /** The camera stays on the painting. */
  override look(x: number, y: number, zoom: number, ms: number): Promise<void> {
    const reach = PAINT.w / 2 - WIDTH / 2 / zoom;
    return super.look(Phaser.Math.Clamp(x, WIDTH / 2 - reach, WIDTH / 2 + reach), y, zoom, ms);
  }

  /** One order, written down; the server hears of it once all that follows from it is over. */
  protected note(o: Order): void {
    this.orders.push(o);
  }

  /** A blow timed by hand, or Balsam sent to the fallen: whom she reached is known after her turn. */
  land(squad: Squad, grades: readonly Grade[]): Struck {
    const { acting: id } = this;
    const at = this.target ?? 'mid';
    if (squad === 'balsam') {
      this.tended = [];
      return this.fall(squad, { do: 'heal', id, men: this.tended });
    }
    return this.fall(squad, { do: 'hit', id, at, grades: [...grades] });
  }
  cast(squad: 'sakhr' | 'shoela', part: Part | null, held: number): { hit: Struck; grade: Grade } {
    const { raid, acting: id } = this;
    const ms = Math.min(60_000, held);
    const { grade } = thrown(raid, squad, part, ms);
    const at = this.target ?? 'mid';
    const hit = this.fall(squad, { do: 'throw', id, at, part, ms, pelts: Math.min(40, raid.pelts) });
    return { hit, grade };
  }

  /** Something else happens to them on their way: true once it was shown and the order is given. */
  protected waylaid(_squad: Squad): Promise<boolean> {
    return Promise.resolve(false);
  }
  /** Why a squad is off, when it is not for want of men or wounded. */
  protected why(_t: Troop): string | null {
    return null;
  }
  /** What the blow does, and who has nothing to do now; a corridor has a word in both. */
  protected blow(order: Extract<Order, { id: number }>): Struck {
    return blow(this.raid, order);
  }
  protected idle(t: Troop): boolean {
    return !mayAct(this.raid, t);
  }
  /** The blow falls: the rules now, the picture when it arrives. */
  protected fall(squad: Squad, order: Extract<Order, { id: number }>): Struck {
    const { raid, men, acting } = this;
    const spot = this.target ?? 'mid';
    const { kind } = post(raid, spot);
    const before = men.ahead;
    const hit = this.blow(order);
    this.note(order);
    men.first = raid.lead;
    if (men.ahead !== before) this.stepped = men.front;
    if (hit.burst) {
      const mine = men.of(acting);
      const x = mine.reduce((n, m) => n + m.x, 0) / Math.max(1, mine.length);
      men.fell(acting, hit.burst, { x, y: this.front + 40 }, 1.2);
      this.fx.word(near(x, 130), this.front - 40, 'انفجرت في إيدهم!', BAD, 38, 1300);
    }
    this.hit = hit;
    this.landed = (at) => {
      const { fx, camp } = this;
      camp.jolt(spot, 1);
      camp.fell(spot, hit.kills, at);
      if (hit.spilt) {
        camp.empty(spot);
        const v = camp.view(spot);
        if (kind === 'gate') {
          play('fireTrap');
          for (let i = 0; i < 7; i++)
            fx.put(FX.blaze, v.x + (i - 3) * 20, v.y - 96 + Math.random() * 90, {
              size: 76,
              grow: 1.4,
              life: 760,
              vy: 40,
            });
          fx.word(v.x, v.y + 40, 'الزيت نزل عليهم!', GOOD, 34, 1500);
        } else {
          play('burst');
          fx.put(FX.rocks, v.x, v.y - 30, { size: 190, life: 700 });
          fx.dust(v.x, v.y, 12, 90, 70);
          fx.word(near(v.x, 128), v.y + 40, 'الصخر وقع عليهم!', GOOD, 34, 1500);
        }
      }
      if (hit.exposed) fx.word(near(at.x, 90), at.y + 56, 'كشفتهم!', GOOD, 32, 1200);
      if (hit.ambushed) {
        play('clash');
        for (const f of camp.of(spot)) f.back = 0;
        fx.word(near(at.x, 60), at.y + 58, 'كمين!', BAD, 44, 1300);
        men.fell(acting, hit.ambushed, at, 1);
      }
      if (hit.oiled) {
        play('fireTrap');
        for (let i = 0; i < 5; i++)
          fx.put(FX.blaze, at.x + (i - 2) * 26, at.y + 40, { size: 70, grow: 1.4, life: 620, vy: -20 });
        fx.word(near(at.x, 80), at.y + 84, 'زيت مغلي!', BAD, 34, 1300);
        men.fell(acting, hit.oiled, { x: at.x, y: at.y + 60 }, 0.9);
      }
      if (hit.shoved) {
        const v = camp.view(spot);
        play('breach');
        fx.ring(v.x, v.y, 330, 0xffd54a);
        fx.dust(v.x, v.y, 10, 110);
        this.knack('shove', { x: near(v.x + (v.x > WIDTH / 2 ? -110 : 110), 100), y: v.y - 10 });
      }
      if (hit.lit) fx.put(FX.burst, at.x, at.y, { size: 160, life: 420 });
      const weak = squad !== 'balsam' && DEN.suits[kind][squad] <= 0.35 && !hit.kills;
      const said = hit.awaited ? 'كانوا مستنيينه!' : weak ? 'مش بيأثر فيه' : null;
      if (said && !hit.exposed && !hit.ambushed) fx.word(near(at.x, 90), at.y + 56, said, FAIR, 26, 1200);
    };
    return hit;
  }
  protected hit: Struck | null = null;

  /** The number, and how good the hand was. */
  async hurt(
    damage: number,
    grade: Grade,
    word: string | null = null,
    at: Point = this.mark(),
  ): Promise<void> {
    this.landed?.(at);
    this.landed = null;
    const big = damage >= 42;
    this.boom(big ? 18 : 8, big ? 110 : 40, big ? 0.3 : 0);
    if (big) {
      this.fx.put(FX.burst, at.x, at.y, { size: 170, life: 380 });
      this.fx.sparks(at.x, at.y, 22);
      play('breach');
    }
    const color = grade === 'perfect' ? GOOD : FAIR;
    this.fx.word(at.x, at.y - 36, arDigits(damage), color, big ? 54 : 38, 1000);
    const praise = word ?? (grade === 'perfect' ? 'مظبوط!' : null);
    if (praise) this.fx.word(near(at.x, 70), at.y + 24, praise, grade === 'miss' ? BAD : color, 26, 900);
    await this.clock.wait(big ? 620 : 460);
  }

  /* ----------------------------------------------------------- frames */

  override update(_time: number, delta: number): void {
    const dt = this.clock.step(delta);
    const { raid, camp } = this;
    this.men.step(dt);
    const late = this.over_ ? 1 : Math.max(this.gloom, (0.75 * raid.turn) / raid.sunset);
    this.evening += (late ** 1.6 - this.evening) * Math.min(1, dt / 900);
    const part = (to: number) => Math.round(255 + (to - 255) * this.evening);
    const tint = Phaser.Display.Color.GetColor(part(this.late[0]), part(this.late[1]), part(this.late[2]));
    for (const im of this.backdrop) im.setTint(tint);
    for (const m of this.men.all) m.im.setTint(tint);
    camp.step(dt, (spot) => post(raid, spot).burn.turns > 0, tint);
    this.called.step(raid, camp, dt);
    this.gleam += dt;
    if (this.gleam > 850) {
      this.gleam = 0;
      camp.glint(raid);
    }
    this.fx.step(dt);
    this.film(delta);
    this.drawBar(delta);
    this.drawMarks();
    this.drawWarning();
    this.pad.step(delta);
    this.lesson.step(delta);
  }
  /** The sun is down. */
  protected over_ = false;

  protected tabAt(i: number): number {
    return WIDTH / 2 + ((this.raid.places.length - 1) / 2 - i) * 112;
  }

  /** The places of this den, and the day under them. */
  protected drawBar(delta: number): void {
    const { raid } = this;
    const g = this.bar.clear();
    raid.places.forEach((_, i) => {
      const x = this.tabAt(i);
      const now = i === raid.stage;
      const done = i < raid.stage;
      g.fillStyle(0x1b0f08, 0.85).fillRoundedRect(x - 50, 8, 100, 32, 10);
      g.fillStyle(done ? 0x1f7a52 : now ? 0xa32a20 : 0x5a4636, 1).fillRoundedRect(x - 47, 11, 94, 26, 8);
      if (now) g.lineStyle(2, 0xf2c14e, 1).strokeRoundedRect(x - 47, 11, 94, 26, 8);
      this.names[i]?.setAlpha(now || done ? 1 : 0.65);
    });
    // One mark for each turn left, and the sun on its way down.
    const { turn } = raid;
    const from = WIDTH - 46;
    const step = (from - 46) / raid.sunset;
    const y = 58;
    const last = raid.sunset - turn <= 3;
    for (const [r, color, a] of [
      [3.6, 0x2a1206, 0.75],
      [2.2, last ? 0xff8a5a : 0xffe9c0, 1],
    ] as const)
      for (let i = turn + 1; i <= raid.sunset; i++) g.fillStyle(color, a).fillCircle(from - i * step, y, r);
    const glow = last ? 1.5 * Math.sin(performance.now() / 160) : 0;
    g.fillStyle(0x2a1206, 0.8).fillCircle(from - turn * step, y, 10 + glow);
    g.fillStyle(last ? 0xff7a3a : 0xffc93a, 1).fillCircle(from - turn * step, y, 8 + glow);
    raid.posts.forEach((p, i) => {
      const real = Math.max(0, p.life / p.full);
      this.shown[i] = Math.max(real, (this.shown[i] ?? 1) - delta / 900);
    });
  }

  /** What each post still takes; while the player chooses, who will strike and whom he means to hit. */
  protected drawMarks(): void {
    const g = this.marks.clear();
    const l = this.lives.clear().setAlpha(this.hud.alpha);
    for (const t of Object.values(this.tags)) t.setVisible(false);
    const { raid, camp } = this;
    if (this.hud.alpha < 0.5) return;
    const beat = 0.5 + 0.5 * Math.sin(performance.now() / 180);
    raid.posts.forEach((p, i) => {
      if (!stands(p)) return;
      const v = camp.view(p.spot);
      const zoom = this.cam.zoom;
      const w = p.kind === 'chief' ? 104 : 74;
      const y0 = v.y + 40;
      l.fillStyle(0x1b0f08, 0.85).fillRoundedRect(v.x - w / 2 - 2, y0 - 2, w + 4, 12, 6);
      const part = (share: number, color: number) => {
        const len = w * share;
        if (len > 5) l.fillStyle(color, 1).fillRoundedRect(v.x + w / 2 - len, y0, len, 8, 4);
      };
      part(this.shown[i] ?? 1, 0xffe9c0);
      part(p.life / p.full, p.kind === 'chief' ? 0xd8362e : 0xe8963a);
      const top = this.onGlass({ x: v.x, y: v.y - v.high });
      if (this.marking && p.spot === this.target) {
        // Four corners round it.
        const [hw, hh] = [54 * zoom, (v.high * zoom) / 2 + 12];
        const cy = (top.y + this.onGlass({ x: 0, y: v.y }).y) / 2 + 6;
        const cx = Phaser.Math.Clamp(top.x, hw + 6, WIDTH - hw - 6);
        for (const [wide, tone] of [
          [8, 0x2a1206],
          [4, 0xffffff],
        ] as const)
          for (const sx of [-1, 1])
            for (const sy of [-1, 1]) {
              const [px, py] = [cx + sx * (hw + beat * 2), cy + sy * (hh + beat * 2)];
              g.lineStyle(wide, tone, 1).beginPath();
              g.moveTo(px - sx * 16, py)
                .lineTo(px, py)
                .lineTo(px, py - sy * 16)
                .strokePath();
            }
      }
      if (!this.marking) return;
      const say = (text: Phaser.GameObjects.Text, y: number, back: number, half: number) => {
        const mid = near(top.x, half + 6);
        g.fillStyle(0x2a1206, 0.9).fillRoundedRect(mid - half - 2, y - 14, half * 2 + 4, 28, 10);
        g.fillStyle(back, 1).fillRoundedRect(mid - half, y - 12, half * 2, 24, 8);
        text.setPosition(mid, y).setVisible(true);
      };
      const y = Math.max(92, top.y - 24);
      const turn = raid.raised.indexOf(p.spot);
      if (turn === 0) say(this.tags.raised, y, 0xb8301f, 38);
      else if (turn > 0) say(this.tags.second, y, 0x8a3a1f, 30);
      else if (p.spot === raid.open) say(this.tags.open, y, 0xffd257, 40);
      if (p.kind === 'pen' && raid.flee !== null) {
        const words = `الهرب بعد ${arDigits(raid.flee)}`;
        const flee = this.tags.flee.visible ? this.tags.flee2 : this.tags.flee;
        if (flee.text !== words) flee.setText(words);
        say(flee, y - (turn >= 0 || p.spot === raid.open ? 32 : 0), 0x5a3a8a, 48);
      }
    });
  }

  /* ------------------------------------------------------------ pages */

  protected prepare(): Promise<void> {
    return this.storm();
  }

  /* ------------------------------------------------------------ fight */

  protected async storm(): Promise<void> {
    this.tries += 1;
    this.over_ = false;
    this.target = this.landed = this.stepped = this.ring = null;
    this.slipped = false;
    this.stats = { blows: 0, caught: 0, early: 0, late: 0, turns: 0 };
    setMusicPace(1);
    setBattleMusic(true);
    // Fetched now, so the first blow is not silent.
    prepare([
      ...(['brace', 'hitHeavy', 'breach', 'shieldWall', 'aimed', 'draw', 'slash', 'arrows'] as const),
      ...(['arrowsHit', 'charge', 'stakes', 'burst', 'hit', 'clash', 'heal', 'sandPit'] as const),
      ...(['potThrow', 'potSmash', 'fireTrap', 'tap', 'horn'] as const),
    ]);
    play('horn');
    this.tweens.add({ targets: this.hud, alpha: 1, duration: 300 });
    this.fx.word(WIDTH / 2, this.front - 70, this.nameOf(placeOf(this.raid)), GOOD, 44, 1100);
    await this.clock.wait(900);
    while (!outcome(this.raid)) {
      if (this.raid.theirs) await this.theirTurn();
      else await this.myTurn();
      if (outcome(this.raid)) break;
      if (through(this.raid)) await this.march();
      this.check();
    }
    await this.finish(outcome(this.raid) ?? 'lost');
  }

  /** After his blow and what they did about it; and once both have struck. */
  protected between(): Promise<void> {
    return Promise.resolve();
  }
  protected closing(): Promise<void> {
    return Promise.resolve();
  }

  /** What the screen shows is what the server will find. */
  protected check(): void {
    const { setup, seed, save } = this.fight;
    const truth = replay(setup, seed, this.orders);
    if (JSON.stringify(truth) !== JSON.stringify(this.raid))
      console.error('den: the screen and the orders tell two stories', truth, this.raid);
    save?.(this.orders);
    this.keepLearned();
  }

  protected async myTurn(): Promise<void> {
    const { raid, men } = this;
    if (!this.sunNear()) this.banner(true, 'دورك', this.front - 40);
    this.stats.turns += 1;
    this.hit = null;
    const id = await this.choose();
    // His power alone may have opened the way.
    if (outcome(raid) || through(raid)) return;
    if (id === null) {
      raid.left = true;
      this.note({ do: 'leave' });
      return;
    }
    this.acting = id;
    men.acting = this.acting;
    const { squad } = troop(raid, this.acting);
    const spot = this.target ?? 'mid';
    this.rig.x = this.home.x;
    this.rig.y = this.camp.view(spot).y - 40;
    if (await this.waylaid(squad)) this.landed = null;
    else if (squad === 'watar') await volley(this);
    else if (squad === 'haddam' || squad === 'sanad') await melee(this, squad);
    else if (squad === 'sakhr') await spears(this);
    else if (squad === 'barq') await charge(this);
    else if (squad === 'shoela') await pots(this);
    else await healing(this);
    this.pad.hide();
    men.acting = null;
    const hit = this.hit as Struck | null;
    const back = hit ? sum(hit.raised) : 0;
    if (hit && back) {
      play('heal');
      hit.raised.forEach((n, id) => men.raise(id, n));
      this.fx.word(WIDTH / 2, this.front + 10, `رجع ${arDigits(back)}`, GOOD, 32);
    }
    if (squad !== 'balsam') await this.nursed();
    if (this.stepped)
      this.fx.word(WIDTH / 2, this.front + 22, `${NAMES[this.stepped]} وقف قدام`, '#8ffbea', 28, 1300);
    this.stepped = null;
    men.form(150);
    void this.wide(300);
    if (hit?.broken) await this.topple(spot);
    if (!outcome(raid) && !through(raid) && hit && squad !== 'balsam') await this.respond(spot, hit);
    if (!outcome(raid) && !through(raid)) await this.smoulder();
    if (!outcome(raid)) await this.rise();
    if (!outcome(raid) && !through(raid)) await this.between();
    if (outcome(raid) || through(raid)) return;
    if (!raid.stopped && nextAttacks(raid).length) {
      raid.theirs = true;
      return;
    }
    const words = raid.stopped ? 'ضربتهم اتلغت!' : 'محدش فاضي يضرب!';
    this.fx.word(WIDTH / 2, this.front - 60, words, GOOD, 38, 1000);
    if (raid.stopped) play('horn');
    await this.closing();
    endRound(raid);
    await this.clock.wait(700);
  }

  /** A post comes down. */
  protected async topple(spot: Spot): Promise<void> {
    const { camp, fx, clock } = this;
    const v = camp.view(spot);
    if (v.kind === 'chief') return;
    clock.scale = 0.45;
    play('burst');
    play('breach');
    this.boom(24, 130, 0.5);
    camp.wreck(spot);
    fx.put(FX.rocks, v.x, v.y - 40, { size: 210, life: 620 });
    fx.dust(v.x, v.y, 14, 110, 80);
    fx.word(near(v.x, 110), v.y - 96, FALLS[v.kind], GOOD, 38, 1200);
    await clock.wait(380);
    clock.scale = 1;
    await clock.wait(250);
  }

  /** What they do about the blow: seen as men who run. */
  protected async respond(spot: Spot, hit: Struck): Promise<void> {
    const { raid, camp, fx, clock } = this;
    const before = raid.tricked;
    const a = answer(raid, spot, hit);
    const say = (at: Spot, words: string) =>
      fx.word(near(camp.view(at).x, 90), camp.top(at) - 6, words, FOE, 28, 1500);
    if (raid.tricked > before && before === 0) {
      say(spot, 'ضحك علينا!');
      play('horn');
      await clock.wait(800);
    }
    if (!a) {
      camp.settle(raid, 150);
      if (!stands(post(raid, spot))) await clock.wait(700);
      return;
    }
    await clock.wait(150);
    say(
      a.to,
      a.kind === 'water'
        ? 'ميّه! طفّوا النار!'
        : a.kind === 'letBurn'
          ? 'سيبوها تولع!'
          : HELP[post(raid, a.to).kind],
    );
    play('horn');
    if (a.kind === 'letBurn') {
      camp.settle(raid, 150);
      await clock.wait(700);
      return;
    }
    await camp.go(a, raid, (ms) => clock.wait(ms));
    if (a.kind === 'water') {
      camp.pour();
      play('sandPit');
      await clock.wait(300);
    }
  }

  /** The fire takes its share before they move. */
  protected async smoulder(): Promise<void> {
    const { raid, camp, fx, clock } = this;
    for (const { spot, hit } of burnTick(raid)) {
      const at = camp.aim(spot);
      play('fireTrap');
      for (let i = 0; i < 4; i++)
        fx.put(FX.blaze, at.x + (i - 1.5) * 24, at.y + 20, { size: 66, grow: 1.3, life: 460, vy: -30 });
      camp.jolt(spot, 0.6);
      camp.fell(spot, 1, at, 0.6);
      fx.word(at.x, at.y - 30, arDigits(hit), '#ffb04a', 34, 800);
      await clock.wait(450);
      if (!stands(post(raid, spot))) {
        await this.topple(spot);
        if (placeOf(raid) === 'yard' && !outcome(raid)) camp.settle(raid, 150);
      }
    }
  }

  protected async nursed(): Promise<void> {
    const up = nurse(this.raid);
    const back = sum(up);
    if (!back) return;
    up.forEach((n, id) => this.men.raise(id, n));
    play('heal');
    this.fx.word(WIDTH / 2, this.front + 44, `بلسم قوّم ${arDigits(back)}`, '#9dffb0', 26, 900);
    await this.clock.wait(300);
  }

  /** The last turns before dark are called out, in place of whose turn it is. */
  protected sunNear(): boolean {
    const left = this.raid.sunset - this.raid.turn;
    if (left > 3) return false;
    const words = ['آخر دور قبل الغروب!', 'فاضل دورين على الغروب', `فاضل ${arDigits(3)} أدوار على الغروب`];
    this.fx.word(WIDTH / 2, this.front - 40, words[left - 1] ?? '', '#ffb04a', 30, 1500);
    return true;
  }

  /** Which squad; null: he goes home. His power may go first, and costs him no turn. */
  private async choose(): Promise<number | null> {
    for (;;) {
      const chosen = this.pick();
      this.offer(this.powerArt());
      const id = await chosen;
      this.button?.destroy();
      this.button = null;
      if (!this.calling) return id;
      this.calling = false;
      await this.callIt();
      if (outcome(this.raid) || through(this.raid)) return null;
    }
  }

  /** The picture on the button; null: there is none to call. */
  protected powerArt(): string | null {
    const { power, powerUsed } = this.raid;
    return power && !powerUsed ? powerIcon(power) : null;
  }
  /** It comes by itself: a touch only tells when. */
  protected patient(): boolean {
    return this.raid.power === 'reaper';
  }
  private offer(art: string | null): void {
    if (!art) return;
    const c = this.add.container(44, this.h - 232);
    const pic = this.add.image(0, 0, art).setDisplaySize(64, 64);
    const zone = this.add.zone(0, 0, 76, 76).setInteractive({ useHandCursor: true });
    zone.on('pointerdown', () => {
      if (this.button !== c || !this.cards) return;
      const { power } = this.raid;
      if (this.patient()) {
        play('tap');
        if (power) this.fx.word(WIDTH / 2, this.front - 64, POWER_ABOUT.den[power], GOOD, 19, 2400);
        return;
      }
      play('confirm');
      this.calling = true;
      this.fold();
      this.onPress = null;
      this.chosen?.(null);
    });
    c.add([pic, zone]).setScale(0.4);
    this.tweens.add({ targets: c, scale: 1, duration: 280, ease: 'Back.easeOut' });
    this.button = c;
  }
  /** Calls the choice off for the power. */
  private chosen: ((id: null) => void) | null = null;

  /** His power comes down where he has marked, or over his own men. */
  protected async callIt(): Promise<void> {
    const { raid, camp, fx, clock } = this;
    const { power } = raid;
    if (!power) return;
    const spot = power === 'dome' ? null : (this.target ?? 'mid');
    this.note({ do: 'power', at: spot });
    const v = spot ? camp.view(spot) : { x: WIDTH / 2, y: this.front };
    play(power === 'storm' ? 'storm' : power === 'dome' ? 'confirm' : 'horn');
    fx.ring(v.x, v.y, 260, GLOW[power], 480);
    fx.put(powerIcon(power), v.x, this.front - 90, { size: 54, grow: 1.3, life: 900, vy: -14 });
    fx.word(WIDTH / 2, this.front - 40, `${POWER_NAME[power]}!`, GOOD, 40, 1100);
    if (spot) void this.look(v.x, v.y - 10, 1.14, 300);
    await clock.wait(power === 'storm' ? 620 : 300);
    const { damage, kills } = callPower(raid, spot);
    if (power === 'storm' && spot) {
      const at = camp.aim(spot);
      play('burst');
      play('breach');
      this.called.bolt({ x: v.x, y: v.y + 4 });
      this.boom(22, 120, 0.5, 0xcfe4ff);
      camp.jolt(spot, 1);
      camp.fell(spot, kills, at, 1.2);
      fx.word(at.x, at.y - 36, arDigits(damage), GOOD, 50, 1000);
      await clock.wait(620);
      if (!stands(post(raid, spot))) await this.topple(spot);
    } else if (power === 'net' && spot) {
      play('stakes');
      this.boom(8, 30);
      fx.dust(v.x, v.y, 8, 90, 50);
      camp.settle(raid, 150);
      fx.word(near(v.x, 100), v.y + 62, 'اتشبكوا!', GOOD, 32, 1200);
    }
    await clock.wait(500);
    await this.wide(300);
    if (!outcome(raid) && !through(raid)) this.check();
  }

  /** The reaper: the dead of the first post that fell stand before his men. */
  private async rise(): Promise<void> {
    const n = reap(this.raid);
    if (!n) return;
    play('horn');
    play('heal');
    this.boom(8, 0, 0.3, GLOW.reaper);
    this.fx.ring(WIDTH / 2, this.front - 20, 360, GLOW.reaper, 620);
    this.fx.put(powerIcon('reaper'), WIDTH / 2, this.front - 96, {
      size: 54,
      grow: 1.3,
      life: 1100,
      vy: -14,
    });
    this.fx.word(WIDTH / 2, this.front - 46, `${arDigits(n)} قاموا معاك!`, '#9dffc4', 36, 1500);
    await this.clock.wait(1100);
  }

  /** His cards, and the post he means to hit. */
  private async pick(): Promise<number | null> {
    const { raid, camp } = this;
    const at = standing(raid).map((p) => p.spot);
    this.target = at.find((s) => s === this.target) ?? at.find((s) => s === raid.raised[0]) ?? at[0] ?? null;
    this.marking = true;
    this.onPress = (_, p) => {
      if (p.y > this.h - 190) return;
      const far = (s: Spot) => {
        const v = camp.view(s);
        const q = this.onGlass({ x: v.x, y: v.y - v.high / 2 });
        return Math.hypot(p.x - q.x, (p.y - q.y) * 0.6);
      };
      const [spot] = [...at].sort((a, b) => far(a) - far(b));
      if (!spot || spot === this.target || far(spot) > 72) return;
      this.target = spot;
      play('tap');
    };
    const left = (this.fight.closesAt ?? Infinity) - gameNow();
    const cards = this.deal(
      left < HURRY
        ? 'خلّص بسرعة: وقت المعركة قرّب يخلص'
        : at.length > 1
          ? 'دوس على المكان، واختار فرقة'
          : 'اختار فرقة',
      raid.troops.map((t) => {
        const { squad: s, men } = t;
        const alarm = raid.ready === s;
        const note =
          this.why(t) ?? (s === 'balsam' && raid.wounded < 1 ? 'مفيش جرحى' : alarm ? 'مستنيينه' : ACTS[s]);
        return { squad: s, men, note, alarm, off: this.idle(t) };
      }),
    );
    const off = new Promise<null>((done) => (this.chosen = done));
    const id = await Promise.race([this.homeward ? this.orHome(cards) : cards, off]);
    this.chosen = this.away = null;
    this.retreat?.setVisible(false);
    this.marking = false;
    return id;
  }

  /** On to the next place through the way that is open. */
  protected async march(): Promise<void> {
    const { raid, men, camp, clock, fx } = this;
    const open = raid.posts.find((p) => !stands(p))?.spot ?? 'mid';
    const { x, y } = camp.view(open);
    camp.scatter();
    men.cheer(men.standing());
    play('charge');
    await clock.wait(650);
    for (const m of men.standing()) {
      m.joy = 0;
      m.goal = { x: x + (m.x - WIDTH / 2) * 0.22, y: y + 16 + (m.y - this.front) * 0.5, speed: 210 };
    }
    men.play(men.standing(), 'walk');
    void this.look(x, y + 40, 1.45, 1100);
    await clock.wait(500);
    await clock.tween(600, (t) => this.curtain.setAlpha(t), linear);
    const back = advance(raid);
    this.place();
    for (const m of men.all) {
      if (!m.up) [m.x, m.y] = [30 + m.nudge * (WIDTH - 60), this.front + 90 + m.nudge * 30];
      else [m.x, m.y] = [m.x * 0.5 + 97, this.h + 20 + (m.y - this.front) * 0.4];
    }
    back.forEach((n, id) => men.raise(id, n));
    this.cam.zoom = 1.12;
    this.cam.x = WIDTH / 2;
    this.cam.y = this.h / 2 + 10;
    men.play(men.standing(), 'walk');
    men.form(250);
    void this.wide(900);
    void clock.tween(450, (t) => this.curtain.setAlpha(1 - t), linear);
    const place = placeOf(raid);
    fx.word(WIDTH / 2, this.front - 70, PLACE_NAMES[place], GOOD, 44, 1300);
    if (camp.chief) {
      camp.pose([camp.chief], 'laugh');
      play('horn');
      await clock.wait(500);
      setMusicPace(1.1);
    }
    await clock.wait(900);
    if (camp.chief) camp.pose([camp.chief], 'idle');
  }

  /* ------------------------------------------------------- their turn */

  protected async theirTurn(): Promise<void> {
    const { raid, fx } = this;
    const attacks = nextAttacks(raid);
    const grades: Grade[][] = [];
    this.banner(false, 'دورهم', 98);
    for (const [i, attack] of attacks.entries()) {
      if (i) {
        const { x } = this.camp.view(attack.spot);
        fx.word(near(x, 80), this.camp.top(attack.spot) - 6, 'لسه إحنا!', FOE, 30, 1000);
        play('horn');
      }
      grades.push(await this.onslaught(attack));
      if (outcome(raid)) break;
    }
    if (!outcome(raid)) await this.closing();
    endRound(raid);
    this.note({ do: 'guard', grades });
    await this.wide(280);
  }

  /** The blows of one post. */
  protected async onslaught(attack: Attack): Promise<Grade[]> {
    const { clock, raid, men, pad, camp, fx } = this;
    const start = clock.now;
    this.known.clear();
    /** Until the first blow of each kind is shown, a touch does nothing. */
    let early = !this.learned.has(attack.onset);
    const words = () => (raid.turn < 4 && this.tries === 1 ? 'دوس لما الدايرة تقفل' : '');
    pad.show(icon('sanad'), early ? 'استنى…' : words());
    const taps: { at: number; used: boolean }[] = [];
    let free = 0;
    let wasted = 0;
    const front = () => men.of(men.ahead);
    this.onPress = (at) => {
      if (early || at < free || !front().length) return;
      const mine = { at, used: false };
      taps.push(mine);
      free = at + HAND.guard.lock;
      men.play(front(), 'block', 1);
      play('shieldWall');
      void clock.wait(HAND.guard.up).then(() => {
        if (mine.used) return;
        wasted += 1;
        free = mine.at + lockAfter(wasted);
        men.play(front(), 'kneel');
        void clock.until(free).then(() =>
          men.play(
            front().filter((m) => m.clip === 'kneel'),
            'idle',
          ),
        );
      });
    };
    pad.watch = (): PadState => {
      if (early) return 'wait';
      if (clock.now < free || !front().length) return 'locked';
      return this.ring && this.ring.when - clock.now <= this.ring.gold ? 'go' : 'ready';
    };
    const grades: Grade[] = [];
    const guard: Guard = async (blow, at) => {
      const when = start + blow.at;
      if (early) {
        // A hair before it lands: the fight waits for the hand.
        await clock.until(when - 30);
        const spot = this.onGlass({ x: at.x, y: at.y - 14 });
        early = false;
        await this.teach(attack.onset, { ...spot, r: 74 }, 'دوس دلوقتي!', SIGNS[attack.onset], 'tap');
        pad.tell(words());
      }
      await clock.until(when);
      const best = () => {
        const met = taps
          .filter((t) => !t.used)
          .map((t) => ({ t, g: judge(t.at - when, raid.braced) }))
          .filter((x) => x.g !== 'miss');
        return met.find((x) => x.g === 'perfect') ?? met[0];
      };
      if (!best()) await clock.when(() => !!best() || clock.now >= when + HAND.guard.after);
      this.ring = null;
      const hit = best();
      const grade = hit?.g ?? 'miss';
      if (hit) {
        hit.t.used = true;
        wasted = 0;
        free = clock.now + HAND.guard.lockGood;
      }
      const soon = taps.some((t) => !t.used && t.at > when - 1300 && t.at < when);
      pad.flash(grade);
      this.impact(attack, grade, at, soon);
      grades.push(grade);
      this.stats.blows += 1;
      if (grade === 'miss') this.stats[soon ? 'early' : 'late'] += 1;
      if (grade === 'perfect') this.stats.caught += 1;
      return grade;
    };
    if (attack.onset === 'arrows') await this.arrows(attack, start, guard);
    else if (attack.onset === 'rocks') await this.rocks(attack, start, guard);
    else await this.sortie(attack, start, guard);
    this.onPress = null;
    pad.hide();
    const lead = frontOf(raid).squad;
    const open = endAttack(raid, attack, grades);
    await this.met(attack, open);
    if (outcome(raid)) return grades;
    men.play(
      front().filter((m) => m.clip === 'block' || m.clip === 'kneel'),
      'idle',
    );
    if (open) {
      fx.word(WIDTH / 2, this.line + 60, SPENT[attack.onset], GOOD, 36, 1100);
      men.cheer(men.standing());
      play('charge');
    } else if (!grades.includes('miss') && !suited(raid, attack.onset) && !this.slipped) {
      // Told once: the guard was good, the squad was not the one.
      this.slipped = true;
      fx.word(WIDTH / 2, this.front + 34, `${NAMES[lead]} مش أحسن واحد يصد دي`, FAIR, 26, 1500);
    }
    men.form(150);
    camp.settle(raid, 190);
    await clock.wait(450);
    return grades;
  }

  /** Their blow is over, and they still stand where it landed. `open`: they were held there. */
  protected met(_attack: Attack, _open: boolean): Promise<void> {
    return Promise.resolve();
  }

  /** Shown already in this attack. */
  private readonly known = new Set<SkillId>();
  /** What a soldier has learned did its work: its sign, and its name. */
  protected knack(id: SkillId, at: Point): void {
    const { fx } = this;
    fx.put(skillIcon(id), at.x, at.y - 44, { size: 74, grow: 1.15, life: 1200, vy: -12 });
    fx.word(at.x, at.y + 12, SKILL_SHOUT[id], GOOD, 28, 1300);
  }

  /** What a blow does where it lands, by how it was met. */
  protected impact(attack: Attack, grade: Grade, at: Point, early: boolean): void {
    const { men, fx, raid } = this;
    const told = raid.knacks.length;
    const lost = takeBlow(raid, attack, grade);
    const fallen = sum(lost);
    // Beside the thumb: where the blow lands, its own word is read.
    raid.knacks.slice(told).forEach((id, i) => {
      // Once for each post that strikes: the blows of one come close together.
      if (this.known.has(id)) return;
      this.known.add(id);
      this.knack(id, { x: i ? WIDTH - 92 : 92, y: this.h - 166 });
    });
    if (raid.domed) {
      play('brace');
      this.boom(9, 60, 0.2, GLOW.dome);
      fx.ring(at.x, at.y - 20, 300, GLOW.dome);
      fx.sparks(at.x, at.y - 20, 22, GLOW.dome);
      fx.word(near(at.x, 100), at.y - 86, 'القبة صدّتها!', GOOD, 36, 900);
      return;
    }
    if (grade === 'perfect') {
      men.play(men.of(men.ahead), 'block', 1);
      play('brace');
      play('hitHeavy');
      this.boom(16, 110, 0.4);
      fx.put(FX.star, at.x, at.y - 18, { size: 190, grow: 1.35, life: 300 });
      fx.sparks(at.x, at.y - 14, 26);
      fx.ring(at.x, at.y, 320, 0xfff2c0);
      fx.word(near(at.x, 100), at.y - 86, 'صدّة!', GOOD, 46, 800);
      men.shove(at, 70, 7);
    } else {
      const all = grade === 'miss';
      play(all ? 'breach' : 'brace');
      if (all) play('hitHeavy');
      this.boom(all ? 22 : 11, all ? 90 : 45, all ? 0.35 : 0, 0xff3a1a);
      fx.dust(at.x, at.y, all ? 10 : 5, 110);
      if (all) fx.put(FX.broken, at.x, at.y - 40, { size: 90, life: 520, vy: -90, spin: 3 });
      const word = !all ? 'نص صدّة' : early ? 'بدري!' : 'اتأخرت!';
      fx.word(near(at.x, 110), at.y - 92, word, all ? BAD : FAIR, all ? 40 : 30, 800);
      men.shove(at, 130, all ? 26 : 12);
    }
    lost.forEach((n, id) => men.fell(id, n, at, grade === 'miss' ? 1.1 : 0.7));
    if (fallen) fx.word(near(at.x + 84, 40), at.y - 26, `-${arDigits(fallen)}`, BAD, 32, 1000);
  }

  protected warnOf(blow: Blow, start: number, at: Point): void {
    const { perfectBefore, braced } = HAND.guard;
    this.ring = {
      at: { x: at.x, y: at.y - 14 },
      from: start + blow.at - blow.tell,
      when: start + blow.at,
      gold: perfectBefore + (this.raid.braced ? braced : 0),
    };
  }
  protected lane(): Point {
    return { x: WIDTH / 2 + (Math.floor(Math.random() * 3) - 1) * 92, y: this.front - 2 };
  }

  /** Two volleys. */
  protected async arrows(attack: Attack, start: number, guard: Guard): Promise<void> {
    const { camp, clock } = this;
    const crew = camp.of(attack.spot).filter((f) => f.role === 'men');
    void this.look(WIDTH / 2, this.h / 2 - 16, 1.05, 500);
    for (const blow of attack.blows) {
      const at = this.lane();
      const when = start + blow.at;
      camp.pose(crew, 'ready');
      play('draw');
      await clock.until(when - blow.tell);
      this.warnOf(blow, start, at);
      play('aimed');
      const flight = 460;
      const landed = guard(blow, at);
      await clock.until(when - flight);
      camp.pose(crew, 'strike');
      play('arrows');
      const n = Math.min(30, Math.max(8, crew.length * 3));
      for (let i = 0; i < n; i++) {
        const f = crew[i % crew.length];
        const from = f ? { x: f.x, y: f.y - f.z - 30 } : camp.aim(attack.spot);
        const to = { x: at.x + (Math.random() - 0.5) * 130, y: at.y - 6 + Math.random() * 46 };
        void clock
          .wait(Math.random() * 90)
          .then(() => shoot(this, from, to, flight - 60, 70, true, 0xff8a6a));
      }
      await landed;
      await clock.wait(120);
    }
    camp.pose(crew, 'idle');
  }

  /** A boulder comes down on them; sometimes they only pretend to let it go. */
  protected async rocks(attack: Attack, start: number, guard: Guard): Promise<void> {
    const { camp, clock, fx } = this;
    const [blow] = attack.blows;
    if (!blow) return;
    const crew = camp.of(attack.spot).filter((f) => f.role === 'men');
    const thrower = crew.find((f) => f.kind === 'brute') ?? crew[0];
    const at = this.lane();
    const from = thrower ? { x: thrower.x, y: thrower.y - thrower.z - 58 } : camp.aim(attack.spot);
    const im = new Phaser.GameObjects.Image(this, from.x, from.y, 'den-boulder').setDisplaySize(40, 40);
    // Whoever lifts one has it painted in his hands.
    const painted = thrower?.kind === 'brute';
    fx.box.add(im.setVisible(!painted));
    if (thrower) camp.pose([thrower], 'ready');
    play('stakes');
    void this.look(WIDTH / 2, this.h / 2 - 16, 1.05, 500);
    if (blow.feint !== undefined) {
      await clock.until(start + blow.feint);
      if (thrower) camp.pose([thrower], 'idle');
      play('draw');
      camp.jolt(attack.spot, 0.6);
      if (!this.learned.has('feint')) {
        this.learned.add('feint');
        fx.word(WIDTH / 2, this.line + 60, 'خدعة! استنى الدايرة', BAD, 34, 900);
      }
      await clock.wait(260);
      if (thrower) camp.pose([thrower], 'ready');
    }
    await clock.until(start + blow.at - blow.tell);
    this.warnOf(blow, start, at);
    if (thrower) camp.pose([thrower], 'strike');
    im.setVisible(true);
    play('sandPit');
    const landed = guard(blow, at);
    let puff = 0;
    await clock.tween(
      Math.max(20, start + blow.at - clock.now),
      (t) => {
        // Up, down on the slope, and on towards them.
        const hop =
          t < 0.45
            ? Math.sin((t / 0.45) * Math.PI) * 44
            : Math.abs(Math.sin(((t - 0.45) / 0.55) * Math.PI * 2)) * 16;
        const s = 40 + 40 * t;
        im.setDisplaySize(s, s).setPosition(
          from.x + (at.x - from.x) * t,
          from.y + (at.y - 20 - from.y) * t - hop,
        );
        im.setAngle(t * 640 * (at.x < from.x ? -1 : 1));
        if (t > 0.45 && clock.now > puff) {
          puff = clock.now + 60;
          fx.dust(im.x, im.y + s / 2, 2, 26, 32);
        }
      },
      inCubic,
    );
    const grade = await landed;
    im.destroy();
    fx.put(FX.rocks, at.x, at.y - 24, { size: grade === 'miss' ? 200 : 150, life: 480 });
    if (thrower) camp.pose([thrower], 'idle');
    await clock.wait(420);
  }

  /** They run out and at the line, their chief first if it is his post. */
  protected async sortie(attack: Attack, start: number, guard: Guard): Promise<void> {
    const { camp, clock, fx } = this;
    const [blow] = attack.blows;
    if (!blow) return;
    const { chief } = camp;
    const led = chief && camp.view(attack.spot).kind === 'chief';
    const crew = camp.of(attack.spot).filter((f) => f.role === 'men');
    const pack = [...(led ? [chief] : []), ...crew.slice(0, 11)];
    const at = { x: WIDTH / 2 + (camp.view(attack.spot).x - WIDTH / 2) * 0.35, y: this.front - 4 };
    const place = (reach: number, speed: number) =>
      pack.forEach((f, i) => {
        const k = led && i === 0 ? 0 : (i % 2 ? 1 : -1) * Math.ceil(i / 2 + (led ? 0 : 0.5));
        f.goal = { x: near(at.x + k * 25, 20), y: at.y - reach - (Math.abs(k) % 3) * 8, z: 0, speed };
      });
    void this.look(at.x, this.h / 2 - 10, 1.08, 600);
    camp.pose(pack, 'ready');
    play('horn');
    const sign = start + blow.at - blow.tell;
    await clock.until(sign - 700);
    // Out of the post, and a last stop before they jump.
    camp.pose(pack, 'idle');
    place(Math.min(78, (this.front - this.line) * 0.55), 130);
    play('charge');
    await clock.until(sign);
    this.warnOf(blow, start, at);
    camp.pose(pack, 'ready');
    for (const f of pack) fx.put(FX.spark, f.x, f.y - 40, { size: 40, life: 260, spin: 3, add: true });
    const landed = guard(blow, at);
    await clock.until(start + blow.at - 230);
    place(14, 420);
    await clock.until(start + blow.at - 40);
    camp.pose(pack, 'strike');
    play('clash');
    const grade = await landed;
    if (grade === 'perfect') {
      camp.pose(pack, 'hit');
      for (const f of pack) f.goal = { x: f.x, y: f.y - 46, z: 0, speed: 260 };
      await clock.wait(520);
    } else {
      for (const f of pack) fx.put(FX.slash, f.x, f.y - 24, { size: 54, life: 220, turn: 2.4 });
      await clock.wait(380);
    }
    camp.pose(pack, 'idle');
    if (led) chief.goal = { x: camp.view('mid').x, y: camp.view('mid').y, z: 0, speed: 190 };
  }

  /* --------------------------------------------------------------- end */

  protected async finish(end: End): Promise<void> {
    const { clock, men, camp, fx } = this;
    // Sent at once: he may close the game while he reads the result.
    const sent = this.fight.done?.(this.orders);
    this.keepLearned();
    this.marking = false;
    this.onPress = this.onLift = null;
    this.pad.hide();
    setMusicPace(0);
    const { chief } = camp;
    if (end === 'won') {
      const v = camp.view('mid');
      clock.scale = 0.4;
      void this.look(v.x, v.y + 10, 1.4, 260);
      this.boom(26, 180, 0.7);
      play('burst');
      fx.word(v.x, v.y - 110, this.triumph, GOOD, 46, 1300);
      if (chief) camp.pose([chief], 'hit');
      await clock.wait(420);
      clock.scale = 1;
      if (chief) camp.pose([chief], 'kneel');
      camp.scatter();
      await clock.wait(900);
      play('win');
      men.cheer(men.standing(), 60_000);
    } else if (end === 'fled') {
      const v = camp.view('mid');
      fx.word(v.x, v.y - 110, this.endName('fled'), BAD, 46, 1500);
      play('charge');
      const rider = camp.foes.find((f) => f.alive && f.kind === 'rider');
      if (chief) {
        chief.goal = { x: camp.view('right').x, y: v.y, z: 0, speed: 200 };
        await clock.wait(650);
        chief.fade = 0;
      }
      if (rider) {
        rider.held = false;
        rider.goal = { x: WIDTH + 90, y: v.y, z: 0, speed: 260 };
      }
      camp.scatter();
      await clock.wait(900);
    } else if (end === 'night') {
      this.over_ = true;
      await clock.wait(900);
      if (chief) camp.pose([chief], 'laugh');
    } else {
      play('lose');
      if (chief) camp.pose([chief], 'laugh');
      for (const m of men.standing())
        m.goal = { x: m.x + (Math.random() - 0.5) * 120, y: this.h + 90, speed: 170 + m.nudge * 80 };
      men.play(men.standing(), 'walk');
    }
    await this.wide(500);
    await clock.wait(900);
    setBattleMusic(false);
    setMusicPace(1);
    this.hud.setAlpha(0);
    this.result(end, sent);
  }

  protected endName(end: End): string {
    return ENDS[end];
  }

  /** In a few lines, how it ended. */
  protected facts(end: End): string[] {
    const { raid } = this;
    const won = end === 'won' || end === 'fled';
    const fell = price(raid);
    const home = total(raid) - fell;
    return [
      ...(end === 'won' ? ['الإقليم بقى بتاعك.'] : []),
      ...(end === 'fled' ? ['الإقليم بقى بتاعك، بس الزعيم نجا على ضهر حصان.'] : []),
      ...(won ? [] : [`وصلت لحد ${PLACE_NAMES[placeOf(raid)]}`]),
      `وقّعت ${arDigits(raid.felled)} من قطاع الطرق`,
      ...(raid.knacks.length ? [`سند: ${skillList(raid.knacks)}`] : []),
      ...(fell ? [`وانت راجع خسرت ${arDigits(soldiers(fell))}`] : []),
      home ? `${won ? 'فضل' : 'رجع'} معاك ${arDigits(home)} جندي من ${arDigits(raid.army)}` : 'محدش رجع',
    ];
  }

  protected result(end: End, sent: Promise<string> | undefined): void {
    const { back } = this.fight;
    const texts = this.card(
      ENDS[end],
      [...this.facts(end), 'بنبعت النتيجة…'],
      back.label,
      undefined,
      back.go,
    );
    const told = texts.at(-1);
    void sent?.then((text) => told?.active && setKitText(told, text));
  }
}
