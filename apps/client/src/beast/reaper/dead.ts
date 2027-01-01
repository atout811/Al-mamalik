/** The dead as the eye sees them: pale and green, with a light under them; lying, getting up, running. */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitText, setKitText } from '../../ui/kit/index.ts';
import { foeArt } from '../den/camp.ts';
import type { Clock } from '../turns/clock.ts';
import { FX, type Effects } from '../turns/fx.ts';
import type { Point } from '../turns/moves.ts';

export const PALE = 0x8fe3b0;
export const PALE_WORD = '#b6ffd2';
const SKIN = 0x46b882;
/** The drawings of a bandit: how he stands, runs and lies. */
const [RUN, READY, DOWN] = [1, 2, 5] as const;

/** A green skin over the painting; the living get their own colours back. */
export function pale(im: Phaser.GameObjects.Image, dead: boolean, tint = 0xffffff): void {
  if (dead) im.setTint(SKIN).setTintMode(Phaser.TintModes.SCREEN);
  else im.setTint(tint).setTintMode(Phaser.TintModes.MULTIPLY);
}

interface Body {
  readonly im: Phaser.GameObjects.Image;
  readonly mine: boolean;
  /** 0: not there yet. */
  on: number;
}
export interface Plot {
  readonly at: Point;
  /** How far they lie from its middle to each side. */
  readonly wide: number;
  readonly foes: number;
  readonly mine: number;
}
/** No more of them than this have a body in one place; the number beside them tells the rest. */
const MOST = { foes: 9, mine: 5 } as const;

/** Those who lie in one place and will get up. */
export class Plots {
  private readonly light: Phaser.GameObjects.Graphics;
  private readonly bodies = new Map<string, Body[]>();
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly fx: Effects,
    private readonly box: Phaser.GameObjects.Container,
  ) {
    this.light = new Phaser.GameObjects.Graphics(scene);
    box.add(this.light);
  }

  clear(): void {
    for (const list of this.bodies.values()) for (const b of list) b.im.destroy();
    this.bodies.clear();
  }

  step(dt: number, plots: ReadonlyMap<string, Plot>): void {
    this.time += dt;
    const beat = 0.5 + 0.5 * Math.sin(this.time / 330);
    const g = this.light.clear();
    for (const [key, { at, wide, foes, mine }] of plots) {
      const list = this.bodies.get(key) ?? [];
      this.bodies.set(key, list);
      for (const [own, n] of [
        [false, Math.min(MOST.foes, foes)],
        [true, Math.min(MOST.mine, mine)],
      ] as const) {
        const here = list.filter((b) => b.mine === own);
        for (const b of here.slice(n)) {
          b.im.destroy();
          list.splice(list.indexOf(b), 1);
        }
        for (let i = here.length; i < n; i++) list.push(this.lay(own, i));
      }
      list.forEach((b, i) => {
        // Spread to both sides of the middle, in two rows.
        const k = ((i * 5 + 2) % 11) / 10 - 0.5;
        const x = at.x + k * 2 * wide;
        const y = at.y + (i % 2 ? 9 : -5) + ((i * 3) % 5);
        b.on = Math.min(1, b.on + dt / 700);
        g.fillStyle(b.mine ? 0x59d8ff : 0x59ffa8, (0.16 + 0.12 * beat) * b.on).fillEllipse(x, y - 2, 46, 18);
        b.im.setPosition(x, y).setAlpha(b.on * (0.86 + 0.14 * beat));
      });
      if (list.length && Math.random() < dt / 420) {
        const b = list[Math.floor(Math.random() * list.length)] as Body;
        this.fx.put('turn-glow', b.im.x, b.im.y - 8, {
          size: 15,
          grow: 0.4,
          life: 1000,
          vx: (Math.random() - 0.5) * 24,
          vy: -46,
          tint: PALE,
          add: true,
        });
      }
    }
  }

  private lay(mine: boolean, i: number): Body {
    const im = mine
      ? new Phaser.GameObjects.Image(this.scene, 0, 0, 'v6c:haddam', 'back_death_3')
      : new Phaser.GameObjects.Image(this.scene, 0, 0, foeArt(i % 4 === 3 ? 'archer' : 'raider'), DOWN);
    im.setOrigin(0.5, 0.82).setDisplaySize(46, 46).setAlpha(0);
    if (i % 2) im.setFlipX(true);
    pale(im, true);
    this.box.add(im);
    return { im, mine, on: 0 };
  }
}

