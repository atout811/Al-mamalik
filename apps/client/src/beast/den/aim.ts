/**
 * Sakhr and Shoela against a post. Nothing moves out of the way: what counts is where they aim and how long they dare
 * to hold it. The spears draw together while the bandits shoot at whoever stands there; the pot burns in the hand.
 */
import Phaser from 'phaser';
import { play } from '../../ui/sound.ts';
import { linear } from '../turns/clock.ts';
import type { Grade } from '../turns/duel.ts';
import { FX, FX_KEY } from '../turns/fx.ts';
import { icon, type Point, type Stage } from '../turns/moves.ts';
import { burstAt, DEN, heated, steadied, type Aim, type Part } from './den.ts';

const WIDTH = 390;
const GOLD = 0xffd257;
const DARK = 0x2a1206;
const clamp = Phaser.Math.Clamp;

export interface Field extends Stage {
  /** The throw that lands next. */
  aim: Aim | null;
  /** What a throw to this place hits. */
  partAt(p: Point): Part | null;
  /** The bandits shoot at those who take aim; tells how many of them still stand once it is down. */
  pelt(): Promise<number>;
}
const HITS: Record<Part, string | null> = { men: 'في وسطهم!', base: 'في الأساس!', load: null };

const line = (g: Phaser.GameObjects.Graphics, points: readonly Point[], color: number) =>
  points.forEach((p, i) => {
    const r = 2.2 + (i / points.length) * 2.4;
    g.fillStyle(DARK, 0.7).fillCircle(p.x, p.y, r + 1.8);
    g.fillStyle(color, 1).fillCircle(p.x, p.y, r);
  });

