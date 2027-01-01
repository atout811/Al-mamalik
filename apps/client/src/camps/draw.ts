/** What the camps' pages draw alike: words, a cross to close, and a row of resources. */
import type Phaser from 'phaser';
import { STOCK_RESOURCES, type StockCost } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { RESOURCE_ICONS } from '../ui/gameArt.ts';
import { COLORS, kitText } from '../ui/kit/index.ts';

export type Say = (
  x: number,
  y: number,
  s: string,
  size: number,
  color: string,
  o?: { display?: boolean; align?: 'start' | 'center'; width?: number },
) => Phaser.GameObjects.Text;

export const sayOn =
  (scene: Phaser.Scene): Say =>
  (x, y, s, size, color, o = {}) => {
    const t = kitText(scene, x, y, s, {
      size,
      color,
      align: o.align ?? 'center',
      ...(o.width ? { width: o.width } : {}),
      ...(o.display ? { font: 'display' as const } : { bold: true }),
    });
    // Room for the dots under the last letters.
    if (!o.display) t.setPadding(0, 0, 0, 5);
    return t;
  };

export function cross(scene: Phaser.Scene, go: () => void): Phaser.GameObjects.GameObject[] {
  const g = scene.add.graphics();
  g.fillStyle(0xa32a20, 1).fillCircle(34, 34, 19).lineStyle(2, 0xf2c14e, 1).strokeCircle(34, 34, 19);
  g.lineStyle(4, 0xfff3d6, 1).lineBetween(27, 27, 41, 41).lineBetween(41, 27, 27, 41);
  const hit = scene.add.zone(34, 34, 60, 56).setInteractive({ useHandCursor: true });
  hit.on('pointerdown', go);
  return [g, hit];
}

/** Icon and number, from the right; one number for all five when they are the same. */
export function resources(
  scene: Phaser.Scene,
  into: Phaser.GameObjects.Container,
  x: number,
  y: number,
  a: StockCost,
  /** Five different numbers need smaller ones. */
  k = 1,
): void {
  const say = sayOn(scene);
  const have = STOCK_RESOURCES.filter((r) => (a[r] ?? 0) > 0);
  let at = x;
  const put = (r: (typeof STOCK_RESOURCES)[number], size: number) => {
    const im = scene.add.image(at - size / 2, y, RESOURCE_ICONS[r]);
    into.add(im.setScale(size / Math.max(im.width, im.height)));
    at -= size + 3;
  };
  if (have.length === STOCK_RESOURCES.length && have.every((r) => a[r] === a[have[0] ?? 'food'])) {
    for (const r of have) put(r, 23);
    into.add(say(at - 2, y, arDigits(a[have[0] ?? 'food'] ?? 0), 18, COLORS.ink, { align: 'start' }));
    return;
  }
  for (const r of have) {
    put(r, (have.length > 4 ? 22 : 28) * k);
    const size = (have.length > 4 ? 16 : 19) * (k < 1 ? 0.85 : 1);
    const t = say(at - 2, y, arDigits(a[r] ?? 0), size, COLORS.ink, { align: 'start' });
    into.add(t);
    at -= t.width + (have.length > 4 ? 6 : 12);
  }
}
