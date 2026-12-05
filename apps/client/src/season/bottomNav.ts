/**
 * Fixed 4-tab labeled bottom navigation bar on the season map:
 * الخريطة/العالم · جيوشي · الأخبار · المزيد (RTL order, >= 90x64 px touch targets at 360-430 px).
 */
import { arDigits } from '../digits.ts';
import { COLORS, kitText, paintGlyph, Patch, type GlyphName } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';

export type BottomNavTab = 'map' | 'armies' | 'news' | 'more';

export const BOTTOM_NAV_H = 64;
export const BOTTOM_NAV_MAX_W = 430;

export type BottomNavSlot = {
  id: BottomNavTab;
  label: string;
  glyph: GlyphName;
  x: number;
  y: number;
  w: number;
  h: number;
};

export function bottomNavGeometry(
  screenW: number,
  farZoom: boolean,
): {
  x: number;
  w: number;
  slots: BottomNavSlot[];
} {
  const w = Math.min(screenW, BOTTOM_NAV_MAX_W);
  const x = Math.round((screenW - w) / 2);
  const defs: readonly { id: BottomNavTab; label: string; glyph: GlyphName }[] = [
    { id: 'map', label: farZoom ? 'أرضك' : 'العالم', glyph: 'map' },
    { id: 'armies', label: 'جيوشي', glyph: 'armies' },
    { id: 'news', label: 'الأخبار', glyph: 'journal' },
    { id: 'more', label: 'المزيد', glyph: 'more' },
  ];
  const sw = Math.floor(w / defs.length);
  const slots = defs.map((d, i) => ({
    ...d,
    x: x + w - sw * (i + 1),
    y: 0,
    w: sw,
    h: BOTTOM_NAV_H,
  }));
  return { x, w, slots };
}

export function bottomNavBlock(opts: {
  active: BottomNavTab;
  farZoom: boolean;
  warningCount: number;
  newsBadge: number;
  pushOff: boolean;
  onTab: (tab: BottomNavTab) => void;
}): Block {
  const { active, farZoom, warningCount, newsBadge, pushOff, onTab } = opts;
  return {
    k: 'custom',
    h: BOTTOM_NAV_H,
    sig: `bnav:${active}:${farZoom ? 1 : 0}:${warningCount}:${newsBadge}:${pushOff ? 1 : 0}`,
    draw: ({ scene, parent, w }) => {
      const geo = bottomNavGeometry(w, farZoom);
      parent.add(new Patch(scene, 'table', geo.x - 6, 0, geo.w + 12, 92, 0.5));
      const trim = scene.add.graphics();
      trim.fillStyle(0xf2c14e, 1).fillRect(geo.x, 0, geo.w, 2.5);
      parent.add(trim);

      geo.slots.forEach((slot) => {
        const isOn = slot.id === active;
        const alarm = slot.id === 'armies' && warningCount > 0;
        const cx = slot.x + slot.w / 2;

        const bg = scene.add.graphics();
        if (isOn) {
          bg.fillStyle(0xf2c14e, 0.16).fillRoundedRect(slot.x + 6, 6, slot.w - 12, BOTTOM_NAV_H - 10, 10);
        }
        const icon = scene.add.graphics();
        paintGlyph(icon, slot.glyph, alarm ? 0xd9483b : isOn ? 0xf2c14e : 0xf4ead2);
        icon.setPosition(cx, 24).setScale(0.95);

        const label = kitText(scene, cx, 50, slot.label, {
          size: 12,
          bold: true,
          color: alarm ? '#ff9b8f' : isOn ? COLORS.gold : COLORS.cream,
          align: 'center',
        }).setOrigin(0.5);

        parent.add([bg, icon, label]);

        const badgeCount = slot.id === 'armies' ? warningCount : slot.id === 'news' ? newsBadge : 0;
        if (badgeCount > 0) {
          const bx = cx + 16;
          const by = 13;
          const disc = scene.add.circle(bx, by, 9.5, 0xb8453b).setStrokeStyle(1.8, 0xf4ead2);
          const num = kitText(scene, bx, by, badgeCount > 9 ? `${arDigits(9)}+` : arDigits(badgeCount), {
            size: 11,
            bold: true,
            color: COLORS.cream,
            align: 'center',
          }).setOrigin(0.5);
          parent.add([disc, num]);
        } else if (slot.id === 'more' && pushOff) {
          parent.add(scene.add.circle(cx + 15, 13, 5, 0xb8453b).setStrokeStyle(1.5, 0xf4ead2));
        }

        const hit = scene.add
          .zone(slot.x, 0, slot.w, BOTTOM_NAV_H)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => {
          icon.y = 25;
          bg.setAlpha(0.7);
        });
        hit.on('pointerout', () => {
          icon.y = 24;
          bg.setAlpha(1);
        });
        hit.on('pointerup', () => {
          icon.y = 24;
          bg.setAlpha(1);
          onTab(slot.id);
        });
        parent.add(hit);
      });
    },
  };
}
