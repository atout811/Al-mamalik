/**
 * The blows of Sakhr, Barq, Shoela and Balsam, each with a hand of its own: point the spears, whip up the horses, pull
 * the sling, stroke the wounded. The rules are in `duel.ts`; the scene lends its stage.
 */
import Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { play } from '../../ui/sound.ts';
import { inCubic, inOut, linear, type Clock } from './clock.ts';
import { beat, DUEL, type Grade, type Squad } from './duel.ts';
import { FX, FX_KEY, type Effects } from './fx.ts';
import type { Man, Men } from './men.ts';
import type { Gesture, Pad } from './pad.ts';
import type { Rig } from './rig.ts';

export type Point = { x: number; y: number };
/** What is shown once, the first time it comes up. */
export type Lore =
  | 'arrows'
  | 'rocks'
  | 'charge'
  | 'sting'
  | 'claw'
  | 'dive'
  | 'feint'
  | 'beat'
  | 'bow'
  | 'spear'
  | 'pot'
  | 'ride'
  | 'tend'
  | 'sky'
  | 'risen'
  | 'court';

/** A ring that closes on a place and is shut at `when`; gold from `gold` before that. */
export interface Ring {
  readonly at: Point;
  readonly from: number;
  readonly when: number;
  readonly gold: number;
}

/** Whatever is struck. */
export interface Body {
  x: number;
  y: number;
  readonly size: number;
  readonly strike: number;
  tip: Point;
  tipAt(): Point;
  toLocal(p: Point): Point;
  /** Whether this place is on it. */
  holds(p: Point): boolean;
}
const SAYS = {
  ridden: 'دهستها!',
  lit: 'ولّعت فيها!',
  moved: 'اتحركت! اسبقها',
  singed: 'مسكت فيها',
  ahead: 'اسبق حركتها وسيب',
};
type Says = typeof SAYS;

export interface Stage {
  readonly clock: Clock;
  /** Moves faster: hurt and angry. */
  readonly wild: boolean;
  /** Caught, so it cannot get out of the way as well. */
  readonly held: boolean;
  readonly wounded: number;
  /** A hand on one fallen man; false when he is past help. */
  tend(squad: Squad, unit: number): boolean;
  /** How many of the fallen may call for her in one turn. */
  readonly calls: number;
  readonly rig: Body;
  /** Said when a blow lands. */
  readonly says?: Partial<Says>;
  readonly men: Men;
  readonly fx: Effects;
  readonly pad: Pad;
  /** Drawn on the glass, over the fight; whoever draws on it clears it. */
  readonly over: Phaser.GameObjects.Graphics;
  readonly home: Point;
  readonly front: number;
  readonly learned: Set<Lore>;
  ring: Ring | null;
  onPress: ((at: number, p: Point) => void) | null;
  onMove: ((p: Point) => void) | null;
  onLift: ((at: number) => void) | null;
  look(x: number, y: number, zoom: number, ms: number): Promise<void>;
  /** What is struck shakes. */
  jar(much: number): void;
  boom(shake: number, freeze: number, flash?: number, color?: number): void;
  hurt(damage: number, grade: Grade, word?: string | null, at?: Point): Promise<void>;
  onGlass(p: Point): Point;
  onField(p: Point): Point;
  teach(lore: Lore, spot: Point & { r: number }, big: string, small: string, how: Gesture): Promise<void>;
  /** What the player chose to strike, and where it is now. */
  readonly target: string | null;
  mark(): Point;
  /** Brings that limb down to whoever strikes from close by, and tells where they must stand. */
  lower(): Promise<void>;
  foot(): Point;
  /** The blow falls: the rules, the pieces that fly off her, and who stands in front from now on. */
  land(squad: Squad, grades: readonly Grade[]): { readonly damage: number; readonly swatted: number };
  /** Her body leaves these marks for the rest of the fight. */
  stick(im: Phaser.GameObjects.Image, at: Point): void;
}