/** Sakhr: hold and point; the longer the arm is still, the closer the spears fall. */
export async function spears(s: Field): Promise<void> {
  const { clock, men, pad, over: g } = s;
  const { ripe, first, every, tired } = DEN.steady;
  const mine = () => men.of('sakhr');
  let lesson = !s.learned.has('spear');
  void s.look(s.home.x, s.home.y + 90, 1.12, 450);
  const ask = () => pad.show(icon('sakhr'), 'اسحب ووجّه على المكان', 'drag');
  ask();
  men.play(mine(), 'skill', 0);
  await clock.wait(200);
  let mark = { x: WIDTH / 2, y: s.onGlass({ x: 0, y: s.front }).y - 40 };
  let held: { finger: Point; mark: Point } | null = null;
  /** How long the arm has been still, and how long it has been up at all. */
  let still = 0;
  let up = 0;
  let next = first;
  let was = clock.now;
  let thrown = false;
  const on = () => s.partAt(s.onField(mark));
  s.onPress = (_, p) => {
    held = { finger: p, mark: { ...mark } };
    men.play(mine(), 'skill', 1);
    play('draw');
  };
  s.onMove = (p) => {
    if (!held) return;
    const to = {
      x: clamp(held.mark.x + (p.x - held.finger.x) * 1.3, 24, WIDTH - 24),
      y: clamp(held.mark.y + (p.y - held.finger.y) * 1.3, 80, pad.y - 90),
    };
    // Whoever swings the arm about starts again.
    still = Math.max(0, still - Math.hypot(to.x - mark.x, to.y - mark.y) * 14);
    mark = to;
  };
  s.onLift = () => {
    if (!held) return;
    if (!lesson && on()) {
      thrown = true;
      return;
    }
    held = null;
    still = 0;
    men.play(mine(), 'skill', 0);
    pad.tell('اسحب ووجّه على المكان', 'drag');
    pad.flash('miss', on() ? 'اثبت شوية' : 'وجّه عليهم');
  };
  await clock.when(() => {
    const dt = clock.now - was;
    was = clock.now;
    const over = !!on();
    if (held) {
      up += dt;
      if (over) still += dt;
    }
    const k = Math.min(1, still / ripe);
    if (!lesson && up > next) {
      next += every;
      void s.pelt().then((left) => {
        if (!left) thrown = true;
      });
    }
    g.clear();
    const color = !over ? 0xffffff : k >= 0.7 ? GOLD : 0xffffff;
    const r = 58 - 44 * (1 - (1 - k) ** 2) + Math.sin(clock.now / 90) * 1.4 * (1 - k);
    if (held) {
      const from = s.onGlass({ x: WIDTH / 2, y: s.front - 30 });
      const n = 9;
      line(
        g,
        Array.from({ length: n }, (_, i) => ({
          x: from.x + ((mark.x - from.x) * (i + 0.5)) / n,
          y: from.y + ((mark.y - from.y) * (i + 0.5)) / n,
        })),
        color,
      );
    }
    // The spears will fall anywhere in here.
    g.fillStyle(over ? 0xa32a20 : DARK, 0.16 + 0.2 * k).fillCircle(mark.x, mark.y, r);
    for (const [wide, tone] of [
      [8, DARK],
      [4, color],
    ] as const) {
      g.lineStyle(wide, tone, held ? 1 : 0.7).strokeCircle(mark.x, mark.y, r);
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const)
        g.lineBetween(
          mark.x + dx * (r - 5),
          mark.y + dy * (r - 5),
          mark.x + dx * (r + 9),
          mark.y + dy * (r + 9),
        );
    }
    pad.fill = held ? k : 0;
    pad.state = held && over && k >= 0.7 ? 'go' : 'ready';
    if (held) pad.tell(!over ? 'وجّه عليهم' : k < 0.7 ? 'اثبت…' : 'سيب!', over && k >= 0.7 ? 'lift' : null);
    if (lesson && held && over && k >= 0.8) {
      lesson = false;
      up = 0;
      void s.teach('spear', { ...mark, r: 60 }, 'سيب دلوقتي!', 'لو ثبت أكتر تقوى، بس سهامهم نازلة', 'lift');
    }
    if (!lesson && up > tired) thrown = true;
    return thrown;
  });
  s.onPress = s.onMove = s.onLift = null;
  g.clear();
  pad.hide();
  const at = s.onField(mark);
  const part = mine().length ? s.partAt(at) : null;
  const k = Math.min(1, still / ripe);
  const grade: Grade = !part ? 'miss' : k >= 0.7 ? 'perfect' : 'ok';
  s.aim = { q: steadied(still), part };
  const thrower = mine();
  const result = s.land('sakhr', [grade]);
  men.play(thrower, 'attack', 2);
  play('arrows');
  const wide = 90 - 66 * k;
  const throws = thrower.filter((_, i) => i % 2 === 0);
  await Promise.all(
    throws.map(async (m) => {
      const from = { x: m.x - 10, y: m.y - 40 };
      const end = { x: at.x + (Math.random() - 0.5) * wide, y: at.y + (Math.random() - 0.5) * wide * 0.8 };
      await clock.wait(m.nudge * 90);
      const im = new Phaser.GameObjects.Image(men.scene, from.x, from.y, 'turn-spear').setDisplaySize(62, 62);
      s.fx.box.add(im);
      let last = from;
      await clock.tween(
        290,
        (t) => {
          const p = {
            x: from.x + (end.x - from.x) * t,
            y: from.y + (end.y - from.y) * t - Math.sin(t * Math.PI) * 34,
          };
          im.setPosition(p.x, p.y).setRotation(Math.atan2(p.y - last.y, p.x - last.x));
          last = p;
        },
        linear,
      );
      im.destroy();
      if (!part) s.fx.put(FX.stuck, end.x, end.y, { size: 34, life: 900, grow: 1 });
    }),
  );
  if (part) {
    play('stakes');
    s.fx.put(FX.splinters, at.x, at.y, { size: 90, life: 420 });
  }
  await s.hurt(result.damage, grade, part ? HITS[part] : 'في الرمل!', { x: at.x, y: at.y - 20 });
  men.play(thrower, 'idle');
}

