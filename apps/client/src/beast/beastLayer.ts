/**
 * The scorpion on the replay field: her painted parts moved by code, read only from the fight's log. She plugs into
 * `ReplaySceneRanks` as its guest, which draws the soldiers. Her warnings are on her body and on the ground, never in words.
 */
import Phaser from 'phaser';
import { BEAST, type BeastAct, type BeastCure, type BeastFire, type BeastLog } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import type { ReplayGuest } from '../replayV6/ReplaySceneRanks.ts';
import { hash01, type Point } from '../replayV6/ranksLayout.ts';
import type { BattleCue } from '../replayV6/ranksSound.ts';

const ART = ['body', 'rage', 'claw_left', 'claw_right', 'segment', 'stinger', 'baby'] as const;
type Part = (typeof ART)[number];
const key = (p: Part) => `beast-${p}`;
export const beastArt = (name: string) => `/assets/beast/${name}.webp`;

const BODY_W = 200;
const SEGMENTS = 14;
const BABIES = 90;
const SAND = 0xd9b27c;
const SAND_DARK = 0x9c7343;
/** Ticks each part of a dive takes on screen. */
const SINK = 6;
const RISE = 4;

type Of<K extends BeastAct['kind']> = Extract<BeastAct, { kind: K }>;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const unit = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => {
  const t = unit(v);
  return t * t * (3 - 2 * t);
};

export interface BeastPose {
  readonly x: number;
  readonly y: number;
  /** 1 = all of her above the sand, 0 = gone. */
  readonly up: number;
  /** Where the sand mound travels while she is below. */
  readonly mound: Point | null;
  /** Claws: 0 at rest, 1 drawn back, -1 closed after the blow. */
  readonly claws: number;
  readonly tip: Point;
  /** How straight the tail points down at the tip: 0 resting, 1 in the ground. */
  readonly strike: number;
  readonly open: boolean;
}

/** Everything about her body at one moment, from the acts alone. */
export function beastPose(acts: readonly BeastAct[], tick: number): BeastPose {
  const { home } = BEAST;
  let x: number = home.x;
  let y: number = home.y;
  let up = 1;
  let mound: Point | null = null;
  let claws = 0;
  let open = false;
  const dive = acts.find((a): a is Of<'dive'> => a.kind === 'dive' && tick >= a.tick && tick < a.home);
  if (dive) {
    if (tick < dive.up) {
      up = 1 - smooth((tick - dive.tick) / SINK);
      const t = smooth((tick - dive.tick - SINK * 0.6) / (dive.up - dive.tick - SINK * 0.6));
      if (up < 0.4) mound = { x: lerp(home.x, dive.x, t), y: lerp(home.y, dive.y, t) };
    } else if (tick < dive.until + 5) {
      // She stands a little above the squad she came for, so it is seen at her feet.
      x = dive.x;
      y = dive.y - 50;
      up = tick < dive.until ? smooth((tick - dive.up + 1) / RISE) : 1 - smooth((tick - dive.until) / 5);
      const age = tick - dive.up;
      claws = age < 3 ? smooth(age / 1.5) - 2 * smooth((age - 1.5) / 1.5) : Math.min(0, -1 + (age - 3) / 7);
      open = dive.guarded && tick < dive.until;
    } else up = smooth((tick - dive.until - 5) / (dive.home - dive.until - 5));
  }
  for (const a of acts) {
    if (a.kind !== 'sweep') continue;
    const age = tick - a.tick;
    const windup = a.tick - a.from;
    if (age < -windup || age > 10) continue;
    // Drawn back early and held there: the wait before the blow is the warning.
    claws = age < 0 ? smooth((1 + age / windup) * 2.2) : age < 3 ? 1 - (age / 3) * 2 : -1 + (age - 3) / 7;
  }
  const rest = { x: x + 96, y: y - 44 };
  let tip: Point = rest;
  let strike = 0;
  let pull = 0;
  for (const a of acts) {
    if (a.kind !== 'sting') continue;
    const age = tick - a.tick;
    const windup = a.tick - a.from;
    if (age < -windup || tick > a.until + 8) continue;
    const raised = { x: x + 46, y: y - 92 };
    if (age < -2) {
      const t = smooth((age + windup) / (windup * 0.6));
      tip = { x: lerp(rest.x, raised.x, t), y: lerp(rest.y, raised.y, t) };
    } else if (age < 0) {
      const t = (age + 2) / 2;
      tip = { x: lerp(raised.x, a.at.x, t), y: lerp(raised.y, a.at.y, t) };
      strike = t;
    } else if (tick <= a.until) {
      tip = a.at;
      strike = 1;
      open = a.grip === 'stuck';
      // Held, she tugs at it.
      if (a.grip !== 'free') pull = Math.sin(tick * 1.9) * (a.grip === 'stuck' ? 3 : 6);
    } else {
      const t = smooth((tick - a.until) / 8);
      tip = { x: lerp(a.at.x, rest.x, t), y: lerp(a.at.y, rest.y, t) };
      strike = 1 - t;
    }
  }
  return { x: x + pull, y, up, mound, claws, tip, strike, open };
}

