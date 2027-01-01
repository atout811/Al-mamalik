/* eslint-disable @typescript-eslint/no-non-null-assertion -- squads are looked up by their own number. */
/** The assault on the screen: squads dropped one touch at a time, each one's skill, and what decided it. */
import Phaser from 'phaser';
import { arDigits } from '../digits.ts';
import { drawArena } from '../replayV6/arenaArt.ts';
import { RANKS_ATLAS_NAME } from '../replayV6/ranksCanvas.ts';
import { FEET, soldierFrameId, soldierTexture } from '../replayV6/soldierArt.ts';
import { gameNow } from '../season/gameClock.ts';
import { guideHand } from '../ui/kit/guideSpot.ts';
import { COLORS, kitPanel, kitText, setKitText } from '../ui/kit/index.ts';
import { play, prepare, setBattleMusic } from '../ui/sound.ts';
import { Clock, linear } from './clock.ts';
import { Effects, FX, FX_KEY } from './fx.ts';
import { Army } from './army.ts';
import {
  alive,
  centre,
  dropAt,
  FIELD,
  inner,
  menHome,
  menIn,
  menLeft,
  strays,
  menOf,
  mySquad,
  obey,
  POWER,
  preview,
  resume,
  start,
  step,
  TUNE,
  type Battle,
  type Event,
  type Kind,
  type Order,
  type Power,
  type Squad,
} from './engine.ts';
import type { Fight } from './fight.ts';
import { banner, Land } from './land.ts';
import { lessonStep, type LessonStep } from './lesson.ts';
import { loadAssault, readyAssault } from './load.ts';
import { plate } from './plate.ts';
import { POWER_ABOUT, POWER_NAME, POWER_SHORT, powerIcon } from '../powers/words.ts';
import { SKILL_SHOUT, skillIcon } from '../skills/words.ts';
import { ABOUT, facts, LAND_LINE, NAMES, SKILLS, soldiers } from './words.ts';

const W = 390;
const TOP = 66;
const FOOT = 132;
/** The painted sign of each skill, on the card of a squad that is in. */
const SIGN: Record<Kind, number> = {
  shieldbearer: FX.shield,
  swordsman: FX.smash,
  halberdier: FX.spears,
  cavalry: FX.wind,
  archer: FX.arrow,
  hakim: FX.heal,
  sapper: FX.flame,
};
const MINE = 0x35d0bd;
const THEIRS = 0xef5a43;
/** The light of each power, on the land and around its card. */
const GLOW = { storm: 0x9fc4ff, dome: 0x7dfff0, reaper: 0x8fe3b0, net: 0xffc27a } as const;

type Point = { x: number; y: number };

interface Card {
  readonly id: number;
  readonly kind: Kind;
  readonly ally: boolean;
  readonly box: Phaser.GameObjects.Container;
  readonly back: Phaser.GameObjects.Graphics;
  readonly face: Phaser.GameObjects.Image;
  readonly sign: Phaser.GameObjects.Image;
  readonly name: Phaser.GameObjects.Text;
  readonly x: number;
  look: string;
}

