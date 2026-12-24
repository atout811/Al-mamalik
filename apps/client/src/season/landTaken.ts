/**
 * A land changes hands. The old flag goes down, the new one lands, and its colour runs out to the
 * border before the map itself is redrawn. It only shows what the server already decided.
 */
import Phaser from 'phaser';
import { wavingFlagKey } from '../screens/roomArt.ts';
import { play } from '../ui/sound.ts';
import { fxKey, type SfxName } from '../ui/tsAssets.ts';
import { kitBanner, playerColor, shade } from '../ui/kit/index.ts';
import type { Pt } from './mapGeometry.ts';
import { mapSoldierTexture, poseSoldier, roadFacing, SOLDIER_FEET } from './mapSoldiers.ts';

/** Milliseconds from the start. */
export const TAKEN = {
  walkFrom: 350,
  walkTo: 1500,
  oldFalls: 1450,
  flagAt: 1850,
  flagFall: 230,
  spreadFrom: 2080,
  spreadTo: 3000,
  settle: 3000,
  end: 5200,
} as const;

/** The border walked in small steps, so the colour can creep along it. */
export function denseEdge(cell: readonly Pt[], step = 5): Pt[] {
  const out: Pt[] = [];
  cell.forEach((a, i) => {
    const b = cell[(i + 1) % cell.length] as Pt;
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  });
  return out;
}

/** How far the colour has run towards each border point (0..1), uneven like water; 1 everywhere when `k` is 1. */
export function reach(edge: readonly Pt[], from: Pt, k: number): number[] {
  const far = Math.max(...edge.map((p) => Math.hypot(p[0] - from[0], p[1] - from[1])));
  return edge.map((p) => {
    const dx = p[0] - from[0];
    const dy = p[1] - from[1];
    const a = Math.atan2(dy, dx);
    const wobble = 1 + (Math.sin(a * 5 + 1) * 0.08 + Math.sin(a * 11) * 0.05) * (1 - k);
    return Math.min(1, (k * 1.02 * far * wobble) / Math.max(1, Math.hypot(dx, dy)));
  });
}

/** Stretches of neighbouring border points that `met` says yes to, each with the point after it; whole: all of them. */
export function stretches(met: readonly boolean[]): { from: number; count: number; whole: boolean }[] {
  const n = met.length;
  const gap = met.indexOf(false);
  if (gap < 0) return n ? [{ from: 0, count: n, whole: true }] : [];
  const out: { from: number; count: number; whole: boolean }[] = [];
  // Start after a gap, so no stretch is cut in two where the list begins.
  for (let i = 1; i <= n; i++) {
    if (!met[(gap + i) % n]) continue;
    const from = (gap + i) % n;
    let count = 0;
    while (met[(from + count) % n]) count++;
    out.push({ from, count: count + 1, whole: false });
    i += count;
  }
  return out;
}

export interface LandTakenOptions {
  readonly cell: readonly Pt[];
  readonly centre: Pt;
  /** The road the winners come by, ending at the centre. */
  readonly road: readonly Pt[];
  readonly from: number | null;
  readonly to: number;
  readonly title: string;
  readonly good: boolean;
  readonly unit: string;
  readonly width: number;
  readonly world: (o: Phaser.GameObjects.GameObject) => void;
  readonly hud: (o: Phaser.GameObjects.GameObject) => void;
  /** The map under the scene is fully drawn. */
  readonly ready: () => boolean;
  /** Everything is ready and the scene starts moving: send the camera there. */
  readonly begin: () => void;
  /** Draw the real new map under the colour. */
  readonly settle: () => void;
  readonly done: () => void;
}

/** Where the men stand round the flag, clear of the buildings' star chips beside the house. */
const MEN: readonly Pt[] = [
  [-10, 27],
  [38, 34],
  [-28, 34],
  [-13, 46],
  [48, 47],
];

