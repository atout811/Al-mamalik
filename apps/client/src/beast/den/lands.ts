/** Before the army is drawn up: how large the kingdom is, and so how many bandits hold each kind of land. */
import type Phaser from 'phaser';
import { arDigits } from '../../digits.ts';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { foeArt } from './camp.ts';
import { banditsFor, DEN, sizeOf, type Riches } from './den.ts';
import { HOLDS, LANDS, reasonFor } from './words.ts';

const WIDTH = 390;
const CARD = { w: 114, h: 178 };
const RICHES: readonly Riches[] = ['poor', 'normal', 'rich'];

export interface March {
  /** Lands the kingdom has taken before. */
  readonly lands: number;
  readonly riches: Riches;
}

export function chooseLand(scene: Phaser.Scene, h: number, before: March): Promise<March> {
  return new Promise((done) => {
    let { lands, riches } = before;
    let used = false;
    const box = scene.add.container(0, 0);
    const text = (x: number, y: number, s: string, size: number, color: string, display = false, width = 0) =>
      kitText(scene, x, y, s, {
        size,
        color,
        align: 'center',
        ...(width ? { width } : {}),
        ...(color === COLORS.cream ? { stroke: '#2a1206' } : {}),
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
    const top = Math.max(36, (h - 570) / 2);
    const panel = top + 30;
    const cards = panel + 142;
    const armyY = cards + CARD.h + 30;
    box.add([
      scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.6).setOrigin(0).setInteractive(),
      text(WIDTH / 2, top, 'تهجم على أنهي إقليم؟', 30, COLORS.cream, true),
      kitPanel(scene, 12, panel, WIDTH - 24, 124, 'paper'),
    ]);
    const count = text(WIDTH / 2, panel + 38, ' ', 24, COLORS.ink, true);
    const why = text(WIDTH / 2, panel + 90, ' ', 16, '#a32a20', false, WIDTH - 70);
    const army = text(WIDTH / 2, armyY, ' ', 22, COLORS.cream, true);
    box.add([count, why, army]);

    const step = (x: number, by: 1 | -1) => {
      const g = scene.add.graphics();
      g.fillStyle(0x2a1206, 1).fillCircle(0, 0, 23);
      g.fillStyle(0x14716a, 1).fillCircle(0, 0, 20);
      g.lineStyle(2, 0xf2c14e, 1).strokeCircle(0, 0, 20);
      g.fillStyle(0xffffff, 1).fillRect(-10, -2, 20, 4);
      if (by > 0) g.fillRect(-2, -10, 4, 20);
      const hit = scene.add.zone(0, 0, 64, 56).setInteractive({ useHandCursor: true });
      const button = scene.add.container(x, panel + 38, [g, hit]);
      hit.on('pointerdown', () => {
        const next = Math.max(0, Math.min(DEN.held.whole, lands + by));
        if (used || next === lands) return;
        lands = next;
        play('tap');
        draw();
      });
      box.add(button);
      return button;
    };
    const more = step(WIDTH / 2 + 118, 1);
    const less = step(WIDTH / 2 - 118, -1);

    const list = RICHES.map((r, i) => {
      const x = WIDTH / 2 + (1 - i) * (CARD.w + 8);
      const back = scene.add.graphics();
      const number = text(0, 118, ' ', 34, '#a32a20', true);
      const holds = text(0, 154, ' ', 14, COLORS.ink, false, CARD.w - 14);
      const foe = scene.add.image(0, 96, foeArt('chief'), 0).setOrigin(0.5, 0.9).setDisplaySize(84, 84);
      const hit = scene.add.zone(0, CARD.h / 2, CARD.w + 6, CARD.h).setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => {
        if (used || riches === r) return;
        riches = r;
        play('tap');
        draw();
      });
      box.add(
        scene.add.container(x, cards, [
          back,
          foe,
          text(0, 20, LANDS[r], 18, COLORS.ink, true),
          number,
          holds,
          hit,
        ]),
      );
      return { r, back, number, holds };
    });

    const draw = () => {
      setKitText(count, `أقاليمك: ${arDigits(lands)}`);
      setKitText(why, reasonFor(lands));
      setKitText(army, `جيشك: ${arDigits(banditsFor(lands))} جندي`);
      more.setAlpha(lands < DEN.held.whole ? 1 : 0.35);
      less.setAlpha(lands > 0 ? 1 : 0.35);
      for (const { r, back, number, holds } of list) {
        const on = r === riches;
        const men = banditsFor(lands, r);
        setKitText(number, arDigits(men));
        setKitText(holds, HOLDS[sizeOf(men).places.length - 1] ?? '');
        back.clear();
        back.fillStyle(on ? 0xffd257 : 0x2a1206, 1).fillRoundedRect(-CARD.w / 2, 0, CARD.w, CARD.h, 12);
        back
          .fillStyle(on ? 0xfff3d6 : 0xe2cda4, 1)
          .fillRoundedRect(-CARD.w / 2 + 4, 4, CARD.w - 8, CARD.h - 8, 9);
      }
    };
    box.add(
      kitButton(scene, {
        x: WIDTH / 2,
        y: armyY + 70,
        w: 190,
        label: 'رتّب الجيش',
        color: 'red',
        onTap: () => {
          if (used) return;
          used = true;
          scene.tweens.add({ targets: box, alpha: 0, duration: 180, onComplete: () => box.destroy() });
          done({ lands, riches });
        },
      }),
    );
    draw();
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 220 });
  });
}