const WIDTH = 390;
const GOLD = 0xffd257;
const DARK = 0x2a1206;
const PALE = 0xf4ead8;
export const icon = (squad: Squad) => `turn-act-${squad}`;
const clamp = Phaser.Math.Clamp;
const gap = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const free = (s: Stage) => (s.onPress = s.onMove = s.onLift = null);

/** She does not stand still for whoever takes aim; caught or on her back she struggles. */
function pacing(s: Stage, reach: number, period: number): () => void {
  const from = s.clock.now;
  const { rig } = s;
  const wide = s.held ? reach * 0.6 : reach;
  const tip = rig.strike > 0.8 ? rig.tipAt() : null;
  const beat = (s.wild ? period * 0.78 : period) / (Math.PI * 2);
  const way = Math.random() < 0.5 ? -1 : 1;
  return () => {
    rig.x = s.home.x + Math.sin((s.clock.now - from) / beat) * wide * way;
    // Her sting stays where the shields hold it.
    if (tip) rig.tip = rig.toLocal(tip);
  };
}

function dots(g: Phaser.GameObjects.Graphics, points: readonly Point[], color: number): void {
  points.forEach((p, i) => {
    const r = 2.2 + (i / points.length) * 2.4;
    g.fillStyle(DARK, 0.7).fillCircle(p.x, p.y, r + 1.8);
    g.fillStyle(color, 1).fillCircle(p.x, p.y, r);
  });
}

/* --------------------------------------------------------------- sakhr */

/** Sakhr: hold, bring the mark over the limb, let go. */
export async function spears(s: Stage): Promise<void> {
  const { clock, rig, men, pad, over: g } = s;
  const line = men.of('sakhr');
  let lesson = !s.learned.has('spear');
  const walk = pacing(s, lesson ? 20 : 38, 2700);
  void s.look(s.home.x, s.home.y + 90, 1.12, 450);
  pad.show(icon('sakhr'), 'اسحب ووجّه على الدايرة', 'drag');
  men.play(line, 'skill', 0);
  const goal = () => ({ ...s.mark(), r: DUEL.spear.mark });
  await clock.wait(200);
  let mark = { x: WIDTH / 2, y: s.onGlass({ x: 0, y: s.front }).y - 40 };
  let held: { finger: Point; mark: Point; at: number } | null = null;
  let thrown = false;
  const aimed = () => {
    const at = s.onField(mark);
    const far = gap(goal(), at);
    return { at, far, hit: far <= DUEL.spear.mark };
  };
  const judged = (): Grade => {
    const { hit, at, far } = aimed();
    return hit ? 'perfect' : rig.holds(at) || far <= DUEL.spear.mark * 2.4 ? 'ok' : 'miss';
  };
  s.onPress = (_, p) => {
    held = { finger: p, mark: { ...mark }, at: clock.now };
    men.play(line, 'skill', 1);
    play('draw');
    pad.tell('وجّه على الدايرة');
  };
  s.onMove = (p) => {
    if (!held) return;
    mark = {
      x: clamp(held.mark.x + (p.x - held.finger.x) * 1.3, 24, WIDTH - 24),
      y: clamp(held.mark.y + (p.y - held.finger.y) * 1.3, 80, pad.y - 90),
    };
  };
  s.onLift = () => {
    if (!held) return;
    if (!lesson) {
      thrown = true;
      return;
    }
    held = null;
    men.play(line, 'skill', 0);
    pad.tell('اسحب ووجّه على الدايرة', 'drag');
    pad.flash('miss', 'قرّب على الدايرة');
  };
  await clock.when(() => {
    walk();
    g.clear();
    const { hit: good } = aimed();
    const zoom = s.onGlass({ x: 1, y: 0 }).x - s.onGlass({ x: 0, y: 0 }).x;
    const on = s.onGlass(goal());
    const r = (DUEL.spear.mark + 1 + Math.sin(clock.now / 170)) * zoom;
    g.lineStyle(9, DARK, 0.85).strokeCircle(on.x, on.y, r);
    g.lineStyle(4.5, good ? GOLD : 0xffffff, 1).strokeCircle(on.x, on.y, r);
    if (held) {
      const from = s.onGlass({ x: WIDTH / 2, y: s.front - 30 });
      const n = 9;
      dots(
        g,
        Array.from({ length: n }, (_, i) => ({
          x: from.x + ((mark.x - from.x) * (i + 0.5)) / n,
          y: from.y + ((mark.y - from.y) * (i + 0.5)) / n,
        })),
        good ? GOLD : PALE,
      );
    }
    for (const [w, color] of [
      [8, DARK],
      [4, good ? GOLD : 0xffffff],
    ] as const) {
      g.lineStyle(w, color, held ? 1 : 0.7).strokeCircle(mark.x, mark.y, 13);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        g.lineBetween(mark.x + dx * 13, mark.y + dy * 13, mark.x + dx * 23, mark.y + dy * 23);
    }
    pad.state = held && good ? 'go' : 'ready';
    if (held) pad.tell(good ? 'سيب!' : 'وجّه على الدايرة', good ? 'lift' : null);
    if (lesson && held && good) {
      lesson = false;
      void s.teach('spear', { ...on, r: 54 }, 'سيب دلوقتي!', 'الرماح على الهدف', 'lift');
    }
    if (!lesson && held && clock.now > held.at + DUEL.spear.tired) thrown = true;
    return thrown;
  });
  free(s);
  g.clear();
  pad.hide();
  const grade = judged();
  const { at } = aimed();
  const result = s.land('sakhr', [grade]);
  men.play(line, 'attack', 2);
  play('arrows');
  const throws = line.filter((_, i) => i % 2 === 0);
  await Promise.all(throws.map((m, i) => spear(s, m, at, grade, i)));
  if (grade !== 'miss') {
    play('stakes');
    s.fx.put(FX.splinters, at.x, at.y, { size: 90, life: 420 });
  }
  const word = grade === 'miss' ? 'في الرمل!' : grade === 'ok' ? 'جنب الهدف' : null;
  await s.hurt(result.damage, grade, word, { x: at.x, y: at.y - 20 });
  men.play(line, 'idle');
}

