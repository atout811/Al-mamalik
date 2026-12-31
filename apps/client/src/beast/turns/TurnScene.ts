/**
 * Trial: the scorpion fought in turns, seen from behind the army. `duel.ts` holds the rules; this file is the film of them:
 * the player's three blows, her three attacks and what a good or a bad hand does to them.
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { loadGameArt } from '../../ui/gameArt.ts';
import { COLORS, kitButton, kitPanel, kitText, prepareKit } from '../../ui/kit/index.ts';
import { play, prepare, setBattleMusic, setMusicPace } from '../../ui/sound.ts';
import { beastArt } from '../beastLayer.ts';
import { Clock, inCubic, inOut, linear, outBack, outCubic } from './clock.ts';
import {
  beat,
  burnTick,
  canAct,
  coatsOf,
  DUEL,
  endAttack,
  fits,
  judge,
  lieDown,
  lockAfter,
  newDuel,
  nextAttack,
  nurse,
  outcome,
  PICKS,
  raging,
  ranks,
  seeded,
  SQUADS,
  strike,
  takeBlow,
  targets,
  total,
  type AttackKind,
  type Blow,
  type Coat,
  type Duel,
  type Grade,
  type Limb,
  type Rng,
  type Squad,
  type Struck,
} from './duel.ts';
import { Effects, FX, FX_KEY, makeTextures } from './fx.ts';
import { Men } from './men.ts';
import {
  charge,
  healing,
  icon,
  pots,
  spears,
  topple,
  type Lore,
  type Point,
  type Ring,
  type Stage,
} from './moves.ts';
import { Lesson, Pad, type Gesture, type PadState } from './pad.ts';
import { askOpinion } from './opinion.ts';
import { choosePicks } from './pick.ts';
import { ACTS, NAMES } from './words.ts';
import { coatArt, LIFTED, LIMP, mixClaw, REST, REST_TIP, Rig, SHUT, WIDE, type ClawPose } from './rig.ts';

const WIDTH = 390;
const SIZE = 1.45;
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
/** Keeps words of this half width on the screen. */
const near = (x: number, half: number) => Math.max(half, Math.min(WIDTH - half, x));
/** What the front line says when it has caught her. */
const CAUGHT: Record<Limb, string> = {
  tail: 'مسكتوا ديلها!',
  claws: 'كلّاباتها سابت!',
  belly: 'بطنها مكشوفة!',
};
const BROKEN: Record<Limb, string> = {
  tail: 'ديلها اتقطع!',
  claws: 'كلّاباتها طارت!',
  belly: 'بطنها اتكسرت!',
};
/** Her sting, up and forward: she will strike with it. */
const HIGH_TIP = { x: 52, y: -58 } as const;
/** In the trial the coats change every day, so all who play today meet the same scorpion. */
const season = (): number => {
  const asked = new URLSearchParams(location.search).get('d');
  return asked === null ? Math.floor(Date.now() / 86_400_000) : Number(asked) || 0;
};
type Guard = (blow: Blow, at: Point, spread: number) => Promise<Grade>;

export class TurnScene extends Phaser.Scene implements Stage {
  private h = 800;
  front = 480;
  home: Point = { x: WIDTH / 2, y: 220 };
  readonly clock = new Clock();
  duel: Duel = newDuel();
  rng: Rng = seeded(1);
  rig!: Rig;
  men!: Men;
  fx!: Effects;
  private world!: Phaser.GameObjects.Container;
  private ground!: Phaser.GameObjects.Graphics;
  private menBox!: Phaser.GameObjects.Container;
  private hud!: Phaser.GameObjects.Container;
  private flash!: Phaser.GameObjects.Rectangle;
  private bar!: Phaser.GameObjects.Graphics;
  pad!: Pad;
  over!: Phaser.GameObjects.Graphics;
  private lesson!: Lesson;
  /** Closes on the shields before a blow, or on her when a squad must strike. */
  private warn!: Phaser.GameObjects.Graphics;
  ring: Ring | null = null;
  /** The limb the player means to strike. */
  target: Limb | null = null;
  /** He is choosing: her limbs show what they are up to. */
  private marking = false;
  private marks!: Phaser.GameObjects.Graphics;
  private tags!: Record<'raised' | 'open', Phaser.GameObjects.Text>;
  /** What the player's blow does to her, once it has arrived. */
  private landed: ((at: Point) => void) | null = null;
  /** Who has just come to stand in front. */
  private stepped: Squad | null = null;
  /** Her tail is held where it struck. */
  private pinnedTail = false;
  /** The last thing said about a front line that could not hold her. */
  private slipped = false;
  readonly learned = new Set<Lore>();
  private picks: readonly Squad[] = [];
  private smoulder = 0;
  private arrows: Phaser.GameObjects.Image[] = [];
  private cards: Phaser.GameObjects.Container | null = null;
  private readonly cam = { x: WIDTH / 2, y: 0, zoom: 1, shake: 0 };
  /** Her health as the bar shows it: the pale part runs after the real one. */
  private shown = { now: 1, trail: 1 };
  private shades: { x: number; y: number; r: number; dark: number }[] = [];
  private mound: Point | null = null;
  private crack = 0;
  /** 0: her sunset. 1: she rages, the sky is red and the storm is up. */
  private dusk = 0;
  /** 0: broad day. 1: the sun is down. */
  private evening = 0;
  private night = false;
  private backdrop: Phaser.GameObjects.Image[] = [];
  private twisters: Phaser.GameObjects.Image[] = [];
  private air!: Phaser.GameObjects.Container;
  private gust = 0;
  /** What a finger does right now; the number is the fight's time. */
  onPress: ((at: number, p: Point) => void) | null = null;
  onMove: ((p: Point) => void) | null = null;
  onLift: ((at: number) => void) | null = null;
  /** The touch a lesson waits for. */
  private awaited: { on: 'press' | 'lift'; from: number; done: () => void } | null = null;
  private tries = 0;
  private stats = { blows: 0, caught: 0, early: 0, late: 0, turns: 0 };

  constructor() {
    super('turns');
  }

  preload(): void {
    for (const p of ['body', 'rage', 'claw_left', 'claw_right', 'segment', 'stinger'])
      this.load.image(`beast-${p}`, beastArt(p));
    this.load.image('turn-stage', beastArt('stage'));
    this.load.image('turn-storm', beastArt('storm'));
    this.load.image('turn-medal', beastArt('turns/medal'));
    this.load.image('turn-hand', beastArt('turns/hand'));
    this.load.image(FX_KEY, '/assets/v6/battle-fx.webp');
    for (const s of SQUADS)
      this.load
        .atlas(`v6c:${s}`, `/assets/v6/characters/${s}.webp`, `/assets/v6/characters/${s}.json`)
        .image(icon(s), `/assets/ui/painted/battle/skills/${ICONS[s]}.webp`);
    for (const c of ['stone', 'fur', 'thorn'] satisfies Coat[])
      this.load.image(coatArt(c), beastArt(`coats/${c}`));
    loadGameArt(this, { groups: ['ui'] });
  }

