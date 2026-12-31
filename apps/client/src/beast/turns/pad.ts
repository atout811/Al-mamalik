/**
 * What the thumb should do now, told without reading: one round button with the action's picture, a hand that shows the
 * gesture, a ring that fills or closes. A touch anywhere on the screen still counts. All of it runs on real time, so it
 * stays alive while the fight stands still for a lesson.
 */
import Phaser from 'phaser';
import { COLORS, kitText, setKitText } from '../../ui/kit/index.ts';
import type { Grade } from './duel.ts';

export type Gesture = 'tap' | 'hold' | 'lift' | 'drag' | 'pull' | 'mash' | 'swipe';
/** `wait`: not yet. `ready`: a touch works. `go`: now! `locked`: it does not work for a moment. */
export type PadState = 'wait' | 'ready' | 'go' | 'locked';

export const GRADE_COLOR: Record<Grade, number> = { perfect: 0xffe27a, ok: 0xffffff, miss: 0xff6a4a };
const R = 46;
const GOLD = 0xffd257;
const DARK = 0x2a1206;

/** The painted hand pointing up, its fingertip at (0, 0). */
function paintedHand(scene: Phaser.Scene): Phaser.GameObjects.Container {
  const im = scene.add.image(0, 0, 'turn-hand').setOrigin(30 / 256, 12 / 256);
  return scene.add.container(0, 0, [im.setDisplaySize(66, 66)]);
}

/** A hand with a gesture that repeats; its fingertip is at the container's own place. */
export class Hand {
  readonly box: Phaser.GameObjects.Container;
  private readonly hand: Phaser.GameObjects.Container;
  private readonly wave: Phaser.GameObjects.Graphics;
  private time = 0;
  private kind: Gesture | null = null;

  constructor(
    scene: Phaser.Scene,
    private readonly size = 1,
  ) {
    this.wave = new Phaser.GameObjects.Graphics(scene);
    this.hand = paintedHand(scene);
    this.box = scene.add.container(0, 0, [this.wave, this.hand]).setVisible(false);
  }

  get gesture(): Gesture | null {
    return this.kind;
  }
  set gesture(kind: Gesture | null) {
    if (kind === this.kind) return;
    this.kind = kind;
    this.time = 0;
    this.box.setVisible(kind !== null);
  }

  step(ms: number): void {
    if (!this.kind) return;
    this.time += ms;
    const long = { tap: 760, hold: 2000, lift: 900, drag: 2200, pull: 2000, mash: 240, swipe: 1900 }[
      this.kind
    ];
    const t = (this.time % long) / long;
    const ease = (from: number, to: number) => Phaser.Math.SmoothStep(t, from, to);
    // 0: the finger is up. 1: it is on the glass.
    const down =
      this.kind === 'tap'
        ? ease(0.1, 0.38) - ease(0.6, 0.85)
        : this.kind === 'lift'
          ? 1 - ease(0.25, 0.55) + ease(0.92, 1)
          : this.kind === 'mash'
            ? ease(0, 0.4) - ease(0.5, 0.9)
            : ease(0.05, 0.16) - ease(0.86, 0.98);
    const away = 1 - down;
    // Where the finger has gone since it touched the glass.
    const go = Phaser.Math.Easing.Sine.InOut(Phaser.Math.Clamp((t - 0.18) / 0.62, 0, 1));
    const at =
      this.kind === 'drag'
        ? { x: 26 - go * 60, y: -12 - go * 22 }
        : this.kind === 'pull'
          ? { x: 0, y: -36 + go * 40 }
          : this.kind === 'swipe'
            ? { x: Math.cos(go * Math.PI * 3) * 38, y: -12 + go * 24 }
            : { x: 0, y: 0 };
    this.hand.setPosition(at.x + away * 13, at.y + away * 20 - (this.kind === 'lift' ? away * 34 : 0));
    this.hand.setScale(this.size * (1.2 - down * 0.14));
    const g = this.wave.clear();
    const ring = (k: number, color: number) => {
      if (k > 0 && k < 1) g.lineStyle(4 * (1 - k) + 1, color, 1 - k).strokeCircle(0, 0, 8 + k * 30);
    };
    if (this.kind === 'tap' || this.kind === 'mash') ring((t - 0.34) / 0.5, 0xffffff);
    else if (this.kind === 'drag' || this.kind === 'pull' || this.kind === 'swipe') {
      if (down > 0.5) {
        g.lineStyle(5, DARK, 0.6).strokeCircle(at.x, at.y, 13);
        g.lineStyle(3, GOLD, 1).strokeCircle(at.x, at.y, 13);
      }
    } else if (this.kind === 'hold') {
      // A finger that stays: the ring round it fills.
      const k = Phaser.Math.Clamp((t - 0.16) / 0.7, 0, 1);
      if (down > 0.5) {
        g.lineStyle(6, DARK, 0.5).strokeCircle(0, 0, 25);
        g.lineStyle(5, GOLD, 1).beginPath();
        g.arc(0, 0, 25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k).strokePath();
      }
    } else {
      ring((t - 0.3) / 0.5, GOLD);
      const up = Phaser.Math.Clamp((t - 0.3) / 0.5, 0, 1);
      if (up > 0 && up < 1)
        for (const k of [0, 1]) {
          const y = -14 - up * 26 - k * 13;
          g.lineStyle(5, DARK, 1 - up).beginPath();
          g.moveTo(-11, y + 9)
            .lineTo(0, y)
            .lineTo(11, y + 9)
            .strokePath();
          g.lineStyle(3, GOLD, 1 - up).beginPath();
          g.moveTo(-11, y + 9)
            .lineTo(0, y)
            .lineTo(11, y + 9)
            .strokePath();
        }
    }
  }
}