async function spear(s: Stage, m: Man, to: Point, grade: Grade, i: number): Promise<void> {
  const any = () => (Math.random() - 0.5) * (grade === 'perfect' ? 26 : 60);
  const from = { x: m.x - 10, y: m.y - 40 };
  const end = { x: to.x + any(), y: to.y + any() * 0.8 };
  await s.clock.wait(m.nudge * 90);
  const im = new Phaser.GameObjects.Image(s.men.scene, from.x, from.y, 'turn-spear').setDisplaySize(62, 62);
  s.fx.box.add(im);
  let was = from;
  await s.clock.tween(
    290,
    (t) => {
      const at = {
        x: from.x + (end.x - from.x) * t,
        y: from.y + (end.y - from.y) * t - Math.sin(t * Math.PI) * 34,
      };
      im.setPosition(at.x, at.y).setRotation(Math.atan2(at.y - was.y, at.x - was.x));
      was = at;
    },
    linear,
  );
  if (grade === 'miss') s.fx.put(FX.stuck, end.x, end.y, { size: 34, life: 900, grow: 1 });
  if (grade === 'perfect' && i === 0 && s.target === 'belly') s.stick(im, end);
  else im.destroy();
}

/* ---------------------------------------------------------------- barq */

/** Barq: tap fast to whip up the horses, take the hand off, and tap once more as they hit her. */
export async function charge(s: Stage): Promise<void> {
  const { clock, rig, men, pad, fx } = s;
  const { ride } = DUEL;
  const riders = men.of('barq');
  const lesson = !s.learned.has('ride');
  pad.show(icon('barq'), 'دوس بسرعة ورا بعض', 'mash');
  pad.fill = 0;
  await s.lower();
  const goal = () => s.foot();
  // Many of them ride closer together, and begin further out.
  const many = riders.length > 20;
  const [cols, gap, deep] = many ? [8, 30, 19] : [5, 40, 24];
  const start = { x: WIDTH / 2, y: s.front - (many ? 38 : 6) };
  const place = (m: Man, i: number, c: Point) => {
    m.goal = null;
    const row = Math.floor(i / cols);
    m.x = c.x + ((i % cols) - (cols - 1) / 2) * gap + ((row % 2) * 16 - 8);
    m.y = c.y + row * deep;
  };
  // They ride out before the line.
  const from = riders.map((m) => ({ x: m.x, y: m.y }));
  men.play(riders, 'walk');
  void s.look(WIDTH / 2, s.front - 60, 1.12, 420);
  await clock.tween(420, (t) =>
    riders.forEach((m, i) => {
      place(m, i, start);
      const f = from[i] as Point;
      m.x = f.x + (m.x - f.x) * t;
      m.y = f.y + (m.y - f.y) * t;
    }),
  );
  men.play(riders, 'idle');
  const timed = (): Grade => {
    const off = Math.abs(struck ?? Infinity);
    return off <= ride.hit.perfect ? 'perfect' : off <= ride.hit.ok ? 'ok' : 'miss';
  };
  let speed = 0;
  let begun = -1;
  /** When they hit her, and the tap meant for it. */
  let impact = Infinity;
  let struck: number | null = null;
  s.onPress = (at) => {
    if (begun < 0) {
      begun = clock.now;
      play('charge');
      men.play(riders, 'walk');
    }
    const since = clock.now - begun - ride.run;
    if (since > ride.grace) {
      if (!lesson && struck === null) {
        struck = at - impact;
        pad.flash(timed());
      }
      return;
    }
    if (since > 0) return;
    speed = Math.min(1, speed + ride.tap);
    pad.flash('ok');
    play('tap');
  };
  let last = clock.now;
  let blown = 0;
  await clock.when(() => {
    const ms = clock.now - last;
    last = clock.now;
    if (begun < 0) return false;
    speed = Math.max(0, speed - (ride.slack * ms) / 1000);
    const t = Math.min(1, (clock.now - begun) / ride.run);
    pad.fill = Math.min(1, speed / ride.perfect);
    const c = { x: start.x, y: start.y - t * 26 };
    riders.forEach((m, i) => {
      place(m, i, c);
      m.pace = 0.7 + speed * 1.5;
      m.y += Math.sin(clock.now / 45 + m.nudge * 9) * 2.4 * speed;
    });
    blown += ms * speed;
    if (blown > 46) {
      // The faster they go, the more of the field flies past.
      blown = 0;
      const x = Math.random() * WIDTH;
      fx.put(FX.cloud, x, c.y + 40, { size: 40, grow: 1.8, life: 380, vy: 150, alpha: 0.75 });
      fx.put('turn-glow', Math.random() * WIDTH, c.y - 150 + Math.random() * 90, {
        size: 5,
        life: 260,
        vy: 520,
        alpha: 0.8,
        tint: 0xfff0d0,
        squash: 9,
      });
    }
    return t >= 1;
  });
  // Hands off: the lances go down.
  const grade0: Grade = speed >= ride.perfect ? 'perfect' : speed >= ride.ok ? 'ok' : 'miss';
  pad.show(icon('barq'), 'دوس لحظة الخبطة');
  fx.word(WIDTH / 2, s.home.y - 40, 'بس! استنى', '#ffe27a', 44, 620);
  play('horn');
  men.play(riders, 'skill', 2);
  const a = { x: start.x, y: start.y - 26 };
  impact = clock.now + ride.dash;
  s.ring = { at: goal(), from: clock.now, when: impact, gold: ride.hit.perfect };
  void s.look(s.home.x, s.home.y + 90, 1.18, ride.dash);
  await clock.tween(
    ride.dash,
    (t) => {
      const to = goal();
      const c = { x: a.x + (to.x - a.x) * t, y: a.y + (to.y - a.y) * t };
      riders.forEach((m, i) => {
        place(m, i, c);
        m.hold = 2 + (Math.floor(clock.now / 80 + m.nudge * 3) % 3);
      });
      if (Math.random() < 0.5)
        fx.put(FX.cloud, c.x + (Math.random() - 0.5) * 170, c.y + 50, { size: 44, grow: 2 });
    },
    inCubic,
  );
  if (lesson) {
    const spot = s.onGlass(goal());
    await s.teach('ride', { ...spot, r: 66 }, 'دوس دلوقتي!', 'الخيل وصلت', 'tap');
    struck = 0;
  }
  // They are upon her; a tap a hair late still drives the lances in.
  await clock.when(() => struck !== null || clock.now >= impact + ride.hit.ok);
  free(s);
  s.ring = null;
  pad.hide();
  const hit = timed();
  const grade: Grade =
    hit === 'miss' || grade0 === 'miss' ? 'miss' : hit === 'ok' || grade0 === 'ok' ? 'ok' : 'perfect';
  const result = s.land('barq', [grade]);
  const at = { x: goal().x, y: goal().y - 40 };
  play(grade === 'miss' ? 'hit' : 'hitHeavy');
  play('clash');
  for (const m of riders)
    if (m.nudge < 0.5) fx.put(FX.slash, m.x, m.y - 44, { size: 54, life: 220, turn: -0.8 });
  if (grade === 'perfect') {
    fx.put(FX.rocks, at.x, at.y, { size: 200, life: 460 });
    fx.dust(at.x, at.y + 40, 10, 120, 66);
    const y = rig.y;
    void clock.tween(260, (t) => (rig.y = y - Math.sin(t * Math.PI) * 22));
  }
  if (result.swatted) men.fell('barq', result.swatted, at, 1);
  for (const m of riders) m.pace = 1;
  const word =
    grade === 'perfect'
      ? (s.says?.ridden ?? SAYS.ridden)
      : grade0 === 'miss'
        ? 'الخيل بطيئة!'
        : hit !== 'perfect'
          ? (struck ?? 1) < 0
            ? 'بدري!'
            : 'اتأخرت!'
          : 'عايزة سرعة أكتر';
  await s.hurt(result.damage, grade, word, at);
  const back = men.of('barq');
  men.play(back, 'walk');
  men.form(380, 'barq');
  await clock.wait(320);
}