/** Shoela: pull back against the target. The fire in the pot grows while it is held, and may be faster than the hand. */
export async function pots(s: Field): Promise<void> {
  const { clock, men, pad, fx, over: g } = s;
  const { safe, last } = DEN.fuse;
  const throwers = men.of('shoela');
  let lesson = !s.learned.has('pot');
  void s.look(WIDTH / 2, s.home.y + 130, 1.02, 450);
  pad.show(icon('shoela'), 'شد لورا وسيب', 'pull');
  men.play(throwers, 'skill', 1);
  const mean = (k: 'x' | 'y') => throwers.reduce((n, m) => n + m[k], 0) / Math.max(1, throwers.length);
  const from = { x: clamp(mean('x'), 90, WIDTH - 90), y: s.front + 34 };
  await clock.wait(200);
  const bang = burstAt(s.rng);
  let finger: Point | null = null;
  let pull = { x: 0, y: 0 };
  let heat = 0;
  let was = clock.now;
  let spark = 0;
  let thrown = false;
  let burst = false;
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
  const im = new Phaser.GameObjects.Image(men.scene, from.x, from.y - 30, FX_KEY, String(FX.pot));
  fx.box.add(im.setDisplaySize(40, 40));
  s.onPress = (_, p) => {
    finger = p;
    pull = { x: 0, y: 0 };
    play('draw');
    pad.tell('شد لورا');
  };
  s.onMove = (p) => {
    if (finger) pull = { x: p.x - finger.x, y: p.y - finger.y };
  };
  s.onLift = () => {
    if (!finger) return;
    finger = null;
    if (drawn() && !lesson && s.partAt(landing())) {
      thrown = true;
      return;
    }
    // The fire dies down again.
    heat = 0;
    pad.tell('شد لورا وسيب', 'pull');
    if (drawn()) pad.flash('miss', 'هات النار عليهم');
    pull = { x: 0, y: 0 };
  };
  await clock.when(() => {
    const dt = clock.now - was;
    was = clock.now;
    if (finger && drawn()) heat += dt;
    const k = Math.min(1, heat / last);
    const risk = clamp((heat - safe) / (last - safe), 0, 1);
    if (!lesson && heat >= bang) {
      burst = thrown = true;
      return true;
    }
    const shake = 1 + risk * 7;
    im.setDisplaySize(40 + k * 34, 40 + k * 34).setPosition(
      from.x + (Math.random() - 0.5) * shake,
      from.y - 30 + (Math.random() - 0.5) * shake,
    );
    spark += dt;
    if (heat && spark > 70 - 45 * k) {
      spark = 0;
      fx.put(Math.random() < 0.7 ? FX.flame : FX.blaze, im.x + (Math.random() - 0.5) * 20, im.y - 16, {
        size: 22 + k * 62,
        grow: 1.2,
        life: 320,
        vy: -70,
      });
    }
    g.clear();
    if (finger && drawn()) {
      const to = landing();
      const over = !!s.partAt(to);
      const color = !over ? 0xffffff : risk > 0 ? 0xff8a4a : GOLD;
      line(
        g,
        Array.from({ length: 12 }, (_, i) => s.onGlass(arc(to, (i + 1) / 13))),
        color,
      );
      const at = s.onGlass(to);
      const wide = 34 + k * 62 + Math.sin(clock.now / 110) * 2;
      g.fillStyle(0xff7a2a, 0.3 + 0.2 * k).fillEllipse(at.x, at.y, wide, wide * 0.62);
      g.lineStyle(7, DARK, 0.7).strokeEllipse(at.x, at.y, wide, wide * 0.62);
      g.lineStyle(3.5, color, 1).strokeEllipse(at.x, at.y, wide, wide * 0.62);
      pad.fill = k;
      pad.state = over && risk > 0 ? 'go' : 'ready';
      pad.tell(!over ? 'هات النار عليهم' : risk > 0 ? 'ممكن تنفجر في إيدك!' : 'النار بتكبر…');
      if (lesson && over && heat > 1100) {
        lesson = false;
        void s.teach('pot', { ...at, r: 60 }, 'سيب دلوقتي!', 'لو استنيت أكتر تكبر، بس ممكن تنفجر', 'lift');
      }
    } else pad.state = 'ready';
    return thrown;
  });
  s.onPress = s.onMove = s.onLift = null;
  g.clear();
  pad.hide();
  if (burst) {
    im.destroy();
    s.aim = { q: 0, part: null, burst: true };
    play('burst');
    play('potSmash');
    s.boom(24, 120, 0.5, 0xff8a3a);
    fx.put(FX.burst, from.x, from.y - 30, { size: 240, life: 480 });
    fx.put(FX.pool, from.x, from.y, { size: 130, life: 1500, grow: 1.1 }, fx.low);
    s.land('shoela', ['miss']);
    await clock.wait(900);
    men.play(men.of('shoela'), 'idle');
    return;
  }
  const to = landing();
  const part = s.partAt(to);
  const k = Math.min(1, heat / last);
  men.play(throwers, 'attack', 2);
  play('potThrow');
  const big = im.displayWidth;
  await clock.tween(
    560,
    (t) => {
      const p = arc(to, t);
      im.setPosition(p.x, p.y).setRotation(t * 9);
      if (Math.random() < 0.7) fx.put(FX.flame, p.x, p.y, { size: big * 0.7, grow: 0.4, life: 280 });
    },
    linear,
  );
  im.destroy();
  fx.put(FX.smash, to.x, to.y, { size: 60 + big, life: 420 });
  play('potSmash');
  play('fireTrap');
  fx.put(FX.pool, to.x, Math.max(to.y, s.home.y + 54), { size: 90 + k * 70, life: 1500, grow: 1.1 }, fx.low);
  if (part) fx.put(FX.burst, to.x, to.y, { size: 130 + k * 170, life: 420 });
  s.aim = { q: heated(heat), part };
  const grade: Grade = !part ? 'miss' : heat >= safe ? 'perfect' : 'ok';
  const result = s.land('shoela', [grade]);
  await s.hurt(result.damage, grade, part ? HITS[part] : 'في الرمل!', to);
  men.play(throwers, 'idle');
}
