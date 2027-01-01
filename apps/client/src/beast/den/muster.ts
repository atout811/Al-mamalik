/** Before the den: the army in one to eight squads, as before any attack. Any kind may come more than once. */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { SQUADS, type Squad } from '../turns/duel.ts';
import { icon } from '../turns/moves.ts';
import { Hand } from '../turns/pad.ts';
import { ABOUT, type Ahead } from '../turns/pick.ts';
import { NAMES } from '../turns/words.ts';
import { dismiss, enlist, resize, squadsOf, type Muster } from './den.ts';

const WIDTH = 390;
/** One man at a time in a small army. */
const stepOf = (army: number) => (army <= 60 ? 1 : 5);

export function chooseArmy(
  scene: Phaser.Scene,
  h: number,
  /** What awaits them, in three pictures. */
  ahead: readonly Ahead[],
  before: Muster,
  /** Bandits in the den, or who it is. */
  size: number | string,
  /** The army behind the page follows the choice. */
  onChange: (army: Muster) => void,
  does: Partial<Record<Squad, string>>,
  hands: Partial<Record<Squad, string>>,
  /** One squad of each kind: touching a kind that is there already takes you to it. */
  once = false,
  /** With a button to go back without a fight. */
  leave?: () => void,
): Promise<Muster> {
  return new Promise((done) => {
    let army = before;
    const men = before.reduce((n, t) => n + t.men, 0);
    const most = once ? Math.min(SQUADS.length, squadsOf(men)) : squadsOf(men);
    const marks: { readonly squad: Squad; readonly plus: Phaser.GameObjects.Graphics }[] = [];
    const STEP = stepOf(men);
    let at = 0;
    let used = false;
    const box = scene.add.container(0, 0);
    const room = Math.max(0, Math.min(1, (h - 640) / 200));
    const text = (
      x: number,
      y: number,
      s: string,
      size: number,
      color: string,
      o: { display?: boolean; width?: number; stroke?: boolean } = {},
    ) =>
      kitText(scene, x, y, s, {
        size,
        color,
        align: 'center',
        ...(o.width ? { width: o.width } : {}),
        ...(o.stroke ? { stroke: '#2a1206' } : {}),
        ...(o.display ? { font: 'display' as const } : { bold: true }),
      });
    const top = 24 + room * 14;
    const strip = top + 22;
    const slots = strip + 76 + room * 8;
    const tune = slots + 82;
    const kinds = tune + 50 + room * 8;
    const aboutTop = kinds + 98 + room * 8;
    const aboutH = 138;
    const buttonY = Math.min(h - 44, aboutTop + aboutH + 48 + room * 14);
    box.add([
      scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.55).setOrigin(0).setInteractive(),
      text(
        WIDTH / 2,
        top,
        `جيشك ${arDigits(men)} قدام ${typeof size === 'number' ? arDigits(size) : size}`,
        30,
        COLORS.cream,
        {
          display: true,
          stroke: true,
        },
      ),
      kitPanel(scene, 12, strip, WIDTH - 24, 68, 'paper'),
    ]);
    ahead.forEach(({ art, name, note }, i) => {
      const x = WIDTH / 2 + ((ahead.length - 1) / 2 - i) * 116;
      const im = scene.add.image(x + 35, strip + 34, art);
      box.add([
        im.setScale(40 / Math.max(im.width, im.height)),
        text(x - 20, strip + 24, name, 16, COLORS.ink),
        text(x - 20, strip + 44, note, 15, '#a32a20'),
      ]);
    });

    const line = scene.add.container(0, 0);
    const about = scene.add.container(0, 0);
    const hand = new Hand(scene, 1);
    box.add([line, about, hand.box]);
    const tell = (squad: Squad) => {
      about.removeAll(true);
      const { what, how, hand: gesture } = ABOUT[squad];
      const mid = WIDTH / 2 + 44;
      about.add([
        kitPanel(scene, 12, aboutTop, WIDTH - 24, aboutH, 'paper'),
        scene.add.image(72, aboutTop + 64, 'turn-medal').setDisplaySize(80, 80),
        scene.add.image(72, aboutTop + 64, icon(squad)).setDisplaySize(52, 52),
        text(mid, aboutTop + 28, NAMES[squad], 24, COLORS.ink, { display: true }),
        text(mid, aboutTop + 63, does[squad] ?? what, 16, COLORS.ink, { width: 214 }),
        text(mid, aboutTop + 108, hands[squad] ?? how, 15, '#14716a', { width: 214 }),
      ]);
      hand.box.setPosition(82, aboutTop + 76);
      hand.gesture = null;
      hand.gesture = gesture;
    };

    /** A round button; it repeats while the finger stays on it. */
    let again: Phaser.Time.TimerEvent | null = null;
    const stop = () => {
      again?.remove();
      again = null;
    };
    scene.input.on('pointerup', stop);
    const round = (x: number, y: number, sign: '+' | '-', go: () => boolean) => {
      const g = scene.add.graphics();
      g.fillStyle(0x2a1206, 1).fillCircle(0, 0, 21);
      g.fillStyle(0x14716a, 1).fillCircle(0, 0, 18);
      g.lineStyle(2, 0xf2c14e, 1).strokeCircle(0, 0, 18);
      g.fillStyle(0xffffff, 1).fillRect(-9, -2, 18, 4);
      if (sign === '+') g.fillRect(-2, -9, 4, 18);
      const hit = scene.add.zone(0, 0, 50, 46).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        stop();
        if (!go()) return;
        again = scene.time.addEvent({
          delay: 170,
          startAt: -260,
          loop: true,
          callback: () => go() || stop(),
        });
      });
      return scene.add.container(x, y, [g, hit]);
    };
    const count = text(WIDTH / 2, tune + 20, ' ', 22, COLORS.cream, { display: true, stroke: true });
    const drop = scene.add.container(58, tune + 20);
    const bin = scene.add.graphics();
    bin.fillStyle(0x2a1206, 1).fillRoundedRect(-37, -18, 74, 36, 10);
    bin.fillStyle(0xa32a20, 1).fillRoundedRect(-34, -15, 68, 30, 8);
    const binHit = scene.add.zone(0, 0, 78, 44).setInteractive({ useHandCursor: true });
    drop.add([bin, text(0, 0, 'شيلها', 16, COLORS.cream), binHit]);
    const change = (men: number) => {
      const was = army[at]?.men;
      army = resize(army, at, men);
      if (army[at]?.men === was) return false;
      play('tap');
      draw();
      return true;
    };
    const less = round(WIDTH / 2 - 72, tune + 20, '-', () => change((army[at]?.men ?? 0) - STEP));
    const more = round(WIDTH / 2 + 72, tune + 20, '+', () => change((army[at]?.men ?? 0) + STEP));
    binHit.on('pointerdown', () => {
      if (used || army.length < 2) return;
      army = dismiss(army, at);
      at = Math.max(0, Math.min(at, army.length - 1));
      play('tap');
      draw();
    });
    box.add([count, less, more, drop]);

    let shown = '';
    const draw = () => {
      line.removeAll(true);
      const n = most;
      for (let i = 0; i < n; i++) {
        const t = army[i];
        const x = WIDTH / 2 + ((n - 1) / 2 - i) * 46;
        const g = scene.add.graphics();
        g.fillStyle(0x2a1206, 0.85).fillRoundedRect(x - 21, slots, 42, 74, 8);
        g.fillStyle(t ? 0xf4e4c4 : 0x7a5a3c, t ? 1 : 0.5).fillRoundedRect(x - 19, slots + 2, 38, 70, 7);
        if (t && i === at) g.lineStyle(4, 0xffd257, 1).strokeRoundedRect(x - 21, slots, 42, 74, 8);
        line.add(g);
        if (!t) continue;
        const hit = scene.add.zone(x, slots + 37, 46, 80).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          if (used) return;
          at = i;
          play('tap');
          tell(t.squad);
          draw();
        });
        line.add([
          scene.add
            .image(x, slots + 48, `v6c:${t.squad}`, 'front_idle_0')
            .setOrigin(0.5, 0.906)
            .setDisplaySize(46, 46),
          text(x, slots + 60, arDigits(t.men), 17, COLORS.ink, { display: true }),
          hit,
        ]);
      }
      const mine = army[at];
      if (mine) setKitText(count, `${NAMES[mine.squad]} ${arDigits(mine.men)}`);
      drop.setAlpha(army.length > 1 ? 1 : 0.4);
      for (const { squad, plus } of marks) plus.setVisible(!once || !army.some((t) => t.squad === squad));
      // Touching a squad changes nothing on the field.
      const now = army.map((t) => t.squad + t.men).join();
      if (now !== shown) onChange(army);
      shown = now;
    };

    const w = 51;
    SQUADS.forEach((squad, i) => {
      const x = WIDTH / 2 + (3 - i) * (w + 3);
      const back = scene.add.graphics();
      back.fillStyle(0x2a1206, 1).fillRoundedRect(-w / 2, 0, w, 88, 9);
      back.fillStyle(0xd9a441, 1).fillRoundedRect(-w / 2 + 2, 2, w - 4, 84, 8);
      back.fillStyle(0xf4e4c4, 1).fillRoundedRect(-w / 2 + 4, 4, w - 8, 80, 6);
      const card = scene.add.container(x, kinds, [
        back,
        scene.add.image(0, 60, `v6c:${squad}`, 'front_idle_0').setOrigin(0.5, 0.906).setDisplaySize(52, 52),
        text(0, 73, NAMES[squad], 14, COLORS.ink, { display: true }),
      ]);
      const plus = scene.add.graphics();
      plus.fillStyle(0x2a1206, 1).fillCircle(w / 2 - 6, 5, 10);
      plus.fillStyle(0x1f8a5a, 1).fillCircle(w / 2 - 6, 5, 8);
      plus
        .fillStyle(0xffffff, 1)
        .fillRect(w / 2 - 11, 3.5, 10, 3)
        .fillRect(w / 2 - 7.5, 0, 3, 10);
      const hit = scene.add.zone(0, 45, w + 3, 96).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        if (used) return;
        tell(squad);
        const there = once ? army.findIndex((t) => t.squad === squad) : -1;
        if (there >= 0) {
          at = there;
          play('tap');
          draw();
          return;
        }
        if (army.length >= most) {
          play('tap');
          return;
        }
        army = enlist(army, squad);
        at = army.length - 1;
        play('confirm');
        scene.tweens.add({ targets: card, scale: { from: 0.93, to: 1 }, duration: 160 });
        draw();
      });
      marks.push({ squad, plus });
      box.add(card.add([plus, hit]));
    });
    const beat = (_: number, delta: number) => hand.step(delta);
    scene.events.on('update', beat);
    const end = () => {
      used = true;
      stop();
      scene.input.off('pointerup', stop);
      scene.events.off('update', beat);
    };
    if (leave)
      box.add(
        kitButton(scene, {
          x: WIDTH / 2 - 98,
          y: buttonY,
          w: 128,
          label: 'رجوع',
          color: 'grey',
          onTap: () => {
            if (used) return;
            end();
            scene.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
            leave();
          },
        }),
      );
    box.add(
      kitButton(scene, {
        x: WIDTH / 2 + (leave ? 66 : 0),
        y: buttonY,
        w: leave ? 180 : 190,
        label: 'يلا',
        color: 'red',
        onTap: () => {
          if (used) return;
          end();
          scene.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
          done(army);
        },
      }),
    );
    tell(army[at]?.squad ?? 'sanad');
    draw();
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 220 });
  });
}
