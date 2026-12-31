/** Before the fight: seven squads, three places. The one touched last tells what it does and which hand it wants. */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { PICKS, SQUADS, type Squad } from './duel.ts';
import { icon } from './moves.ts';
import { Hand, type Gesture } from './pad.ts';
import { NAMES } from './words.ts';

export const ABOUT: Record<Squad, { what: string; how: string; hand: Gesture }> = {
  sanad: { what: 'بيضرب بالدروع، وبيقوّم شوية جرحى.', how: 'دوس لما الدايرة تقفل', hand: 'tap' },
  sakhr: { what: 'رماح طويلة بتطول البعيد.', how: 'اسحب ووجّه وسيب', hand: 'drag' },
  haddam: { what: 'فؤوس تقيلة بتكسّر.', how: 'دوس لما الدايرة تقفل', hand: 'tap' },
  barq: { what: 'كل ما الخيل تسرّع، الخبطة تكبر.', how: 'دوس بسرعة وبعدين شيل إيدك', hand: 'mash' },
  balsam: { what: 'بيقوّم الجرحى، وكل دور بيلحق شوية.', how: 'عدّي صباعك على الجرحى', hand: 'swipe' },
  shoela: { what: 'بيولّع فيها، والنار بتفضل تاكل منها.', how: 'شد لورا وسيب', hand: 'pull' },
  watar: { what: 'سهام من بعيد، تعدّي من بين أي حاجة.', how: 'دوس وفضّل دايس وسيب', hand: 'hold' },
};
const WIDTH = 390;
const CARD = { w: 88, h: 122, gap: 5 };

export interface Ahead {
  readonly art: string;
  readonly name: string;
  readonly note: string;
}