export class AssaultScene extends Phaser.Scene {
  battle: Battle | null = null;
  clock = new Clock();
  h = 0;
  private world!: Phaser.GameObjects.Container;
  private ground!: Phaser.GameObjects.Graphics;
  private glass!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private flags!: Phaser.GameObjects.Graphics;
  private fx!: Effects;
  private army: Army | null = null;
  private hint!: Phaser.GameObjects.Text;
  private counts!: { mine: Phaser.GameObjects.Text; theirs: Phaser.GameObjects.Text };
  private cards: Card[] = [];
  private land: Land | null = null;
  private fight!: Fight;
  /** What is still to be done, when it is watched. */
  private script: Order[] = [];
  /** What was done, as the server gets it. */
  private orders: Order[] = [];
  /** A second touch on the way home means it. */
  private leaving = 0;
  /** Until when a character's skill is being named. */
  private spoken = 0;
  /** The number of the squad that goes next, or the power that waits for a place. */
  picked: number | 'power' | null = null;
  private gift: {
    readonly x: number;
    readonly box: Phaser.GameObjects.Container;
    readonly back: Phaser.GameObjects.Graphics;
  } | null = null;
  /** Where the owner's power stands, until it is spent. */
  private sign: Phaser.GameObjects.Image | null = null;
  private wide = 60;
  /** The finger on the field, before it is lifted. */
  private aim: { p: Point; path: Point[]; at: Point; goal: string } | null = null;
  private late = 0;
  private heard = 0;
  private real = 0;
  private shake = 0;
  private over = false;
  private shotAt = new Map<number, number>();
  private stirred = new Set<number>();
  private said = { text: '', until: 0 };
  /** What Sanad asks for now, in the training battle, and the hand that shows it. */
  private asked: LessonStep | null = null;
  private finger: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('assault');
  }

  init(data: Partial<Fight>): void {
    if (data.setup) this.fight = data as Fight;
  }
  private get watched(): boolean {
    return this.fight.mode === 'watch';
  }

  preload(): void {
    loadAssault(this, this.fight.setup.terrain);
  }

  create(): void {
    readyAssault(this);
    const zoom = this.scale.width / W;
    this.h = this.scale.height / zoom;
    this.cameras.main.setOrigin(0, 0).setZoom(zoom).setBackgroundColor('#1c120b');
    this.clock = new Clock();
    this.battle = this.army = this.aim = this.land = this.gift = this.sign = this.asked = null;
    this.leaving = this.spoken = 0;
    this.picked = null;
    this.cards = [];
    this.late = this.heard = this.real = this.shake = 0;
    this.over = false;
    this.shotAt.clear();
    this.stirred.clear();
    this.said = { text: '', until: 0 };
    this.world = this.add.container(0, 0);
    const at = (p: Phaser.Input.Pointer): Point => ({ x: p.x / zoom, y: p.y / zoom });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => this.press(at(p)));
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => p.isDown && this.aim && this.point(at(p)));
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => this.release(at(p)));
    this.input.on('pointerupoutside', () => (this.aim = null));
    this.field();
  }

  /* ---------------------------------------------------------------- the land */

  px = (x: number, y: number): Point => ({
    x: (x / FIELD.wide) * W,
    y: this.h - FOOT - (y / FIELD.long) * (this.h - FOOT - TOP),
  });
  private back(p: Point): Point {
    return {
      x: (p.x / W) * FIELD.wide,
      y: ((this.h - FOOT - p.y) / (this.h - FOOT - TOP)) * FIELD.long,
    };
  }

  private field(): void {
    const { setup, seed, orders, known } = this.fight;
    const arena = drawArena(this, setup.terrain, -20, -20, W + 40, this.h + 40);
    if (arena) this.world.add(arena);
    this.script = this.watched ? [...orders] : [];
    this.orders = this.watched ? [] : [...orders];
    this.battle = this.watched ? start(setup, seed) : resume(setup, seed, orders);
    // What he did before he came back was seen and heard then.
    this.heard = this.battle.events.length;
    // He watches: a little faster than he would play.
    if (this.watched) this.clock.scale = 1.5;
    this.ground = this.add.graphics();
    const low = this.add.container(0, 0);
    const men = this.add.container(0, 0);
    const high = this.add.container(0, 0);
    this.fx = new Effects(this, this.clock, high, low);
    this.land = new Land(this, men, this.px);
    this.build();
    this.army = new Army(this, men, this.battle, this.px);
    // His own traps are no secret to him.
    if (known)
      for (const trap of this.battle.traps) {
        const p = this.px(trap.at.x, trap.at.y);
        const im = this.add.image(p.x, p.y, FX_KEY, String(FX.stakes)).setAlpha(0.45);
        im.setScale(46 / im.width);
        low.add(im);
      }
    this.signOf(this.battle.powers.theirs, low, known);
    this.flags = this.add.graphics();
    this.glass = this.add.graphics();
    this.world.add([this.ground, low, men, this.army.bars, this.flags, high, this.glass]);
    this.hud = this.add.graphics();
    const text = (x: number, color: string) =>
      kitText(this, x, 17, ' ', { size: 15, bold: true, color, align: 'center', stroke: '#1b0e06' });
    this.counts = { mine: text(W - 72, '#b8fff3'), theirs: text(W - 214, '#ffd0c4') };
    this.hint = kitText(this, W / 2, this.h - FOOT + 17, ' ', {
      size: 16,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#2a1206',
      width: W - 12,
    });
    plate(this, {
      x: 48,
      y: 27,
      w: 80,
      h: 34,
      label: this.watched || this.fight.mode === 'try' ? 'رجوع' : 'انسحب',
      color: 'grey',
      onTap: () => {
        if (this.over || !this.battle || this.battle.won !== null) return;
        if (this.fight.mode !== 'play') return this.fight.back.go();
        if (this.real > this.leaving) {
          this.leaving = this.real + 2500;
          const price = menIn(strays(this.battle));
          return this.say(arDigits(`لو انسحبت هتخسر ${soldiers(price)}. دوس تاني`), 2500);
        }
        this.give({ do: 'leave', t: this.battle.t });
        this.hear();
      },
    });
    this.deal();
    this.finger = this.fight.lesson ? guideHand(this, 1.3) : null;
    const theirs = setup.plan.power?.id;
    if (!this.orders.length && !this.watched)
      this.say(theirs ? `دفاعهم معاه قدرة: ${POWER_NAME[theirs]}` : LAND_LINE[setup.terrain], 5000);
    setBattleMusic(true);
    prepare([
      'horn',
      'charge',
      'hitHeavy',
      'arrows',
      'stakes',
      'burst',
      'breach',
      'clash',
      'win',
      'lose',
      'march',
      'confirm',
    ]);
  }

  /** The attacker sees where a storm or a dome waits for him; a net is a trap, and only its owner knows. */
  private signOf(p: Power | null, low: Phaser.GameObjects.Container, known: boolean): void {
    if (!p?.at || p.used || p.id === 'reaper' || (p.id === 'net' && !known)) return;
    const at = this.px(p.at.x, p.at.y);
    const up = p.id === 'dome' ? 64 : 0;
    this.sign = this.add.image(at.x + (up ? 40 : 0), at.y - up, powerIcon(p.id)).setDisplaySize(40, 40);
    low.add(this.sign);
  }

  /** What still stands; drawn again when something falls. */
  private build(): void {
    const b = this.battle!;
    this.land!.set({
      walls: b.walls.filter((w) => !w.down).map((w) => w.at),
      gate: b.gate.open ? null : b.gate.at,
      tower: b.plan.tower,
    });
  }

  /** The squads that wait, as cards under the thumb. The next one is always ready: one touch on the land sends it. */
  private deal(): void {
    const y = this.h - FOOT + 32;
    const { hand } = this.battle!;
    // A squad that is already in keeps its card: its skill is on it.
    const all = [
      ...this.battle!.squads.flatMap((s) => (s.card === null ? [] : [{ ...s, id: s.card }])),
      ...hand,
    ].sort((p, q) => p.id - q.id);
    const { mine } = this.battle!.powers;
    const cards = all.length + (mine ? 1 : 0);
    this.wide = Math.min(68, (W - 14) / cards);
    const w = this.wide;
    const side = (W - w * cards) / 2;
    all.forEach(({ id, kind, men, ally }, i) => {
      const x = W - side - w * (i + 0.5);
      const back = this.add.graphics();
      const key = soldierTexture(this, RANKS_ATLAS_NAME[kind], true);
      const face = this.add.image(0, 62, key ?? FX_KEY, soldierFrameId('se', 'idle', 0)).setOrigin(0.5, FEET);
      const size = kind === 'cavalry' ? 82 : 76;
      face.setDisplaySize(size, size);
      const name = kitText(this, 0, 77, ally ? 'حليف' : NAMES[kind], {
        size: 14,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#1b0e06',
      });
      const count = kitText(this, -w / 2 + 14, 11, arDigits(String(men)), {
        size: 13,
        bold: true,
        align: 'center',
        color: '#b8fff3',
        stroke: '#1b0e06',
      });
      const sign = this.add.image(0, 38, FX_KEY, String(SIGN[kind])).setVisible(false);
      sign.setScale(52 / sign.width);
      const box = this.add.container(x, y, [back, face, sign, name, count]);
      this.cards.push({ id, kind, ally, box, back, face, sign, name, x, look: '' });
    });
    if (mine) {
      const back = this.add.graphics();
      const face = this.add.image(0, 38, powerIcon(mine.id));
      face.setDisplaySize(Math.min(52, w - 6), Math.min(52, w - 6));
      const name = kitText(this, 0, 77, POWER_SHORT[mine.id], {
        size: w < 50 ? 12 : 14,
        bold: true,
        align: 'center',
        color: '#ffe27a',
        stroke: '#1b0e06',
      });
      const x = W - side - w * (all.length + 0.5);
      this.gift = { x, back, box: this.add.container(x, y, [back, face, name]) };
    }
    this.choose(hand[0]?.id ?? null);
  }

  private choose(id: number | 'power' | null): void {
    this.picked = id;
    this.drawCards();
    if (id === 'power') return;
    const kind = this.cards.find((c) => c.id === id)?.kind;
    if (kind && !this.watched && this.orders.length) this.say(`${NAMES[kind]}: ${ABOUT[kind]}`, 1e9);
  }

  /** A card is a squad that waits; once it is in, the same card is its one skill. */
  private drawCards(): void {
    const b = this.battle!;
    const w = this.wide - 5;
    const beat = 0.5 + 0.5 * Math.sin(this.real / 200);
    for (const c of this.cards) {
      const s = mySquad(b, c.id);
      const on = !s && c.id === this.picked;
      const look = !s ? (on ? 'picked' : 'waits') : !alive(s) ? 'gone' : s.used ? 'used' : 'ready';
      if (look !== 'ready' && look === c.look) continue;
      c.look = look;
      const fill = { picked: 0x17877e, waits: 0x4a3019, gone: 0x2a1a10, used: 0x2a1a10, ready: 0x8f2518 }[
        look
      ];
      const line = look === 'ready' ? 2 + 2.5 * beat : on ? 3.5 : 1.5;
      c.back
        .clear()
        .fillStyle(0x1b0e06, 1)
        .fillRoundedRect(-w / 2 - 2, -2, w + 4, 94, 11)
        .fillStyle(fill, 1)
        .fillRoundedRect(-w / 2, 0, w, 90, 9)
        .lineStyle(line, on || look === 'ready' ? 0xffe27a : 0xc9922e, 1)
        .strokeRoundedRect(-w / 2, 0, w, 90, 9);
      const out = look === 'ready';
      c.face.setVisible(!out);
      c.sign.setVisible(out);
      this.put(c.name, out ? SKILLS[c.kind].name : c.ally ? 'حليف' : NAMES[c.kind]);
      c.box.setAlpha(look === 'gone' ? 0.25 : look === 'used' ? 0.5 : 1).setY(this.h - FOOT + (on ? 28 : 34));
    }
  }

  private drawGift(): void {
    const { gift } = this;
    const mine = this.battle!.powers.mine;
    if (!gift || !mine) return;
    const w = this.wide - 5;
    const on = this.picked === 'power';
    const beat = 0.5 + 0.5 * Math.sin(this.real / 260);
    gift.back
      .clear()
      .fillStyle(0x1b0e06, 1)
      .fillRoundedRect(-w / 2 - 2, -2, w + 4, 94, 11)
      .fillStyle(on ? 0x17877e : 0x3a2452, 1)
      .fillRoundedRect(-w / 2, 0, w, 90, 9)
      .lineStyle(mine.used ? 1.5 : on ? 3.5 : 1.5 + 2 * beat, mine.used ? 0xc9922e : GLOW[mine.id], 1)
      .strokeRoundedRect(-w / 2, 0, w, 90, 9);
    gift.box.setAlpha(mine.used ? 0.4 : 1).setY(this.h - FOOT + (on ? 28 : 34));
  }

  /** His power: a touch takes it up, the next one on the land calls it there. The reaper comes by himself. */
  private takeUp(): void {
    const mine = this.battle!.powers.mine;
    if (!mine || mine.used) return;
    this.say(
      arDigits(`${POWER_NAME[mine.id]}: ${POWER_ABOUT.assault[mine.id]}`),
      mine.id === 'reaper' ? 3500 : 1e9,
    );
    if (mine.id === 'reaper') return;
    play('page');
    this.choose(this.picked === 'power' ? (this.battle!.hand[0]?.id ?? null) : 'power');
  }

  /** One order, done here and kept for the server. */
  private give(o: Order): boolean {
    if (!obey(this.battle!, o)) return false;
    this.orders.push(o);
    this.fight.save?.(this.orders);
    return true;
  }

  private fire({ id, kind }: Card): void {
    const b = this.battle!;
    const s = mySquad(b, id);
    if (!s || !alive(s) || s.used) return;
    if (!this.give({ do: 'skill', t: b.t, card: id })) {
      this.say(s.dazed > b.t ? `${NAMES[kind]} دايخ` : 'لسه مفيش حاجة قريبة منه', 1300);
      return;
    }
    this.say(`${NAMES[kind]}: ${SKILLS[kind].about}`, 2200);
    this.hear();
    this.drawCards();
  }

  /* ---------------------------------------------------------------- the finger */

  private press(p: Point): void {
    const b = this.battle;
    if (!b || this.over || b.won !== null || this.watched) return;
    if (p.y > this.h - FOOT + 24) {
      const card = this.cards.find((c) => Math.abs(c.x - p.x) < this.wide / 2);
      if (this.gift && Math.abs(this.gift.x - p.x) < this.wide / 2) this.takeUp();
      else if (card && b.hand.some((c) => c.id === card.id)) {
        play('page');
        this.choose(card.id);
      } else if (card) this.fire(card);
      return;
    }
    if (p.y < 50 || this.picked === null) return;
    this.point(p);
  }

  private point(p: Point): void {
    const b = this.battle!;
    const to = this.back(p);
    if (this.picked === 'power' && !this.over) {
      this.aim = { p, path: [], goal: 'power', at: to };
      return;
    }
    const next = b.hand.find((c) => c.id === this.picked);
    if (!next || this.over) return;
    const { path, goal, at } = preview(b, next.kind, to);
    this.aim = { p, path, goal, at: { x: at.x, y: at.y } };
  }

  private release(p: Point): void {
    const { aim } = this;
    this.aim = null;
    const b = this.battle;
    if (!aim || !b || this.over || this.picked === null) return;
    // Lifted over the cards: he changed his mind.
    if (p.y > this.h - FOOT + 24) return;
    const to = this.back(p);
    const cut = (n: number) => Math.round(n * 100) / 100;
    if (this.picked === 'power') {
      if (!this.give({ do: 'power', t: b.t, x: cut(to.x), y: cut(to.y) }))
        return this.say('نزّل فرقة الأول', 1800);
      this.hear();
      this.choose(b.hand[0]?.id ?? null);
      return;
    }
    if (!this.give({ do: 'drop', t: b.t, card: this.picked, x: cut(to.x), y: cut(to.y) })) return;
    this.army!.enlist();
    this.hear();
    this.choose(b.hand[0]?.id ?? null);
    if (!b.hand.length) this.say('كل فرقك نزلت. المهارات معاك', 2500);
  }

  /** The server does not wait for ever, even before the first squad. */
  private hurry(): string | null {
    const left = (this.fight.closesAt ?? Infinity) - gameNow() - TUNE.limit;
    return left < 120_000 ? 'ابدأ دلوقتي: وقت المعركة قرّب يخلص' : null;
  }

  private say(text: string, ms = 1800): void {
    this.said = { text, until: this.real + ms };
  }

  /* ---------------------------------------------------------------- every frame */

  override update(_time: number, delta: number): void {
    const b = this.battle;
    if (!b || !this.army) return;
    this.real += delta;
    this.asked =
      this.fight.lesson && b.won === null
        ? lessonStep(b, this.picked === 'power' ? null : this.picked)
        : null;
    this.clock.paused = this.asked?.waits === true;
    const dt = this.clock.step(delta);
    // The land waits until the first squad is in: he looks at it for as long as he likes.
    const begun = this.watched || b.squads.some((s) => s.mine);
    if (begun) {
      this.late += dt;
      while (this.late >= TUNE.stepMs) {
        this.late -= TUNE.stepMs;
        this.army.remember();
        while (this.script[0] && this.script[0].t <= b.t) {
          obey(b, this.script.shift()!);
          this.army.enlist();
        }
        step(b);
        this.hear();
      }
      this.blows();
      this.stir();
    }
    if (b.won === null && TUNE.limit - b.t < 20_000 && TUNE.limit - b.t > 19_000)
      this.say(arDigits('فاضل 20 ثانية'), 3000);
    if (this.aim) this.point(this.aim.p);
    this.army.draw(b.won === null ? this.late / TUNE.stepMs : 1, this.clock.now, dt);
    this.fx.step(dt);
    this.drawGround();
    this.drawPowers();
    this.drawFlags();
    this.drawAim();
    this.drawHud();
    this.drawCards();
    this.drawGift();
    this.drawFinger();
    this.shake = Math.max(0, this.shake - delta / 30);
    const jolt = () => (Math.random() - 0.5) * this.shake;
    this.world.setPosition(jolt(), jolt());
  }

  private drawGround(): void {
    const b = this.battle!;
    const g = this.ground.clear();
    const beat = 0.5 + 0.5 * Math.sin(this.real / 260);
    const flag = this.px(FIELD.flag.x, FIELD.flag.y);
    const scale = W / FIELD.wide;
    const color = b.won ? MINE : THEIRS;
    g.fillStyle(color, 0.16).fillEllipse(flag.x, flag.y, TUNE.near * 2 * scale, TUNE.near * 1.7 * scale);
    g.lineStyle(3, color, 0.8).strokeEllipse(flag.x, flag.y, TUNE.near * 2 * scale, TUNE.near * 1.7 * scale);
    // Skills that last, under those who use them.
    for (const s of b.squads) {
      if (!alive(s) || s.until <= b.t) continue;
      const at = this.army!.at.get(s.id)!;
      const r = s.kind === 'shieldbearer' ? TUNE.skill.shieldbearer.near * scale : 30;
      const c = s.kind === 'shieldbearer' ? 0x8ffbea : 0xffe27a;
      g.fillStyle(c, 0.2 + 0.12 * beat).fillEllipse(at.x, at.y, r * 2, r * 1.7);
      g.lineStyle(3, c, 0.95).strokeEllipse(at.x, at.y, r * 2, r * 1.7);
    }
    for (const f of b.fires) {
      const at = this.px(f.at.x, f.at.y);
      const r = TUNE.skill.sapper.wide * scale;
      g.fillStyle(0xff7a2a, 0.24 + 0.14 * beat).fillEllipse(at.x, at.y, r * 2, r * 1.7);
      g.lineStyle(2.5, 0xffb84a, 0.9).strokeEllipse(at.x, at.y, r * 2, r * 1.7);
    }
    // How far the tower shoots, and for whom.
    const tower = this.px(b.tower.at.x, b.tower.at.y);
    const tall = (this.h - FOOT - TOP) / FIELD.long;
    const reach = { w: TUNE.tower.range * scale, h: TUNE.tower.range * tall };
    g.fillStyle(b.tower.mine ? MINE : THEIRS, 0.08).fillEllipse(tower.x, tower.y, reach.w * 2, reach.h * 2);
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const c = a + 0.09;
      g.lineStyle(2.5, b.tower.mine ? MINE : THEIRS, 0.6).lineBetween(
        tower.x + Math.cos(a) * reach.w,
        tower.y + Math.sin(a) * reach.h,
        tower.x + Math.cos(c) * reach.w,
        tower.y + Math.sin(c) * reach.h,
      );
    }
    if (!b.hand.length || b.won !== null) return;
    const zone = (x1: number, y1: number, x2: number, y2: number) => {
      const p = this.px(x1, y2);
      const q = this.px(x2, y1);
      g.fillStyle(MINE, 0.13 + 0.09 * beat).fillRoundedRect(p.x, p.y, q.x - p.x, q.y - p.y, 12);
      g.lineStyle(2.5, 0x8ffbea, 0.65).strokeRoundedRect(p.x, p.y, q.x - p.x, q.y - p.y, 12);
    };
    const { drop: out } = FIELD;
    zone(3, out.from - 4, 97, out.to + 3);
    const z = inner(b);
    if (z) zone(Math.max(3, z.x1 - 4), z.y1 - 4, Math.min(97, z.x2 + 4), z.y2 + 3);
  }

  /** A circle of the land's own measure: the field is drawn longer or shorter than it is wide on every phone. */
  private oval(at: Point, wide: number): { x: number; y: number; w: number; h: number } {
    const p = this.px(at.x, at.y);
    return {
      ...p,
      w: (wide * 2 * W) / FIELD.wide,
      h: (wide * 2 * (this.h - FOOT - TOP)) / FIELD.long,
    };
  }
  private drawPowers(): void {
    const b = this.battle!;
    const g = this.ground;
    const beat = 0.5 + 0.5 * Math.sin(this.real / 170);
    for (const p of [b.powers.mine, b.powers.theirs]) {
      if (!p?.at || p.id === 'reaper') continue;
      const mine = p === b.powers.mine;
      const wide = p.id === 'dome' ? POWER.dome[mine ? 'attack' : 'defence'].wide : POWER[p.id].wide;
      const o = this.oval(p.at, wide);
      const c = GLOW[p.id];
      if (!p.on) {
        // The owner's still waits: the attacker sees how far it reaches.
        if (mine || p.used || !this.sign) continue;
        g.lineStyle(2.5, c, 0.45 + 0.3 * beat).strokeEllipse(o.x, o.y, o.w, o.h);
        continue;
      }
      if (p.id === 'dome') {
        g.fillStyle(c, 0.24 + 0.08 * beat).fillEllipse(o.x, o.y, o.w, o.h);
        g.fillStyle(0xffffff, 0.1).fillEllipse(o.x - o.w * 0.14, o.y - o.h * 0.16, o.w * 0.5, o.h * 0.42);
        // It flickers when it is about to go.
        const last = p.due - b.t < 900 ? 0.4 + 0.6 * Math.abs(Math.sin(this.real / 70)) : 1;
        g.lineStyle(5, c, 0.95 * last).strokeEllipse(o.x, o.y, o.w, o.h);
        continue;
      }
      const all = p.id === 'storm' ? POWER.storm.warn : POWER.net[mine ? 'attack' : 'defence'].warn;
      const k = Phaser.Math.Clamp(1 - (p.due - b.t) / Math.max(1, all), 0, 1);
      g.fillStyle(c, 0.16 + 0.2 * beat).fillEllipse(o.x, o.y, o.w, o.h);
      g.fillStyle(c, 0.3).fillEllipse(o.x, o.y, o.w * k, o.h * k);
      g.lineStyle(4, c, 0.95).strokeEllipse(o.x, o.y, o.w, o.h);
    }
  }

  /** Whose each thing is, and how much of it is taken. */
  private drawFlags(): void {
    const b = this.battle!;
    const g = this.flags.clear();
    const now = this.real;
    const flag = this.px(FIELD.flag.x, FIELD.flag.y);
    banner(g, flag.x - 6, flag.y + 4, 24, b.won ? MINE : THEIRS, now);
    const tower = this.px(b.tower.at.x, b.tower.at.y);
    banner(g, tower.x, tower.y - 66, 11, b.tower.mine ? MINE : THEIRS, now);
    const part = (x: number, y: number, k: number) => {
      if (k <= 0 || k >= 1) return;
      g.lineStyle(9, 0x1b0e06, 0.85).strokeCircle(x, y, 17);
      g.lineStyle(6, 0xffe27a, 1).beginPath();
      g.arc(x, y, 17, -Math.PI / 2, -Math.PI / 2 + k * Math.PI * 2).strokePath();
    };
    for (const w of [...b.walls, { at: b.gate.at, hold: b.gate.hold, down: b.gate.open }]) {
      if (w.at === null || w.down) continue;
      const p = this.px(centre(w.at).x, centre(w.at).y);
      part(p.x, p.y - 14, w.hold / (w.at === b.gate.at ? TUNE.take.gate : TUNE.take.wall));
    }
    if (!b.tower.mine) part(tower.x, tower.y - 40, b.tower.hold / TUNE.take.tower);
    if (!b.won) part(flag.x, flag.y - 24, b.flag.hold / TUNE.take.flag);
  }

  private drawAim(): void {
    const g = this.glass.clear();
    const { aim } = this;
    const b = this.battle!;
    if (!aim || this.picked === null) return;
    if (this.picked === 'power') {
      const mine = b.powers.mine;
      if (!mine || mine.id === 'reaper') return;
      const o = this.oval(aim.at, mine.id === 'dome' ? POWER.dome.attack.wide : POWER[mine.id].wide);
      const c = GLOW[mine.id];
      g.fillStyle(c, 0.28).fillEllipse(o.x, o.y, o.w, o.h);
      g.lineStyle(7, 0x2a1206, 1).strokeEllipse(o.x, o.y, o.w, o.h);
      g.lineStyle(3.5, c, 1).strokeEllipse(o.x, o.y, o.w, o.h);
      return;
    }
    const from = dropAt(b, this.back(aim.p));
    const a = this.px(from.x, from.y);
    g.fillStyle(MINE, 0.4).fillEllipse(a.x, a.y, 62, 34);
    g.lineStyle(3, 0xffe27a, 1).strokeEllipse(a.x, a.y, 62, 34);
    // Dots that run along the way it will walk.
    const dots = aim.path.map((p) => this.px(p.x, p.y));
    let gone = 12 - ((this.real / 26) % 13);
    for (let i = 1; i < dots.length; i++) {
      const p = dots[i - 1]!;
      const q = dots[i]!;
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      while (gone < d) {
        const k = gone / d;
        const at = { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
        g.fillStyle(0x2a1206, 0.8).fillCircle(at.x, at.y, 5);
        g.fillStyle(0xffe27a, 1).fillCircle(at.x, at.y, 3.4);
        gone += 13;
      }
      gone -= d;
    }
    const end = this.px(aim.at.x, aim.at.y);
    const r = 25 + 3 * Math.sin(this.real / 110);
    for (const [w, c] of [
      [7, 0x2a1206],
      [3.5, 0xffe27a],
    ] as const) {
      g.lineStyle(w, c, 1).strokeEllipse(end.x, end.y - 6, r * 2, r * 1.5);
      for (let i = 0; i < 4; i++) {
        const t = (i * Math.PI) / 2 + Math.PI / 4;
        g.lineBetween(
          end.x + Math.cos(t) * r * 0.8,
          end.y - 6 + Math.sin(t) * r * 0.6,
          end.x + Math.cos(t) * r * 1.3,
          end.y - 6 + Math.sin(t) * r,
        );
      }
    }
  }

  /** The hand of the training battle, where the next touch goes. */
  private drawFinger(): void {
    const { finger, asked } = this;
    if (!finger) return;
    const at = asked?.at ?? null;
    finger.setVisible(at !== null && !this.aim);
    if (at === null) return;
    const card = this.cards.find((c) => c.id === at);
    const p = card
      ? { x: card.x, y: this.h - FOOT + 60 }
      : this.px(FIELD.wide / 2, (FIELD.drop.from + FIELD.drop.to) / 2);
    finger.setPosition(p.x, p.y + 5 * Math.sin(this.real / 160));
  }

  private put(t: Phaser.GameObjects.Text, words: string): void {
    if (t.getData('words') === words) return;
    t.setData('words', words);
    setKitText(t, words);
  }

  private drawHud(): void {
    const b = this.battle!;
    const theirs = b.squads.filter((s) => !s.mine).reduce((n, s) => n + menOf(s), 0);
    const g = this.hud.clear();
    g.fillStyle(0x1b0e06, 0.72).fillRect(0, 0, W, 50);
    g.fillStyle(0x1b0e06, 0.82).fillRect(0, this.h - FOOT, W, FOOT);
    g.fillStyle(0xc9922e, 1).fillRect(0, this.h - FOOT - 1, W, 2.5);
    const bar = (x: number, w: number, k: number, color: number) => {
      g.fillStyle(0x1b0e06, 1).fillRoundedRect(x - 2, 31, w + 4, 11, 5);
      if (k > 0) g.fillStyle(color, 1).fillRoundedRect(x + w * (1 - k), 33, Math.max(6, w * k), 7, 3.5);
    };
    const all = b.men.mine;
    bar(W - 136, 128, menHome(b) / all, MINE);
    bar(W - 278, 128, theirs / b.men.theirs, THEIRS);
    this.put(this.counts.mine, arDigits(`${this.fight.owner ? 'المهاجم' : 'جيشك'} ${menHome(b)}`));
    this.put(this.counts.theirs, arDigits(`${this.fight.owner ? 'حراسك' : 'الحراس'} ${theirs}`));
    this.put(
      this.hint,
      this.watched
        ? this.fight.title
        : this.asked
          ? this.asked.text
          : this.real < this.said.until
            ? this.said.text
            : b.squads.some((s) => s.mine)
              ? ' '
              : (this.hurry() ?? 'حط صباعك على الأرض شوف هتمشي فين، وارفعه تنزل'),
    );
  }

  /* ---------------------------------------------------------------- what happens is seen and heard */

  private hear(): void {
    const b = this.battle!;
    for (; this.heard < b.events.length; this.heard++) this.show(b.events[this.heard]!);
  }

  private jolt(n: number): void {
    this.shake = n;
    this.clock.freeze(n * 5);
  }

  private show(e: Event): void {
    const { fx } = this;
    const b = this.battle!;
    const p = this.px(e.x, e.y);
    const word = (text: string, good: boolean, size = 26, dy = 62) =>
      fx.word(
        Phaser.Math.Clamp(p.x, 104, W - 104),
        Math.max(TOP + 20, p.y - dy),
        text,
        good ? '#ffe27a' : '#ff8a6a',
        size,
        1300,
      );
    switch (e.what) {
      case 'drop':
        play('march');
        fx.ring(p.x, p.y, 130, 0x8ffbea, 340);
        fx.dust(p.x, p.y + 6, 7, 60, 30);
        break;
      case 'gate':
        play('breach');
        this.jolt(12);
        this.build();
        fx.put(FX.splinters, p.x, p.y - 8, { size: 96, grow: 1.4, life: 700 });
        fx.dust(p.x, p.y, 9, 90, 40);
        word(this.fight.owner ? 'البوابة وقعت!' : 'البوابة معاك!', !this.fight.owner, 28);
        if (!this.watched && b.hand.length) this.say('تقدر تنزّل فرقك من جوه البوابة', 3500);
        break;
      case 'wall':
        play('breach');
        this.jolt(9);
        this.build();
        fx.put(FX.splinters, p.x, p.y - 8, { size: 78, grow: 1.4, life: 620 });
        fx.put(FX.rocks, p.x, p.y, { size: 46, grow: 1.2, life: 700 });
        fx.dust(p.x, p.y, 7, 70, 36);
        break;
      case 'skill':
        this.showSkill(b.squads[e.squad!]!, p);
        break;
      case 'tower':
        play('confirm');
        this.jolt(8);
        fx.ring(p.x, p.y - 20, 200, MINE, 500, 1);
        fx.sparks(p.x, p.y - 70, 20, 0x8ffbea);
        word(this.fight.owner ? 'خد برجك!' : 'البرج معاك!', !this.fight.owner, 28, 96);
        break;
      case 'trap': {
        play('stakes');
        this.jolt(13);
        const im = this.add.image(p.x, p.y, FX_KEY, String(FX.stakes));
        im.setScale(64 / im.width);
        fx.low.add(im);
        fx.put(FX.splinters, p.x, p.y - 6, { size: 88, grow: 1.3, life: 600 });
        word('فخ!', this.fight.owner, 34);
        break;
      }
      case 'pot': {
        const from = this.army!.at.get(e.by!) ?? p;
        this.fly(FX.pot, { x: from.x, y: from.y - 20 }, p, 340, 46, 22, () => {
          play('burst');
          for (let i = 0; i < 5; i++)
            fx.put(
              i % 2 ? FX.flame : FX.blaze,
              p.x + (Math.random() - 0.5) * 62,
              p.y + (Math.random() - 0.5) * 40,
              {
                size: 26 + Math.random() * 18,
                life: 460 + Math.random() * 380,
                vy: -14,
              },
            );
        });
        break;
      }
      case 'arrow': {
        const to = this.army!.at.get(e.squad!);
        if (!to) break;
        for (let i = 0; i < 2; i++)
          this.fly(
            e.mine ? FX.arrow : FX.redArrow,
            { x: p.x + (i - 0.5) * 10, y: p.y - 66 },
            { x: to.x + (Math.random() - 0.5) * 24, y: to.y - 12 },
            260,
            14,
            24,
          );
        break;
      }
      case 'charge':
        play('hitHeavy');
        this.jolt(e.mine ? 7 : 9);
        fx.put(FX.burst, p.x, p.y - 10, { size: 76, grow: 1.4, life: 360 });
        fx.dust(p.x, p.y, 6, 64, 30);
        word(
          e.mine === this.fight.owner ? 'خيلهم دخلت فيك!' : 'برق دخل فيهم!',
          e.mine !== this.fight.owner,
          24,
        );
        break;
      case 'spears':
        play('stakes');
        this.jolt(8);
        fx.put(FX.spears, p.x, p.y - 12, { size: 78, grow: 1.2, life: 600 });
        word(e.mine === this.fight.owner ? 'صخر وقّفهم!' : 'دخل في رماحهم!', e.mine === this.fight.owner, 24);
        break;
      case 'power':
        this.showCall(e, p);
        break;
      case 'knack':
        void this.clock.wait(this.turnOf()).then(() => this.over || this.showKnack(e, p));
        break;
      case 'struck':
        this.showStruck(e, p);
        break;
      case 'rise':
        play('horn');
        this.army!.enlist();
        fx.ring(p.x, p.y, 170, GLOW.reaper, 620);
        fx.dust(p.x, p.y, 9, 70, 40);
        fx.sparks(p.x, p.y - 20, 22, GLOW.reaper);
        word(
          e.mine === this.fight.owner ? 'وقعوا وقاموا عليك!' : 'وقعوا وقاموا معاك!',
          e.mine !== this.fight.owner,
          26,
        );
        break;
      case 'fell':
        play('clash');
        break;
      case 'end':
        this.finished();
        break;
    }
  }

  private showCall(e: Event, p: Point): void {
    const id = e.power!;
    this.sign?.setVisible(this.sign.visible && !!e.mine);
    const good = e.mine !== this.fight.owner;
    play(id === 'dome' ? 'confirm' : 'horn');
    this.fx.ring(p.x, p.y, 260, GLOW[id], 480);
    this.fx.put(powerIcon(id), p.x, p.y - 74, { size: 46, grow: 1.3, life: 900, vy: -14 });
    this.fx.word(
      Phaser.Math.Clamp(p.x, 104, W - 104),
      Math.max(TOP + 20, p.y - 112),
      `${POWER_NAME[id]}!`,
      good ? '#ffe27a' : '#ff8a6a',
      26,
      1200,
    );
  }

  /** Two that work at the same moment are seen one after the other. */
  private turnOf(): number {
    const at = Math.max(this.clock.now, this.spoken);
    this.spoken = at + 850;
    return at - this.clock.now;
  }

  /** What a character has learned did its work: its sign over him, and what it did around him. */
  private showKnack(e: Event, from: Point): void {
    const { fx } = this;
    const id = e.knack!;
    const p = this.army!.at.get(e.squad!) ?? from;
    const good = e.mine !== this.fight.owner;
    const light = { cover: 0x8ffbea, stop: 0xfff2c0, shove: 0xffd54a, banner: 0xfff0d0 }[id];
    const high = Math.max(TOP + 20, p.y - 112);
    fx.put(skillIcon(id), p.x, high + 42, { size: 44, grow: 1.2, life: 1000, vy: -34 });
    fx.ring(p.x, p.y, { cover: 170, stop: 130, shove: 230, banner: 120 }[id], light, 460);
    fx.word(
      Phaser.Math.Clamp(p.x, 104, W - 104),
      high,
      SKILL_SHOUT[id],
      good ? '#ffe27a' : '#ff8a6a',
      22,
      1100,
    );
    if (id === 'cover') {
      for (let i = 0; i < 4; i++)
        fx.put(FX.snapped, p.x + (i - 1.5) * 20, p.y - 34, {
          size: 24,
          life: 620,
          vx: (i - 1.5) * 50,
          vy: -50,
          fall: 300,
          spin: (i - 1.5) * 3,
        });
      return;
    }
    if (id === 'banner') {
      fx.put('turn-glow', p.x, p.y - 12, { size: 130, life: 620, tint: light, add: true });
      return;
    }
    play(id === 'stop' ? 'hitHeavy' : 'breach');
    this.jolt(id === 'stop' ? 8 : 10);
    fx.put(FX.star, p.x, p.y - 20, { size: 84, grow: 1.4, life: 320 });
    fx.dust(p.x, p.y, 9, id === 'stop' ? 60 : 110, 34);
  }

  private showStruck(e: Event, p: Point): void {
    const { fx } = this;
    const id = e.power!;
    const o = this.oval({ x: e.x, y: e.y }, POWER[id === 'net' ? 'net' : 'storm'].wide);
    if (id === 'net') {
      play('stakes');
      this.jolt(6);
      this.web(o);
      fx.dust(p.x, p.y, 7, 60, 34);
      return;
    }
    play('burst');
    play('breach');
    this.jolt(14);
    this.bolt(p);
    fx.put('turn-glow', p.x, p.y - 8, { size: 260, life: 420, tint: GLOW.storm, add: true });
    fx.put(FX.scorch, p.x, p.y, { size: 120, life: 2600, grow: 1, alpha: 0.75, squash: 0.6 }, fx.low);
    fx.ring(p.x, p.y, 330, 0xbfe0ff);
    fx.sparks(p.x, p.y - 10, 30, 0xbfe0ff);
  }

  /** From the top of the sky to where it was called. */
  private bolt(p: Point): void {
    const g = this.add.graphics();
    this.fx.box.add(g);
    const path = Array.from({ length: 9 }, (_, i) => ({
      x: p.x + (i < 8 ? (Math.random() - 0.5) * 46 : 0),
      y: TOP - 20 + ((p.y - TOP + 20) * i) / 8,
    })) as Phaser.Math.Vector2[];
    for (const [w, color, much] of [
      [24, 0x3f6cff, 0.35],
      [11, 0x9ccaff, 0.8],
      [5, 0xffffff, 1],
    ] as const)
      g.lineStyle(w, color, much).strokePoints(path);
    void this.clock
      .tween(320, (t) => g.setAlpha(t < 0.2 ? 1 : t < 0.32 ? 0.3 : 1 - (t - 0.32) / 0.68), linear)
      .then(() => g.destroy());
  }

  /** The net lies over them for a while. */
  private web(o: { x: number; y: number; w: number; h: number }): void {
    const g = this.add.graphics().setPosition(o.x, o.y);
    this.fx.box.add(g);
    const line = (w: number, c: number) => {
      g.lineStyle(w, c, 0.9);
      for (const k of [1, 0.68, 0.36]) g.strokeEllipse(0, 0, o.w * k, o.h * k);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 6;
        const [x, y] = [(Math.cos(a) * o.w) / 2, (Math.sin(a) * o.h) / 2];
        g.lineBetween(-x, -y, x, y);
      }
    };
    line(4.5, 0x2a1206);
    line(2, 0xe3c08a);
    void this.clock
      .tween(2200, (t) => g.setScale(Math.min(1, 0.3 + t * 6)).setAlpha(t < 0.7 ? 0.9 : (1 - t) * 3), linear)
      .then(() => g.destroy());
  }

  private showSkill(s: Squad, p: Point): void {
    const { fx } = this;
    const from = this.army!.at.get(s.id) ?? p;
    fx.put(SIGN[s.kind], from.x, from.y - 44, { size: 46, grow: 1.5, life: 700, vy: -12 });
    switch (s.kind) {
      case 'shieldbearer':
        play('confirm');
        fx.ring(from.x, from.y, 150, 0x8ffbea, 420);
        break;
      case 'swordsman':
        play('hitHeavy');
        this.jolt(10);
        fx.put(FX.smash, p.x, p.y - 10, { size: 84, grow: 1.3, life: 420 });
        break;
      case 'halberdier':
        play('stakes');
        fx.ring(from.x, from.y, 110, 0xffe27a, 380);
        break;
      case 'cavalry':
        play('horn');
        fx.dust(from.x, from.y, 10, 70, 34);
        break;
      case 'archer':
        play('arrows');
        fx.ring(p.x, p.y, 100, 0xffe27a, 420);
        for (let i = 0; i < 16; i++) {
          const to = { x: p.x + (Math.random() - 0.5) * 96, y: p.y + (Math.random() - 0.5) * 70 };
          this.fly(
            s.mine ? FX.arrow : FX.redArrow,
            { x: from.x + (Math.random() - 0.5) * 40, y: from.y - 20 },
            to,
            300 + Math.random() * 260,
            70,
            20,
          );
        }
        break;
      case 'hakim':
        play('confirm');
        fx.ring(from.x, from.y, 200, 0x9dff8a, 500);
        for (const q of this.battle!.squads) {
          const at = this.army!.at.get(q.id);
          if (q.mine === s.mine && alive(q) && at && Math.hypot(at.x - from.x, at.y - from.y) < 110)
            fx.put(FX.heal, at.x, at.y - 20, { size: 38, vy: -26, life: 900 });
        }
        break;
      case 'sapper':
        play('burst');
        for (let i = 0; i < 14; i++)
          fx.put(
            i % 2 ? FX.flame : FX.blaze,
            p.x + (Math.random() - 0.5) * 90,
            p.y + (Math.random() - 0.5) * 70,
            {
              size: 28 + Math.random() * 20,
              life: 900 + Math.random() * 2600,
              vy: -8,
            },
          );
        break;
    }
  }

  /** A guard that leaves his post to meet somebody shows it: the player sees what his squad drew away. */
  private stir(): void {
    for (const s of this.battle!.squads) {
      if (s.mine || !alive(s)) continue;
      const off = s.target !== null && s.state === 'walk';
      if (off && !this.stirred.has(s.id)) {
        this.stirred.add(s.id);
        const at = this.army!.at.get(s.id)!;
        this.fx.word(at.x, at.y - 54, '!', '#ff8a6a', 34, 800);
      } else if (s.state === 'stand') this.stirred.delete(s.id);
    }
  }

  private fly(
    cell: number,
    from: Point,
    to: Point,
    ms: number,
    arc: number,
    size: number,
    done?: () => void,
  ): void {
    const im = this.add.image(from.x, from.y, FX_KEY, String(cell));
    im.setScale(size / im.width);
    this.fx.box.add(im);
    const spin = cell === FX.pot;
    let last = from;
    void this.clock
      .tween(
        ms,
        (t) => {
          const x = from.x + (to.x - from.x) * t;
          const y = from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * arc;
          im.setPosition(x, y).setRotation(spin ? t * 7 : Math.atan2(y - last.y, x - last.x));
          last = { x, y };
        },
        linear,
      )
      .then(() => {
        im.destroy();
        done?.();
      });
  }

  private blows(): void {
    for (const s of this.battle!.squads) {
      if (!alive(s) || s.target === null || this.clock.now < (this.shotAt.get(s.id) ?? 0)) continue;
      const from = this.army!.at.get(s.id)!;
      const to = this.army!.at.get(s.target);
      if (!to) continue;
      const off = (n: number) => (Math.random() - 0.5) * n;
      if (s.state === 'shoot' && s.kind === 'archer') {
        this.shotAt.set(s.id, this.clock.now + 420 + Math.random() * 240);
        this.fly(
          s.mine ? FX.arrow : FX.redArrow,
          { x: from.x + off(34), y: from.y - 18 },
          { x: to.x + off(30), y: to.y - 10 },
          380,
          34,
          19,
        );
      } else if (s.state === 'heal') {
        this.shotAt.set(s.id, this.clock.now + 850);
        this.fx.put(FX.heal, to.x + off(24), to.y - 18, { size: 26, vy: -22, life: 700 });
      } else if (s.state === 'fight') {
        this.shotAt.set(s.id, this.clock.now + 420 + Math.random() * 420);
        this.fx.put(
          Math.random() < 0.6 ? FX.slash : FX.star,
          (from.x + to.x) / 2 + off(34),
          (from.y + to.y) / 2 - 10,
          {
            size: 19,
            life: 190,
            turn: Math.random() * 6,
            alpha: 0.9,
          },
        );
        if (Math.random() < 0.1) play('clash');
      }
    }
  }

  /* ---------------------------------------------------------------- the end */

  private finished(): void {
    if (this.over) return;
    this.over = true;
    this.aim = null;
    const b = this.battle!;
    if (b.won) {
      const p = this.px(FIELD.flag.x, FIELD.flag.y);
      for (let i = 0; i < 4; i++) this.fx.sparks(p.x + (i - 1.5) * 40, p.y - 30, 16);
      this.fx.ring(p.x, p.y, 260, MINE, 700);
    }
    setBattleMusic(false);
    // Sent at once: he may close the game while he reads the result.
    const sent = this.fight.done?.(this.orders);
    this.time.delayedCall(b.left ? 500 : 1300, () => this.result(b, sent));
  }

  private result(b: Battle, sent: Promise<string> | undefined): void {
    const { owner, back, mode } = this.fight;
    play(b.won !== owner ? 'win' : 'lose');
    this.add.rectangle(0, 0, W, this.h, 0x160804, 0.6).setOrigin(0).setInteractive();
    const list = this.fight.lesson ? [{ text: 'في الموسم جيشك هيستناك ساعة', good: true }] : facts(b, owner);
    // The training is over once it is won; lost, he is asked to try again.
    const again = mode !== 'play' && !(this.fight.lesson && b.won);
    const tall = (again ? 330 : 296) + list.length * 28;
    const y = (this.h - tall) / 2;
    kitPanel(this, 14, y, W - 28, tall, 'paper');
    const line = (dy: number, text: string, size: number, color: string, display = false) =>
      kitText(this, W / 2, y + dy, text, {
        size,
        color,
        align: 'center',
        width: W - 84,
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
    const green = '#2f7a35';
    const red = '#a5352b';
    line(
      52,
      owner
        ? b.won
          ? 'دفاعك وقع'
          : 'دفاعك صد الهجوم'
        : b.won
          ? 'كسبت المعركة'
          : b.left
            ? 'انسحبت'
            : b.t >= TUNE.limit
              ? 'الوقت خلص'
              : 'الاقتحام فشل',
      36,
      b.won !== owner ? green : red,
      true,
    );
    const home = menLeft(b);
    line(
      92,
      home
        ? arDigits(`${owner ? 'رجع للمهاجم' : 'فضل معاك'} ${home} جندي من ${b.men.mine}`)
        : owner
          ? 'محدش منهم رجع'
          : 'محدش رجع',
      18,
      COLORS.ink,
    );
    line(118, arDigits(`المعركة خدت ${Math.round(b.t / 1000)} ثانية`), 15, COLORS.inkSoft);
    list.forEach((f, i) => line(154 + i * 28, f.text, 16, f.good ? green : red));
    const foot = y + tall;
    if (sent) {
      const told = line(tall - 100, 'بنبعت النتيجة…', 15, COLORS.inkSoft);
      void sent.then((text) => told.active && setKitText(told, text));
    }
    if (again)
      plate(this, {
        x: W / 2,
        y: foot - 124,
        w: 260,
        h: 54,
        label: this.watched ? 'اتفرج تاني' : 'جرّب تاني',
        color: 'red',
        onTap: () => void this.scene.restart(),
      });
    plate(this, {
      x: W / 2,
      y: foot - (again ? 60 : 56),
      w: again ? 200 : 260,
      h: again ? 46 : 54,
      label: back.label,
      color: again ? 'blue' : 'red',
      onTap: () => back.go(),
    });
  }
}