export class Pad {
  readonly box: Phaser.GameObjects.Container;
  state: PadState = 'ready';
  /** Set while the state follows something that changes by itself. */
  watch: (() => PadState) | null = null;
  /** How far the bow is drawn, how fast the horses run, how much time is left; null: no such ring. */
  fill: number | null = null;
  /** A ring that comes in from outside: 0 far, 1 exactly on the rim; null: none. */
  closing: number | null = null;
  private readonly back: Phaser.GameObjects.Graphics;
  private readonly front: Phaser.GameObjects.Graphics;
  private readonly medal: Phaser.GameObjects.Image;
  private readonly icon: Phaser.GameObjects.Image;
  private readonly label: Phaser.GameObjects.Text;
  private readonly note: Phaser.GameObjects.Text;
  private readonly hand: Hand;
  private pips: (Grade | null)[] = [];
  private time = 0;
  private shown = 0;
  private wanted = false;
  private flashed = { left: 0, color: 0xffffff };
  private noted = 0;
  private said = '';

  constructor(
    private readonly scene: Phaser.Scene,
    readonly x: number,
    readonly y: number,
  ) {
    this.back = scene.add.graphics();
    this.front = scene.add.graphics();
    this.medal = scene.add.image(0, 0, 'turn-medal').setDisplaySize(R * 2, R * 2);
    this.icon = scene.add.image(0, 0, 'turn-medal').setDisplaySize(58, 58);
    const text = (dy: number, size: number, display: boolean) =>
      kitText(scene, 0, dy, ' ', {
        size,
        color: COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
        width: 350,
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
    this.label = text(R + 27, 19, false);
    this.note = text(-R - 42, 28, true);
    this.hand = new Hand(scene, 1);
    this.hand.box.setPosition(16, 0);
    this.box = scene.add.container(x, y, [
      this.back,
      this.medal,
      this.icon,
      this.front,
      this.label,
      this.note,
      this.hand.box,
    ]);
    this.box.setAlpha(0);
  }

  show(icon: string, label: string, gesture: Gesture | null = null): void {
    this.icon.setTexture(icon).setDisplaySize(58, 58);
    this.wanted = true;
    this.state = 'ready';
    this.watch = null;
    this.fill = this.closing = null;
    this.pips = [];
    this.tell(label, gesture);
  }

  /** New words and a new gesture on the same button. */
  tell(label: string, gesture: Gesture | null = null): void {
    if (this.said !== label) setKitText(this.label, label || ' ');
    this.said = label;
    this.hand.gesture = gesture;
  }

  hide(): void {
    this.wanted = false;
    this.watch = null;
    this.hand.gesture = null;
  }

  beats(n: number): void {
    this.pips = Array.from({ length: n }, () => null);
  }
  pip(i: number, grade: Grade): void {
    this.pips[i] = grade;
  }

  /** The button answers: gold for a clean hand, white for a fair one, red for a miss. */
  flash(grade: Grade, word = ''): void {
    this.flashed = { left: 1, color: GRADE_COLOR[grade] };
    if (!word) return;
    setKitText(this.note, word);
    this.note.setColor(`#${GRADE_COLOR[grade].toString(16).padStart(6, '0')}`);
    this.noted = 1;
  }

  step(ms: number): void {
    this.time += ms;
    this.shown = Phaser.Math.Clamp(this.shown + (this.wanted ? ms : -ms) / 160, 0, 1);
    this.box.setAlpha(this.shown).setVisible(this.shown > 0);
    if (!this.shown) return;
    if (this.watch) this.state = this.watch();
    this.flashed.left = Math.max(0, this.flashed.left - ms / 380);
    this.noted = Math.max(0, this.noted - ms / 620);
    this.hand.step(ms);
    const { state, flashed } = this;
    const dull = state === 'wait' || state === 'locked';
    const beat = 0.5 + 0.5 * Math.sin(this.time / (state === 'go' ? 55 : 260));
    const size =
      1 + (state === 'go' ? 0.08 * beat : state === 'ready' ? 0.025 * beat : -0.06) + flashed.left * 0.1;
    this.medal.setDisplaySize(R * 2 * size, R * 2 * size).setTint(dull ? 0x8c8078 : 0xffffff);
    this.icon.setDisplaySize(58 * size, 58 * size).setTint(dull ? 0x9a9088 : 0xffffff);
    this.note
      .setAlpha(Math.min(1, this.noted * 2.2))
      .setScale(1 + Math.max(0, this.noted - 0.8) * 2)
      .setY(-R - 42 - (1 - this.noted) * 10);

    const b = this.back.clear();
    b.fillStyle(DARK, 0.28).fillCircle(0, 4, R + 9);
    if (state === 'go') b.fillStyle(GOLD, 0.3 + 0.3 * beat).fillCircle(0, 0, R + 10 + beat * 6);
    const g = this.front.clear();
    if (this.fill !== null) {
      g.lineStyle(9, DARK, 0.75).strokeCircle(0, 0, R + 6);
      if (this.fill > 0) {
        g.lineStyle(7, this.fill < 1 ? 0xffffff : GOLD, 1).beginPath();
        g.arc(0, 0, R + 6, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * this.fill).strokePath();
      }
    }
    if (this.closing !== null) {
      const k = Phaser.Math.Clamp(this.closing, 0, 1);
      const near = k > 0.82;
      const r = R + (1 - k) * 74;
      g.lineStyle(8, DARK, 0.25 + 0.5 * k).strokeCircle(0, 0, r);
      g.lineStyle(near ? 6 : 4.5, near ? GOLD : 0xffffff, 0.45 + 0.55 * k).strokeCircle(0, 0, r);
    }
    if (flashed.left > 0) {
      const k = 1 - flashed.left;
      g.lineStyle(9 * flashed.left + 1, flashed.color, flashed.left).strokeCircle(0, 0, R + k * 40);
    }
    this.pips.forEach((grade, i) => {
      // The first one is on the right: the page reads from there.
      const x = ((this.pips.length - 1) / 2 - i) * 24;
      g.fillStyle(DARK, 0.9).fillCircle(x, -R - 17, 9);
      g.fillStyle(grade ? GRADE_COLOR[grade] : 0x8a7058, 1).fillCircle(x, -R - 17, grade ? 6.5 : 4);
    });
  }
}

/** The fight stands still: all is dim but one place, and a hand shows there what to do. */
export class Lesson {
  private readonly box: Phaser.GameObjects.Container;
  private readonly dim: Phaser.GameObjects.Graphics;
  private readonly big: Phaser.GameObjects.Text;
  private readonly small: Phaser.GameObjects.Text;
  private readonly hand: Hand;
  private spot = { x: 0, y: 0, r: 60 };
  private time = 0;
  on = false;

  constructor(
    scene: Phaser.Scene,
    private readonly w: number,
    private readonly h: number,
  ) {
    this.dim = scene.add.graphics();
    const text = (size: number, display: boolean) =>
      kitText(scene, w / 2, 0, ' ', {
        size,
        color: display ? '#ffe27a' : COLORS.cream,
        align: 'center',
        stroke: '#2a1206',
        width: w - 40,
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
    this.big = text(44, true);
    this.small = text(19, false);
    this.hand = new Hand(scene, 1.5);
    this.box = scene.add.container(0, 0, [this.dim, this.big, this.small, this.hand.box]).setVisible(false);
  }

  show(spot: { x: number; y: number; r: number }, big: string, small: string, gesture: Gesture): void {
    this.spot = spot;
    this.time = 0;
    this.on = true;
    this.box.setVisible(true);
    setKitText(this.big, big);
    setKitText(this.small, small);
    // The words stand on the side with more room, clear of the hand below the place.
    const over = spot.y > this.h * 0.45;
    const y = over ? spot.y - spot.r - 78 : spot.y + spot.r + 96;
    this.big.setY(y);
    this.small.setY(y + 45);
    this.hand.gesture = null;
    this.hand.gesture = gesture;
    this.hand.box.setPosition(spot.x + 4, spot.y + 6);
    this.step(0);
  }

  hide(): void {
    this.on = false;
    this.hand.gesture = null;
    this.box.setVisible(false);
  }

  step(ms: number): void {
    if (!this.on) return;
    this.time += ms;
    this.hand.step(ms);
    const { x, y, r } = this.spot;
    const g = this.dim.clear().fillStyle(0x160804, 0.62 * Math.min(1, 0.3 + this.time / 200));
    const far = Math.hypot(this.w, this.h) + 40;
    const n = 40;
    const at = (k: number, d: number) =>
      [x + Math.cos((k / n) * Math.PI * 2) * d, y + Math.sin((k / n) * Math.PI * 2) * d] as const;
    for (let k = 0; k < n; k++) {
      const [ax, ay] = at(k, r);
      const [bx, by] = at(k + 1, r);
      const [cx, cy] = at(k, far);
      const [dx, dy] = at(k + 1, far);
      g.fillTriangle(ax, ay, bx, by, cx, cy).fillTriangle(bx, by, dx, dy, cx, cy);
    }
    const beat = 0.5 + 0.5 * Math.sin(this.time / 120);
    g.lineStyle(4 + beat * 2, GOLD, 1).strokeCircle(x, y, r + beat * 4);
  }
}