/* -------------------------------------------------------------- shoela */

/** Shoela: pull back like a sling and let go; the pot flies the other way and she burns where it breaks. */
export async function pots(s: Stage): Promise<void> {
  const { clock, rig, men, pad, fx, over: g } = s;
  const { pot } = DUEL;
  const throwers = men.of('shoela');
  let lesson = !s.learned.has('pot');
  const walk = pacing(s, lesson ? 0 : 54, 3400);
  void s.look(WIDTH / 2, s.home.y + 130, 1.02, 450);
  pad.show(icon('shoela'), 'شد لورا وسيب', 'pull');
  men.play(throwers, 'skill', 1);
  const mean = (k: 'x' | 'y') => throwers.reduce((n, m) => n + m[k], 0) / Math.max(1, throwers.length);
  const from = { x: mean('x'), y: s.front + 40 };
  const off = (p: Point) => gap(p, s.mark());
  await clock.wait(200);
  let finger: Point | null = null;
  let pull = { x: 0, y: 0 };
  let since = 0;
  let thrown = false;
  /** Three times as far as the finger is pulled, the other way. */
  const landing = () => ({
    x: clamp(from.x - pull.x * 3, 10, WIDTH - 10),
    y: clamp(from.y - pull.y * 3, 90, s.front),
  });
  const drawn = () => Math.hypot(pull.x, pull.y) > 16;
  const arc = (to: Point, t: number) => ({
    x: from.x + (to.x - from.x) * t,
    y: from.y - 30 + (to.y - from.y + 30) * t - Math.sin(t * Math.PI) * 110,
  });
  s.onPress = (_, p) => {
    finger = p;
    pull = { x: 0, y: 0 };
    since = clock.now;
    play('draw');
    pad.tell('شد لورا');
  };
  s.onMove = (p) => {
    if (finger) pull = { x: p.x - finger.x, y: p.y - finger.y };
  };
  s.onLift = () => {
    if (!finger) return;
    finger = null;
    const good = drawn() && (!lesson || off(landing()) <= pot.perfect);
    if (good) {
      thrown = true;
      return;
    }
    pad.tell('شد لورا وسيب', 'pull');
    if (drawn()) pad.flash('miss', 'هات النار على الدايرة');
    pull = { x: 0, y: 0 };
  };
  await clock.when(() => {
    walk();
    g.clear();
    const goal = s.onGlass(s.mark());
    const wide = pot.perfect + Math.sin(clock.now / 170) * 1.5;
    g.lineStyle(9, DARK, 0.85).strokeCircle(goal.x, goal.y, wide);
    g.lineStyle(4.5, 0xffffff, 1).strokeCircle(goal.x, goal.y, wide);
    if (finger && drawn()) {
      const to = landing();
      const sure = lesson && off(to) <= pot.perfect;
      const color = sure ? GOLD : 0xffffff;
      dots(
        g,
        Array.from({ length: 12 }, (_, i) => s.onGlass(arc(to, (i + 1) / 13))),
        color,
      );
      const at = s.onGlass(to);
      const beat = Math.sin(clock.now / 120) * 2;
      g.fillStyle(0xff7a2a, 0.35).fillEllipse(at.x, at.y, 62, 36);
      g.lineStyle(7, DARK, 0.7).strokeEllipse(at.x, at.y, 62 + beat, 36 + beat);
      g.lineStyle(3.5, color, 1).strokeEllipse(at.x, at.y, 62 + beat, 36 + beat);
      pad.state = sure ? 'go' : 'ready';
      pad.tell(
        sure ? 'سيب!' : lesson ? 'هات النار على الدايرة' : (s.says?.ahead ?? SAYS.ahead),
        sure ? 'lift' : null,
      );
      if (clock.now > since + pot.tired && !lesson) thrown = true;
    } else pad.state = 'ready';
    return thrown;
  });
  free(s);
  lesson = false;
  s.learned.add('pot');
  g.clear();
  pad.hide();
  const to = landing();
  const aimed = off(to) <= pot.perfect;
  men.play(throwers, 'attack', 2);
  play('potThrow');
  const jars = Array.from({ length: Math.min(6, throwers.length) }, (_, i) => {
    const im = new Phaser.GameObjects.Image(men.scene, from.x, from.y, FX_KEY, String(FX.pot));
    im.setDisplaySize(i ? 26 : 46, i ? 26 : 46);
    fx.box.add(im);
    return {
      im,
      dx: i ? (Math.random() - 0.5) * 60 : 0,
      dy: i ? (Math.random() - 0.5) * 30 : 0,
      lag: i * 0.025,
    };
  });
  await clock.tween(
    pot.flight,
    (t) => {
      walk();
      for (const j of jars) {
        const k = clamp(t * 1.12 - j.lag, 0, 1);
        const p = arc({ x: to.x + j.dx, y: to.y + j.dy }, k);
        j.im.setPosition(p.x, p.y).setRotation(k * 9);
      }
      if (Math.random() < 0.6) {
        const p = jars[0]?.im;
        if (p) fx.put(FX.flame, p.x, p.y, { size: 26, grow: 0.4, life: 260 });
      }
    },
    linear,
  );
  for (const j of jars) {
    fx.put(FX.smash, j.im.x, j.im.y, { size: j.dx ? 46 : 100, life: 420 });
    j.im.destroy();
  }
  const grade: Grade =
    off(to) <= pot.perfect ? 'perfect' : rig.holds(to) || off(to) <= pot.perfect * 2 ? 'ok' : 'miss';
  play('potSmash');
  play('fireTrap');
  const pool = { x: to.x, y: Math.max(to.y, rig.y + 60 * rig.size) };
  fx.put(FX.pool, pool.x, pool.y, { size: 120, life: 1500, grow: 1.1 }, fx.low);
  if (grade !== 'miss') fx.put(FX.burst, to.x, to.y, { size: grade === 'perfect' ? 220 : 130, life: 420 });
  const result = s.land('shoela', [grade]);
  const word =
    grade === 'miss'
      ? 'في الرمل!'
      : grade === 'perfect'
        ? (s.says?.lit ?? SAYS.lit)
        : aimed
          ? (s.says?.moved ?? SAYS.moved)
          : (s.says?.singed ?? SAYS.singed);
  await s.hurt(result.damage, grade, word, to);
  men.play(throwers, 'idle');
}

