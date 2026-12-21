/**
 * Fixed 4-tab labeled bottom navigation bar on the season map:
 * الخريطة/العالم · جيوشي · الأخبار · المزيد (RTL order, >= 90x64 px touch targets at 360-430 px).
 */
import type Phaser from 'phaser';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, paintGlyph, Patch, setKitText, type GlyphName } from '../ui/kit/index.ts';
import { NAV_ICONS } from '../ui/tsAssets.ts';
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

type BottomNavData = {
  active: BottomNavTab;
  farZoom: boolean;
  warningCount: number;
  newsBadge: number;
  pushOff: boolean;
  onTab: (tab: BottomNavTab) => void;
};
type BottomNavSlotHandle = {
  slot: BottomNavSlot;
  bg: Phaser.GameObjects.Graphics;
  icon: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics;
  label: Phaser.GameObjects.Text;
  badgeDisc: Phaser.GameObjects.Arc | null;
  badgeNum: Phaser.GameObjects.Text | null;
  pushDot: Phaser.GameObjects.Arc | null;
  isOn: boolean;
  alarm: boolean;
  labelText: string;
  badgeCount: number;
  pushOff: boolean;
};
const bottomNavHandles = new WeakMap<Phaser.GameObjects.Container, BottomNavSlotHandle[]>();

export function bottomNavBlock(opts: {
  active: BottomNavTab;
  farZoom: boolean;
  warningCount: number;
  newsBadge: number;
  pushOff: boolean;
  onTab: (tab: BottomNavTab) => void;
}): Block {
  const { active, farZoom, warningCount, newsBadge, pushOff, onTab } = opts;
  const data: BottomNavData = { active, farZoom, warningCount, newsBadge, pushOff, onTab };
  return {
    k: 'custom',
    h: BOTTOM_NAV_H,
    sig: 'bnav',
    data,
    draw: ({ scene, parent, w, latest }) => {
      const geo = bottomNavGeometry(w, farZoom);
      parent.add(new Patch(scene, 'table', geo.x - 6, 0, geo.w + 12, 92, 0.5));
      const trim = scene.add.graphics();
      trim.fillStyle(0xf2c14e, 1).fillRect(geo.x, 0, geo.w, 2.5);
      parent.add(trim);

      const handles: BottomNavSlotHandle[] = [];
      geo.slots.forEach((slot) => {
        const isOn = slot.id === active;
        const alarm = slot.id === 'armies' && warningCount > 0;
        const cx = slot.x + slot.w / 2;

        const bg = scene.add.graphics();
        if (isOn) {
          bg.fillStyle(0xf2c14e, 0.16).fillRoundedRect(slot.x + 6, 6, slot.w - 12, BOTTOM_NAV_H - 10, 10);
        }
        const icon = navIcon(scene, slot, cx, isOn, alarm);

        const label = kitText(scene, cx, 50, slot.label, {
          size: 12,
          bold: true,
          color: alarm ? '#ff9b8f' : isOn ? COLORS.gold : COLORS.cream,
          align: 'center',
        }).setOrigin(0.5);

        parent.add([bg, icon, label]);

        const badgeCount = slot.id === 'armies' ? warningCount : slot.id === 'news' ? newsBadge : 0;
        let badgeDisc: Phaser.GameObjects.Arc | null = null;
        let badgeNum: Phaser.GameObjects.Text | null = null;
        let pushDot: Phaser.GameObjects.Arc | null = null;
        if (slot.id === 'armies' || slot.id === 'news') {
          const bx = cx + 16;
          const by = 13;
          badgeDisc = scene.add
            .circle(bx, by, 9.5, 0xb8453b)
            .setStrokeStyle(1.8, 0xf4ead2)
            .setVisible(badgeCount > 0);
          badgeNum = kitText(
            scene,
            bx,
            by,
            badgeCount > 0 ? (badgeCount > 9 ? `${arDigits(9)}+` : arDigits(badgeCount)) : arDigits(0),
            {
              size: 12,
              bold: true,
              color: COLORS.cream,
              align: 'center',
            },
          )
            .setOrigin(0.5)
            .setVisible(badgeCount > 0);
          parent.add([badgeDisc, badgeNum]);
        } else if (slot.id === 'more') {
          pushDot = scene.add
            .circle(cx + 15, 13, 5, 0xb8453b)
            .setStrokeStyle(1.5, 0xf4ead2)
            .setVisible(pushOff);
          parent.add(pushDot);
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
          ((latest().data as BottomNavData | undefined) ?? data).onTab(slot.id);
        });
        parent.add(hit);
        handles.push({
          slot,
          bg,
          icon,
          label,
          badgeDisc,
          badgeNum,
          pushDot,
          isOn,
          alarm,
          labelText: slot.label,
          badgeCount,
          pushOff,
        });
      });
      bottomNavHandles.set(parent, handles);
    },
    patch: ({ parent, latest }) => {
      const handles = bottomNavHandles.get(parent);
      if (!handles) return false;
      const d = (latest().data as BottomNavData | undefined) ?? data;
      for (const sh of handles) {
        const isOn = sh.slot.id === d.active;
        const alarm = sh.slot.id === 'armies' && d.warningCount > 0;
        if (isOn !== sh.isOn) {
          sh.isOn = isOn;
          sh.bg.clear();
          if (isOn) {
            sh.bg
              .fillStyle(0xf2c14e, 0.16)
              .fillRoundedRect(sh.slot.x + 6, 6, sh.slot.w - 12, BOTTOM_NAV_H - 10, 10);
          }
        }
        if (alarm !== sh.alarm || isOn !== (sh.label.style.color === COLORS.gold)) {
          sh.alarm = alarm;
          styleNavIcon(sh.icon, sh.slot, isOn, alarm);
          sh.label.setColor(alarm ? '#ff9b8f' : isOn ? COLORS.gold : COLORS.cream);
        }
        if (sh.slot.id === 'map') {
          const nextLabel = d.farZoom ? 'أرضك' : 'العالم';
          if (nextLabel !== sh.labelText) {
            sh.labelText = nextLabel;
            setKitText(sh.label, nextLabel);
          }
        }
        if (sh.badgeDisc && sh.badgeNum) {
          const badgeCount = sh.slot.id === 'armies' ? d.warningCount : d.newsBadge;
          if (badgeCount !== sh.badgeCount) {
            sh.badgeCount = badgeCount;
            sh.badgeDisc.setVisible(badgeCount > 0);
            sh.badgeNum.setVisible(badgeCount > 0);
            if (badgeCount > 0) {
              setKitText(sh.badgeNum, badgeCount > 9 ? `${arDigits(9)}+` : arDigits(badgeCount));
            }
          }
        }
        if (sh.pushDot && d.pushOff !== sh.pushOff) {
          sh.pushOff = d.pushOff;
          sh.pushDot.setVisible(d.pushOff);
        }
      }
      return true;
    },
  };
}