export function choosePicks(
  scene: Phaser.Scene,
  h: number,
  /** What awaits them, in three pictures. */
  ahead: readonly Ahead[],
  before: readonly Squad[],
  /** The army behind the page follows the choice. */
  onChange: (chosen: readonly Squad[]) => void,
  /** What a squad does, where it is not the scorpion it fights. */
  does: Partial<Record<Squad, string>> = {},
): Promise<Squad[]> {
  return new Promise((done) => {
    const chosen = new Set<Squad>(before);
    const box = scene.add.container(0, 0);
    const small = Math.max(0, Math.min(1, (h - 600) / 200));
    const top = 24 + small * 16;
    const worn = 74;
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
    box.add([
      scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.55).setOrigin(0),
      text(WIDTH / 2, top, `اختار ${arDigits(PICKS)} فرق`, 30, COLORS.cream, { display: true, stroke: true }),
    ]);

    const strip = top + 24;
    box.add(kitPanel(scene, 12, strip, WIDTH - 24, worn - 4, 'paper'));
    ahead.forEach(({ art, name, note }, i) => {
      const x = WIDTH / 2 + (1 - i) * 116;
      const im = scene.add.image(x + 35, strip + 35, art);
      box.add([
        im.setScale(42 / Math.max(im.width, im.height)),
        text(x - 20, strip + 25, name, 16, COLORS.ink),
        text(x - 20, strip + 46, note, 15, '#a32a20'),
      ]);
    });

    const about = scene.add.container(0, 0);
    const aboutTop = top + 32 + worn + (CARD.h + 8) * 2 + 4;
    const aboutH = 150;
    const hand = new Hand(scene, 1);
    box.add([about, hand.box]);
    const tell = (squad: Squad | null) => {
      about.removeAll(true);
      const w = WIDTH - 24;
      about.add(kitPanel(scene, 12, aboutTop, w, aboutH, 'paper'));
      if (!squad) {
        hand.gesture = null;
        about.add(
          text(WIDTH / 2, aboutTop + aboutH / 2, 'دوس على أي فرقة تعرف بتعمل إيه', 18, COLORS.ink, {
            width: w - 60,
          }),
        );
        return;
      }
      const { what, how, hand: kind } = ABOUT[squad];
      const mid = WIDTH / 2 + 44;
      about.add([
        scene.add.image(72, aboutTop + 70, 'turn-medal').setDisplaySize(84, 84),
        scene.add.image(72, aboutTop + 70, icon(squad)).setDisplaySize(54, 54),
        text(mid, aboutTop + 30, NAMES[squad], 25, COLORS.ink, { display: true }),
        text(mid, aboutTop + 68, does[squad] ?? what, 16, COLORS.ink, { width: 214 }),
        text(mid, aboutTop + 116, how, 15, '#14716a', { width: 214 }),
      ]);
      hand.box.setPosition(82, aboutTop + 82);
      hand.gesture = null;
      hand.gesture = kind;
    };

    const buttonY = Math.min(h - 42, aboutTop + aboutH + 44);
    let go: Phaser.GameObjects.GameObject | null = null;
    const note = text(WIDTH / 2, buttonY, ' ', 20, COLORS.cream, { stroke: true });
    box.add(note);
    let used = false;
    const cards = new Map<Squad, { mark: Phaser.GameObjects.Graphics; card: Phaser.GameObjects.Container }>();
    const draw = () => {
      for (const [squad, { mark, card }] of cards) {
        const on = chosen.has(squad);
        const g = mark.clear();
        const { w, h: ch } = CARD;
        if (on) {
          g.lineStyle(7, 0x2a1206, 1).strokeRoundedRect(-w / 2 + 1, 1, w - 2, ch - 2, 8);
          g.lineStyle(4, 0xffd257, 1).strokeRoundedRect(-w / 2 + 1, 1, w - 2, ch - 2, 8);
          g.fillStyle(0x2a1206, 1).fillCircle(w / 2 - 15, 15, 13);
          g.fillStyle(0x1f8a5a, 1).fillCircle(w / 2 - 15, 15, 11);
          g.lineStyle(3.5, 0xffffff, 1).beginPath();
          g.moveTo(w / 2 - 20, 15)
            .lineTo(w / 2 - 16, 20)
            .lineTo(w / 2 - 9, 10)
            .strokePath();
        }
        card.setAlpha(!on && chosen.size >= PICKS ? 0.72 : 1);
      }
      const left = PICKS - chosen.size;
      note.setVisible(left > 0);
      if (left > 0) {
        setKitText(note, `فاضل ${arDigits(left)}`);
        go?.destroy();
        go = null;
      } else if (!go) {
        go = kitButton(scene, {
          x: WIDTH / 2,
          y: buttonY,
          w: 190,
          label: 'يلا',
          color: 'red',
          onTap: () => {
            if (used) return;
            used = true;
            scene.events.off('update', beat);
            scene.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
            done(SQUADS.filter((s) => chosen.has(s)));
          },
        });
        box.add(go);
      }
    };
    SQUADS.forEach((squad, i) => {
      const row = i < 4 ? 0 : 1;
      const [col, n] = row ? [i - 4, 3] : [i, 4];
      const x = WIDTH / 2 + ((n - 1) / 2 - col) * (CARD.w + CARD.gap);
      const y = top + 28 + worn + row * (CARD.h + 8);
      const mark = scene.add.graphics();
      const card = scene.add.container(x, y, [
        kitPanel(scene, -CARD.w / 2, 0, CARD.w, CARD.h, 'paper'),
        scene.add.image(0, 79, `v6c:${squad}`, 'front_idle_0').setOrigin(0.5, 0.906).setDisplaySize(72, 72),
        text(0, 92, NAMES[squad], 17, COLORS.ink, { display: true }),
        mark,
      ]);
      const hit = scene.add
        .zone(0, CARD.h / 2, CARD.w + 4, CARD.h + 6)
        .setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        if (used) return;
        if (chosen.has(squad)) chosen.delete(squad);
        else if (chosen.size < PICKS) chosen.add(squad);
        else {
          // Full: it only tells about itself.
          play('tap');
          tell(squad);
          return;
        }
        play(chosen.has(squad) ? 'confirm' : 'tap');
        onChange([...chosen]);
        scene.tweens.add({ targets: card, scale: { from: 0.93, to: 1 }, duration: 160 });
        tell(squad);
        draw();
      });
      card.add(hit);
      box.add(card);
      cards.set(squad, { mark, card });
    });
    const beat = (_: number, delta: number) => hand.step(delta);
    scene.events.on('update', beat);
    tell(null);
    draw();
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 220 });
  });
}
