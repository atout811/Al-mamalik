/** What every fight in turns shares: the camera, the glass over it, lessons that stop the clock, signs and cards. */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { Clock } from './clock.ts';
import type { Squad } from './duel.ts';
import { icon, type Lore, type Point, type Ring } from './moves.ts';
import { Lesson, Pad, type Gesture } from './pad.ts';
import { NAMES } from './words.ts';

export const WIDTH = 390;
/** Keeps words of this half width on the screen. */
export const near = (x: number, half: number) => Math.max(half, Math.min(WIDTH - half, x));

export interface Dealt {
  readonly squad: Squad;
  readonly men: number;
  readonly note: string;
  /** Said in red. */
  readonly alarm?: boolean;
  readonly off: boolean;
}

export abstract class Theatre extends Phaser.Scene {
  protected h = 800;
  front = 480;
  readonly clock = new Clock();
  protected world!: Phaser.GameObjects.Container;
  protected flash!: Phaser.GameObjects.Rectangle;
  pad!: Pad;
  over!: Phaser.GameObjects.Graphics;
  protected lesson!: Lesson;
  /** Closes on the shields before a blow, or on the target when a squad must strike. */
  protected warn!: Phaser.GameObjects.Graphics;
  ring: Ring | null = null;
  readonly learned = new Set<Lore>();
  protected cards: Phaser.GameObjects.Container | null = null;
  /** Calls the choice off: he goes home. */
  protected away: (() => void) | null = null;
  protected retreat: Phaser.GameObjects.Container | null = null;
  protected readonly cam = { x: WIDTH / 2, y: 0, zoom: 1, shake: 0 };
  /** What a finger does right now; the number is the fight's time. */
  onPress: ((at: number, p: Point) => void) | null = null;
  onMove: ((p: Point) => void) | null = null;
  onLift: ((at: number) => void) | null = null;
  /** The touch a lesson waits for. */
  private awaited: { on: 'press' | 'lift'; from: number; done: () => void } | null = null;

  /** The page before a fight; the button of a card leads here, unless told otherwise. */
  protected abstract prepare(): Promise<void>;

  /** Fingers reach the fight, unless a lesson waits for another touch. */
  protected listen(zoom: number): void {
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
  }

  /** The button, the lessons and the drawings on the glass. */
  protected makeGlass(): void {
    this.warn = this.add.graphics();
    this.over = this.add.graphics();
    this.pad = new Pad(this, WIDTH / 2, this.h - 104);
    this.lesson = new Lesson(this, WIDTH, this.h);
  }