/** Numbers in coins beside a crowd: how many stand, and how many of the dead will get up. */
export class Coins {
  private readonly back: Phaser.GameObjects.Graphics;
  private readonly texts: Phaser.GameObjects.Text[] = [];
  private used = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly box: Phaser.GameObjects.Container,
  ) {
    this.back = scene.add.graphics();
    box.add(this.back);
  }
  begin(): void {
    this.back.clear();
    this.used = 0;
  }
  put(x: number, y: number, n: number, dead: boolean, label?: string): void {
    const g = this.back;
    const r = 14;
    if (dead) {
      // It points up: they will stand.
      g.fillStyle(0x0d2a1e, 0.95).fillTriangle(x - 11, y - 10, x + 11, y - 10, x, y - 26);
      g.fillStyle(0xb6ffd2, 1).fillTriangle(x - 7, y - 12, x + 7, y - 12, x, y - 22);
    }
    g.fillStyle(0x1b0f08, 0.9).fillCircle(x, y, r + 2);
    g.fillStyle(dead ? 0x2f9c69 : 0x8a2b20, 1).fillCircle(x, y, r);
    g.lineStyle(2, dead ? 0xb6ffd2 : 0xf2c14e, 1).strokeCircle(x, y, r);
    this.text(x, y, arDigits(n), 17);
    if (label) this.text(x, y + r + 11, label, 13);
  }
  end(): void {
    for (const t of this.texts.slice(this.used)) t.setVisible(false);
  }
  private text(x: number, y: number, words: string, size: number): void {
    let t = this.texts[this.used];
    if (!t) {
      t = kitText(this.scene, 0, 0, ' ', {
        size: 17,
        bold: true,
        color: COLORS.cream,
        align: 'center',
        stroke: '#1b0f08',
      });
      this.texts.push(t);
      this.box.add(t);
    }
    this.used += 1;
    if (t.text !== words) setKitText(t, words);
    t.setPosition(x, y)
      .setScale(size / 17)
      .setVisible(true);
  }
}

/** So many get up where they lie, and run at something together. */
export async function charge(
  scene: Phaser.Scene,
  clock: Clock,
  fx: Effects,
  box: Phaser.GameObjects.Container,
  n: number,
  from: Point & { wide: number },
  to: Point | null,
): Promise<void> {
  const list = Array.from({ length: Math.min(12, n) }, (_, i) => {
    const im = new Phaser.GameObjects.Image(scene, 0, 0, foeArt(i % 4 === 3 ? 'archer' : 'raider'), DOWN);
    const x = from.x + (((i * 5 + 2) % 11) / 10 - 0.5) * 2 * from.wide;
    im.setOrigin(0.5, 0.9)
      .setDisplaySize(54, 54)
      .setPosition(x, from.y + (i % 3) * 7);
    pale(im, true);
    box.add(im);
    fx.put('turn-glow', x, from.y - 18, { size: 74, life: 760, tint: PALE, add: true });
    return { im, x, y: im.y, late: (i % 4) * 0.06 };
  });
  fx.ring(from.x, from.y, 260, PALE, 560);
  await clock.tween(460, (t) => {
    for (const b of list) {
      if (t > 0.45) b.im.setFrame(READY);
      b.im.setY(b.y - Math.sin(Math.min(1, t) * Math.PI) * 10);
    }
  });
  await clock.wait(160);
  if (to) {
    await clock.tween(520, (t) => {
      for (const b of list) {
        const k = Math.max(0, Math.min(1, (t - b.late) / (1 - b.late)));
        const side = ((b.x - from.x) / Math.max(1, from.wide)) * 30;
        b.im
          .setPosition(b.x + (to.x + side - b.x) * k, b.y + (to.y - b.y) * k - Math.abs(Math.sin(k * 15)) * 6)
          .setFrame(Math.sin(k * 26) > 0 ? RUN : READY)
          .setFlipX(to.x < b.x);
      }
    });
  }
  for (const b of list) {
    fx.put(FX.smoke, b.im.x, b.im.y - 20, { size: 40, grow: 1.6, life: 520, vy: -40, tint: PALE });
    b.im.destroy();
  }
}