/** Painted icon for a tab (falls back to the vector glyph when the painted texture is not loaded). */
function navIcon(
  scene: Phaser.Scene,
  slot: BottomNavSlot,
  cx: number,
  isOn: boolean,
  alarm: boolean,
): Phaser.GameObjects.Image | Phaser.GameObjects.Graphics {
  const key = NAV_ICONS[slot.id];
  const icon = scene.textures.exists(key)
    ? scene.add.image(cx, 24, key)
    : scene.add.graphics().setPosition(cx, 24);
  styleNavIcon(icon, slot, isOn, alarm);
  return icon;
}

/** Active tab: full size and colour; others a little smaller and muted; an alarm tints the icon red. */
function styleNavIcon(
  icon: Phaser.GameObjects.Image | Phaser.GameObjects.Graphics,
  slot: BottomNavSlot,
  isOn: boolean,
  alarm: boolean,
) {
  if (!('setTint' in icon)) {
    const g = icon as Phaser.GameObjects.Graphics;
    g.clear();
    paintGlyph(g, slot.glyph, alarm ? 0xd9483b : isOn ? 0xf2c14e : 0xf4ead2);
    g.setScale(0.95);
    return;
  }
  const size = isOn ? 34 : 29;
  icon.setScale(size / Math.max(icon.width, icon.height));
  icon.setAlpha(isOn || alarm ? 1 : 0.82);
  if (alarm) icon.setTint(0xff9a8a);
  else if (isOn) icon.clearTint();
  else icon.setTint(0xd8ccb4);
}
