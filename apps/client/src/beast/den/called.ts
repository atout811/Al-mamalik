/** The kingdom's power over a den, as the eye sees it: the bolt, the dome, the net on a post and the dead in front. */
import Phaser from 'phaser';
import type { PowerId } from '@mamalik/shared';
import { arDigits } from '../../digits.ts';
import { COLORS, kitText, setKitText } from '../../ui/kit/index.ts';
import { linear, type Clock } from '../turns/clock.ts';
import { FX, type Effects } from '../turns/fx.ts';
import type { Point } from '../turns/moves.ts';
import { WIDTH } from '../turns/theatre.ts';
import { foeArt, type Camp } from './camp.ts';
import type { Raid } from './den.ts';

export const GLOW: Record<PowerId, number> = {
  storm: 0x9fc4ff,
  dome: 0x7dfff0,
  reaper: 0x8fe3b0,
  net: 0xffc27a,
};
/** No more of the dead than this have a body; the number beside them tells the rest. */
const ROW = 15;

export class Called {
  private readonly over: Phaser.GameObjects.Graphics;
  private readonly dead: Phaser.GameObjects.Container;
  private readonly count: Phaser.GameObjects.Text;
  /** A scene that draws its own nets has this one put away. */
  ropes = true;
  private bodies: Phaser.GameObjects.Image[] = [];
  private shell = 0;
  private time = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly fx: Effects,
    private readonly clock: Clock,
    private readonly front: number,
    /** Between the post and his men. */
    row: Phaser.GameObjects.Container,
  ) {
    this.over = new Phaser.GameObjects.Graphics(scene);
    fx.box.add(this.over);
    this.dead = new Phaser.GameObjects.Container(scene, 0, 0);
    this.count = kitText(scene, 26, front - 66, ' ', {
      size: 18,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#123524',
    }).setVisible(false);
    row.add([this.dead, this.count]);
  }

  /** From the top of the sky down on this place. */
  bolt(p: Point): void {
    const g = new Phaser.GameObjects.Graphics(this.scene);
    const { fx } = this;
    fx.box.add(g);
    const path = Array.from({ length: 9 }, (_, i) => ({
      x: p.x + (i < 8 ? (Math.random() - 0.5) * 46 : 0),
      y: 40 + ((p.y - 40) * i) / 8,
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
    fx.put('turn-glow', p.x, p.y - 8, { size: 280, life: 420, tint: GLOW.storm, add: true });
    fx.put(FX.scorch, p.x, p.y, { size: 130, life: 2600, grow: 1, alpha: 0.75, squash: 0.5 }, fx.low);
    fx.ring(p.x, p.y, 380, 0xbfe0ff);
    fx.sparks(p.x, p.y - 10, 32, 0xbfe0ff);
  }

  /** After a march or a page: as the raid stands, with nobody falling down for it. */
  place(d: Raid): void {
    for (const im of this.bodies) im.destroy();
    this.bodies = [];
    this.people(d, false);
  }

  private people(d: Raid, seen: boolean): void {
    const n = Math.min(ROW, d.ghosts);
    while (this.bodies.length > n) {
      const im = this.bodies.pop();
      if (im && seen) {
        this.fx.put(FX.smoke, im.x, im.y - 20, {
          size: 44,
          grow: 1.6,
          life: 600,
          vy: -40,
          tint: GLOW.reaper,
        });
      }
      im?.destroy();
    }
    while (this.bodies.length < n) {
      const i = this.bodies.length;
      const im = new Phaser.GameObjects.Image(this.scene, 0, 0, foeArt(i % 4 === 3 ? 'archer' : 'raider'), 0);
      im.setOrigin(0.5, 0.9).setDisplaySize(56, 56).setAlpha(0.8);
      // Pale, not green on red, which comes out black.
      im.setTint(0x4fc78c).setTintMode(Phaser.TintModes.SCREEN);
      const side = (i % 2 ? 1 : -1) * Math.ceil(i / 2);
      im.setPosition(WIDTH / 2 + 12 + side * 23, this.front - 38 - (Math.abs(side) % 2) * 8);
      this.bodies.push(im);
      this.dead.add(im);
      if (seen)
        this.fx.put('turn-glow', im.x, im.y - 20, { size: 70, life: 700, tint: GLOW.reaper, add: true });
    }
    this.count.setVisible(d.ghosts > 0);
    const words = arDigits(d.ghosts);
    if (d.ghosts > 0 && this.count.text !== words) setKitText(this.count, words);
  }

  step(d: Raid, camp: Camp, dt: number): void {
    this.time += dt;
    this.people(d, true);
    this.bodies.forEach((im, i) => im.setAlpha(0.8 + 0.14 * Math.sin(this.time / 420 + i)));
    const g = this.over.clear();
    this.shell += ((d.domed ? 1 : 0) - this.shell) * Math.min(1, dt / 160);
    if (this.shell > 0.02) {
      const beat = 0.5 + 0.5 * Math.sin(this.time / 260);
      const [x, y, w, h] = [WIDTH / 2, this.front + 46, (WIDTH - 12) * (0.9 + 0.1 * this.shell), 226];
      g.fillStyle(0x2fbfae, 0.14 * this.shell).fillEllipse(x, y, w, h);
      g.fillStyle(0xd8fffa, 0.1 * this.shell).fillEllipse(x - w * 0.18, y - h * 0.24, w * 0.4, h * 0.26);
      g.lineStyle(9, 0x0f4f48, 0.45 * this.shell).strokeEllipse(x, y, w, h);
      g.lineStyle(4, GLOW.dome, (0.75 + 0.25 * beat) * this.shell).strokeEllipse(x, y, w, h);
    }
    if (d.netted && this.ropes) this.web(g, camp.view(d.netted));
  }

  /** The ropes over a post and the men on it. */
  private web(g: Phaser.GameObjects.Graphics, v: { x: number; y: number; high: number }): void {
    const [w, h] = [66, Math.min(56, v.high * 0.5)];
    const y = v.y - h + 22;
    const inside = (dx: number) => h * Math.sqrt(Math.max(0, 1 - (dx / w) ** 2));
    for (const [wide, color] of [
      [5, 0x3a2410],
      [2.4, 0xf0d9a4],
    ] as const) {
      g.lineStyle(wide, color, 1).strokeEllipse(v.x, y, w * 2, h * 2);
      for (let dx = -44; dx <= 44; dx += 22) {
        const at = inside(dx);
        g.lineBetween(v.x + dx, y - at, v.x + dx * 0.8, y + at);
      }
      for (const k of [-0.6, -0.2, 0.2, 0.6]) {
        const half = w * Math.sqrt(1 - k * k);
        g.lineBetween(v.x - half, y + k * h, v.x + half, y + k * h + 4);
      }
    }
  }
}