/* -------------------------------------------------------------- balsam */

/** Balsam: the wounded call one after another, each for a moment; whoever is touched in time gets up. */
export async function healing(s: Stage): Promise<void> {
  const { clock, men, pad, over: g } = s;
  const { tend: rule } = DUEL;
  const healers = men.of('balsam');
  s.land('balsam', []);
  const many = Math.min(s.calls, Math.floor(s.wounded));
  const waiting = men.all
    .filter((m) => !m.up && !m.flying)
    .sort((a, b) => a.nudge - b.nudge)
    .slice(0, many);
  void s.look(WIDTH / 2, s.front + 34, 1.08, 420);
  if (!waiting.length) {
    s.fx.word(WIDTH / 2, s.front - 60, 'مفيش جرحى', '#ffffff', 32);
    await clock.wait(700);
    return;
  }
  pad.show(icon('balsam'), 'عدّي صباعك على الجرحى', 'swipe');
  pad.fill = 1;
  men.play(healers, 'skill', 1);
  await clock.wait(380);
  let begun = -1;
  let healed = 0;
  let missed = 0;
  /** The first time they call for longer. */
  const stay = rule.stay * (s.learned.has('tend') ? 1 : 1.5);
  const calls = new Map(waiting.map((m, i) => [m, i * rule.every]));
  const end = (waiting.length - 1) * rule.every + stay;
  /** What is left of his call, 1..0; more than 1: not yet. The first one waits for the finger. */
  const left = (m: Man) => 1 - ((begun < 0 ? 0 : clock.now - begun) - (calls.get(m) ?? 0)) / stay;
  let last: Point | null = null;
  const trail: { p: Point; at: number }[] = [];
  const spot = (m: Man) => {
    const at = s.onGlass({ x: m.x, y: m.y - 12 });
    return { x: clamp(at.x, 22, WIDTH - 22), y: at.y };
  };
  const touch = (p: Point) => {
    const a = last ?? p;
    last = p;
    trail.push({ p, at: clock.now });
    for (const m of [...waiting]) {
      if (left(m) > 1) continue;
      const at = spot(m);
      const run = { x: p.x - a.x, y: p.y - a.y };
      const len = run.x ** 2 + run.y ** 2;
      const k = len ? clamp(((at.x - a.x) * run.x + (at.y - a.y) * run.y) / len, 0, 1) : 0;
      if (gap(at, { x: a.x + run.x * k, y: a.y + run.y * k }) > 25) continue;
      waiting.splice(waiting.indexOf(m), 1);
      if (!s.tend(m.squad, m.unit)) continue;
      men.lift([m]);
      healed += 1;
      play(healed % 3 === 1 ? 'heal' : 'tap');
      pad.flash('perfect');
    }
  };
  s.onPress = (_, p) => {
    if (begun < 0) {
      begun = clock.now;
      pad.tell('عدّي صباعك على الجرحى');
    }
    last = null;
    touch(p);
  };
  s.onMove = (p) => {
    if (last) touch(p);
  };
  s.onLift = () => (last = null);
  await clock.when(() => {
    const now = clock.now;
    g.clear();
    while (trail[0] && now - trail[0].at > 260) trail.shift();
    trail.forEach((t, i) => {
      const q = trail[i - 1];
      if (q) g.lineStyle(3 + (i / trail.length) * 9, 0x9dffb0, 0.75).lineBetween(q.p.x, q.p.y, t.p.x, t.p.y);
    });
    for (const m of [...waiting]) {
      const k = left(m);
      if (k > 1) continue;
      if (k <= 0) {
        waiting.splice(waiting.indexOf(m), 1);
        missed += 1;
        continue;
      }
      const at = spot(m);
      const r = 15;
      g.lineStyle(4, k < 0.35 ? 0xff6a4a : 0xffffff, 0.95).strokeCircle(at.x, at.y, r + 3 + k * 16);
      g.fillStyle(DARK, 0.75).fillCircle(at.x, at.y, r + 3);
      g.fillStyle(0x3fae5a, 1).fillCircle(at.x, at.y, r);
      g.fillStyle(0xffffff, 1).fillRect(at.x - 2.5, at.y - 8, 5, 16);
      g.fillRect(at.x - 8, at.y - 2.5, 16, 5);
    }
    if (begun < 0) return false;
    pad.fill = 1 - Math.min(1, (now - begun) / end);
    return !waiting.length;
  });
  free(s);
  s.learned.add('tend');
  g.clear();
  pad.hide();
  men.play(healers, 'idle');
  men.form(150);
  const words = missed
    ? `رجع ${arDigits(healed)} من ${arDigits(healed + missed)}`
    : `كلهم قاموا! ${arDigits(healed)}`;
  s.fx.word(WIDTH / 2, s.front - 60, words, '#ffe27a', 36);
  await clock.wait(700);
}

