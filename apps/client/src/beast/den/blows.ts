/** Two blows on a post that the scorpion's scene keeps to itself: arrows, and the squads that strike three times. */
import Phaser from 'phaser';
import { play } from '../../ui/sound.ts';
import { linear } from '../turns/clock.ts';
import { DUEL, type Grade } from '../turns/duel.ts';
import { FX, FX_KEY } from '../turns/fx.ts';
import { beats, icon, type Point, type Stage } from '../turns/moves.ts';
import { near } from '../turns/theatre.ts';

/** One arrow on its way; it is gone when it arrives. */
export async function shoot(
  s: Pick<Stage, 'clock' | 'fx' | 'men'>,
  from: Point,
  to: Point,
  ms = 430,
  arc = 60 + Math.random() * 50,
  sticks = false,
  tint = 0xffffff,
): Promise<void> {
  const im = new Phaser.GameObjects.Image(s.men.scene, from.x, from.y, FX_KEY, String(FX.arrow));
  s.fx.box.add(im.setDisplaySize(34, 34).setTint(tint));
  let was = from;
  await s.clock.tween(
    ms,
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
  im.destroy();
  if (sticks) s.fx.put(FX.stuck, to.x, to.y - 8, { size: 34, life: 1500, grow: 1 });
  else s.fx.put(FX.star, to.x, to.y, { size: 30, life: 180 });
}

/** Watar: press to draw, and let go as the ring shuts on the post. */
export async function volley(s: Stage): Promise<void> {
  const { clock, men, pad } = s;
  const { bow } = DUEL;
  const archers = men.of('watar');
  void s.look(s.home.x, s.home.y + 90, 1.12, 500);
  const pull = () => pad.show(icon('watar'), 'دوس وفضّل دايس', 'hold');
  pull();
  pad.fill = 0;
  await clock.wait(250);
  let drawn = -1;
  let loose = -1;
  let lesson = !s.learned.has('bow');
  s.onPress = () => {
    if (drawn >= 0) return;
    drawn = clock.now;
    pad.tell('فضّل دايس…');
    men.play(archers, 'attack', 0);
    play('draw');
    void clock.wait(bow.full).then(() => {
      if (loose >= 0 || drawn < 0 || clock.now < drawn + bow.full - 1) return;
      men.play(archers, 'attack', 2);
      play('aimed');
    });
  };
  s.onLift = (at) => {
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
  /** The moments at which the ring is shut. */
  const chances: number[] = [];
  let stop = false;
  const full = () => drawn >= 0 && clock.now >= drawn + bow.full;
  const signs = async () => {
    await clock.when(() => stop || full());
    while (!stop) {
      await clock.wait(100 + Math.random() * 700);
      if (stop) return;
      const from = clock.now;
      const when = from + bow.ring;
      chances.push(when);
      s.ring = { at: s.mark(), from, when, gold: bow.perfect };
      await clock.until(when + bow.late);
      if (stop) return;
      s.ring = null;
      await clock.until(when + bow.ok);
    }
  };
  void signs();
  await clock.when(() => {
    const { now } = clock;
    if (drawn < 0) return false;
    pad.fill = Math.min(1, (now - drawn) / bow.full);
    if (loose >= 0) return true;
    const last = chances.at(-1) ?? Infinity;
    if (full()) {
      const gold = !!s.ring && now >= last - bow.perfect;
      pad.state = gold ? 'go' : 'ready';
      if (gold) pad.tell('سيب!', 'lift');
      else pad.tell(!lesson && now > drawn + bow.tired - 900 ? 'الإيد تعبت!' : 'سيب لما الدايرة تقفل');
    }
    if (lesson && full() && s.ring && now >= last - 25) {
      lesson = false;
      void s.teach('bow', { ...s.onGlass(s.mark()), r: 62 }, 'سيب دلوقتي!', 'الدايرة قفلت', 'lift');
    }
    if (!lesson && now > drawn + bow.tired) loose = now;
    return loose >= 0;
  });
  s.onPress = s.onLift = null;
  s.ring = null;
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
  const to = s.mark();
  const result = s.land('watar', [grade]);
  const sure = grade === 'perfect' ? 1 : grade === 'ok' ? 0.6 : 0.3;
  const any = () => Math.random() - 0.5;
  const flights = archers.map(async (m, i) => {
    const good = i < archers.length * sure;
    await clock.wait(m.nudge * 110);
    const at = good
      ? { x: to.x + any() * 74, y: to.y + any() * 62 }
      : { x: to.x + any() * 210, y: to.y + 74 + Math.random() * 40 };
    await shoot(s, { x: m.x - 14, y: m.y - 34 }, at, 430, undefined, !good);
  });
  await clock.wait(400);
  play('arrowsHit');
  if (grade === 'perfect') play('hitHeavy');
  await Promise.all(flights);
  await s.hurt(result.damage, grade, word, to);
  men.play(archers, 'idle');
}

/** Haddam and Sanad: they run up and strike in three waves, and a tap on each drives it in. */
export async function melee(s: Stage, squad: 'haddam' | 'sanad'): Promise<void> {
  const { clock, men, fx, pad } = s;
  const mine = men.of(squad);
  const shields = squad === 'sanad';
  pad.show(icon(squad), 'دوس لما الدايرة تقفل');
  const target = s.foot();
  const inRow = Math.ceil(mine.length / 3);
  const half = 48 + mine.length * 0.9;
  mine.forEach((m, i) => {
    const k = Math.floor(i / 3) - (inRow - 1) / 2;
    m.goal = {
      x: near(target.x + (k / Math.max(1, inRow / 2)) * half, 16),
      y: target.y + 16 + (i % 3) * 19,
      speed: 420,
    };
  });
  men.play(mine, 'walk');
  play('charge');
  void s.look(target.x, target.y - 6, 1.3, 700);
  await clock.wait(620);
  const wave = (b: number) => mine.filter((_, i) => i % 3 === b);
  const rest = shields ? ('skill' as const) : ('attack' as const);
  const grades = await beats(
    s,
    (b) => men.play(wave(b), rest, 0),
    (b) => men.play(wave(b), rest, 1),
    (b, grade) => {
      const good = grade === 'perfect';
      if (shields) men.play(wave(b), 'block', 1);
      else men.play(wave(b), 'attack', 2);
      s.jar(good ? 1 : 0.5);
      play(shields ? 'shieldWall' : good ? 'hitHeavy' : 'slash');
      if (shields) play('clash');
      s.boom(good ? 12 : 5, good ? 70 : 20);
      for (const m of wave(b))
        if (shields) fx.sparks(m.x, m.y - 28, 1, 0xbffff4);
        else fx.put(FX.slash, m.x, m.y - 40, { size: 50, life: 200, turn: -0.8 });
      fx.put(good ? FX.rocks : FX.splinters, target.x, target.y - 30, { size: good ? 120 : 80, life: 380 });
    },
  );
  pad.hide();
  const result = s.land(squad, grades);
  await clock.wait(120);
  const good = grades.filter((g) => g === 'perfect').length;
  await s.hurt(
    result.damage,
    good === 3 ? 'perfect' : good ? 'ok' : 'miss',
    good === 3 ? 'ولا غلطة!' : null,
    { x: target.x, y: target.y - 60 },
  );
  men.play(men.of(squad), 'idle');
  men.form(320);
  await clock.wait(250);
}
