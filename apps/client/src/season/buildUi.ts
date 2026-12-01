/**
 * Small kit pieces for the build UI (step 4), all from docs/visual-language.md: the Big Blue/Red Button
 * 9-slice at half art scale (a 48 px row button), a cost line with pack resource icons, the danger chip and
 * the HUD bar (WoodTable) with the five resources.
 */
import Phaser from 'phaser';
import {
  STOCK_RESOURCES,
  type KingdomEconomyView,
  type StockCost,
  type StockResource,
} from '@mamalik/shared';
import { COLORS, Patch, kitText, setKitText } from '../ui/kit/index.ts';
import { RESOURCE_ICONS } from '../ui/tsAssets.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { num, rateText, stockNow } from './economyView.ts';

export const ROW_BTN_H = 48;

/** Pack icon for a stockpiled resource, fitted into a `size` px box. */
export function resourceIcon(scene: Phaser.Scene, x: number, y: number, id: StockResource, size: number) {
  const key = RESOURCE_ICONS[id];
  if (!scene.textures.exists(key)) return null;
  const img = scene.add.image(x, y, key);
  img.setScale(size / Math.max(img.width, img.height));
  return img;
}

export type RowButtonOpts = {
  /** Top-left. */
  x: number;
  y: number;
  w: number;
  label: string;
  color?: 'blue' | 'red';
  /** Drawn faded; a tap still calls `onTap` so the screen can say why it is off. */
  dim?: boolean;
  onTap: () => void;
  /** True when the finger was scrolling the sheet: ignore the tap. */
  scrolled: () => boolean;
};

/** The Big Blue/Red Button at half art scale: 48 px tall, pressed frame while held. */
export function rowButton(scene: Phaser.Scene, o: RowButtonOpts): Phaser.GameObjects.Container {
  const h = ROW_BTN_H;
  const red = o.color === 'red';
  const up = new Patch(scene, red ? 'btnRed' : 'btnBlue', 0, 0, o.w, h, 0.5);
  const down = new Patch(scene, red ? 'btnRedPressed' : 'btnBluePressed', 0, 4, o.w, h - 4, 0.5);
  down.setVisible(false);
  const text = kitText(scene, o.w / 2, h / 2 - 3, o.label, {
    size: 15,
    bold: true,
    color: COLORS.cream,
    align: 'center',
    stroke: '#1d2733',
  });
  if (text.width > o.w - 16) text.setScale((o.w - 16) / text.width);
  const c = scene.add.container(o.x, o.y, [up, down, text]);
  c.setSize(o.w, h);
  c.setInteractive(new Phaser.Geom.Rectangle(o.w / 2, h / 2, o.w, h), Phaser.Geom.Rectangle.Contains);
  if (o.dim) c.setAlpha(0.5);
  let held = false;
  const press = (on: boolean) => {
    held = on;
    up.setVisible(!on);
    down.setVisible(on);
    text.y = on ? h / 2 + 1 : h / 2 - 3;
  };
  c.on('pointerdown', () => press(true));
  c.on('pointerout', () => press(false));
  c.on('pointerup', () => {
    const was = held;
    press(false);
    if (was && !o.scrolled()) o.onTap();
  });
  return c;
}

/**
 * Cost as pack icons and numbers, laid right to left from `right`. Short resources are red.
 * Shrinks (never below 0.86) to fit `maxW`. Returns the container.
 */
export function costLine(
  scene: Phaser.Scene,
  right: number,
  y: number,
  cost: StockCost,
  short: ReadonlySet<StockResource>,
  maxW: number,
): Phaser.GameObjects.Container {
  const c = scene.add.container(right, y);
  let x = 0;
  for (const id of STOCK_RESOURCES) {
    const n = cost[id];
    if (!n) continue;
    const icon = resourceIcon(scene, x - 9, 0, id, 18);
    if (icon) c.add(icon);
    const t = kitText(scene, x - 21, 0, num(n), {
      size: 14,
      bold: true,
      color: short.has(id) ? COLORS.bad : COLORS.ink,
    }).setOrigin(1, 0.5);
    c.add(t);
    x -= 21 + t.width + 10;
  }
  const used = -x - 10;
  if (used > maxW) c.setScale(Math.max(0.86, maxW / used));
  return c;
}

