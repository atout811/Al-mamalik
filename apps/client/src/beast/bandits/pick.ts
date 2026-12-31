/** Before the ambush: choose three squads out of seven. Matches the scorpion trial's pick screen. */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { Hand, type Gesture } from '../turns/pad.ts';
import { PICKS, SQUADS, type Squad } from './raid.ts';
import { iconKey, NAMES } from './words.ts';

const ABOUT: Record<Squad, { what: string; role: string; hand: Gesture }> = {
  sanad: {
    what: 'يقوّي البوابة، يصلّحها، ويدوخ اللي جوه المصيدة.',
    role: 'حماية البوابة وتثبيت الخط',
    hand: 'hold',
  },
  sakhr: {
    what: 'يرصّ رماح قدام البوابة، توقّع الخيّالة وتبطّأ الكل.',
    role: 'ضد الخيّالة والمندفعين',
    hand: 'tap',
  },
  haddam: {
    what: 'ضربة فؤوس تقيلة تكسّر درع الفأّاس والزعيم.',
    role: 'ضربة تقيلة للتقيل',
    hand: 'tap',
  },
  barq: {
    what: 'غارة خيل تكنس المصيدة وترجّع الكل لورا.',
    role: 'أقوى كل ما اللي جوه يكتروا',
    hand: 'tap',
  },
  balsam: {
    what: 'يعالج جنودك ويجهّز باقي فرقك أسرع.',
    role: 'علاج وتنشيط الفرق',
    hand: 'tap',
  },
  shoela: {
    what: 'يولّع أرض المصيدة نار تفضل تحرق المحبوسين.',
    role: 'لما تحبس شلة جوه',
    hand: 'tap',
  },
  watar: {
    what: 'وابل سهام سريع، يركّز على أخطر واحد جوه.',
    role: 'سريع ومركّز على الزعيم',
    hand: 'tap',
  },
};

const WIDTH = 390;
const CARD = { w: 88, h: 118, gap: 5 };

export function chooseBanditPicks(
  scene: Phaser.Scene,
  h: number,
  before: readonly Squad[],
  onChange: (chosen: readonly Squad[]) => void,
): Promise<Squad[]> {
  return new Promise((done) => {
    const chosen = new Set<Squad>(before);
    const box = scene.add.container(0, 0);
    const small = Math.max(0, Math.min(1, (h - 660) / 180));
    const top = 20 + small * 28;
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
      scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.58).setOrigin(0),
      text(WIDTH / 2, top, `اختار ${arDigits(PICKS)} فرق`, 30, COLORS.cream, { display: true, stroke: true }),
    ]);

    const about = scene.add.container(0, 0);
    const aboutTop = top + 28 + (CARD.h + 8) * 2 + 4;
    const aboutH = 132;
    const hand = new Hand(scene, 0.92);
    box.add([about, hand.box]);

    const tell = (squad: Squad | null) => {
      about.removeAll(true);
      const w = WIDTH - 24;
      about.add(kitPanel(scene, 12, aboutTop, w, aboutH, 'paper'));
      if (!squad) {
        hand.gesture = null;
        about.add(
          text(WIDTH / 2, aboutTop + aboutH / 2, 'دوس على أي فرقة تعرف دورها في الكمين', 17, COLORS.ink, {
            width: w - 48,
          }),
        );
        return;
      }
      const { what, role, hand: kind } = ABOUT[squad];
      const mid = WIDTH / 2 + 44;
      about.add([
        scene.add.image(70, aboutTop + 64, 'turn-medal').setDisplaySize(76, 76),
        scene.add.image(70, aboutTop + 64, iconKey(squad)).setDisplaySize(48, 48),
        text(mid, aboutTop + 26, NAMES[squad], 23, COLORS.ink, { display: true }),
        text(mid, aboutTop + 62, what, 15, COLORS.ink, { width: 214 }),
        text(mid, aboutTop + 104, role, 14, '#14716a', { width: 214 }),
      ]);
      hand.box.setPosition(80, aboutTop + 74);
      hand.gesture = null;
      hand.gesture = kind;
    };

    const buttonY = Math.min(h - 40, aboutTop + aboutH + 54);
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
      const y = top + 26 + row * (CARD.h + 8);
      const mark = scene.add.graphics();
      const card = scene.add.container(x, y, [
        kitPanel(scene, -CARD.w / 2, 0, CARD.w, CARD.h, 'paper'),
        scene.add.image(0, 76, `v6c:${squad}`, 'front_idle_0').setOrigin(0.5, 0.906).setDisplaySize(68, 68),
        text(0, 90, NAMES[squad], 17, COLORS.ink, { display: true }),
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