export class LandTaken {
  /** The scene is moving; before that its pictures are being made while the map stands still. */
  started = false;
  private readonly spread: Phaser.GameObjects.Graphics;
  private readonly shadow: Phaser.GameObjects.Ellipse;
  private oldFlag: Phaser.GameObjects.Sprite | null = null;
  private flag!: Phaser.GameObjects.Sprite;
  private readonly men: Phaser.GameObjects.Sprite[] = [];
  private ribbon!: Phaser.GameObjects.Container;
  private readonly edge: readonly Pt[];
  private readonly spot: Pt;
  private readonly path: Phaser.Curves.Path;
  private dusted = false;
  private settled = false;
  private walking = false;
  private clock: Phaser.Tweens.Tween | null = null;
  private readonly heard = new Set<SfxName>();
  /** Slow pictures to make before anything moves, one per frame. */
  private readonly making: (() => void)[];

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly o: LandTakenOptions,
  ) {
    const [cx, cy] = o.centre;
    this.spot = [cx + 13, cy + 46];
    this.edge = denseEdge(o.cell);
    this.spread = scene.add.graphics().setDepth(9.6);
    o.world(this.spread);
    this.shadow = scene.add
      .ellipse(this.spot[0] + 2, this.spot[1], 16, 5, 0x1e150e, 0.32)
      .setDepth(10 + cy)
      .setVisible(false);
    o.world(this.shadow);
    const [first, ...rest] = o.road.length > 1 ? o.road : [[cx - 90, cy + 40] as Pt, [cx, cy] as Pt];
    this.path = new Phaser.Curves.Path((first as Pt)[0], (first as Pt)[1]);
    for (const p of rest) this.path.lineTo(p[0], p[1]);

    this.making = [
      () => this.makeMen(),
      () => {
        if (o.from !== null) this.oldFlag = this.makeFlag(o.from);
      },
      () => {
        this.flag = this.makeFlag(o.to).setVisible(false);
      },
      () => this.makeRibbon(),
      () => this.start(),
    ];
    scene.events.on('update', this.makeNext, this);
  }

  private makeNext() {
    if (!this.o.ready()) return;
    this.making.shift()?.();
    if (!this.making.length) this.scene.events.off('update', this.makeNext, this);
  }

  private makeFlag(color: number) {
    const key = wavingFlagKey(this.scene, color);
    const f = this.scene.add
      .sprite(this.spot[0], this.spot[1], key, 0)
      .setOrigin(0.24, 0.94)
      .setScale(0.62)
      .setDepth(14 + this.spot[1]);
    f.play(key);
    this.o.world(f);
    return f;
  }

  private makeMen() {
    const texture = mapSoldierTexture(this.scene, this.o.unit, this.o.to);
    if (!texture) return;
    for (let i = 0; i < MEN.length; i++) {
      const s = this.scene.add
        .sprite(0, 0, texture, 0)
        .setOrigin(0.5, SOLDIER_FEET)
        .setScale(0.5)
        .setAlpha(0);
      this.o.world(s);
      this.men.push(s);
    }
  }

  private makeRibbon() {
    const { width, title, good } = this.o;
    this.ribbon = kitBanner(
      this.scene,
      width / 2,
      -70,
      Math.min(width - 16, 350),
      title,
      good ? 'blue' : 'red',
      26,
    );
    this.ribbon.setDepth(9000);
    this.o.hud(this.ribbon);
  }

  private start() {
    this.started = true;
    this.o.begin();
    this.clock = this.scene.tweens.addCounter({
      from: 0,
      to: TAKEN.end,
      duration: TAKEN.end,
      onUpdate: (tw) => this.draw(tw.getValue() ?? 0),
      onComplete: () => {
        this.draw(TAKEN.end);
        this.destroy();
        this.o.done();
      },
    });
  }

  /** Take everything off the screen now; neither `settle` nor `done` is called any more. */
  stop() {
    this.scene.events.off('update', this.makeNext, this);
    this.clock?.remove();
    this.destroy();
  }

  private sound(name: SfxName) {
    if (this.heard.has(name)) return;
    this.heard.add(name);
    play(name);
  }

  private draw(t: number) {
    if (t >= TAKEN.walkFrom) this.sound('march');
    if (t >= TAKEN.flagAt + TAKEN.flagFall) this.sound('hitHeavy');
    if (t >= TAKEN.spreadFrom + 120) this.sound(this.o.good ? 'win' : 'lose');
    this.march(t);
    this.flags(t);
    if (t >= TAKEN.settle && !this.settled) {
      this.settled = true;
      this.o.settle();
    }
    this.colour(t);
    const show = Phaser.Math.Easing.Back.Out(Phaser.Math.Clamp((t - 2150) / 320, 0, 1));
    const hide = Phaser.Math.Easing.Sine.In(Phaser.Math.Clamp((t - (TAKEN.end - 220)) / 220, 0, 1));
    this.ribbon.setY(-70 + 176 * show - 190 * hide);
  }

  private march(t: number) {
    const k = Phaser.Math.Clamp((t - TAKEN.walkFrom) / (TAKEN.walkTo - TAKEN.walkFrom), 0, 1);
    const [cx, cy] = this.o.centre;
    const leave = Phaser.Math.Clamp((t - TAKEN.settle - 900) / 350, 0, 1);
    const moving = k > 0 && k < 1;
    this.men.forEach((s, i) => {
      const [ox, oy] = MEN[i] as Pt;
      // They start on the road behind one another and fan out round the flag.
      const at = Phaser.Math.Clamp(k * 1.12 - i * 0.03, 0, 1);
      const p = this.path.getPoint(at) ?? new Phaser.Math.Vector2(cx, cy);
      const ahead = this.path.getPoint(Math.min(1, at + 0.03)) ?? p;
      const fan = at * at;
      const x = p.x + ox * fan + (1 - fan) * (i % 2 ? 5 : -5);
      let y = p.y + oy * fan;
      if (t > TAKEN.spreadFrom) {
        const q = ((t - TAKEN.spreadFrom + i * 130) / 560) % 1;
        y -= q < 0.6 ? Math.sin((q / 0.6) * Math.PI) * 5 : 0;
      }
      s.setPosition(x, y).setDepth(13 + p.y + oy * fan);
      s.setAlpha(Math.min(1, k * 6) * (1 - leave));
      if (moving) {
        const angle = Math.atan2(ahead.y - p.y + (oy * 0.4) / 30, ahead.x - p.x || 0.001);
        poseFacing(s, angle, i);
      }
    });
    if (this.walking && !moving && k >= 1)
      for (const [i, s] of this.men.entries()) poseSoldier(s, 'idle', { dir: 's', flip: false }, true, i * 2);
    this.walking = moving;
  }

  private flags(t: number) {
    if (this.oldFlag) {
      const k = Phaser.Math.Clamp((t - TAKEN.oldFalls) / 330, 0, 1);
      this.oldFlag
        .setRotation(k * k * 1.5)
        .setAlpha(1 - Phaser.Math.Clamp((t - TAKEN.oldFalls - 300) / 220, 0, 1));
    }
    const since = t - TAKEN.flagAt;
    this.shadow.setVisible(!!this.oldFlag || since > 0);
    if (since < 0) return;
    const fall = Math.min(1, since / TAKEN.flagFall);
    const land = since - TAKEN.flagFall;
    this.flag.setVisible(true).setAlpha(1 - Phaser.Math.Clamp((t - TAKEN.end + 320) / 320, 0, 1));
    this.shadow.setAlpha(this.flag.alpha);
    this.flag.setY(this.spot[1] - (1 - fall * fall) * 120);
    this.flag.setRotation(land > 0 && land < 450 ? Math.sin(land / 36) * 0.09 * (1 - land / 450) : 0);
    if (land >= 0 && !this.dusted) {
      this.dusted = true;
      const key = fxKey('dust2');
      if (this.scene.textures.exists(key))
        for (const side of [-1, 1]) {
          const d = this.scene.add
            .sprite(this.spot[0] + side * 9, this.spot[1] - 3, key, 0)
            .setScale(0.6)
            .setFlipX(side < 0)
            .setDepth(15 + this.spot[1]);
          this.o.world(d);
          d.play(key);
          d.once('animationcomplete', () => d.destroy());
        }
      this.scene.cameras.main.shake(130, 0.004);
    }
  }

  private colour(t: number) {
    const g = this.spread.clear();
    if (t < TAKEN.spreadFrom) return;
    const raw = Phaser.Math.Clamp((t - TAKEN.spreadFrom) / (TAKEN.spreadTo - TAKEN.spreadFrom), 0, 1);
    const k = 1 - (1 - raw) ** 1.7;
    const fade = 1 - Phaser.Math.Clamp((t - TAKEN.settle) / 700, 0, 1);
    if (fade <= 0) return;
    const colour = playerColor(this.o.to);
    if (raw >= 1) {
      // The border itself has few corners: one closed line while it fades.
      const all = this.o.cell.map((p) => new Phaser.Math.Vector2(p[0], p[1]));
      g.fillStyle(colour, 0.36 * fade).fillPoints(all, true);
      g.lineStyle(9, shade(colour, -0.5), fade).strokePoints(all, true, true);
      g.lineStyle(5.5, colour, fade).strokePoints(all, true, true);
      return;
    }
    const far = reach(this.edge, this.spot, k);
    const pts = this.edge.map(
      (p, i) =>
        new Phaser.Math.Vector2(
          this.spot[0] + (p[0] - this.spot[0]) * (far[i] as number),
          this.spot[1] + (p[1] - this.spot[1]) * (far[i] as number),
        ),
    );
    g.fillStyle(colour, 0.36 * fade).fillPoints(pts, true);
    // The running front is bright; where it has met the border it becomes the border's cloth.
    // Joined lines, not a piece per point: hundreds of pieces a frame were too much for a phone.
    const met = far.map((f) => f >= 1);
    const line = (width: number, tint: number, alpha: number, which: readonly boolean[]) => {
      g.lineStyle(width, tint, alpha);
      for (const { from, count, whole } of stretches(which)) {
        const run = Array.from(
          { length: count },
          (_, i) => pts[(from + i) % pts.length] as Phaser.Math.Vector2,
        );
        g.strokePoints(run, whole, whole);
      }
    };
    line(
      5,
      shade(colour, 0.55),
      0.85,
      met.map((m) => !m),
    );
    line(9, shade(colour, -0.5), 1, met);
    line(5.5, colour, 1, met);
  }

  private destroy() {
    for (const o of [this.spread, this.shadow, this.oldFlag, this.flag, this.ribbon, ...this.men])
      o?.destroy();
  }
}

/** Change the walking drawing only when the heading changes, so the steps never restart. */
function poseFacing(s: Phaser.GameObjects.Sprite, angle: number, seed: number) {
  const f = roadFacing(angle);
  const key = `${f.dir}${f.flip ? 1 : 0}`;
  if (s.getData('facing') === key) return;
  s.setData('facing', key);
  poseSoldier(s, 'walk', f, true, seed * 3);
}