/** Danger chip (solid red, white text) with a one-line state, e.g. cut off from the capital. */
export function dangerChip(text: string): Block {
  const h = 36;
  return {
    k: 'custom',
    h,
    sig: `danger:${text}`,
    draw: ({ scene, parent, w }) => {
      const t = kitText(scene, 0, h / 2, text, { size: 14, bold: true, color: COLORS.cream });
      const cw = Math.min(w, t.width + 32);
      const g = scene.add.graphics();
      g.fillStyle(0x8a2a20, 1).fillRoundedRect(w - cw, 0, cw, h, h / 2);
      g.lineStyle(2, 0x3a2210, 1).strokeRoundedRect(w - cw, 0, cw, h, h / 2);
      t.setOrigin(0.5, 0.5).setX(w - cw / 2);
      if (t.width > cw - 24) t.setScale((cw - 24) / t.width);
      parent.add([g, t]);
    },
  };
}

/** Run `fn` every second while `owner` lives. */
export function everySecond(scene: Phaser.Scene, owner: Phaser.GameObjects.GameObject, fn: () => void) {
  fn();
  const ev = scene.time.addEvent({ delay: 1000, loop: true, callback: fn });
  owner.once(Phaser.GameObjects.Events.DESTROY, () => ev.remove());
}

/* -------------------------------------------------------------------- HUD */

export const HUD_H = 64;
const HUD_MAX_W = 430;

/**
 * The HUD bar: WoodTable with the five resources. Each cell: pack icon, amount, "/cap", and a subtle rate per
 * hour. It counts up lazily from the stockpile each second. Near the cap the amount turns gold; at the cap the
 * rate line says the store is full (production is waiting).
 */
export function hudBlock(economy: KingdomEconomyView): Block {
  const sig = `hud:${economy.updatedAt}:${STOCK_RESOURCES.map((k) => {
    const s = economy.stock[k];
    return `${s.amount}/${s.cap}/${s.ratePerHour}`;
  }).join(',')}`;
  return {
    k: 'custom',
    h: HUD_H,
    sig,
    draw: ({ scene, parent, w }) => {
      const bw = Math.min(w, HUD_MAX_W);
      const x0 = (w - bw) / 2;
      // The table's top edge sits above the screen; its wooden body and bottom rim make the bar.
      const table = new Patch(scene, 'table', x0 - 6, HUD_H - 94 + 4, bw + 12, 94, 0.5);
      parent.add(table);
      const pad = 8;
      const gap = 4;
      const cw = (bw - 2 * pad - gap * 4) / 5;
      const cells = STOCK_RESOURCES.map((id, i) => {
        // First resource at the right (RTL).
        const cx = x0 + bw - pad - cw / 2 - i * (cw + gap);
        const g = scene.add.graphics();
        g.fillStyle(0x3a2210, 0.55).fillRoundedRect(cx - cw / 2, 5, cw, HUD_H - 12, 8);
        const icon = resourceIcon(scene, cx + cw / 2 - 14, 19, id, 20);
        const amount = kitText(scene, cx + cw / 2 - 27, 19, '', {
          size: 15,
          bold: true,
          color: COLORS.cream,
        }).setOrigin(1, 0.5);
        const cap = kitText(scene, cx, 38, '', { size: 12, bold: true, color: COLORS.cream }).setOrigin(0.5);
        cap.setAlpha(0.8);
        const rate = kitText(scene, cx, 52, '', { size: 12, color: COLORS.cream }).setOrigin(0.5);
        rate.setAlpha(0.75);
        parent.add([g, ...(icon ? [icon] : []), amount, cap, rate]);
        return { id, amount, cap, rate };
      });
      everySecond(scene, parent, () => {
        const now = Date.now();
        for (const line of stockNow(economy, now)) {
          const c = cells.find((x) => x.id === line.id);
          if (!c) continue;
          setKitText(c.amount, num(line.amount));
          c.amount.setColor(line.near ? COLORS.gold : COLORS.cream);
          const room = cw - 30;
          c.amount.setScale(c.amount.width > room ? room / c.amount.width : 1);
          setKitText(c.cap, `/${num(line.cap)}`);
          setKitText(c.rate, line.full ? 'مليان' : `${rateText(line.rate)}/س`);
          c.rate.setColor(line.full ? COLORS.gold : COLORS.cream).setAlpha(line.full ? 1 : 0.75);
        }
      });
    },
  };
}
