/** After the fight: what the player thought, in four taps, copied as a message for the group's chat. Nothing is sent. */
import type Phaser from 'phaser';
import { COLORS, kitButton, kitPanel, kitText, setKitText } from '../../ui/kit/index.ts';
import { play } from '../../ui/sound.ts';
import { message, NAMES, type Played } from './words.ts';

const WIDTH = 390;

export function askOpinion(scene: Phaser.Scene, h: number, played: Played): Promise<void> {
  return new Promise((done) => {
    const names = played.picked.map((s) => NAMES[s]);
    const asks: readonly (readonly [string, readonly string[]])[] = [
      ['المعركة', ['ممتعة', 'نص نص', 'مملة']],
      ['الصعوبة', ['سهلة', 'مظبوطة', 'صعبة']],
      ['أحلى حركة', names],
      ['أرخم حركة', [...names, 'ولا واحدة']],
    ];
    const said = new Map<string, string>();
    const box = scene.add.container(0, 0);
    const w = 366;
    const tall = 452;
    const top = Math.max(8, (h - tall - 70) / 2);
    const left = (WIDTH - w) / 2;
    const text = (x: number, y: number, s: string, size: number, color: string, display = false, width = 0) =>
      kitText(scene, x, y, s, {
        size,
        color,
        align: 'center',
        ...(width ? { width } : {}),
        ...(display ? { font: 'display' as const } : { bold: true }),
      });
    box.add([
      scene.add.rectangle(0, 0, WIDTH, h, 0x1c0c04, 0.6).setOrigin(0),
      kitPanel(scene, left, top, w, tall, 'banner'),
      text(WIDTH / 2, top + 44, 'رأيك إيه؟', 28, COLORS.ink, true),
    ]);
    asks.forEach(([ask, answers], row) => {
      const y = top + 84 + row * 78;
      box.add(text(WIDTH / 2, y, ask, 17, COLORS.ink));
      const wide = (w - 56 - (answers.length - 1) * 6) / answers.length;
      const chips = answers.map((answer, i) => {
        const x = WIDTH / 2 + ((answers.length - 1) / 2 - i) * (wide + 6);
        const back = scene.add.graphics();
        const label = text(x, y + 35, answer, answers.length > 3 ? 14 : 16, COLORS.ink);
        const draw = (on: boolean) => {
          back.clear().fillStyle(on ? 0x14716a : 0xe9d8b0, 1);
          back.fillRoundedRect(x - wide / 2, y + 14, wide, 42, 9);
          back.lineStyle(2, on ? 0xf2c14e : 0xb98b5a, 1).strokeRoundedRect(x - wide / 2, y + 14, wide, 42, 9);
          label.setColor(on ? COLORS.cream : COLORS.ink);
        };
        const hit = scene.add.zone(x, y + 35, wide + 4, 46).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          said.set(ask, answer);
          play('tap');
          for (const c of chips) c.draw(c === chip);
        });
        box.add([back, label, hit]);
        draw(false);
        const chip = { draw };
        return chip;
      });
    });
    const note = text(
      WIDTH / 2,
      top + tall - 45,
      'هتتنسخ رسالة، الزقها للشباب',
      15,
      COLORS.inkSoft,
      false,
      w - 60,
    );
    box.add(note);
    const y = Math.min(h - 38, top + tall + 34);
    const button = (x: number, label: string, color: 'red' | 'blue', onTap: () => void) =>
      box.add(kitButton(scene, { x, y, w: 168, label, color, onTap }));
    button(WIDTH / 2 + 90, 'انسخ رأيي', 'red', () => {
      const words = message(
        played,
        asks.flatMap(([ask]) => {
          const answer = said.get(ask);
          return answer ? [[ask, answer] as const] : [];
        }),
      );
      // Some browsers refuse; then a picture of the screen does the same.
      const copied = navigator.clipboard?.writeText(words) ?? Promise.reject(new Error('no clipboard'));
      copied.then(
        () => setKitText(note, 'اتنسخت! الزقها في الجروب'),
        () => setKitText(note, 'النسخ ما اشتغلش. خد سكرين شوت وابعتها'),
      );
      play('confirm');
    });
    button(WIDTH / 2 - 90, 'العب تاني', 'blue', () => {
      box.destroy();
      done();
    });
    box.setAlpha(0);
    scene.tweens.add({ targets: box, alpha: 1, duration: 220 });
  });
}