/** Her blow is broken off: she goes down on one side, and the limb lies open. */
export async function topple(s: Stage & { readonly rig: Rig }, side: -1 | 1): Promise<void> {
  const { clock, rig, fx, home } = s;
  void s.look(home.x, home.y + 60, 1.2, 260);
  const claws = [rig.left, rig.right] as const;
  const hang = { dx: -4, dy: 12, turn: 26, size: 1 };
  const blend = (a: typeof hang, t: number) => ({
    dx: a.dx + (hang.dx - a.dx) * t,
    dy: a.dy + (hang.dy - a.dy) * t,
    turn: a.turn + (hang.turn - a.turn) * t,
    size: 1,
  });
  await clock.tween(240, (t) => (rig.roll = -side * 7 * t), inOut);
  await clock.tween(
    260,
    (t) => {
      rig.roll = -side * 7 + side * 24 * t;
      rig.y = home.y + 24 * t;
      rig.chest = 0.7 * t;
      rig.left = blend(claws[0], t);
      rig.right = blend(claws[1], t);
    },
    inCubic,
  );
  play('hitHeavy');
  play('breach');
  s.boom(22, 80);
  fx.dust(home.x + side * 60, home.y + 110, 14, 130, 80);
  fx.word(home.x, home.y - 70, 'وقّفتها!', '#ffe27a', 48, 900);
  await clock.wait(600);
}

/** Three beats told by a ring that closes on the button; a tap belongs to the next one still open. */
export async function beats(
  s: Stage,
  onRest: (b: number) => void,
  onLift: (b: number) => void,
  onLand: (b: number, grade: Grade) => void,
): Promise<Grade[]> {
  const { clock, pad } = s;
  const lead = 640;
  const lesson = !s.learned.has('beat');
  const times: number[] = [];
  let t = clock.now + 650;
  for (let b = 0; b < 3; b++) {
    times.push(t);
    t += 620 + Math.random() * 400;
  }
  const taps: (number | null)[] = [null, null, null];
  pad.beats(3);
  let next = 0;
  s.onPress = (tap) => {
    if (lesson && !s.learned.has('beat')) return;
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
      await s.teach('beat', { x: pad.x, y: pad.y, r: 66 }, 'دوس دلوقتي!', 'الدايرة قفلت', 'tap');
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
  s.onPress = null;
  return taps.map((x) => beat(x));
}