/** Points of the tail from her back to the tip, as a cubic curve rising over her. */
export function tailCurve(p: Pick<BeastPose, 'x' | 'y' | 'tip' | 'strike'>, t: number): Point {
  const far = Math.hypot(p.tip.x - p.x, p.tip.y - p.y);
  const a = { x: p.x, y: p.y - 44 };
  const b = { x: p.x + 36 + p.strike * 60, y: p.y - 138 };
  const c = { x: p.tip.x + 10 + p.strike * 70, y: p.tip.y - 68 - p.strike * Math.min(110, far * 0.32) };
  const u = 1 - t;
  const at = (i: 'x' | 'y') =>
    u ** 3 * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t ** 3 * p.tip[i];
  return { x: at('x'), y: at('y') };
}

/** `count` + 1 points at equal distances along the tail, so its plates never bunch up or part. */
export function tailPoints(p: Parameters<typeof tailCurve>[0], count: number): Point[] {
  const fine = Array.from({ length: 49 }, (_, i) => tailCurve(p, i / 48));
  const run = [0];
  for (let i = 1; i < fine.length; i++) {
    const [a, b] = [fine[i - 1], fine[i]] as [Point, Point];
    run.push((run[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const all = run.at(-1) ?? 0;
  return Array.from({ length: count + 1 }, (_, k) => {
    const want = (all * k) / count;
    const i = Math.max(
      1,
      run.findIndex((r) => r >= want - 1e-6),
    );
    const [a, b] = [fine[i - 1], fine[i]] as [Point, Point];
    const from = run[i - 1] ?? 0;
    const t = unit((want - from) / Math.max(1e-6, (run[i] ?? 0) - from));
    return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) };
  });
}

/** Her sounds from after `from` up to `to`. */
export function beastSounds(acts: readonly BeastAct[], from: number, to: number): BattleCue[] {
  return acts
    .flatMap((a): BattleCue[] => {
      if (a.kind === 'sweep') return [{ tick: a.tick, name: 'hitHeavy' }];
      if (a.kind === 'sting')
        return [
          { tick: a.from, name: 'horn' },
          { tick: a.tick, name: 'stakes' },
        ];
      if (a.kind === 'brood') return [{ tick: a.tick, name: 'storm' }];
      return [
        { tick: a.tick, name: 'sandPit' },
        { tick: a.up, name: a.guarded ? 'brace' : 'hitHeavy' },
      ];
    })
    .filter((c) => c.tick > from && c.tick <= to);
}

export class BeastLayer implements ReplayGuest {
  readonly cues: readonly BattleCue[] = [];
  readonly intro = 'أم العقارب';
  private ox = 0;
  private body!: Phaser.GameObjects.Image;
  private left!: Phaser.GameObjects.Image;
  private right!: Phaser.GameObjects.Image;
  private tail: Phaser.GameObjects.Image[] = [];
  private stinger!: Phaser.GameObjects.Image;
  private babies: Phaser.GameObjects.Image[] = [];
  private under!: Phaser.GameObjects.Graphics;
  private over!: Phaser.GameObjects.Graphics;
  private glow!: Phaser.GameObjects.Graphics;

  constructor(
    private readonly log: BeastLog,
    /** Her health when this fight began, and at the very start. */
    private readonly health: { readonly now: number; readonly full: number },
  ) {}

  preload(scene: Phaser.Scene) {
    scene.load.image('ranks-arena-plain', beastArt('arena'));
    for (const p of ART) if (!scene.textures.exists(key(p))) scene.load.image(key(p), beastArt(p));
  }

  create(scene: Phaser.Scene, ox: number, put: <T extends Phaser.GameObjects.GameObject>(o: T) => T) {
    this.ox = ox;
    const image = (p: Part, width: number, x = 0.5, y = 0.5) => {
      const im = new Phaser.GameObjects.Image(scene, ox, 0, key(p)).setOrigin(x, y);
      return put(im.setScale(width / im.width));
    };
    const drawing = (depth: number) =>
      put(new Phaser.GameObjects.Graphics(scene, { x: ox, y: 0 })).setDepth(depth);
    this.under = drawing(1.6);
    this.tail = Array.from({ length: SEGMENTS }, (_, i) => image('segment', 30 - (12 * i) / SEGMENTS));
    this.stinger = image('stinger', 19, 0.5, 0.1);
    this.body = image('body', BODY_W);
    this.glow = drawing(3);
    this.left = image('claw_left', 72, 0.6, 0.08);
    this.right = image('claw_right', 66, 0.17, 0.1);
    this.babies = Array.from({ length: BABIES }, () => image('baby', 17).setVisible(false));
    this.over = drawing(4.7);
  }

  draw({ tick, still, over, endT }: Parameters<ReplayGuest['draw']>[0]): number {
    const { acts, beaten } = this.log.beast;
    const pose = beastPose(acts, tick);
    const under = this.under.clear();
    const top = this.over.clear();
    const glow = this.glow.clear();
    const breath = still ? 0 : Math.sin(tick / 6);
    // Beaten, she reels and drops low; otherwise she stands there with her claws up.
    const fallen = over && beaten ? smooth(endT / 1500) : 0;
    const up = Math.min(pose.up, 1 - fallen * 0.3);
    const claws = over ? (beaten ? -0.8 : 0.8 + (still ? 0 : Math.sin(endT / 160) * 0.2)) : pose.claws;
    const shiver = beaten && over && !still ? Math.sin(endT / 25) * (1 - fallen) * 2 : 0;
    const x = pose.x + shiver;
    const depth = 2 + (pose.y + 50) / 1000;

    if (up > 0.02) {
      under.fillStyle(0x3a2210, 0.26 * up).fillEllipse(x + 8, pose.y + 62, 190, 46);
      if (up < 0.98) this.sand(under, x, pose.y + 30, 1 - Math.abs(up - 0.5), tick);
    }
    const h = this.body.height * this.body.scaleX;
    const sunk = h * (1 - up) * 0.75;
    this.body
      .setVisible(up > 0.02)
      .setPosition(this.ox + x, pose.y + sunk + breath * 0.8)
      .setCrop(0, 0, this.body.width, this.body.height * (0.25 + 0.75 * up))
      .setDepth(depth);
    this.glow.setDepth(depth + 0.001);
    const limbs = up > 0.6;
    const grow = fallen > 0 ? 1 : unit((up - 0.6) / 0.4);
    // The crusher opens to the left of the screen, the blade to the right; both close over the front.
    this.left
      .setVisible(limbs)
      .setPosition(this.ox + x - 54, pose.y + 24 + sunk + breath)
      .setAngle(claws > 0 ? claws * 42 : claws * 34)
      .setAlpha(grow)
      .setDepth(2 + (pose.y + 95) / 1000);
    this.right
      .setVisible(limbs)
      .setPosition(this.ox + x + 54, pose.y + 22 + sunk - breath)
      .setAngle(claws > 0 ? -claws * 48 : -claws * 26)
      .setAlpha(grow)
      .setDepth(2 + (pose.y + 95) / 1000);

    const lying = { ...pose, x, y: pose.y + sunk, tip: { x: pose.tip.x, y: pose.tip.y + fallen * 60 } };
    const tailDepth = pose.strike > 0 ? 4.3 : depth - 0.01;
    const points = tailPoints(lying, SEGMENTS);
    this.tail.forEach((s, i) => {
      const p = points[i] ?? lying.tip;
      const q = points[i + 1] ?? lying.tip;
      s.setVisible(limbs)
        .setPosition(
          this.ox + p.x + (still ? 0 : Math.sin(tick / 7 + i * 0.5) * (1 - pose.strike) * 1.4),
          p.y,
        )
        .setRotation(Math.atan2(q.y - p.y, q.x - p.x) + Math.PI / 2)
        .setAlpha(grow)
        .setDepth(tailDepth + i / 10000);
    });
    const end = points[SEGMENTS] ?? lying.tip;
    const before = points[SEGMENTS - 1] ?? lying.tip;
    this.stinger
      .setVisible(limbs)
      .setPosition(this.ox + end.x, end.y - pose.strike * 26)
      .setRotation((Math.atan2(end.y - before.y, end.x - before.x) - Math.PI / 2) * (1 - pose.strike * 0.7))
      .setAlpha(grow)
      .setDepth(tailDepth + 0.01);

    if (pose.open && !over) {
      const pulse = still ? 0.6 : 0.55 + Math.sin(tick * 0.9) * 0.3;
      glow.fillStyle(0xfff08a, 0.3 * pulse).fillEllipse(x, pose.y + 26, 62, 66);
      glow
        .lineStyle(3, 0xffe45c, 0.6 + pulse * 0.4)
        .strokeEllipse(x, pose.y + 26, 66 + pulse * 8, 70 + pulse * 8);
    }
    if (pose.mound) this.mound(under, pose.mound, tick);
    const kick = over ? 0 : this.marks(tick, still, under, top);
    this.drawBrood(tick, still, over);
    return kick;
  }

  /** Warnings on the ground, the blows themselves and the dust after them. */
  private marks(
    tick: number,
    still: boolean,
    under: Phaser.GameObjects.Graphics,
    top: Phaser.GameObjects.Graphics,
  ) {
    let kick = 0;
    /** Shaken ground where stones or she herself will come down: the ring is the reach of the blow. */
    const warn = (x: number, y: number, r: number, t: number) => {
      under.fillStyle(0x6b3a14, 0.14 + t * 0.26).fillCircle(x, y, r);
      // The ring runs over the soldiers too: they often stand on it.
      top.lineStyle(2.5, 0xff7a3c, 0.55 + t * 0.4).strokeCircle(x, y, r);
      if (!still)
        for (let k = 0; k < 9; k++) {
          const turn = (k / 9) * Math.PI * 2 + 0.4;
          const far = r * (0.35 + 0.55 * hash01(k, 3));
          const hop = Math.abs(Math.sin(tick * 1.1 + k)) * (3 + t * 5);
          under
            .fillStyle(0xe8c48c, 0.9)
            .fillCircle(x + Math.cos(turn) * far, y + Math.sin(turn) * far - hop, 2.6);
        }
    };
    /** The shadow of the raised tail, darker as it comes. */
    const shade = (x: number, y: number, r: number, t: number) => {
      under.fillStyle(0x140a12, 0.16 + t * 0.34).fillCircle(x, y, r);
      under.fillStyle(0x140a12, 0.2 + t * 0.3).fillCircle(x, y, r * (0.25 + 0.55 * t));
      top.lineStyle(3, 0x4ff5e6, 0.5 + t * 0.5).strokeCircle(x, y, r);
      top.lineStyle(2, 0x4ff5e6, 0.35 + t * 0.4).strokeCircle(x, y, r * (1 - 0.75 * t));
    };
    const { home, body, sweep, stones, sting, dive } = BEAST;
    const front = home.y + body.front;
    for (const a of this.log.beast.acts) {
      if (a.kind === 'sweep') {
        const age = tick - a.tick;
        if (tick >= a.from && age < 0) {
          const t = 1 + age / (a.tick - a.from);
          if (a.thrown) warn(a.thrown.x, a.thrown.y, stones.radius, t);
          else {
            const x = home.x - sweep.halfWidth;
            const y = home.y - sweep.above;
            const h = body.front + sweep.above + sweep.depth;
            under.fillStyle(0xc9301c, 0.1 + t * 0.2).fillRoundedRect(x, y, sweep.halfWidth * 2, h, 46);
            under.lineStyle(2.5, 0xff5a3c, 0.5 + t * 0.4).strokeRoundedRect(x, y, sweep.halfWidth * 2, h, 46);
          }
        }
        if (a.thrown && age >= -5 && age < 0) {
          const t = (age + 5) / 5;
          for (let k = 0; k < 6; k++) {
            const x = lerp(home.x - 40 + k * 16, a.thrown.x + (hash01(a.tick, k) - 0.5) * 60, t);
            const y =
              lerp(front, a.thrown.y + (hash01(a.tick, k, 2) - 0.5) * 36, t) - Math.sin(t * Math.PI) * 70;
            top.fillStyle(0x3a2210, 1).fillCircle(x, y, 7.5);
            top.fillStyle(0xc79a63, 1).fillCircle(x - 1, y - 1, 5.8);
          }
        }
        if (age >= 0 && age < 6) {
          const fade = 1 - age / 6;
          if (!a.thrown) {
            const reach = 118;
            for (let k = 0; k < 3; k++) {
              top.lineStyle(9 - k * 3, k === 2 ? 0xffffff : 0xffdf8c, fade * (0.35 + k * 0.2));
              top.beginPath();
              const from = Math.PI * (0.12 + 0.3 * (1 - unit(age / 3)));
              top.arc(home.x, home.y + 20, reach - k * 5, from, Math.PI - from);
              top.strokePath();
            }
          }
          if (!a.thrown) this.dust(top, home.x, front + 34, 110, age / 6, a.tick);
          if (a.thrown) this.dust(top, a.thrown.x, a.thrown.y, 44, age / 6, a.tick + 1);
          kick = Math.max(kick, 3.2 * fade);
        }
      } else if (a.kind === 'sting') {
        const age = tick - a.tick;
        const p = a.at;
        if (tick >= a.from && age < 0) shade(p.x, p.y, sting.radius, 1 + age / (a.tick - a.from));
        if (age >= 0 && age < 9) {
          const t = age / 9;
          top.lineStyle(4 * (1 - t), 0x4ff5e6, 1 - t).strokeEllipse(p.x, p.y, 30 + t * 74, 20 + t * 50);
          this.dust(top, p.x, p.y, 34, t, a.tick);
          kick = Math.max(kick, 3 * (1 - t));
        }
        if (age >= 0 && tick <= a.until) {
          under.fillStyle(0x1fb8a8, 0.28).fillEllipse(p.x, p.y + 3, 52, 34);
          under.lineStyle(2, 0x5a3517, 0.75);
          for (let c = 0; c < 7; c++) {
            const turn = (c / 7) * Math.PI * 2 + hash01(a.tick, c);
            under.lineBetween(p.x, p.y, p.x + Math.cos(turn) * 27, p.y + Math.sin(turn) * 17);
          }
          // Loose earth where the tail strains to come out.
          if (a.grip !== 'free' && age > 2 && !still)
            this.dust(top, p.x, p.y, 20, ((tick * 0.35) % 1) * 0.8, a.tick + Math.floor(tick * 0.35));
        }
      } else if (a.kind === 'dive') {
        if (tick >= a.tick + 3 && tick < a.up)
          warn(a.x, a.y, dive.radius, unit((tick - a.tick) / (a.up - a.tick)));
        const age = tick - a.up;
        if (age >= 0 && age < 10) {
          this.dust(top, a.x, a.y + 10, 96, age / 10, a.tick);
          kick = Math.max(kick, 5 * (1 - age / 10));
        }
      } else {
        const age = tick - a.tick;
        if (age >= 0 && age < 10) for (const x of [18, 382]) this.dust(top, x, 300, 36, age / 10, a.tick + x);
      }
    }
    for (const f of this.log.beast.fires)
      if (tick >= f.from && tick < f.until + 4) {
        this.fire(under, top, f, tick);
        this.flask(top, f.by, f, (tick - f.from) / 3, 0xff8a2c, still);
      }
    for (const r of this.log.beast.rains) this.rain(under, top, r, tick, still);
    this.hooves(under, tick, still);
    for (const c of this.log.beast.cures) this.cure(top, c, tick, still);
    return still ? 0 : kick;
  }

  /** A pot or a flask on its way through the air. */
  private flask(
    top: Phaser.GameObjects.Graphics,
    from: { readonly x: number; readonly y: number },
    to: { readonly x: number; readonly y: number },
    t: number,
    color: number,
    still: boolean,
  ) {
    if (still || t < 0 || t >= 1) return;
    const at = (k: number) => ({
      x: lerp(from.x, to.x, k),
      y: lerp(from.y, to.y, k) - Math.sin(k * Math.PI) * 46,
    });
    for (let k = 1; k <= 5; k++) {
      const p = at(Math.max(0, t - k * 0.06));
      top.fillStyle(color, 0.5 - k * 0.08).fillCircle(p.x, p.y, 6 - k * 0.8);
    }
    const p = at(t);
    top.fillStyle(0x241710, 1).fillCircle(p.x, p.y, 8);
    top.fillStyle(color, 1).fillCircle(p.x, p.y, 5.5);
  }

  /** Arrows on their way down to a place, then standing in the sand for a moment. */
  private rain(
    under: Phaser.GameObjects.Graphics,
    top: Phaser.GameObjects.Graphics,
    r: BeastFire,
    tick: number,
    still: boolean,
  ) {
    const age = tick - r.from;
    const flight = r.until - r.from;
    const after = age - flight;
    if (age < 0 || after > 18) return;
    const { radius } = BEAST.rain;
    const fade = after < 8 ? 1 : 1 - (after - 8) / 10;
    under.fillStyle(0x140a12, 0.22 * fade).fillCircle(r.x, r.y, radius);
    under.lineStyle(2.5, 0x8ff3ff, 0.7 * fade).strokeCircle(r.x, r.y, radius);
    for (let k = 0; k < 30; k++) {
      const far = radius * 0.92 * Math.sqrt((k + 0.5) / 30);
      const x = r.x + Math.cos(k * 2.4) * far;
      const y = r.y + Math.sin(k * 2.4) * far;
      // Each leaves a little after the last; all are down when the skill's time is up.
      const t = (age - hash01(k, r.from) * 2.5) / (flight - 2.5);
      if (t < 0) continue;
      const x0 = r.by.x + (hash01(r.from, k) - 0.5) * 60;
      const at = (q: number) => ({
        x: lerp(x0, x, q),
        y: lerp(r.by.y, y, q) - Math.sin(q * Math.PI) * 120,
      });
      const p = t >= 1 ? { x, y } : at(t);
      const q = t >= 1 ? { x: x - (x - x0) * 0.06, y: y - 13 } : at(Math.max(0, t - 0.09));
      if (still && t < 1) continue;
      const long = Math.max(1, Math.hypot(p.x - q.x, p.y - q.y));
      const tail = { x: p.x - ((p.x - q.x) / long) * 14, y: p.y - ((p.y - q.y) / long) * 14 };
      top.lineStyle(3.4, 0x241710, 0.8 * fade).lineBetween(tail.x, tail.y, p.x, p.y);
      top.lineStyle(1.8, 0xf4e2b8, fade).lineBetween(tail.x, tail.y, p.x, p.y);
      top.fillStyle(0x2fc7c0, fade).fillCircle(tail.x, tail.y, 2.2);
    }
    if (after >= 0 && after < 5) this.dust(top, r.x, r.y, radius * 0.8, after / 5, r.from);
  }

  /** Dust behind horses at a charge. */
  private hooves(under: Phaser.GameObjects.Graphics, tick: number, still: boolean) {
    if (still) return;
    for (const c of this.log.beast.charges) {
      const last = Math.min(tick, c.until);
      for (let t = Math.floor(Math.max(c.from, tick - 9)); t <= last; t++) {
        const s = this.log.frames[t]?.squads[c.squad];
        const prev = this.log.frames[t - 1]?.squads[c.squad];
        if (!s || !prev || Math.hypot(s[0] - prev[0], s[1] - prev[1]) < 6) continue;
        const age = (tick - t) / 9;
        for (let k = 0; k < 3; k++)
          under
            .fillStyle(0xf0d9a8, 0.6 * (1 - age))
            .fillCircle(
              prev[0] + (hash01(t, k) - 0.5) * 56,
              prev[1] + 14 + (hash01(k, t) - 0.5) * 24 - age * 8,
              6 + age * 11,
            );
      }
    }
  }

  /** The cured squad: a green ring that opens, and leaves of light rising out of it. */
  private cure(top: Phaser.GameObjects.Graphics, c: BeastCure, tick: number, still: boolean) {
    const age = tick - c.tick;
    if (age < 0 || age > 16) return;
    const s = this.log.frames[Math.min(this.log.frames.length - 1, Math.floor(tick))]?.squads[c.squad];
    if (!s) return;
    const at = { x: s[0], y: s[1] };
    this.flask(top, c.by, at, age / 3, 0x7dff8a, still);
    const t = (age - 3) / 13;
    if (t < 0) return;
    top.lineStyle(5 * (1 - t) + 1, 0x7dff8a, 1 - t).strokeEllipse(at.x, at.y + 3, 70 + t * 44, 50 + t * 34);
    top.fillStyle(0x7dff8a, 0.3 * (1 - t)).fillEllipse(at.x, at.y + 3, 84, 60);
    for (let k = 0; k < 9; k++) {
      const x = at.x + (hash01(k, c.tick) - 0.5) * 70;
      const y = at.y + (hash01(c.tick, k) - 0.5) * 40 - (still ? 0 : t * 34);
      top
        .fillStyle(0xe6ffd8, 1 - t)
        .fillRect(x - 1.5, y - 5, 3, 10)
        .fillRect(x - 5, y - 1.5, 10, 3);
    }
  }

  /** Burning ground: scorched earth with tongues of flame. */
  private fire(
    under: Phaser.GameObjects.Graphics,
    top: Phaser.GameObjects.Graphics,
    f: BeastFire,
    tick: number,
  ) {
    const strength = Math.min(1, (tick - f.from) / 4, Math.max(0, (f.until + 4 - tick) / 10));
    const r = BEAST.fire.radius;
    under.fillStyle(0x2a1208, 0.5 * strength).fillCircle(f.x, f.y, r);
    under.fillStyle(0xff7a1c, 0.22 * strength).fillCircle(f.x, f.y, r * 0.9);
    under.lineStyle(2.5, 0xffb347, 0.7 * strength).strokeCircle(f.x, f.y, r);
    /** One tongue: round at the foot, its tip swaying. */
    const tongue = (x: number, y: number, w: number, h: number, sway: number, color: number, a: number) => {
      const side = (s: number) => [
        new Phaser.Math.Vector2(x + s * w * 0.55, y),
        new Phaser.Math.Vector2(x + s * w, y - h * 0.24),
        new Phaser.Math.Vector2(x + s * w * 0.55 + sway * 0.4, y - h * 0.6),
      ];
      const tip = new Phaser.Math.Vector2(x + sway, y - h);
      top.fillStyle(color, a).fillPoints([...side(-1), tip, ...side(1).reverse()], true);
    };
    const spots = Array.from({ length: 17 }, (_, k) => {
      const far = r * 0.86 * Math.sqrt((k + 0.5) / 17);
      return { k, x: f.x + Math.cos(k * 2.4) * far, y: f.y + Math.sin(k * 2.4) * far };
    }).sort((a, b) => a.y - b.y);
    for (const { k, x, y } of spots) {
      const h = (26 + 9 * Math.sin(tick * 0.9 + k * 1.7)) * strength;
      const sway = Math.sin(tick * 0.6 + k) * 4;
      tongue(x, y + 5, 8, h, sway, 0xe8481a, 0.8 * strength);
      tongue(x, y + 5, 5.5, h * 0.72, sway * 0.8, 0xff9a2c, 0.9 * strength);
      tongue(x, y + 4, 3, h * 0.42, sway * 0.5, 0xfff0a0, 0.95 * strength);
    }
  }

  private dust(
    g: Phaser.GameObjects.Graphics,
    x: number,
    y: number,
    spread: number,
    t: number,
    seed: number,
  ) {
    for (let k = 0; k < 14; k++) {
      const turn = hash01(seed, k) * Math.PI * 2;
      const far = spread * (0.35 + hash01(seed, k, 1) * 0.65) * (0.4 + t * 0.6);
      g.fillStyle(k % 3 ? SAND : 0xf0d5a4, (1 - t) * 0.6);
      g.fillCircle(
        x + Math.cos(turn) * far,
        y + Math.sin(turn) * far * 0.45 - t * 14,
        5 + t * 9 * hash01(seed, k, 2),
      );
    }
  }

  private sand(g: Phaser.GameObjects.Graphics, x: number, y: number, strength: number, tick: number) {
    for (let k = 4; k >= 1; k--) {
      const r = 1 + Math.sin(tick * 0.8 + k) * 0.05;
      g.fillStyle(k % 2 ? SAND : SAND_DARK, 0.5 * strength).fillEllipse(x, y + 10, 54 * k * r, 24 * k * r);
    }
  }

  private mound(g: Phaser.GameObjects.Graphics, p: Point, tick: number) {
    g.fillStyle(SAND_DARK, 0.85).fillEllipse(p.x + 3, p.y + 6, 74, 34);
    g.fillStyle(SAND, 1).fillEllipse(p.x, p.y, 66 + Math.sin(tick) * 4, 28);
    g.fillStyle(0xf0d5a4, 0.8).fillEllipse(p.x - 8, p.y - 5, 34, 12);
  }

  private drawBrood(tick: number, still: boolean, over: boolean) {
    const { frames } = this.log.beast;
    let i = frames.findIndex((f) => f.tick > tick);
    if (i < 0) i = frames.length;
    const a = frames[Math.max(0, i - 1)];
    const b = frames[Math.min(frames.length - 1, i)];
    let used = 0;
    if (a && b && !(over && this.log.beast.beaten)) {
      const t = b.tick === a.tick ? 0 : unit((tick - a.tick) / (b.tick - a.tick));
      for (const [id, ax, ay, n] of a.brood) {
        const next = b.brood.find((o) => o[0] === id);
        const x = lerp(ax, next?.[1] ?? ax, t);
        const y = lerp(ay, next?.[2] ?? ay, t);
        for (let k = 0; k < n && used < BABIES; k++) {
          const turn = k * 2.4;
          const far = 5 + Math.sqrt(k) * 7.5;
          const wiggle = still ? 0 : Math.sin(tick * 1.3 + k * 2) * 1.6;
          const py = y + Math.sin(turn) * far * 0.75;
          this.babies[used++]
            ?.setVisible(true)
            .setPosition(this.ox + x + Math.cos(turn) * far + wiggle, py)
            .setAngle((x < 200 ? -28 : 28) + wiggle * 5)
            .setDepth(2 + (py + 5) / 1000);
        }
      }
    }
    for (let k = used; k < BABIES; k++) this.babies[k]?.setVisible(false);
  }

  private damageAt(tick: number): number {
    const { frames } = this.log.beast;
    let last = 0;
    for (const f of frames) {
      if (f.tick > tick) break;
      last = f.damage;
    }
    return last;
  }

  bar(tick: number) {
    const share = Math.max(0, this.health.now - this.damageAt(tick)) / this.health.full;
    return { share, label: `${arDigits(`${Math.ceil(share * 100)}%`)}` };
  }

  /** Nothing is said during the fight: her body and the ground say it. */
  word() {
    return null;
  }
}