  /** The world as the camera sees it, for one frame of real time. */
  protected film(delta: number): void {
    const c = this.cam;
    c.shake = Math.max(0, c.shake - delta / 28);
    const sx = (Math.random() - 0.5) * c.shake;
    const sy = (Math.random() - 0.5) * c.shake;
    this.world.setScale(c.zoom).setPosition(WIDTH / 2 - c.x * c.zoom + sx, this.h / 2 - c.y * c.zoom + sy);
    this.flash.setAlpha(Math.max(0, this.flash.alpha - delta / 420));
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
  protected answered(on: 'press' | 'lift'): boolean {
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
  protected banner(mine: boolean, words: string, y: number): void {
    const band = this.add.graphics();
    const color = mine ? 0x14716a : 0xa32a20;
    band.fillStyle(0x2a1206, 0.85).fillRoundedRect(-84, -23, 168, 46, 12);
    band.fillStyle(color, 1).fillRoundedRect(-80, -19, 160, 38, 10);
    band.lineStyle(2, 0xf2c14e, 1).strokeRoundedRect(-80, -19, 160, 38, 10);
    const text = kitText(this, 0, 0, words, {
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

  /**
   * The sign of a true blow, where it will land: a ring closes on a shield-sized one and all turns gold for as long as
   * a tap is perfect. A feint has no ring.
   */
  protected drawWarning(): void {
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

  look(x: number, y: number, zoom: number, ms: number): Promise<void> {
    const from = { ...this.cam };
    return this.clock.tween(ms, (t) => {
      this.cam.x = from.x + (x - from.x) * t;
      this.cam.y = from.y + (y - from.y) * t;
      this.cam.zoom = from.zoom + (zoom - from.zoom) * t;
    });
  }

  protected wide(ms = 420): Promise<void> {
    return this.look(WIDTH / 2, this.h / 2, 1, ms);
  }

  boom(shake: number, freeze: number, flash = 0, color = 0xffffff): void {
    this.cam.shake = Math.max(this.cam.shake, shake);
    this.clock.freeze(freeze);
    if (flash) this.flash.setFillStyle(color).setAlpha(flash);
    if (shake > 14 && typeof navigator.vibrate === 'function') navigator.vibrate(30);
  }

  protected card(
    title: string,
    lines: readonly (string | { icon: string; text: string })[],
    button: string,
    more?: { label: string; go: () => void },
    go: () => void = () => void this.prepare(),
  ): Phaser.GameObjects.Text[] {
    const w = 330;
    const texts = lines.map((l) =>
      kitText(this, WIDTH / 2 - (typeof l === 'string' ? 0 : 32), 0, typeof l === 'string' ? l : l.text, {
        size: 17,
        bold: true,
        color: COLORS.ink,
        align: 'center',
        width: w - (typeof l === 'string' ? 64 : 140),
        // Room for the dots under the last letters.
      }).setPadding(0, 0, 0, 5),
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
    const add = (at: number, label: string, color: 'red' | 'blue', then: () => void) =>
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
            then();
          },
        }),
      );
    if (more) add(top + h - 150, more.label, 'blue', more.go);
    add(top + h - 66, button, 'red', go);
    box.setAlpha(0);
    this.tweens.add({ targets: box, alpha: 1, duration: 260 });
    return texts;
  }

  /** Takes the cards away: nobody is chosen. */
  protected fold(): void {
    this.cards?.destroy();
    this.cards = null;
  }

  /** Home with whoever is left: asked for twice, for it is the only try. */
  protected makeRetreat(cost: () => string): void {
    const g = this.add.graphics();
    g.fillStyle(0x2a1206, 0.9).fillRoundedRect(-40, -18, 80, 36, 10);
    g.fillStyle(0x7a4a2c, 1).fillRoundedRect(-37, -15, 74, 30, 8);
    const words = kitText(this, 0, 0, 'انسحب', {
      size: 16,
      bold: true,
      color: COLORS.cream,
      align: 'center',
    });
    const hit = this.add.zone(0, 0, 92, 48).setInteractive({ useHandCursor: true });
    hit.on('pointerdown', () => {
      const { away } = this;
      if (!away || !this.cards) return;
      this.away = null;
      play('tap');
      const press = this.onPress;
      this.onPress = null;
      const veil = this.add.rectangle(0, 0, WIDTH, this.h, 0x1c0c04, 0.6).setOrigin(0).setInteractive();
      this.card(
        'تنسحب؟',
        [cost()],
        'انسحب',
        {
          label: 'كمّل',
          go: () => {
            veil.destroy();
            this.away = away;
            this.onPress = press;
          },
        },
        () => {
          veil.destroy();
          away();
        },
      );
    });
    this.retreat = this.add.container(50, 92, [g, words, hit]).setVisible(false);
  }

  /** The card he touches, or null: he goes home. */
  protected async orHome(cards: Promise<number>): Promise<number | null> {
    this.retreat?.setVisible(true);
    const home = new Promise<null>((done) => {
      this.away = () => {
        this.fold();
        done(null);
      };
    });
    const i = await Promise.race([cards, home]);
    this.away = this.onPress = null;
    this.retreat?.setVisible(false);
    return i;
  }

  /** The squads as cards at the bottom, small ones in two rows when there are many; tells which was touched. */
  protected deal(words: string, hand: readonly Dealt[]): Promise<number> {
    return new Promise((done) => {
      const ask = kitText(this, WIDTH / 2, this.h - 176, words, {
        size: 20,
        font: 'display',
        color: COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
      });
      const box = this.add.container(0, 190, [ask]);
      this.cards = box;
      const n = hand.length;
      const rows = n > 4 ? 2 : 1;
      const perRow = rows > 1 ? Math.ceil(n / 2) : n;
      // Nine of them, with an ally's, stand five in a row.
      const tight = perRow > 4;
      const [w, tall] = n < 4 ? [118, 146] : [tight ? 73 : 91, rows > 1 ? 74 : 146];
      hand.forEach(({ squad, men, note, alarm, off }, i) => {
        const row = Math.floor(i / perRow);
        const inRow = row ? n - perRow : perRow;
        const c = this.add.container(
          WIDTH / 2 + ((inRow - 1) / 2 - (i % perRow)) * (n < 4 ? 125 : tight ? 76 : 95),
          this.h - 158 + row * 78,
        );
        const rim = w / 2 - (n < 4 ? 20 : 17);
        const count = this.add.graphics();
        count.fillStyle(0x1f6f66, 1).fillCircle(rim, rows > 1 ? 17 : 20, 15);
        count.lineStyle(2, 0xf2c14e, 1).strokeCircle(rim, rows > 1 ? 17 : 20, 15);
        const text = (y: number, s: string, size: number, color: string, display = false) =>
          kitText(this, 0, y, s, {
            size,
            color,
            align: 'center',
            ...(display ? { font: 'display' as const } : { bold: true }),
          });
        const front = this.add.image(0, 0, `v6c:${squad}`, 'front_idle_0').setOrigin(0.5, 0.906);
        if (rows > 1) {
          const back = this.add.graphics();
          back.fillStyle(0x2a1206, 1).fillRoundedRect(-w / 2, 0, w, tall, 10);
          back.fillStyle(0xd9a441, 1).fillRoundedRect(-w / 2 + 2, 2, w - 4, tall - 4, 9);
          back.fillStyle(0xf4e4c4, 1).fillRoundedRect(-w / 2 + 5, 5, w - 10, tall - 10, 7);
          c.add([
            back,
            front.setPosition(tight ? -16 : -19, 64).setDisplaySize(tight ? 58 : 66, tight ? 58 : 66),
            count,
            text(17, arDigits(men), 16, COLORS.cream).setX(rim),
            text(45, NAMES[squad], tight ? 15 : 17, COLORS.ink, true).setX(tight ? 14 : 20),
            ...(alarm || off ? [text(62, note, 11, '#a32a20').setX(tight ? 10 : 16)] : []),
          ]);
        } else
          c.add([
            kitPanel(this, -w / 2, 0, w, tall, 'paper'),
            front.setPosition(0, 84).setDisplaySize(n < 4 ? 92 : 80, n < 4 ? 92 : 80),
            this.add
              .image((n < 4 ? 24 : 19) - w / 2, 22, icon(squad))
              .setDisplaySize(n < 4 ? 40 : 32, n < 4 ? 40 : 32),
            count,
            text(20, arDigits(men), 16, COLORS.cream).setX(rim),
            text(99, NAMES[squad], 21, COLORS.ink, true),
            text(121, note, n < 4 ? 13 : 11, alarm ? '#a32a20' : COLORS.inkSoft),
          ]);
        box.add(c);
        if (off) {
          c.setAlpha(0.4);
          return;
        }
        const hit = this.add.zone(0, tall / 2, w + 4, tall + 4).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (this.cards !== box) return;
          this.cards = null;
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
          done(i);
        });
        c.add(hit);
      });
      this.tweens.add({ targets: box, y: 0, duration: 260, ease: 'Back.easeOut' });
    });
  }
}