  create(): void {
    prepareKit(this);
    makeTextures(this);
    const zoom = this.scale.width / WIDTH;
    this.h = this.scale.height / zoom;
    this.cameras.main.setOrigin(0, 0).setZoom(zoom).setBackgroundColor('#c07a3a');
    const tall = Math.max(0, this.h - 640);
    this.home = { x: WIDTH / 2, y: 206 + tall * 0.2 };
    this.front = this.h - 262 - Math.min(40, tall * 0.2);
    this.world = this.add.container(0, 0);
    this.stage();
    this.ground = this.add.graphics();
    const low = this.add.container(0, 0);
    this.rig = new Rig(this);
    this.menBox = this.add.container(0, 0);
    const high = this.add.container(0, 0);
    this.fx = new Effects(this, this.clock, high, low);
    this.world.add([this.ground, low, this.rig.tail, this.rig.body, this.rig.arms, this.menBox, high]);
    this.men = new Men(this, this.menBox, low, this.fx, { w: WIDTH, front: this.front }, DUEL.men);
    this.add.image(WIDTH / 2, this.h / 2, 'turn-edge').setDisplaySize(WIDTH * 1.5, this.h * 1.25);
    this.flash = this.add.rectangle(0, 0, WIDTH, this.h, 0xffffff).setOrigin(0).setAlpha(0);
    this.makeHud();
    this.cam.y = this.h / 2;
    this.place();
    const at = (p: Phaser.Input.Pointer): Point => ({ x: p.x / zoom, y: p.y / zoom });
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.answered('press')) this.onPress?.(this.clock.exact(), at(p));
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (p.isDown && !this.awaited) this.onMove?.(at(p));
    });
    const lift = () => {
      if (this.answered('lift')) this.onLift?.(this.clock.exact());
    };
    this.input.on('pointerup', lift).on('pointerupoutside', lift);
    this.title();
  }

  /** The painted place, and under it the same sand upside down for tall phones. */
  private stage(): void {
    const w = 440;
    const h = w * 1.5;
    const top = -26 + Math.max(0, this.h - 640) * 0.1;
    const x = WIDTH / 2;
    const sky = this.add
      .image(x, top + 2, 'turn-stage')
      .setOrigin(0.5, 1)
      .setDisplaySize(w, h)
      .setFlipY(true);
    const under = this.add
      .image(x, top + h - 2, 'turn-stage')
      .setOrigin(0.5, 0)
      .setDisplaySize(w, h)
      .setFlipY(true);
    const main = this.add.image(x, top, 'turn-stage').setOrigin(0.5, 0).setDisplaySize(w, h);
    this.backdrop = [sky, under, main];
    // Two pillars of sand on the horizon, between the gates and the sun.
    this.twisters = [-1, 1].map((side) =>
      this.add
        .image(x + side * 104, top + h * 0.352, 'turn-storm')
        .setOrigin(0.5, 0.97)
        .setAlpha(0),
    );
    this.air = this.add.container(0, 0);
    this.world.add([...this.backdrop, ...this.twisters, this.air]);
  }

  /** Red light over everything but her, pillars of sand behind her, sand flying across the sky. */
  private drawStorm(dt: number): void {
    const { dusk } = this;
    // The day goes, slowly at first.
    this.evening += (this.day() ** 1.6 - this.evening) * Math.min(1, dt / 900);
    const late = Phaser.Display.Color.IntegerToRGB(0x7d6a9c);
    const tint = (to: number) => {
      const c = Phaser.Display.Color.IntegerToRGB(to);
      const part = (v: number, w: number) =>
        Math.round((255 + (v - 255) * dusk) * (1 + (w / 255 - 1) * this.evening));
      return Phaser.Display.Color.GetColor(part(c.r, late.r), part(c.g, late.g), part(c.b, late.b));
    };
    for (const im of this.backdrop) im.setTint(tint(0xd07868));
    for (const m of this.men.all) m.im.setTint(tint(0xf0c4b4));
    const now = this.clock.now;
    this.twisters.forEach((im, i) => {
      const turn = now / 260 + i * 2;
      im.setAlpha(0.9 * dusk)
        .setTint(0xd98a72)
        .setDisplaySize((92 + Math.sin(turn) * 9) * (i ? -1 : 1), 60 + 92 * dusk)
        .setAngle(Math.sin(now / 900 + i * 2) * 4);
    });
    this.gust += dt * dusk;
    if (this.gust < 60) return;
    this.gust = 0;
    const y = Math.random() * (this.front - 150);
    this.fx.put(
      'turn-glow',
      -60,
      y,
      { size: 150, squash: 0.025, grow: 1.3, life: 900, vx: 620, vy: 30, alpha: 0.5, tint: 0xffd9b0 },
      this.air,
    );
  }

  private day(): number {
    return this.night ? 1 : (0.8 * this.duel.turn) / DUEL.sunset;
  }

  private place(): void {
    this.rig.x = this.home.x;
    this.rig.y = this.home.y;
  }

  private makeHud(): void {
    this.hud = this.add.container(0, 0);
    this.bar = this.add.graphics();
    const name = kitText(this, WIDTH / 2, 20, 'أم العقارب', {
      size: 22,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2a1206',
    });
    this.hud.add([this.bar, name]);
    this.hud.setAlpha(0);
    this.marks = this.add.graphics();
    const tag = (words: string, color: string) =>
      kitText(this, 0, 0, words, {
        size: 18,
        font: 'display',
        color,
        align: 'center',
      }).setVisible(false);
    this.tags = { raised: tag('هتضرب بيه', COLORS.cream), open: tag('مكشوف', '#2a1206') };
    this.warn = this.add.graphics();
    this.over = this.add.graphics();
    this.pad = new Pad(this, WIDTH / 2, this.h - 104);
    this.lesson = new Lesson(this, WIDTH, this.h);
  }

  /** A place in the fight, on the glass. */
  onGlass(p: Point): Point {
    const c = this.cam;
    return { x: WIDTH / 2 + (p.x - c.x) * c.zoom, y: this.h / 2 + (p.y - c.y) * c.zoom };
  }

  onField(p: Point): Point {
    const c = this.cam;
    return { x: c.x + (p.x - WIDTH / 2) / c.zoom, y: c.y + (p.y - this.h / 2) / c.zoom };
  }

  /** The fight stands still until the player does what the hand shows. */
  teach(lore: Lore, spot: Point & { r: number }, big: string, small: string, how: Gesture): Promise<void> {
    this.learned.add(lore);
    this.clock.paused = true;
    this.cam.shake = 0;
    this.lesson.show(spot, big, small, how);
    return new Promise((done) => {
      this.awaited = { on: how === 'lift' ? 'lift' : 'press', from: performance.now() + 180, done };
    });
  }

  /** False while a lesson waits for another touch than this one. */
  private answered(on: 'press' | 'lift'): boolean {
    const { awaited } = this;
    if (!awaited) return true;
    // A lift too soon is still a lift: the finger is off the glass and cannot lift again.
    if (awaited.on !== on || (on === 'press' && performance.now() < awaited.from)) return false;
    this.awaited = null;
    this.clock.paused = false;
    this.lesson.hide();
    awaited.done();
    return true;
  }

  /** Whose turn it is, in passing. */
  private banner(mine: boolean): void {
    // Clear of what her limbs say on the player's turn.
    const y = mine ? this.front - 62 : 98;
    const band = this.add.graphics();
    const color = mine ? 0x14716a : 0xa32a20;
    band.fillStyle(0x2a1206, 0.85).fillRoundedRect(-84, -23, 168, 46, 12);
    band.fillStyle(color, 1).fillRoundedRect(-80, -19, 160, 38, 10);
    band.lineStyle(2, 0xf2c14e, 1).strokeRoundedRect(-80, -19, 160, 38, 10);
    const text = kitText(this, 0, 0, mine ? 'دورك' : 'دورها', {
      size: 26,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
    });
    const box = this.add.container(WIDTH / 2 + (mine ? 60 : -60), y, [band, text]).setAlpha(0);
    this.tweens.add({ targets: box, x: WIDTH / 2, alpha: 1, duration: 200, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: box,
      alpha: 0,
      delay: 950,
      duration: 220,
      onComplete: () => box.destroy(),
    });
  }

  /** While the player chooses: what she will strike with, what lies open, and which of them he means to hit. */
  private drawMarks(): void {
    const g = this.marks.clear();
    const { raised, open } = this.tags;
    raised.setVisible(false);
    open.setVisible(false);
    if (!this.marking) return;
    const turn = performance.now() / 1300;
    const beat = 0.5 + 0.5 * Math.sin(performance.now() / 180);
    for (const limb of targets(this.duel)) {
      const at = this.onGlass(this.rig.limbAt(limb));
      const isOpen = limb === this.duel.open;
      const color = isOpen ? 0xffd257 : 0xff5a3a;
      const r = 36;
      const x = near(at.x, r + 6);
      g.fillStyle(color, 0.12 + 0.12 * beat).fillCircle(x, at.y, r + beat * 3);
      if (limb === this.target)
        for (const [wide, tone] of [
          [9, 0x2a1206],
          [5, 0xffffff],
        ] as const) {
          g.lineStyle(wide, tone, wide > 5 ? 0.8 : 1);
          for (let k = 0; k < 4; k++) {
            const a = turn + (k * Math.PI) / 2;
            g.beginPath();
            g.arc(x, at.y, r, a - 0.5, a + 0.5).strokePath();
          }
        }
      else g.lineStyle(3, color, 0.8).strokeCircle(x, at.y, r);
      const text = isOpen ? open : raised;
      // Clear of her health at the top.
      const y = at.y - r - 17 < 82 ? at.y + r + 17 : at.y - r - 17;
      const half = isOpen ? 34 : 45;
      const mid = near(x, half + 6);
      g.fillStyle(0x2a1206, 0.9).fillRoundedRect(mid - half - 2, y - 15, half * 2 + 4, 30, 11);
      g.fillStyle(isOpen ? 0xffd257 : 0xb8301f, 1).fillRoundedRect(mid - half, y - 13, half * 2, 26, 9);
      text.setPosition(mid, y).setVisible(true);
    }
  }

  /**
   * The sign of a true blow, where it will land: a ring closes on a shield-sized one and all turns gold for as long as
   * a tap is perfect. A feint has no ring.
   */
  private drawWarning(): void {
    const g = this.warn.clear();
    if (!this.ring) return;
    const { at, from, when, gold } = this.ring;
    const { now } = this.clock;
    const p = this.onGlass(at);
    const k = Phaser.Math.Clamp((now - from) / (when - from), 0, 1);
    const open = when - now <= gold;
    const rim = 40;
    const x = near(p.x, rim + 12);
    const r = rim + (1 - k) * 88;
    const color = open ? 0xffd257 : 0xffffff;
    g.fillStyle(open ? 0xffd257 : 0xa32a20, open ? 0.45 : 0.12 + 0.22 * k).fillCircle(x, p.y, rim);
    g.lineStyle(9, 0x2a1206, 0.8).strokeCircle(x, p.y, rim);
    g.lineStyle(5, open ? 0xffd257 : 0xf2c14e, 1).strokeCircle(x, p.y, rim);
    g.lineStyle(11, 0x2a1206, 0.5 + 0.3 * k).strokeCircle(x, p.y, r);
    g.lineStyle(open ? 8 : 6, color, 0.85 + 0.15 * k).strokeCircle(x, p.y, r);
  }

  override update(_time: number, delta: number): void {
    const dt = this.clock.step(delta);
    this.men.step(dt);
    this.burn(dt);
    this.drawStorm(dt);
    this.fx.step(dt);
    this.rig.draw(this.clock.now, dt);
    const c = this.cam;
    c.shake = Math.max(0, c.shake - delta / 28);
    const sx = (Math.random() - 0.5) * c.shake;
    const sy = (Math.random() - 0.5) * c.shake;
    this.world.setScale(c.zoom).setPosition(WIDTH / 2 - c.x * c.zoom + sx, this.h / 2 - c.y * c.zoom + sy);
    this.flash.setAlpha(Math.max(0, this.flash.alpha - delta / 420));
    this.drawGround();
    this.drawBar(delta);
    this.drawMarks();
    this.drawWarning();
    this.pad.step(delta);
    this.lesson.step(delta);
  }

  /** Fire that stays on her licks at her shell. */
  private burn(dt: number): void {
    const { rig, duel } = this;
    if (duel.burn.turns <= 0 || rig.up < 0.6) return;
    this.smoulder += dt;
    if (this.smoulder < 95) return;
    this.smoulder = 0;
    const x = rig.x + (Math.random() - 0.5) * 150 * rig.size;
    const y = rig.y + (Math.random() - 0.6) * 60 * rig.size;
    const size = 26 + Math.random() * 30;
    this.fx.put(Math.random() < 0.5 ? FX.flame : FX.blaze, x, y, { size, grow: 1.25, life: 380, vy: -34 });
    if (Math.random() < 0.2)
      this.fx.put(FX.smoke, x, y - 20, { size: 34, grow: 1.9, life: 900, vy: -60, alpha: 0.5 });
  }

  private drawGround(): void {
    const g = this.ground.clear();
    const { rig } = this;
    if (rig.up > 0.05) {
      const wide = 150 * rig.size * rig.up;
      g.fillStyle(0x4a2410, 0.32).fillEllipse(rig.x, rig.y + 76 * rig.size, wide * 1.35, wide * 0.28);
      g.fillStyle(0x4a2410, 0.25).fillEllipse(rig.x, rig.y + 74 * rig.size, wide, wide * 0.2);
    }
    for (const s of this.shades) g.fillStyle(0x1a0a08, s.dark).fillEllipse(s.x, s.y, s.r * 2, s.r * 0.8);
    if (this.mound) {
      const { x, y } = this.mound;
      const heave = Math.sin(this.clock.now / 60) * 2;
      g.fillStyle(0x8a5526, 0.5).fillEllipse(x, y + 10, 136, 36);
      g.fillStyle(0xd99a55, 1).fillEllipse(x, y, 112, 40 + heave);
      g.fillStyle(0xf2bd78, 1).fillEllipse(x - 8, y - 7, 78, 22 + heave);
    }
    if (this.crack > 0) {
      const t = this.crack;
      const [x, y] = [WIDTH / 2, this.front + 18];
      g.fillStyle(0xffd890, 0.25 * t).fillEllipse(x, y, 260 * t, 80 * t);
      g.lineStyle(3, 0x5a2a0e, t);
      for (let k = 0; k < 11; k++) {
        const a = (k / 11) * Math.PI * 2 + 0.3;
        const r = (70 + (k % 3) * 34) * t;
        g.lineBetween(
          x + Math.cos(a) * 18,
          y + Math.sin(a) * 6,
          x + Math.cos(a) * r,
          y + Math.sin(a) * r * 0.4,
        );
      }
    }
  }

  private drawBar(delta: number): void {
    const s = this.shown;
    const real = this.duel.health / DUEL.health;
    s.now = Math.max(real, s.now - delta / 500);
    if (s.now === real) s.trail = Math.max(real, s.trail - delta / 1600);
    const [x, y, w, h] = [36, 38, WIDTH - 72, 14] as const;
    const g = this.bar.clear();
    g.fillStyle(0x1b0f08, 0.85).fillRoundedRect(x - 3, y - 3, w + 6, h + 6, 8);
    g.lineStyle(1.5, 0xf2c14e, 1).strokeRoundedRect(x - 3, y - 3, w + 6, h + 6, 8);
    // It empties towards the right edge: the page reads from there.
    const part = (share: number, color: number) => {
      const len = Math.max(0, w * share);
      if (len > 8) g.fillStyle(color, 1).fillRoundedRect(x + w - len, y, len, h, 5);
    };
    part(s.trail, 0xffe9c0);
    part(s.now, raging(this.duel) ? 0xff5a2a : 0xd8362e);
    g.fillStyle(0x1b0f08, 0.7).fillRect(x + w * (1 - DUEL.rageAt) - 1, y, 2, h);
    // The day under it: one mark for each turn left, and the sun on its way down.
    const { turn } = this.duel;
    const step = (w - 40) / DUEL.sunset;
    const from = x + w - 20;
    const line = y + 27;
    const last = DUEL.sunset - turn <= 3;
    for (let i = turn + 1; i <= DUEL.sunset; i++)
      g.fillStyle(0x2a1206, 0.75).fillCircle(from - i * step, line, 3.6);
    for (let i = turn + 1; i <= DUEL.sunset; i++)
      g.fillStyle(last ? 0xff8a5a : 0xffe9c0, 1).fillCircle(from - i * step, line, 2.2);
    const sun = from - turn * step;
    const glow = last ? 1.5 * Math.sin(performance.now() / 160) : 0;
    g.fillStyle(0x2a1206, 0.8).fillCircle(sun, line, 10 + glow);
    g.fillStyle(last ? 0xff7a3a : 0xffc93a, 1).fillCircle(sun, line, 8 + glow);
  }

  /* ------------------------------------------------------------ camera */

  look(x: number, y: number, zoom: number, ms: number): Promise<void> {
    const from = { ...this.cam };
    return this.clock.tween(ms, (t) => {
      this.cam.x = from.x + (x - from.x) * t;
      this.cam.y = from.y + (y - from.y) * t;
      this.cam.zoom = from.zoom + (zoom - from.zoom) * t;
    });
  }

  private wide(ms = 420): Promise<void> {
    return this.look(WIDTH / 2, this.h / 2, 1, ms);
  }

  boom(shake: number, freeze: number, flash = 0, color = 0xffffff): void {
    this.cam.shake = Math.max(this.cam.shake, shake);
    this.clock.freeze(freeze);
    if (flash) this.flash.setFillStyle(color).setAlpha(flash);
    if (shake > 14 && typeof navigator.vibrate === 'function') navigator.vibrate(30);
  }

  /** Her tail lies behind her, or over the soldiers when it comes down. */
  private tailOver(over: boolean): void {
    if (over) this.world.moveAbove(this.rig.tail, this.menBox);
    else this.world.moveBelow(this.rig.tail, this.rig.body);
  }
  private clawsOver(over: boolean): void {
    if (over) this.world.moveAbove(this.rig.arms, this.menBox);
    else this.world.moveBelow(this.rig.arms, this.menBox);
  }
  /** All of her in front of the soldiers, or behind them again. */
  private herOver(over: boolean): void {
    this.clawsOver(over);
    if (over) {
      this.world.moveAbove(this.rig.body, this.menBox);
      this.world.moveAbove(this.rig.arms, this.rig.body);
      return;
    }
    this.world.moveBelow(this.rig.body, this.rig.arms);
    this.tailOver(false);
  }

  /* ------------------------------------------------------------- pages */

  private title(): void {
    this.rig.up = 0;
    this.men.enlist(['sanad', 'haddam', 'watar']);
    this.men.form(150);
    this.card(
      'أم العقارب',
      [
        { icon: icon('haddam'), text: 'دروعها بتتكسر، بس مش أي سلاح يكسر أي درع.' },
        { icon: icon('sanad'), text: 'اللي يضرب من قريب يقف قدام، وضربتها الجاية تيجي فيه.' },
        { icon: icon('watar'), text: 'بترفع اللي هتضرب بيه قبل ما تضرب. وقدامك لحد الغروب.' },
      ],
      'يلا',
    );
  }

  private card(
    title: string,
    lines: readonly (string | { icon: string; text: string })[],
    button: string,
    more?: { label: string; go: () => void },
  ): void {
    const w = 330;
    const texts = lines.map((l) =>
      kitText(this, WIDTH / 2 - (typeof l === 'string' ? 0 : 32), 0, typeof l === 'string' ? l : l.text, {
        size: 17,
        bold: true,
        color: COLORS.ink,
        align: 'center',
        width: w - (typeof l === 'string' ? 64 : 140),
      }),
    );
    const tall = (i: number) =>
      Math.max((texts[i] as { height: number }).height, typeof lines[i] === 'string' ? 0 : 58);
    const h = texts.reduce((n, _, i) => n + tall(i) + 12, 0) + 192 + (more ? 84 : 0);
    const top = Math.max(70, (this.h - h) / 2);
    const box = this.add.container(0, 0);
    box.add([
      kitPanel(this, (WIDTH - w) / 2, top, w, h, 'banner'),
      kitText(this, WIDTH / 2, top + 48, title, {
        size: 32,
        font: 'display',
        color: COLORS.ink,
        align: 'center',
      }),
    ]);
    let y = top + 80;
    texts.forEach((t, i) => {
      const line = lines[i];
      const mid = y + tall(i) / 2;
      box.add(t.setY(mid));
      if (line && typeof line !== 'string')
        box.add(this.add.image(WIDTH / 2 + w / 2 - 66, mid, line.icon).setDisplaySize(56, 56));
      y += tall(i) + 12;
    });
    let used = false;
    const add = (at: number, label: string, color: 'red' | 'blue', go: () => void) =>
      box.add(
        kitButton(this, {
          x: WIDTH / 2,
          y: at,
          w: 190,
          label,
          color,
          onTap: () => {
            if (used) return;
            used = true;
            this.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
            go();
          },
        }),
      );
    if (more) add(top + h - 150, more.label, 'blue', more.go);
    add(top + h - 66, button, 'red', () => void this.prepare());
    box.setAlpha(0);
    this.tweens.add({ targets: box, alpha: 1, duration: 260 });
  }

  /* ------------------------------------------------------------- fight */

  private async prepare(): Promise<void> {
    this.men.enlist(this.picks);
    this.men.form(520);
    this.picks = await choosePicks(this, this.h, coatsOf(season()), this.picks, (chosen) => {
      this.men.enlist(chosen);
      this.men.form(520);
    });
    await this.fight();
  }

  private async fight(): Promise<void> {
    this.tries += 1;
    this.rng = seeded(Date.now() + this.tries);
    this.duel = newDuel(this.picks, coatsOf(season()), this.rng);
    this.target = this.landed = this.stepped = null;
    this.pinnedTail = this.slipped = this.night = false;
    this.evening = 0;
    this.stats = { blows: 0, caught: 0, early: 0, late: 0, turns: 0 };
    this.dusk = 0;
    setMusicPace(1);
    this.ring = null;
    this.shown = { now: 1, trail: 1 };
    for (const a of this.arrows) a.destroy();
    this.arrows = [];
    this.men.enlist(this.picks);
    this.men.form(260);
    const { rig } = this;
    rig.image.setTexture('beast-body');
    Object.assign(rig, { up: 0, roll: 0, chest: 0, strike: 0, tip: { ...REST_TIP } });
    [rig.left, rig.right] = [{ ...REST }, { ...REST }];
    rig.dress(this.duel.parts);
    this.herOver(false);
    this.place();
    setBattleMusic(true);
    // Fetched now, so the first blow is not silent.
    prepare([
      ...(['brace', 'hitHeavy', 'breach', 'shieldWall', 'aimed', 'draw', 'slash', 'arrows'] as const),
      ...(['arrowsHit', 'charge', 'stakes', 'burst', 'hit', 'clash', 'heal', 'sandPit'] as const),
      ...(['potThrow', 'potSmash', 'fireTrap', 'tap'] as const),
      ...(['beastRoar', 'beastHurt', 'beastDie'] as const),
    ]);
    await this.enter();
    this.tweens.add({ targets: this.hud, alpha: 1, duration: 300 });
    while (!outcome(this.duel)) {
      await this.myTurn();
      if (this.duel.health > 0) await this.smoke();
      if (outcome(this.duel)) break;
      if (this.duel.stopped) {
        lieDown(this.duel, this.rng);
        await topple(this, this.rig.side);
      } else await this.herTurn();
    }
    await this.finish();
  }

  /** She comes up out of the sand. */
  private async enter(): Promise<void> {
    const { rig, home, clock } = this;
    void this.look(home.x, home.y + 60, 1.25, 700);
    play('sandPit');
    this.mound = { x: home.x, y: home.y + 74 };
    void clock.tween(800, () => (this.cam.shake = 4));
    await clock.wait(800);
    this.mound = null;
    play('storm');
    this.fx.dust(home.x, home.y + 80, 14, 110, 84);
    this.fx.put(FX.rocks, home.x, home.y + 20, { size: 260, life: 700 });
    this.boom(20, 40);
    await clock.tween(420, (t) => (rig.up = Math.min(1, t)), outBack);
    await this.roar();
    await this.wide(500);
  }

  private async roar(): Promise<void> {
    const { rig, clock } = this;
    play('beastRoar');
    play('breach');
    await this.claws(REST, WIDE, 220);
    rig.jolt = 1;
    void clock.tween(500, () => (this.cam.shake = 9), linear);
    for (let i = 0; i < 3; i++) {
      this.fx.put('turn-ring', rig.x, rig.y, {
        size: 260,
        grow: 3,
        life: 460,
        tint: 0xffd9a0,
        alpha: 0.35,
      });
      await clock.wait(140);
    }
    await clock.wait(180);
    await this.claws(WIDE, REST, 260);
  }

  private claws(from: Readonly<ClawPose>, to: Readonly<ClawPose>, ms: number): Promise<void> {
    return this.clock.tween(ms, (t) => {
      this.rig.left = mixClaw(from, to, t);
      this.rig.right = mixClaw(from, to, t);
    });
  }

  /* ----------------------------------------------------------- my turn */

  private async myTurn(): Promise<void> {
    if (!this.sunNear()) this.banner(true);
    this.stats.turns += 1;
    // Her tail hangs over the right one.
    this.rig.side = this.duel.open === 'tail' && this.rig.tip.x < 0 ? 1 : -1;
    await this.stance(320);
    const squad = await this.choose();
    if (squad === 'watar') await this.volley();
    else if (squad === 'haddam' || squad === 'sanad') await this.melee(squad);
    else if (squad === 'sakhr') await spears(this);
    else if (squad === 'barq') await charge(this);
    else if (squad === 'shoela') await pots(this);
    else await healing(this);
    this.pad.hide();
    if (this.duel.health <= 0) return;
    if (squad !== 'balsam') await this.nursed();
    if (!(await this.enrage())) await this.stance();
    if (!this.duel.stopped) await this.wide(300);
  }

  /** Balsam's people reach a few of the fallen while the others fight. */
  private async nursed(): Promise<void> {
    const up = nurse(this.duel);
    const back = SQUADS.reduce((n, s) => n + up[s], 0);
    if (!back) return;
    for (const s of SQUADS) this.men.raise(s, up[s]);
    play('heal');
    this.fx.word(WIDTH / 2, this.front + 30, `بلسم قوّم ${arDigits(back)}`, '#9dffb0', 26, 900);
    await this.clock.wait(300);
  }

  /** The last turns before dark are called out, in place of whose turn it is. */
  private sunNear(): boolean {
    const left = DUEL.sunset - this.duel.turn;
    if (left > 3) return false;
    const words = ['آخر دور قبل الغروب!', 'فاضل دورين على الغروب', `فاضل ${arDigits(3)} أدوار على الغروب`];
    this.fx.word(WIDTH / 2, this.front - 56, words[left - 1] ?? '', '#ffb04a', 30, 1500);
    return true;
  }

  /** Where the chosen limb is now; her chest when she has none left. */
  mark(): Point {
    return this.target ? this.rig.limbAt(this.target) : this.rig.chestAt();
  }

  /** Where they stand who strike it from close by. */
  foot(): Point {
    const { rig, target } = this;
    if (target === 'tail') return { x: rig.tipAt().x, y: rig.tipAt().y - 4 };
    return { x: rig.x + (target === 'claws' ? rig.side * 96 : 0), y: rig.y + 64 * rig.size };
  }

  /** She meets them with it: a high tail comes down, a lifted claw reaches out. */
  async lower(): Promise<void> {
    const { rig, clock, target } = this;
    if (target === 'tail' && rig.strike < 0.8) await this.dropTail(320);
    if (target === 'claws' && this.duel.open !== 'claws') {
      const side = rig.side < 0 ? 'left' : 'right';
      const from = rig[side];
      await clock.tween(260, (t) => (rig[side] = mixClaw(from, { dx: -8, dy: 6, turn: 34, size: 1.1 }, t)));
    }
  }

  private dropTail(ms: number): Promise<void> {
    const { rig } = this;
    const from = { ...rig.tip, strike: rig.strike };
    const to = rig.toLocal({ x: this.home.x + 98, y: this.front - 62 });
    this.tailOver(true);
    return this.clock.tween(ms, (t) => {
      rig.tip = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      rig.strike = from.strike + (0.9 - from.strike) * t;
    });
  }

  /** The blow falls: the rules, the pieces that fly off her, and who stands in front from now on. */
  land(squad: Squad, grades: readonly Grade[]): Struck {
    const { duel, men, target } = this;
    const before = men.front;
    const result = strike(duel, squad, target, grades);
    men.lead = duel.lead;
    if (men.front !== before) this.stepped = men.front;
    // Seen when it lands: `hurt` comes with the arrows, the fire and the blades.
    this.landed = (at) => {
      if (target) this.strip(target, result.bared ? at : null);
      if (target && result.broken) void this.tearOff(target);
      else if (result.coated && !result.layers && squad !== 'balsam' && grades.some((g) => g !== 'miss'))
        this.fx.word(near(at.x, 90), at.y + 60, 'الدرع زي ما هو', FAIR, 24, 1100);
    };
    return result;
  }

  /** Pieces of a coat fly off her. */
  private strip(limb: Limb, bared: Point | null): void {
    const { rig, fx, duel } = this;
    const part = duel.parts[limb];
    const gone = rig.shed(limb, part.layers);
    if (!gone.length) return;
    play('burst');
    for (const p of gone) {
      const away = p.x < rig.x ? -1 : 1;
      fx.put(coatArt(part.coat), p.x, p.y, {
        size: limb === 'belly' ? 60 : 40,
        grow: 1,
        life: 900,
        vx: away * (90 + Math.random() * 140),
        vy: -200 - Math.random() * 120,
        fall: 760,
        spin: away * (5 + Math.random() * 6),
      });
      fx.sparks(p.x, p.y, 8);
    }
    if (bared) fx.word(near(bared.x, 80), bared.y + 62, 'الدرع وقع!', GOOD, 30, 1200);
  }

  /** The fire on her takes  /** The fire on her takes its share before she moves. */
  private async smoke(): Promise<void> {
    const hit = burnTick(this.duel);
    if (!hit) return;
    const { rig, fx, clock } = this;
    play('fireTrap');
    for (let i = 0; i < 5; i++)
      fx.put(FX.blaze, rig.x + (i - 2) * 46, rig.y + 20, { size: 76, grow: 1.3, life: 460, vy: -30 });
    rig.jolt = 0.7;
    fx.word(rig.x, rig.y - 20, arDigits(hit), '#ffb04a', 36, 800);
    await clock.wait(480);
    if (this.duel.health > 0 && (await this.enrage())) await this.wide(300);
  }

  /** Once, when she has lost enough: true if it was now. */
  private async enrage(): Promise<boolean> {
    if (!raging(this.duel) || this.rig.image.texture.key === 'beast-rage') return false;
    await this.look(this.home.x, this.home.y + 40, 1.3, 260);
    this.rig.rage();
    this.fx.sparks(this.rig.x, this.rig.y, 40, 0xff7a2a);
    this.boom(16, 90, 0.35, 0xff7a2a);
    this.fx.word(this.home.x, this.home.y - 90, 'هاجت!', BAD, 46);
    await this.stance();
    void this.clock.tween(1500, (t) => (this.dusk = t));
    setMusicPace(1.12);
    play('storm');
    await this.roar();
    return true;
  }

  /** What was caught or struck closes again; what she raises next goes up, and what lies open hangs. */
  private async stance(ms = 0): Promise<void> {
    const { rig, clock, home, duel } = this;
    const { open, raised, stopped } = duel;
    const up = stopped || (raised && rig.lost.has(raised)) ? null : raised;
    const from = {
      x: rig.x,
      y: rig.y,
      size: rig.size,
      roll: rig.roll,
      strike: rig.strike,
      tip: { ...rig.tip },
      chest: rig.chest,
      left: rig.left,
      right: rig.right,
    };
    if (this.stepped)
      this.fx.word(WIDTH / 2, this.front + 22, `${NAMES[this.stepped]} وقف قدام`, '#8ffbea', 28, 1300);
    this.stepped = null;
    const tailDown = from.strike > 0.5;
    const keep = open === 'tail';
    if (!keep) this.pinnedTail = false;
    if (tailDown && !keep) {
      play('sandPit');
      this.fx.dust(rig.tipAt().x, rig.tipAt().y, 6, 50);
      this.cam.shake = 6;
    }
    const arms = open === 'claws' ? LIMP : up === 'claws' ? LIFTED : open === 'belly' ? WIDE : REST;
    const tip = up === 'tail' ? HIGH_TIP : REST_TIP;
    const chest = open === 'belly' ? 1 : up === 'belly' ? 0.55 : 0;
    const roll = open === 'claws' ? 6 : open === 'belly' ? -6 : 0;
    const size = up === 'belly' ? SIZE * 1.05 : SIZE;
    const lift = up === 'belly' ? -12 : 0;
    // A tail that was struck out of the air falls on the sand beside her.
    if (keep && !tailDown) await this.dropTail(260);
    await clock.tween(ms || (tailDown ? 420 : 260), (t) => {
      rig.x = from.x + (home.x - from.x) * t;
      rig.y = from.y + (home.y + lift - from.y) * t;
      rig.size = from.size + (size - from.size) * t;
      rig.roll = from.roll + (roll - from.roll) * t;
      rig.chest = from.chest + (chest - from.chest) * t;
      if (!keep) {
        rig.strike = from.strike * (1 - t);
        rig.tip = {
          x: from.tip.x + (tip.x - from.tip.x) * t,
          y: from.tip.y + (tip.y - from.tip.y) * t,
        };
      }
      rig.left = mixClaw(from.left, arms, t);
      rig.right = mixClaw(from.right, arms, t);
    });
    if (!keep) this.tailOver(false);
    if (up === 'belly')
      for (const side of [-1, 1]) this.fx.dust(home.x + side * 105, home.y + 100, 3, 50, 40);
    this.men.form(150);
  }

  private choose(): Promise<Squad> {
    const { picked, wounded } = this.duel;
    // With nothing at all to do, whoever is left may still pass the turn.
    const idle = !picked.some((s) => canAct(this.duel, s));
    const at = targets(this.duel);
    this.target = at.find((l) => l === this.duel.raised) ?? at[0] ?? null;
    this.marking = true;
    // With two places to strike, a touch on her says which.
    this.onPress = (_, p) => {
      const far = (l: Limb) => {
        const q = this.onGlass(this.rig.limbAt(l));
        return Math.hypot(p.x - q.x, p.y - q.y);
      };
      const [limb] = [...at].sort((a, b) => far(a) - far(b));
      if (!limb || limb === this.target || far(limb) > 62) return;
      this.target = limb;
      play('tap');
    };
    return new Promise((done) => {
      const ask = kitText(
        this,
        WIDTH / 2,
        this.h - 176,
        at.length > 1 ? 'دوس على المكان، واختار فرقة' : 'اختار فرقة',
        {
          size: 20,
          font: 'display',
          color: COLORS.cream,
          align: 'center',
          stroke: '#2a1206',
        },
      );
      const box = this.add.container(0, 190, [ask]);
      this.cards = box;
      const w = 118;
      picked.forEach((squad, i) => {
        const men = this.duel.men[squad];
        const c = this.add.container(WIDTH / 2 + (1 - i) * 125, this.h - 158);
        const count = this.add.graphics();
        count.fillStyle(0x1f6f66, 1).fillCircle(w / 2 - 20, 20, 15);
        count.lineStyle(2, 0xf2c14e, 1).strokeCircle(w / 2 - 20, 20, 15);
        const text = (y: number, s: string, size: number, color: string, display = false) =>
          kitText(this, 0, y, s, {
            size,
            color,
            align: 'center',
            ...(display ? { font: 'display' as const } : { bold: true }),
          });
        c.add([
          kitPanel(this, -w / 2, 0, w, 146, 'paper'),
          this.add.image(0, 84, `v6c:${squad}`, 'front_idle_0').setOrigin(0.5, 0.906).setDisplaySize(92, 92),
          this.add.image(24 - w / 2, 22, icon(squad)).setDisplaySize(40, 40),
          count,
          text(20, arDigits(men), 16, COLORS.cream).setX(w / 2 - 20),
          text(99, NAMES[squad], 21, COLORS.ink, true),
          text(121, squad === 'balsam' && wounded < 1 ? 'مفيش جرحى' : ACTS[squad], 13, COLORS.inkSoft),
        ]);
        box.add(c);
        if (men <= 0 || !(idle || canAct(this.duel, squad))) {
          c.setAlpha(0.4);
          return;
        }
        const hit = this.add.zone(0, 73, w + 6, 150).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (this.cards !== box) return;
          this.cards = null;
          this.marking = false;
          this.onPress = null;
          play('confirm');
          c.setScale(0.94);
          this.tweens.add({
            targets: box,
            y: 190,
            alpha: 0,
            duration: 200,
            delay: 60,
            onComplete: () => box.destroy(),
          });
          done(squad);
        });
        c.add(hit);
      });
      this.tweens.add({ targets: box, y: 0, duration: 260, ease: 'Back.easeOut' });
    });
  }

  /** Watar: press to draw, and let go as the ring shuts on the limb. */
  private async volley(): Promise<void> {
    const { clock, rig, duel, men } = this;
    const { bow } = DUEL;
    // Her belly she covers with her claws, unless it lies open; any other limb is there to be hit.
    const chest = (this.target ?? 'belly') === 'belly';
    const open = !chest || duel.open === 'belly';
    const archers = men.of('watar');
    void this.look(this.home.x, this.home.y + 90, 1.12, 500);
    const { pad } = this;
    const pull = () => pad.show(icon('watar'), 'دوس وفضّل دايس', 'hold');
    pull();
    pad.fill = 0;
    await clock.wait(250);
    let drawn = -1;
    let loose = -1;
    /** The first time she waits, bare, until the finger lifts; before that a lift only asks for a new try. */
    let lesson = !this.learned.has('bow');
    this.onPress = () => {
      if (drawn >= 0) return;
      drawn = clock.now;
      const mine = drawn;
      const held = () => loose < 0 && drawn === mine;
      pad.tell('فضّل دايس…');
      men.play(archers, 'attack', 0);
      play('draw');
      for (const m of archers)
        void clock.wait(200 + m.nudge * 260).then(() => {
          if (held()) men.play([m], 'attack', 1);
        });
      void clock.wait(bow.full).then(() => {
        if (!held()) return;
        men.play(archers, 'attack', 2);
        for (const m of archers)
          this.fx.put('turn-glow', m.x - 15, m.y - 32, {
            size: 16,
            life: 240,
            grow: 0.4,
            add: true,
            tint: 0xfff2c0,
          });
        play('aimed');
      });
    };
    this.onLift = (at) => {
      if (drawn < 0 || loose >= 0) return;
      if (!lesson) {
        loose = at;
        return;
      }
      drawn = -1;
      men.play(archers, 'idle');
      pull();
      pad.fill = 0;
      pad.flash('miss', 'بدري! شد تاني');
    };

    // She breathes behind her claws: sometimes half open to tempt, without a ring, then bare for a moment.
    const baseL = rig.left;
    const closed = open ? baseL : SHUT;
    /** The moments at which the ring is shut. */
    const chances: number[] = [];
    let stop = false;
    const full = () => drawn >= 0 && clock.now >= drawn + bow.full;
    const breathe = async () => {
      if (!open) await this.claws(REST, SHUT, 260);
      await clock.when(() => stop || full());
      while (!stop) {
        await clock.wait(open ? 100 + this.rng() * 600 : 200 + this.rng() * 900);
        if (stop) return;
        if (!open && this.rng() < 0.35) {
          const half = mixClaw(SHUT, WIDE, 0.32);
          await this.claws(SHUT, half, 130);
          await this.claws(half, SHUT, 170);
          await clock.wait(200 + this.rng() * 400);
          if (stop) return;
        }
        const from = clock.now;
        const when = from + bow.ring * (raging(duel) ? DUEL.rush : 1);
        chances.push(when);
        this.ring = { at: this.mark(), from, when, gold: bow.perfect };
        await clock.until(when - 150);
        if (stop) return;
        if (chest) {
          void clock.tween(120, (t) => (rig.chest = Math.max(rig.chest, t)));
          await this.claws(closed, WIDE, 140);
        }
        await clock.until(when + bow.late);
        if (stop) return;
        this.ring = null;
        await clock.until(when + bow.ok);
        if (stop) return;
        if (!chest) continue;
        if (!open) void clock.tween(140, (t) => (rig.chest = 1 - t));
        await this.claws(WIDE, closed, 150);
      }
    };
    void breathe();
    await clock.when(() => {
      const now = clock.now;
      if (drawn < 0) return false;
      pad.fill = Math.min(1, (now - drawn) / bow.full);
      if (loose >= 0) return true;
      const last = chances.at(-1) ?? Infinity;
      const gold = !!this.ring && now >= last - bow.perfect;
      if (full()) {
        pad.state = gold ? 'go' : 'ready';
        if (gold) pad.tell('سيب!', 'lift');
        else pad.tell(!lesson && now > drawn + bow.tired - 900 ? 'الإيد تعبت!' : 'سيب لما الدايرة تقفل');
      }
      if (lesson && full() && this.ring && now >= last - 25) {
        lesson = false;
        void this.teach(
          'bow',
          { ...this.onGlass(this.mark()), r: 62 },
          'سيب دلوقتي!',
          'الدايرة قفلت',
          'lift',
        );
      }
      if (!lesson && now > drawn + bow.tired) loose = now;
      return loose >= 0;
    });
    this.onPress = this.onLift = null;
    this.ring = null;
    pad.hide();
    stop = true;
    const drew = loose - drawn >= bow.full;
    const off = chances.map((t) => loose - t).sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? -Infinity;
    const grade: Grade =
      !drew || Math.abs(off) > bow.ok ? 'miss' : off >= -bow.perfect && off <= bow.late ? 'perfect' : 'ok';
    const word = !drew
      ? 'الشدة ما كملتش'
      : loose - drawn >= bow.tired
        ? 'الإيد تعبت!'
        : grade === 'perfect'
          ? null
          : off < 0
            ? 'بدري!'
            : 'اتأخرت!';
    men.play(archers, 'attack', 3);
    play('arrows');
    this.cam.shake = 3;
    const target = this.mark();
    const result = this.land('watar', [grade]);
    if (grade === 'perfect' && chest) {
      // She stays bare until the arrows are in.
      const [l, r] = [rig.left, rig.right];
      void clock.tween(170, (t) => {
        rig.left = mixClaw(l, WIDE, t);
        rig.right = mixClaw(r, WIDE, t);
        rig.chest = Math.max(rig.chest, t);
      });
    }
    const hits = Math.round(archers.length * (grade === 'perfect' ? 1 : grade === 'ok' ? 0.6 : 0.3));
    const flights = archers.map((m, i) => this.arrow(m, target, i < hits, grade === 'perfect' ? 44 : 60));
    await clock.wait(400);
    play('arrowsHit');
    play(grade === 'perfect' ? 'hitHeavy' : 'hit');
    await Promise.all(flights);
    await this.hurt(result.damage, grade, word, target);
    men.play(archers, 'idle');
  }

  /** One arrow: into her, where it stays, or into the sand beside her. */
  private async arrow(
    m: { x: number; y: number; nudge: number },
    target: Point,
    good: boolean,
    spread: number,
  ): Promise<void> {
    const { clock, fx } = this;
    const any = () => Math.random() - 0.5;
    const from = { x: m.x - 14, y: m.y - 34 };
    const to = good
      ? { x: target.x + any() * spread * 1.7, y: target.y - 6 + any() * spread * 1.5 }
      : {
          x: target.x + (any() < 0 ? -1 : 1) * (100 + Math.random() * 70),
          y: this.home.y + 90 + Math.random() * 60,
        };
    await clock.wait(m.nudge * 110);
    const im = new Phaser.GameObjects.Image(this, from.x, from.y, FX_KEY, String(FX.arrow)).setDisplaySize(
      34,
      34,
    );
    fx.box.add(im);
    let was = from;
    const arc = 60 + Math.random() * 50;
    await clock.tween(
      430,
      (t) => {
        const at = {
          x: from.x + (to.x - from.x) * t,
          y: from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * arc,
        };
        im.setPosition(at.x, at.y).setRotation(Math.atan2(at.y - was.y, at.x - was.x));
        was = at;
      },
      linear,
    );
    if (!good) {
      fx.put(FX.stuck, to.x, to.y - 8, { size: 34, life: 1600, grow: 1 });
      im.destroy();
      return;
    }
    this.rig.jolt = Math.max(this.rig.jolt, 0.6);
    fx.put(FX.star, to.x, to.y, { size: 34, life: 200 });
    // Only some stay, so she does not grow a beard of feathers.
    if (m.nudge < 0.25 && this.target === 'belly') this.stick(im, to);
    else im.destroy();
  }

  /** The arrow stays in her for the rest of the fight. */
  stick(im: Phaser.GameObjects.Image, at: Point): void {
    const { body, size } = this.rig;
    const turn = body.rotation;
    const d = { x: (at.x - body.x) / body.scaleX, y: (at.y - body.y) / body.scaleY };
    body.add(im);
    // The head is inside her.
    const arrow = im.texture.key === FX_KEY;
    im.setCrop(0, 0, arrow ? 178 : 100, arrow ? 256 : 128)
      .setPosition(d.x * Math.cos(turn) + d.y * Math.sin(turn), d.y * Math.cos(turn) - d.x * Math.sin(turn))
      .setScale(im.scaleX / size)
      .setRotation(im.rotation - turn);
    this.arrows.push(im);
    if (this.arrows.length > 9) this.arrows.shift()?.destroy();
  }

  /** The number, and how good the hand was. */
  async hurt(
    damage: number,
    grade: Grade,
    word: string | null = null,
    at: Point = this.mark(),
  ): Promise<void> {
    this.landed?.(at);
    this.landed = null;
    const big = damage >= 95;
    this.rig.jolt = 1;
    this.boom(big ? 20 : 9, big ? 120 : 50, big ? 0.35 : 0);
    if (big) {
      this.fx.put(FX.burst, at.x, at.y, { size: 190, life: 380 });
      this.fx.sparks(at.x, at.y, 26);
      play('breach');
      play('beastHurt');
    }
    this.fx.word(at.x, at.y - 40, arDigits(damage), grade === 'perfect' ? GOOD : FAIR, big ? 58 : 40, 1000);
    const praise = word ?? (grade === 'perfect' ? 'مظبوط!' : null);
    if (praise)
      this.fx.word(at.x, at.y + 26, praise, grade === 'miss' ? BAD : grade === 'ok' ? FAIR : GOOD, 26, 900);
    await this.clock.wait(big ? 620 : 420);
  }

  /**
   * Haddam and Sanad: they run up and strike in three waves, and a tap on each drives it in. Sanad's shields lift the
   * fallen besides, and stand tighter for her blow.
   */
  private async melee(squad: 'haddam' | 'sanad'): Promise<void> {
    const { clock, rig, men, fx } = this;
    const mine = men.of(squad);
    const shields = squad === 'sanad';
    this.pad.show(icon(squad), 'دوس لما الدايرة تقفل');
    void this.lower();
    await clock.wait(rig.strike > 0.8 ? 0 : 330);
    const target = this.foot();
    const half = this.target === 'belly' || !this.target ? 104 : 58;
    const inRow = Math.ceil(mine.length / 3);
    mine.forEach((m, i) => {
      const k = Math.floor(i / 3) - (inRow - 1) / 2;
      m.goal = {
        x: near(target.x + (k / Math.max(1, inRow / 2)) * half, 16),
        y: target.y + 24 + (i % 3) * 20,
        speed: 420,
      };
    });
    men.play(mine, 'walk');
    play('charge');
    void this.look((target.x + WIDTH / 2) / 2, target.y - 10, 1.3, 700);
    await clock.wait(500);
    const wave = (b: number) => mine.filter((_, i) => i % 3 === b);
    const rest = shields ? ('skill' as const) : ('attack' as const);
    const grades = await this.beats(
      (b) => men.play(wave(b), rest, 0),
      (b) => men.play(wave(b), rest, 1),
      (b, grade) => {
        const good = grade === 'perfect';
        if (shields) men.play(wave(b), 'block', 1);
        else men.play(wave(b), 'attack', 2);
        rig.jolt = 0.7;
        play(shields ? 'shieldWall' : good ? 'hitHeavy' : 'slash');
        if (shields) play('clash');
        this.boom(good ? 12 : 5, good ? 70 : 20);
        for (const m of wave(b))
          if (shields) fx.sparks(m.x, m.y - 28, 1, 0xbffff4);
          else fx.put(FX.slash, m.x, m.y - 40, { size: 50, life: 200, turn: -0.8 });
        if (shields) fx.ring(target.x, target.y, good ? 380 : 220, 0x8ffbea, 460, 0.35);
        fx.put(FX.rocks, target.x, target.y - 14, { size: good ? 130 : 80, life: 380 });
      },
    );
    this.pad.hide();
    const result = this.land(squad, grades);
    await clock.wait(120);
    const good = grades.filter((g) => g === 'perfect').length;
    await this.hurt(
      result.damage,
      good === 3 ? 'perfect' : good ? 'ok' : 'miss',
      good === 3 ? 'ولا غلطة!' : null,
      { x: target.x, y: target.y - 60 },
    );
    const back = SQUADS.reduce((n, s) => n + result.raised[s], 0);
    if (back) {
      play('heal');
      for (const s of SQUADS) men.raise(s, result.raised[s]);
      fx.word(WIDTH / 2, this.front + 10, `رجع ${arDigits(back)}`, GOOD, 32);
    }
    men.play(mine, 'idle');
    men.form(320);
    await clock.wait(back ? 450 : 250);
  }

  /** A limb comes off for good. */
  private async tearOff(limb: Limb): Promise<void> {
    const { rig, clock, fx } = this;
    const at = this.mark();
    clock.scale = 0.35;
    play('burst');
    this.boom(26, 160, 0.7);
    rig.lost.add(limb);
    const fly = (key: string, x: number, y: number, size: number) =>
      fx.put(key, x, y, {
        size,
        grow: 1,
        life: 1200,
        vx: (Math.random() - 0.5) * 320,
        vy: -180 - Math.random() * 160,
        fall: 700,
        spin: (Math.random() - 0.5) * 14,
      });
    if (limb === 'tail') {
      this.pinnedTail = false;
      rig.strike = 0;
      rig.tip = { ...REST_TIP };
      this.tailOver(false);
      for (let i = 0; i < 9; i++) fly('beast-segment', at.x + (i - 4) * 9, at.y - 20 - i * 10, 34);
      fly('beast-stinger', at.x, at.y - 10, 30);
    } else if (limb === 'claws') {
      fly('beast-claw_left', rig.x - 100, rig.y + 40, 90);
      fly('beast-claw_right', rig.x + 100, rig.y + 40, 90);
    } else for (let i = 0; i < 4; i++) fx.put(FX.rocks, at.x, at.y, { size: 120 + i * 30, life: 500 });
    fx.word(near(at.x, 130), at.y - 84, BROKEN[limb], GOOD, 34, 1200);
    await clock.wait(330);
    clock.scale = 1;
  }

  /** Three beats told by a ring that closes on the button; a tap belongs to the next one still open. */
  private async beats(
    onRest: (b: number) => void,
    onLift: (b: number) => void,
    onLand: (b: number, grade: Grade) => void,
  ): Promise<Grade[]> {
    const { clock, pad } = this;
    const lead = 640;
    const lesson = !this.learned.has('beat');
    const times: number[] = [];
    let t = clock.now + 650;
    for (let b = 0; b < 3; b++) {
      times.push(t);
      t += 620 + this.rng() * 400;
    }
    const taps: (number | null)[] = [null, null, null];
    pad.beats(3);
    let next = 0;
    this.onPress = (tap) => {
      if (lesson && !this.learned.has('beat')) return;
      const b = times.findIndex((x, i) => i >= next && taps[i] === null && Math.abs(tap - x) < 430);
      if (b < 0) return;
      const off = tap - (times[b] as number);
      taps[b] = off;
      const g = beat(off);
      const word = g === 'perfect' ? 'مظبوط' : off < 0 ? 'بدري' : 'متأخر';
      pad.pip(b, g);
      pad.flash(g, word);
    };
    for (let b = 0; b < 3; b++) {
      const when = times[b] as number;
      await clock.until(when - lead);
      onRest(b);
      void clock.tween(lead, (k) => (pad.closing = k), linear);
      await clock.until(when - 260);
      onLift(b);
      await clock.until(when);
      if (b === 0 && lesson)
        await this.teach('beat', { x: pad.x, y: pad.y, r: 66 }, 'دوس دلوقتي!', 'الدايرة قفلت', 'tap');
      pad.closing = null;
      const early = taps[b] ?? null;
      onLand(b, beat(early));
      // A tap a little after the blow still counts for it.
      if (early === null) await clock.when(() => taps[b] !== null || clock.now >= when + DUEL.beat.ok);
      if (taps[b] === null) {
        pad.pip(b, 'miss');
        pad.flash('miss', 'فاتتك');
      }
      next = b + 1;
    }
    this.onPress = null;
    return taps.map((x) => beat(x));
  }

  /* ---------------------------------------------------------- her turn */

  private async herTurn(): Promise<void> {
    const { clock, duel, men } = this;
    const attack = nextAttack(duel, this.rng);
    const { pad } = this;
    this.banner(false);
    const start = clock.now;
    /** Until the first blow of each kind is shown, a touch does nothing. */
    let early = !this.learned.has(attack.kind);
    const words = () => (duel.turn < 4 && this.tries === 1 ? 'دوس لما الدايرة تقفل' : '');
    pad.show(icon('sanad'), early ? 'استنى…' : words());
    const taps: { at: number; used: boolean }[] = [];
    let free = 0;
    let wasted = 0;
    const line = () => men.of(men.front);
    this.onPress = (at) => {
      if (early || at < free || !line().length) return;
      const mine = { at, used: false };
      taps.push(mine);
      free = at + DUEL.guard.lock;
      men.play(line(), 'block', 1);
      play('shieldWall');
      for (const m of line())
        if (m.nudge < 0.4) this.fx.put('turn-glow', m.x, m.y - 22, { size: 30, life: 180, add: true });
      void clock.wait(DUEL.guard.up).then(() => {
        if (mine.used) return;
        // Nothing came: the arms drop, and the more often it happens the longer they need.
        wasted += 1;
        free = mine.at + lockAfter(wasted);
        men.play(line(), 'kneel');
        void clock.until(free).then(() =>
          men.play(
            line().filter((m) => m.clip === 'kneel'),
            'idle',
          ),
        );
      });
    };
    pad.watch = (): PadState => {
      if (early) return 'wait';
      if (clock.now < free || !line().length) return 'locked';
      return this.ring && this.ring.when - clock.now <= this.ring.gold ? 'go' : 'ready';
    };
    const grades: Grade[] = [];
    const guard: Guard = async (blow, at, spread) => {
      const when = start + blow.at;
      if (early) {
        // A hair before it lands: the fight waits for the hand.
        await clock.until(when - 30);
        const spot = this.onGlass({ x: at.x, y: at.y - 14 });
        const why = {
          sting: 'الدايرة قفلت وديلها نازل',
          claw: 'الدايرة قفلت وكلّابتها نازلة',
          dive: 'الدايرة قفلت وطالعة من تحتكم',
        };
        early = false;
        await this.teach(blow.kind, { ...spot, r: 74 }, 'دوس دلوقتي!', why[blow.kind], 'tap');
        pad.tell(words());
      }
      await clock.until(when);
      const best = () => {
        const met = taps
          .filter((t) => !t.used)
          .map((t) => ({ t, g: judge(t.at - when, duel.braced) }))
          .filter((x) => x.g !== 'miss');
        return met.find((x) => x.g === 'perfect') ?? met[0];
      };
      // The blow hangs for a blink, in which a tap that is a hair late still saves them.
      if (!best()) await clock.when(() => !!best() || clock.now >= when + DUEL.guard.after);
      this.ring = null;
      const hit = best();
      const grade = hit?.g ?? 'miss';
      if (hit) {
        hit.t.used = true;
        wasted = 0;
        free = clock.now + DUEL.guard.lockGood;
      }
      const soon = taps.some((t) => !t.used && t.at > when - 1300 && t.at < when);
      pad.flash(grade);
      this.impact(blow, grade, at, spread, soon);
      grades.push(grade);
      this.stats.blows += 1;
      if (grade === 'miss') this.stats[soon ? 'early' : 'late'] += 1;
      if (grade === 'perfect') this.stats.caught += 1;
      return grade;
    };
    if (attack.kind === 'sting') await this.sting(attack.blows, start, guard);
    else if (attack.kind === 'claw') await this.clawing(attack.blows, start, guard);
    else await this.dive(attack.blows[0] as Blow, start, guard);
    this.onPress = null;
    pad.hide();
    const { front } = ranks(duel);
    const was = duel.raised;
    const open = endAttack(duel, attack, grades, this.rng);
    if (open) this.strip(open, null);
    if (outcome(duel)) return;
    men.play(
      line().filter((m) => m.clip === 'block' || (m.clip === 'kneel' && !open)),
      'idle',
    );
    if (!open) {
      if (!grades.includes('miss') && was && !fits(front, attack.kind) && !this.slipped) {
        // Told once: the guard was good, the squad was not the one.
        this.slipped = true;
        this.fx.word(WIDTH / 2, this.home.y + 130, `${NAMES[front]} معرفش يمسكها`, FAIR, 28, 1300);
      }
      if (grades.at(-1) === 'miss') {
        const hurt = men
          .standing()
          .filter((m) => m.clip === 'idle' && m.y < this.front + 80 && m.nudge < 0.6);
        men.play(hurt, 'kneel');
        void clock.wait(650).then(() =>
          men.play(
            hurt.filter((m) => m.up && m.clip === 'kneel'),
            'idle',
          ),
        );
      }
      await this.stance();
    } else {
      this.fx.word(WIDTH / 2, this.home.y + 130, CAUGHT[open], GOOD, 38, 1000);
      men.form(150);
      // Whoever does not hold her down rejoices.
      men.cheer(men.standing().filter((m) => m.clip !== 'kneel'));
      play('charge');
    }
    await clock.wait(350);
    await this.wide(280);
  }

  /** What a blow does where it lands, by how it was met. */
  private impact(blow: Blow, grade: Grade, at: Point, spread: number, early: boolean): void {
    const { men, fx, duel } = this;
    const lost = takeBlow(duel, blow, grade);
    const fallen = SQUADS.reduce((n, s) => n + lost[s], 0);
    if (grade === 'perfect') {
      men.play(men.of(men.front), 'block', 1);
      play('brace');
      play('hitHeavy');
      this.boom(18, 130, 0.5);
      fx.put(FX.star, at.x, at.y - 18, { size: 210, grow: 1.35, life: 300 });
      fx.put(FX.spark, at.x, at.y - 18, { size: 120, grow: 1.9, life: 420, add: true });
      fx.sparks(at.x, at.y - 14, 30);
      fx.ring(at.x, at.y, 340, 0xfff2c0);
      fx.word(near(at.x, 100), at.y - 86, 'صدّة!', GOOD, 46, 800);
      men.shove(at, 70, 7);
    } else {
      const all = grade === 'miss';
      play(all ? 'breach' : 'brace');
      if (all) play('hitHeavy');
      this.boom(all ? 24 : 12, all ? 90 : 50, all ? 0.4 : 0, 0xff3a1a);
      fx.dust(at.x, at.y, all ? 10 : 5, spread);
      fx.put(all ? FX.rocks : FX.star, at.x, at.y - 24, { size: all ? 170 : 90, life: 420 });
      if (all) fx.put(FX.broken, at.x, at.y - 40, { size: 90, life: 520, vy: -90, spin: 3 });
      const word = !all ? 'نص صدّة' : early ? 'بدري!' : 'اتأخرت!';
      fx.word(near(at.x, 110), at.y - 92, word, all ? BAD : FAIR, all ? 40 : 30, 800);
      men.shove(at, 130, all ? 26 : 12);
    }
    for (const s of SQUADS) men.fell(s, lost[s], at, grade === 'miss' ? 1.1 : 0.7);
    if (fallen) fx.word(near(at.x + 84, 40), at.y - 26, `-${arDigits(fallen)}`, BAD, 32, 1000);
  }

  /** Whether the front line holds what it has just met. */
  private holds(kind: AttackKind, grades: readonly Grade[]): boolean {
    return !grades.includes('miss') && fits(ranks(this.duel).front, kind) && this.duel.raised !== null;
  }

  private warnOf(blow: Blow, start: number, at: Point): void {
    const { perfectBefore, braced } = DUEL.guard;
    this.ring = {
      at: { x: at.x, y: at.y - 14 },
      from: start + blow.at - blow.tell,
      when: start + blow.at,
      gold: perfectBefore + (this.duel.braced ? braced : 0),
    };
  }

  private laneX(lane: number): number {
    return WIDTH / 2 + lane * 108;
  }

  private async sting(blows: readonly Blow[], start: number, guard: Guard): Promise<void> {
    const { rig, clock } = this;
    void this.look(WIDTH / 2, this.h / 2 - 20, 1.06, 500);
    const go = (from: Point, to: Point, ms: number, straight: readonly [number, number], ease = inOut) =>
      clock.tween(
        ms,
        (t) => {
          rig.tip = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
          rig.strike = straight[0] + (straight[1] - straight[0]) * t;
        },
        ease,
      );
    for (const [i, blow] of blows.entries()) {
      const at = { x: this.laneX(blow.lane), y: this.front - 2 };
      const aim = rig.toLocal(at);
      const up = { x: 34 + blow.lane * 14, y: -118 };
      const shade = { x: at.x, y: at.y + 6, r: 20, dark: 0 };
      this.shades = [shade];
      play('sandPit');
      void this.claws(rig.left, { ...REST, turn: 24, dy: -8 }, 400);
      const rise = i ? 380 : 620;
      void clock.tween(rise, (t) => {
        shade.dark = 0.3 * t;
        shade.r = 20 + 26 * t;
      });
      await go({ ...rig.tip }, up, rise, [rig.strike, 0]);
      if (blow.feint !== undefined) {
        // She pretends: a short jerk without the gleam on her sting.
        await clock.until(start + blow.feint);
        const half = { x: up.x + (aim.x - up.x) * 0.36, y: up.y + (aim.y - up.y) * 0.36 };
        play('draw');
        await go(up, half, 130, [0, 0.25], inCubic);
        if (!this.learned.has('feint')) {
          this.learned.add('feint');
          this.fx.word(WIDTH / 2, this.home.y + 96, 'خدعة! استنى الدايرة', BAD, 34, 900);
        }
        await go(half, up, 300, [0.25, 0]);
      }
      const sting = blow.tell;
      await clock.until(start + blow.at - sting);
      this.warnOf(blow, start, at);
      // The true sign: the sting gleams and the tail coils back.
      const tip = rig.tipAt();
      this.fx.put(FX.spark, tip.x, tip.y + 8, { size: 120, life: 420, spin: 3, add: true });
      play('aimed');
      const back = { x: up.x + 18, y: up.y - 20 };
      await go(up, back, sting - 200, [0, 0], outCubic);
      this.tailOver(true);
      shade.dark = 0.55;
      const landed = guard(blow, at, 90);
      await go(back, aim, Math.max(20, start + blow.at - clock.now), [0, 1], inCubic);
      const grade = await landed;
      this.shades = [];
      if (i < blows.length - 1) await clock.wait(90);
      else if (this.holds('sting', [grade])) await this.pinned(at);
      else await clock.wait(420);
    }
  }

  /** The shields hold her tail: she tugs and cannot get it out. */
  private async pinned(at: Point): Promise<void> {
    const { rig, clock, men } = this;
    const holders = men.of(men.front).filter((m) => Math.abs(m.x - at.x) < 100);
    void this.look((at.x + WIDTH / 2) / 2, at.y - 70, 1.3, 260);
    const y = this.home.y;
    // Until the player's next blow is over.
    this.pinnedTail = true;
    const held = () => this.pinnedTail && rig.strike === 1;
    const tug = async () => {
      while (held()) {
        await clock.tween(
          420,
          (t) => {
            if (!held()) return;
            const pull = Math.sin(t * Math.PI);
            rig.y = y - pull * 7;
            rig.tip = rig.toLocal({ x: at.x + Math.sin(clock.now / 25) * 2, y: at.y - pull * 3 });
          },
          linear,
        );
        await clock.wait(260);
      }
    };
    void tug();
    await clock.wait(620);
    men.play(holders, 'kneel');
  }

  private async clawing(blows: readonly Blow[], start: number, guard: Guard): Promise<void> {
    const { rig, clock, home } = this;
    this.clawsOver(true);
    void this.look(WIDTH / 2, this.h / 2 - 10, 1.05, 500);
    let last: Grade = 'miss';
    const met: Grade[] = [];
    for (const [i, blow] of blows.entries()) {
      const side = blow.right ? 'right' : 'left';
      const { tell } = blow;
      const swing = blow.right ? 190 : 230;
      const when = start + blow.at;
      const at = { x: this.laneX(blow.lane * 0.75), y: this.front - 4 };
      // The claw stays on her shoulder: she throws her whole body at the line to bring it there.
      const high: ClawPose = { dx: -4, dy: -10, turn: 96, size: 1.08 };
      const drawn: ClawPose = { dx: -8, dy: -16, turn: 138, size: 1.14 };
      const hit: ClawPose = { dx: 4, dy: 2, turn: 6, size: 1.16 };
      const past: ClawPose = { dx: 12, dy: 0, turn: -52, size: 1.14 };
      const near = { y: Math.max(home.y + 34, this.front - 168), size: 1.7 };
      const body = (to: { y: number; size: number }, ms: number, ease = inOut) => {
        const from = { y: rig.y, size: rig.size };
        return clock.tween(
          ms,
          (t) => {
            rig.y = from.y + (to.y - from.y) * t;
            rig.size = from.size + (to.size - from.size) * t;
          },
          ease,
        );
      };
      const move = (from: Readonly<ClawPose>, to: Readonly<ClawPose>, ms: number, ease = inOut) =>
        clock.tween(Math.max(20, ms), (t) => (rig[side] = mixClaw(from, to, t)), ease);
      const lean = rig.roll;
      const goal = blow.right ? -7 : 7;
      const space = Math.max(20, when - tell - clock.now);
      const shade = { x: at.x, y: at.y + 8, r: 40, dark: 0.12 };
      this.shades = [shade];
      play('sandPit');
      void clock.tween(Math.min(320, space), (t) => (rig.roll = lean + (goal - lean) * t));
      void body({ y: home.y - 12, size: SIZE * 0.97 }, Math.min(300, space));
      await move({ ...rig[side] }, high, Math.min(i ? 240 : 480, space));
      await clock.until(when - tell);
      // The sign: the claw gleams and is pulled right back.
      this.warnOf(blow, start, at);
      const gleam = { x: rig.x + (blow.right ? 92 : -92) * rig.size, y: rig.y - 76 * rig.size };
      this.fx.put(FX.spark, gleam.x, gleam.y, { size: 120, life: 420, spin: 3, add: true });
      play('draw');
      shade.dark = 0.4;
      await move(high, drawn, tell - swing, outCubic);
      play('slash');
      void clock.tween(swing, (t) => (rig.roll = goal * (1 - 2 * t)));
      void body(near, swing, inCubic);
      this.fx.dust(rig.x, rig.y + 80 * rig.size, 6, 120, 54);
      const landed = guard(blow, at, 120);
      await move(drawn, hit, when - clock.now, inCubic);
      last = await landed;
      met.push(last);
      this.shades = [];
      if (last === 'perfect') void move(hit, { ...high, turn: 128 }, 180, outCubic);
      else {
        this.fx.put(FX.slash, at.x, at.y - 24, { size: 210, life: 240, turn: blow.right ? 2.6 : 0.4 });
        // The same claw may already be on its way up for the next blow.
        if (blows[i + 1]?.right !== blow.right)
          void move(hit, past, 130, outCubic).then(() => move(past, REST, 260));
      }
      // Off the shields she is thrown back, else she draws back by herself.
      await body({ y: home.y, size: SIZE }, last === 'perfect' ? 200 : 260, outCubic);
    }
    await clock.wait(260);
    this.clawsOver(false);
    if (!this.holds('claw', met)) return;
    // She reels, claws hanging and chest bare.
    const [l, r, lean] = [rig.left, rig.right, rig.roll];
    this.cam.shake = 7;
    play('hit');
    await clock.tween(360, (t) => {
      rig.left = mixClaw(l, { dx: -4, dy: 8, turn: 22, size: 1 }, t);
      rig.right = mixClaw(r, { dx: -4, dy: 10, turn: 30, size: 1 }, t);
      rig.roll = lean + (9 - lean) * t;
      rig.chest = 0.6 * t;
    });
  }

  private async dive(blow: Blow, start: number, guard: Guard): Promise<void> {
    const { rig, clock, home, fx } = this;
    const sign = start + blow.at - blow.tell;
    const at = { x: WIDTH / 2, y: this.front + 16 };
    play('sandPit');
    fx.dust(home.x, home.y + 80, 10, 110, 76);
    void this.claws(rig.left, SHUT, 260);
    await clock.tween(520, (t) => (rig.up = 1 - t), inCubic);
    fx.dust(home.x, home.y + 80, 8, 90, 70);
    await clock.wait(200);
    // The mound runs towards them and is gone just before the line.
    await clock.tween(Math.min(1150, sign - clock.now - 250), (t) => {
      const spot = {
        x: home.x + Math.sin(t * 7) * 46 * (1 - t),
        y: home.y + 84 + (this.front - 44 - home.y - 84) * t,
      };
      this.mound = spot;
      this.cam.shake = Math.max(this.cam.shake, 2.5);
      if (Math.random() < 0.25) fx.put(FX.cloud, spot.x, spot.y - 6, { size: 34, grow: 2, vy: -20 });
    });
    this.mound = null;
    fx.dust(at.x, this.front - 44, 5, 40, 34);
    void this.look(at.x, at.y - 50, 1.14, 400);
    // Quiet. Then the ground under them cracks and lifts.
    await clock.until(sign);
    this.warnOf(blow, start, at);
    play('stakes');
    this.herOver(true);
    // They stagger apart, so the sign is seen between them.
    const { men } = this;
    men.shove(at, 120, 34);
    fx.put(FX.sand, at.x, at.y - 10, { size: 120, grow: 1.9, life: 460 });
    fx.put(FX.rocks, at.x, at.y - 30, { size: 100, grow: 1.7, life: 460 });
    fx.put(FX.spark, at.x, at.y - 6, { size: 110, life: 300, spin: 3, add: true });
    void clock.tween(blow.tell, () => (this.cam.shake = 5), linear);
    await clock.tween(blow.tell - 90, (t) => (this.crack = t));
    const from = { x: at.x, y: at.y - 74 };
    Object.assign(rig, { ...from, size: 1.25, left: { ...WIDE }, right: { ...WIDE } });
    void clock.tween(80, (t) => (rig.up = 0.5 * t));
    const grade = await guard(blow, at, 170);
    this.crack = 0;
    fx.put(FX.scorch, at.x, at.y, { size: 260, life: 3600, grow: 1, alpha: 0.7 }, fx.low);
    if (this.holds('dive', [grade])) {
      // The spears shut over her and throw her back: she turns over in the air and lands with her belly bare.
      let behind = false;
      await clock.tween(
        620,
        (t) => {
          rig.up = Math.min(1, 0.5 + t * 2);
          rig.x = from.x + (home.x - from.x) * t;
          rig.y = from.y + (home.y + 26 - from.y) * t - Math.sin(t * Math.PI) * 90;
          rig.roll = 360 * t;
          rig.size = 1.25 + (SIZE - 1.25) * t;
          if (t > 0.45 && !behind) {
            behind = true;
            this.herOver(false);
          }
        },
        linear,
      );
      rig.roll = 0;
      rig.chest = 1;
      this.boom(22, 70);
      play('hitHeavy');
      fx.dust(home.x, home.y + 110, 14, 130, 84);
      await clock.wait(400);
      return;
    }
    await clock.tween(160, (t) => (rig.up = 0.5 + 0.5 * t), outCubic);
    await clock.wait(380);
    await clock.tween(320, (t) => (rig.up = 1 - t), inCubic);
    fx.dust(at.x, at.y, 8, 110, 60);
    this.herOver(false);
    this.place();
    rig.size = SIZE;
    this.men.form(150);
    await clock.wait(250);
    fx.dust(home.x, home.y + 80, 10, 100, 76);
    await clock.tween(360, (t) => (rig.up = Math.min(1, t)), outBack);
  }

  /* --------------------------------------------------------------- end */

  private async finish(): Promise<void> {
    const { rig, clock, men, duel } = this;
    const won = outcome(duel) === 'won';
    const night = outcome(duel) === 'night';
    this.marking = false;
    this.onPress = this.onLift = null;
    this.shades = [];
    this.pad.hide();
    if (won) {
      setMusicPace(0);
      clock.scale = 0.4;
      void this.look(rig.x, rig.y + 30, 1.35, 300);
      this.boom(28, 200, 0.8);
      play('burst');
      play('beastDie');
      const from = { left: rig.left, right: rig.right, roll: rig.roll, tip: { ...rig.tip } };
      rig.strike = 0;
      this.tailOver(false);
      await clock.tween(700, (t) => {
        rig.left = mixClaw(from.left, { dx: 0, dy: 10, turn: -14, size: 1 }, t);
        rig.right = mixClaw(from.right, { dx: 0, dy: 12, turn: -18, size: 1 }, t);
        // From her back she rolls over once more.
        rig.roll = from.roll + ((Math.abs(from.roll) > 90 ? 376 : 16) - from.roll) * t;
        rig.y = this.home.y + 30 * t;
        rig.tip = { x: from.tip.x + (130 - from.tip.x) * t, y: from.tip.y + (58 - from.tip.y) * t };
        rig.chest = 1 - t;
      });
      clock.scale = 1;
      rig.jolt = 1;
      this.cam.shake = 18;
      play('hitHeavy');
      this.fx.dust(rig.x, rig.y + 100, 16, 150, 90);
      rig.roll = 16;
      await clock.wait(450);
      // The sand takes her, and the storm lies down.
      play('sandPit');
      const { x, y } = rig;
      let puff = 0;
      await clock.tween(
        1700,
        (t) => {
          rig.up = 1 - t;
          rig.x = x + Math.sin(clock.now / 26) * 3;
          rig.roll = 16 - 10 * t;
          for (const a of this.arrows) a.setAlpha(Math.max(0, 1 - t * 3));
          this.cam.shake = 4;
          this.dusk = Math.min(this.dusk, 1 - t);
          if (clock.now < puff) return;
          puff = clock.now + 90;
          this.fx.dust(x + (Math.random() - 0.5) * 150, y + 96, 3, 60, 60);
        },
        linear,
      );
      this.fx.dust(x, y + 90, 14, 130, 80);
      await clock.wait(250);
      play('win');
      men.cheer(men.standing(), 60_000);
      await this.wide(500);
    } else if (night) {
      // The light goes, and she goes with it.
      setMusicPace(0);
      this.night = true;
      void this.look(rig.x, rig.y + 40, 1.12, 900);
      await clock.wait(700);
      await this.roar();
      play('sandPit');
      this.fx.dust(rig.x, rig.y + 90, 14, 130, 80);
      await clock.tween(900, (t) => (rig.up = 1 - t), inCubic);
      await this.wide(500);
    } else {
      setMusicPace(0);
      play('lose');
      await this.roar();
      for (const m of men.standing())
        m.goal = { x: m.x + (Math.random() - 0.5) * 120, y: this.h + 90, speed: 170 + m.nudge * 80 };
      men.play(men.standing(), 'walk');
      await this.wide(500);
    }
    await clock.wait(900);
    setBattleMusic(false);
    setMusicPace(1);
    this.hud.setAlpha(0);
    const { caught, blows, early, late, turns } = this.stats;
    const end = won
      ? `رجع معاك ${arDigits(total(duel))} جندي من ${arDigits(DUEL.men * PICKS)}`
      : night
        ? `شلت ${arDigits(Math.floor((1 - duel.health / DUEL.health) * 100))} في المية من صحتها`
        : `كان فاضل لها ${arDigits(Math.ceil((duel.health / DUEL.health) * 100))} في المية`;
    const opinion = async () => {
      const mine = end.replace('معاك', 'معايا');
      await askOpinion(this, this.h, {
        picked: duel.picked,
        won,
        night,
        end: mine,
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
      won ? 'وقّعتها!' : night ? 'الشمس غابت' : 'الجيش اتكسر',
      [
        ...(night ? ['هربت تحت الرمل، بس ضربك فيها محسوب للشلة.'] : []),
        `صدّات مظبوطة: ${arDigits(caught)} من ${arDigits(blows)}`,
        `الأدوار: ${arDigits(turns)}`,
        end,
      ],
      'تاني',
      { label: 'قول رأيك', go: () => void opinion() },
    );
  }
}
