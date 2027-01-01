/**
 * Unified Region Sheet — Tab 1 ("الأرض والبناء") & 3-tab header bar.
 * Slot buildings sit at the top with a 2×2 empty-slot picker (zero pagination), followed by resource sites
 * with 1-tap build/upgrade buttons and live queue progress.
 */
import type Phaser from 'phaser';
import {
  SITE_BUILDINGS,
  SLOT_BUILDING_DEFS,
  STOCK_RESOURCE_NAMES,
  STOCK_RESOURCES,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  isSlotProducer,
  type SlotBuilding,
  type StockCost,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, Patch, recycleKitTexts, setKitText, WORLD } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { slotBuildingKey } from './seasonBuildings.ts';
import type { Faction } from '../ui/gameArt.ts';
import {
  offText,
  ringOptions,
  shortTime,
  SLOT_EFFECT,
  nextLevelLine,
  type BuildTarget,
  type RingOption,
} from './buildRing.ts';
import { SLOT_SHORT_ROLE } from './buildTray.ts';
import { seasonWarRules } from './seasonClock.ts';
import { dangerChip, everySecond, resourceIcon, timerChip } from './buildUi.ts';
import { countdown, num, siteEntry, slotEntry } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { settleCardText } from './marchView.ts';
import {
  ensureSiteTextures,
  RICHNESS_NAME,
  SITE_ICON,
  STAR_EMPTY_KEY,
  STAR_KEY,
  TERRAIN_NAME,
} from './siteArt.ts';

/** The button that opens the defence of a land; the guide points at it by this name. */
export const defenceLabel = (byHand: boolean): string => (byHand ? 'جهّز دفاع الأرض' : 'رتّب تشكيلة الدفاع');

export type RegionTab = 'build' | 'train' | 'army';

/** `confirmCancel` value while a slot building waits for the second demolish tap. */
export const demolishKey = (regionId: string, position: number): string => `demolish:${regionId}:${position}`;

/** Why this building cannot be demolished now, or null. The server checks the same rules. */
export function demolishBlock(
  regionId: string,
  building: SlotBuilding,
  ui: Pick<RegionBuildUi, 'economy' | 'underAttack'>,
): string | null {
  if (ui.underAttack) return 'مينفعش تهدم وفيه هجوم جاي على الإقليم';
  if (building === 'barracks' && ui.economy.training?.some((t) => t.regionId === regionId))
    return 'استنى التدريب يخلص أو الغيه الأول';
  return null;
}

/** The line under the title while the second tap is awaited. */
export const demolishWarning = (building: SlotBuilding): string =>
  building === 'storehouse' ? 'مش هيرجعلك حاجة، والسعة هتقل' : 'متأكد؟ مش هيرجعلك حاجة';

export type RegionBuildUi = {
  suggestedSlot?: number | null;
  economy: KingdomEconomyView;
  durationMultiplier?: number;
  faction: Faction;
  color?: number;
  now: number;
  busy: boolean;
  expandedSlot: number | null;
  confirmCancel: string | null;
  onExpandSlot: (pos: number | null) => void;
  onOrder: (t: BuildTarget, o: RingOption) => void;
  onCancelBuild: (entry: BuildQueueEntryView) => void;
  /** An enemy army is on its way here: nothing can be pulled down. */
  underAttack?: boolean;
  /** First tap asks, second tap demolishes (`demolishKey` in `confirmCancel`). */
  onDemolish?: (t: { regionId: string; position: number; building: SlotBuilding }) => void;
  onExplain: (text: string) => void;
  onOpenTrain: () => void;
};

const TAB_ITEMS: readonly { id: RegionTab; label: string }[] = [
  { id: 'build', label: 'الأرض والبناء' },
  { id: 'train', label: 'التدريب' },
  { id: 'army', label: 'الجيش' },
];

export type SegmentedTabRect = { id: RegionTab; x: number; y: number; w: number; h: number };

/** Pure RTL geometry for the 3-tab bar inside `w` px (every tab >= 44 px tall). */
export function regionTabsGeometry(w: number): SegmentedTabRect[] {
  const gap = 6;
  const tw = Math.floor((w - gap * (TAB_ITEMS.length - 1)) / TAB_ITEMS.length);
  return TAB_ITEMS.map((item, i) => ({
    id: item.id,
    x: w - tw - i * (tw + gap),
    y: 0,
    w: tw,
    h: 44,
  }));
}

type TabsData = {
  tab: RegionTab;
  onTab: (t: RegionTab) => void;
  buildBadge: number;
  trainBadge: number;
  armyCount: number;
};
type TabsHandle = {
  items: {
    id: RegionTab;
    baseLabel: string;
    rect: SegmentedTabRect;
    bgOn: Patch;
    bgOff: Patch;
    t: Phaser.GameObjects.Text;
    active: boolean;
    label: string;
  }[];
};
function fitPatch(p: Patch, w: number, h: number): Patch {
  const sx = p.outW > w ? w / p.outW : 1;
  const sy = p.outH > h ? h / p.outH : 1;
  if (sx < 1 || sy < 1) p.setScale(p.scaleX * sx, p.scaleY * sy);
  return p;
}
const tabsHandles = new WeakMap<Phaser.GameObjects.Container, TabsHandle>();

/** Pinned 3-tab segmented bar (`topBar` block) in RTL order: الأرض والبناء · التدريب · الجيش. */
export function regionTabsBar(opts: {
  tab: RegionTab;
  onTab: (t: RegionTab) => void;
  buildBadge?: number;
  trainBadge?: number;
  armyCount?: number;
}): Block {
  const { tab, onTab, buildBadge = 0, trainBadge = 0, armyCount = 0 } = opts;
  const data: TabsData = { tab, onTab, buildBadge, trainBadge, armyCount };
  return {
    k: 'custom',
    h: 46,
    sig: 'rtabs',
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      const rects = regionTabsGeometry(w);
      const items: TabsHandle['items'] = [];
      rects.forEach((rect, i) => {
        const item = TAB_ITEMS[i];
        if (!item) return;
        const active = item.id === tab;
        const count = item.id === 'build' ? buildBadge : item.id === 'train' ? trainBadge : armyCount;
        const label = count > 0 ? `${item.label} (${arDigits(count)})` : item.label;
        const bgOn = fitPatch(
          new Patch(scene, 'btnBlue', rect.x, rect.y, rect.w, rect.h, 0.5),
          rect.w,
          rect.h,
        );
        const bgOff = fitPatch(
          new Patch(scene, 'paper2', rect.x, rect.y, rect.w, rect.h, 0.5),
          rect.w,
          rect.h,
        );
        bgOn.visible = active;
        bgOff.visible = !active;
        const t = kitText(scene, rect.x + rect.w / 2, rect.y + rect.h / 2 - (active ? 2 : 0), label, {
          size: 13,
          bold: true,
          color: COLORS.cream,
          align: 'center',
        }).setOrigin(0.5);
        if (t.width > rect.w - 14) t.setScale((rect.w - 14) / t.width);
        const zone = scene.add
          .zone(rect.x, rect.y, rect.w, 46)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true });
        zone.on('pointerdown', () => {
          bgOn.setAlpha(0.82);
          bgOff.setAlpha(0.82);
        });
        zone.on('pointerout', () => {
          bgOn.setAlpha(1);
          bgOff.setAlpha(1);
        });
        zone.on('pointerup', () => {
          bgOn.setAlpha(1);
          bgOff.setAlpha(1);
          if (!scrolled()) ((latest().data as TabsData | undefined) ?? data).onTab(item.id);
        });
        parent.add([bgOff, bgOn, t, zone]);
        items.push({ id: item.id, baseLabel: item.label, rect, bgOn, bgOff, t, active, label });
      });
      tabsHandles.set(parent, { items });
    },
    patch: ({ parent, latest }) => {
      const h = tabsHandles.get(parent);
      if (!h) return false;
      const d = (latest().data as TabsData | undefined) ?? data;
      for (const it of h.items) {
        const active = it.id === d.tab;
        const count = it.id === 'build' ? d.buildBadge : it.id === 'train' ? d.trainBadge : d.armyCount;
        const label = count > 0 ? `${it.baseLabel} (${arDigits(count)})` : it.baseLabel;
        if (active !== it.active) {
          it.active = active;
          it.bgOn.visible = active;
          it.bgOff.visible = !active;
          it.t.setY(it.rect.y + it.rect.h / 2 - (active ? 2 : 0));
          it.t.setColor(COLORS.cream);
        }
        if (label !== it.label) {
          it.label = label;
          setKitText(it.t, label);
          const maxW = it.rect.w - 14;
          it.t.setScale(it.t.width > maxW ? maxW / it.t.width : 1);
        }
      }
      return true;
    },
  };
}

type CostPipSlot = {
  id: (typeof STOCK_RESOURCES)[number];
  icon: Phaser.GameObjects.Image | null;
  txt: Phaser.GameObjects.Text;
};
const costPipsSlots = new WeakMap<Phaser.GameObjects.Container, CostPipSlot[]>();

/** Compact single-row cost pips drawn RTL from `right`. */
function drawCostPips(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  right: number,
  y: number,
  cost: StockCost,
  shortIds: ReadonlySet<string>,
  maxW: number,
): Phaser.GameObjects.Container {
  const c = scene.add.container(right, y);
  const slots: CostPipSlot[] = [];
  let x = 0;
  for (const id of STOCK_RESOURCES) {
    const n = cost[id];
    if (!n) continue;
    const icon = resourceIcon(scene, x - 8, 0, id, 16);
    if (icon) c.add(icon);
    const txt = kitText(scene, x - 18, 0, num(n), {
      size: 13,
      bold: true,
      color: shortIds.has(id) ? COLORS.bad : COLORS.ink,
    }).setOrigin(1, 0.5);
    c.add(txt);
    slots.push({ id, icon, txt });
    x -= 18 + txt.width + 8;
  }
  costPipsSlots.set(c, slots);
  const used = Math.max(1, -x - 8);
  if (used > maxW) c.setScale(Math.max(0.76, maxW / used));
  parent.add(c);
  return c;
}

function patchCostPips(
  c: Phaser.GameObjects.Container,
  cost: StockCost,
  shortIds: ReadonlySet<string>,
  maxW: number,
): boolean {
  const slots = costPipsSlots.get(c);
  if (!slots) return false;
  const keys = STOCK_RESOURCES.filter((id) => !!cost[id]);
  if (keys.length !== slots.length || keys.some((id, i) => slots[i]?.id !== id)) return false;
  let x = 0;
  for (const slot of slots) {
    const n = cost[slot.id] ?? 0;
    if (slot.icon) slot.icon.setX(x - 8);
    slot.txt.setX(x - 18);
    const str = num(n);
    if (slot.txt.text !== str) setKitText(slot.txt, str);
    slot.txt.setColor(shortIds.has(slot.id) ? COLORS.bad : COLORS.ink);
    x -= 18 + slot.txt.width + 8;
  }
  const used = Math.max(1, -x - 8);
  c.setScale(used > maxW ? Math.max(0.76, maxW / used) : 1);
  return true;
}

/** `quiet`: outline and red text, for a destructive action that must not outshine the main button. */
type ActionTone = 'blue' | 'red' | 'grey' | 'good' | 'quiet';
type ActionPillHandle = {
  outline: Phaser.GameObjects.Graphics;
  bgBlue: Patch;
  bgRed: Patch;
  bgGrey: Patch;
  t: Phaser.GameObjects.Text;
  w: number;
  tone: ActionTone;
  onTap: () => void;
};
const actionPillHandles = new WeakMap<Phaser.GameObjects.Container, ActionPillHandle>();

function applyActionTone(h: ActionPillHandle, tone: ActionTone) {
  h.bgBlue.visible = tone === 'blue' || tone === 'good';
  h.bgRed.visible = tone === 'red';
  h.bgGrey.visible = tone === 'grey';
  h.outline.visible = tone === 'quiet';
  h.t.setColor(tone === 'quiet' ? COLORS.bad : COLORS.cream);
}

/** Compact 9-slice action button (`>= 44 px` tall when standalone). */
function actionPill(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  tone: ActionTone,
  scrolled: () => boolean,
  onTap: () => void,
): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);
  const bgBlue = fitPatch(new Patch(scene, 'btnBlue', 0, 0, w, h, 0.5), w, h);
  const bgRed = fitPatch(new Patch(scene, 'btnRed', 0, 0, w, h, 0.5), w, h);
  const bgGrey = fitPatch(new Patch(scene, 'paper2', 0, 0, w, h, 0.5), w, h);
  const outline = scene.add.graphics();
  outline.lineStyle(1.5, WORLD.ink, 0.55).strokeRoundedRect(4, 4, w - 8, h - 8, 8);
  const t = kitText(scene, w / 2, h / 2 - 2, label, {
    size: 13,
    bold: true,
    color: COLORS.cream,
    align: 'center',
  }).setOrigin(0.5);
  if (t.width > w - 14) t.setScale((w - 14) / t.width);
  const handle: ActionPillHandle = { outline, bgBlue, bgRed, bgGrey, t, w, tone, onTap };
  applyActionTone(handle, tone);
  actionPillHandles.set(c, handle);
  const zone = scene.add.zone(0, 0, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  zone.on('pointerdown', () => c.setAlpha(0.8));
  zone.on('pointerout', () => c.setAlpha(1));
  zone.on('pointerup', () => {
    c.setAlpha(1);
    if (!scrolled()) handle.onTap();
  });
  c.add([outline, bgGrey, bgRed, bgBlue, t, zone]);
  return c;
}

function patchActionPill(c: Phaser.GameObjects.Container, label: string, tone: ActionTone): void {
  const h = actionPillHandles.get(c);
  if (!h) return;
  if (h.tone !== tone) {
    h.tone = tone;
    applyActionTone(h, tone);
  }
  if (h.t.text !== label) {
    setKitText(h.t, label);
    const maxW = h.w - 14;
    h.t.setScale(h.t.width > maxW ? maxW / h.t.width : 1);
  }
}

type QbData = {
  entry: BuildQueueEntryView;
  title: string;
  artKey: string;
  confirm: boolean;
  ui: RegionBuildUi;
};
type QbHandle = { label: Phaser.GameObjects.Text; tick: () => void; btn: Phaser.GameObjects.Container };
const qbHandles = new WeakMap<Phaser.GameObjects.Container, QbHandle>();

/** Live queue row for a site or slot currently building/queued. */
function queuedBuildRow(entry: BuildQueueEntryView, title: string, artKey: string, ui: RegionBuildUi): Block {
  const h = 76;
  const confirm = ui.confirmCancel === entry.id;
  const data: QbData = { entry, title, artKey, confirm, ui };
  return {
    k: 'custom',
    h,
    sig: `qb:${entry.id}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      ensureSiteTextures(scene);
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      const rim = scene.add.graphics();
      rim.lineStyle(2.5, 0xc28a1a, 1).strokeRoundedRect(3, 3, w - 6, h - 6, 8);
      row.add(rim);
      const texture =
        entry.target === 'slot'
          ? slotBuildingKey(scene, entry.building as SlotBuilding, ui.color, ui.faction)
          : artKey;
      if (scene.textures.exists(texture)) {
        const img = scene.add.image(w - 30, 36, texture, 0);
        img.setScale(38 / Math.max(img.width, img.height));
        row.add(img);
      }
      const btnW = 104;
      const right = w - 58;
      const room = right - btnW - 14;
      const head = kitText(scene, right, 22, `${title} · مستوى ${arDigits(entry.targetLevel)}`, {
        size: 15,
        bold: true,
      }).setOrigin(1, 0.5);
      if (head.width > room) head.setScale(room / head.width);
      row.add(head);

      const g = scene.add.graphics();
      const label = kitText(scene, right, 54, '', {
        size: 13,
        bold: true,
        color: confirm ? COLORS.bad : '#7a5208',
      }).setOrigin(1, 0.5);
      row.add([g, label]);

      let lastLabel = '';
      let lastColor = '';
      let lastFillW = -2;
      const tick = () => {
        const d = (latest().data as QbData | undefined) ?? data;
        const e = d.entry;
        const nextColor = d.confirm ? COLORS.bad : '#7a5208';
        if (nextColor !== lastColor) {
          lastColor = nextColor;
          label.setColor(nextColor);
        }
        let nextLabel = '';
        let nextFillW = -1;
        let len = 0;
        let end = 0;
        if (d.confirm) {
          nextLabel = 'دوس تاني للتأكيد (نص التكلفة)';
        } else if (e.status === 'in_progress' && e.completesAt && e.startedAt) {
          const left = e.completesAt - gameNow();
          const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, e.completesAt - e.startedAt)));
          nextLabel = `بيتبني · ${countdown(left)}`;
          if (nextLabel !== lastLabel) {
            lastLabel = nextLabel;
            setKitText(label, nextLabel);
            label.setScale(label.width > room ? room / label.width : 1);
            lastFillW = -2;
          }
          end = right - label.width - 8;
          len = Math.max(0, end - btnW - 18);
          nextFillW = len > 12 ? (f > 0 ? Math.round(len * f) : 0) : -1;
        } else {
          nextLabel = `في الطابور (${arDigits(e.queuePosition ?? 1)})`;
        }
        if (nextLabel !== lastLabel) {
          lastLabel = nextLabel;
          setKitText(label, nextLabel);
          label.setScale(label.width > room ? room / label.width : 1);
        }
        if (nextFillW !== lastFillW) {
          lastFillW = nextFillW;
          g.clear();
          if (nextFillW >= 0 && len > 12) {
            g.fillStyle(0x3a2210, 0.2).fillRoundedRect(end - len, 50, len, 8, 4);
            if (nextFillW > 0) g.fillStyle(0x2e6a3a, 1).fillRoundedRect(end - nextFillW, 50, nextFillW, 8, 4);
          }
        }
      };

      const btn = actionPill(
        scene,
        10,
        (h - 44) / 2,
        btnW,
        44,
        confirm ? 'أكيد، الغيه' : 'إلغاء',
        'red',
        scrolled,
        () => {
          const d = (latest().data as QbData | undefined) ?? data;
          if (!d.ui.busy) d.ui.onCancelBuild(d.entry);
        },
      );
      row.add(btn);
      parent.add(row);
      qbHandles.set(parent, { label, tick, btn });
      everySecond(scene, parent, tick);
    },
    patch: ({ parent, latest }) => {
      const h = qbHandles.get(parent);
      if (!h) return false;
      const d = (latest().data as QbData | undefined) ?? data;
      h.tick();
      patchActionPill(h.btn, d.confirm ? 'أكيد، الغيه' : 'إلغاء', 'red');
      return true;
    },
  };
}

type SGridData = { r: MapViewRegion; position: number; options: readonly RingOption[]; ui: RegionBuildUi };
type SGridCardHandle = {
  card: Phaser.GameObjects.Container;
  bg: Phaser.GameObjects.Rectangle;
  cost: Phaser.GameObjects.Container | null;
  btnBg: Phaser.GameObjects.Rectangle;
  bt: Phaser.GameObjects.Text;
  cw: number;
  off: boolean;
};
const sgridHandles = new WeakMap<Phaser.GameObjects.Container, SGridCardHandle[]>();

/** Two-column grid of all buildable slot buildings for an empty slot (zero pagination). */
function emptySlotGrid(
  r: MapViewRegion,
  position: number,
  options: readonly RingOption[],
  ui: RegionBuildUi,
): Block {
  const rows = Math.max(1, Math.ceil(options.length / 2));
  const cardH = 114;
  const gap = 8;
  const h = rows * cardH + (rows - 1) * gap;
  const data: SGridData = { r, position, options, ui };
  return {
    k: 'custom',
    h,
    sig: `sgrid:${r.id}:${position}:${ui.faction}:${options.map((o) => o.id).join()}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      ensureSiteTextures(scene);
      const cw = Math.floor((w - gap) / 2);
      const handles: SGridCardHandle[] = [];
      options.forEach((opt, idx) => {
        const col = idx % 2;
        const rowIdx = Math.floor(idx / 2);
        // RTL order: idx 0 top-right, idx 1 top-left.
        const cx = col === 0 ? w - cw : 0;
        const cy = rowIdx * (cardH + gap);
        const off = ui.busy || !!opt.blocked || !!opt.short?.length;
        const card = scene.add.container(cx, cy);
        const bg = scene.add
          .rectangle(cw / 2, cardH / 2, cw, cardH, WORLD.paper, 1)
          .setRounded(10)
          .setStrokeStyle(2, off ? 0x8a5a3a : WORLD.ink, 1);
        card.add(bg);
        if (off) card.setAlpha(0.76);

        if (opt.building) {
          const tex = slotBuildingKey(scene, opt.building, ui.color, ui.faction);
          if (scene.textures.exists(tex)) {
            const img = scene.add.image(cw - 24, 24, tex, isSlotProducer(opt.building) ? 0 : undefined);
            img.setScale(30 / Math.max(img.width, img.height));
            card.add(img);
          }
        }
        const name = kitText(scene, cw - 44, 17, opt.label, { size: 14, bold: true }).setOrigin(1, 0.5);
        if (name.width > cw - 52) name.setScale((cw - 52) / name.width);
        const role = kitText(scene, cw - 44, 34, opt.building ? SLOT_SHORT_ROLE[opt.building] : '', {
          size: 12,
          color: COLORS.inkSoft,
        }).setOrigin(1, 0.5);
        if (role.width > cw - 52) role.setScale((cw - 52) / role.width);
        card.add([name, role]);

        let cost: Phaser.GameObjects.Container | null = null;
        if (opt.cost) {
          const shortSet = new Set(opt.short?.map((s) => s.id) ?? []);
          cost = drawCostPips(scene, card, cw - 8, 56, opt.cost, shortSet, cw - 16);
        }

        const btnLabel = opt.durationMs ? `ابني (${shortTime(opt.durationMs)})` : 'ابني';
        const btnFill = off ? 0x6f685f : 0x2d748f;
        const btnBg = scene.add
          .rectangle(cw / 2, cardH - 22, cw - 14, 34, btnFill, 1)
          .setRounded(8)
          .setStrokeStyle(1.5, WORLD.ink, 1);
        const bt = kitText(scene, cw / 2, cardH - 22, btnLabel, {
          size: 12,
          bold: true,
          color: COLORS.cream,
          align: 'center',
        }).setOrigin(0.5);
        if (bt.width > cw - 22) bt.setScale((cw - 22) / bt.width);
        card.add([btnBg, bt]);

        const cardHandle: SGridCardHandle = { card, bg, cost, btnBg, bt, cw, off };
        const hit = scene.add.zone(0, 0, cw, cardH).setOrigin(0, 0).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => card.setAlpha(cardHandle.off ? 0.65 : 0.85));
        hit.on('pointerout', () => card.setAlpha(cardHandle.off ? 0.76 : 1));
        hit.on('pointerup', () => {
          card.setAlpha(cardHandle.off ? 0.76 : 1);
          const d = (latest().data as SGridData | undefined) ?? data;
          const curOpt = d.options[idx] ?? opt;
          if (scrolled() || d.ui.busy) return;
          const reason = offText(curOpt, d.ui.economy, gameNow());
          if (reason) d.ui.onExplain(reason);
          else d.ui.onOrder({ regionId: d.r.id, target: 'slot', position: d.position }, curOpt);
        });
        card.add(hit);
        parent.add(card);
        handles.push(cardHandle);
      });
      sgridHandles.set(parent, handles);
    },
    patch: ({ scene, parent, latest }) => {
      const handles = sgridHandles.get(parent);
      if (!handles) return false;
      const d = (latest().data as SGridData | undefined) ?? data;
      d.options.forEach((opt, idx) => {
        const ch = handles[idx];
        if (!ch) return;
        const off = d.ui.busy || !!opt.blocked || !!opt.short?.length;
        ch.off = off;
        ch.card.setAlpha(off ? 0.76 : 1);
        ch.bg.setStrokeStyle(2, off ? 0x8a5a3a : WORLD.ink, 1);
        ch.btnBg.setFillStyle(off ? 0x6f685f : 0x2d748f, 1);
        const btnLabel = opt.durationMs ? `ابني (${shortTime(opt.durationMs)})` : 'ابني';
        if (ch.bt.text !== btnLabel) {
          setKitText(ch.bt, btnLabel);
          ch.bt.setScale(ch.bt.width > ch.cw - 22 ? (ch.cw - 22) / ch.bt.width : 1);
        }
        if (opt.cost) {
          const shortSet = new Set(opt.short?.map((s) => s.id) ?? []);
          if (ch.cost && !patchCostPips(ch.cost, opt.cost, shortSet, ch.cw - 16)) {
            recycleKitTexts(scene, [ch.cost]);
            ch.cost.destroy();
            ch.cost = drawCostPips(scene, ch.card, ch.cw - 8, 56, opt.cost, shortSet, ch.cw - 16);
          }
        }
      });
      return true;
    },
  };
}

/** Height the "next level" line adds to a building row. */
const NEXT_LINE_H = 20;
const fitNextLevel = (t: Phaser.GameObjects.Text, w: number) => {
  const room = w - 58 - 12;
  t.setScale(t.width > room ? room / t.width : 1);
};
/** The "بعد الترقية" line under a building's current effect. */
function nextLevelText(
  scene: Phaser.Scene,
  row: Phaser.GameObjects.Container,
  w: number,
  y: number,
  text: string | null,
): Phaser.GameObjects.Text | null {
  if (!text) return null;
  const t = kitText(scene, w - 58, y, text, { size: 12, bold: true, color: COLORS.ink }).setOrigin(1, 0.5);
  fitNextLevel(t, w);
  row.add(t);
  return t;
}
function patchNextLevel(t: Phaser.GameObjects.Text | null, w: number, text: string | null) {
  if (!t || !text || t.text === text) return;
  setKitText(t, text);
  fitNextLevel(t, w);
}

type BuiltSlotData = {
  r: MapViewRegion;
  position: number;
  up: RingOption | null;
  ui: RegionBuildUi;
};
type BuiltSlotHandle = {
  row: Phaser.GameObjects.Container;
  upBtn: Phaser.GameObjects.Container | null;
  demoBtn: Phaser.GameObjects.Container | null;
  eff: Phaser.GameObjects.Text;
  next: Phaser.GameObjects.Text | null;
  cost: Phaser.GameObjects.Container | null;
  btnY: number;
  maxCostW: number;
  w: number;
};
const builtSlotHandles = new WeakMap<Phaser.GameObjects.Container, BuiltSlotHandle>();

/** Built slot card (or maxed), with direct "درّب" shortcut on barracks. */
function builtSlotRow(
  r: MapViewRegion,
  position: number,
  building: SlotBuilding,
  level: number,
  ui: RegionBuildUi,
): Block {
  const opts = ringOptions(r, { target: 'slot', position }, ui.economy, ui.now, ui.durationMultiplier ?? 1);
  const up = opts.find((o) => o.kind === 'upgrade') ?? null;
  const isBarracks = building === 'barracks';
  const nextText = (region: MapViewRegion) =>
    up ? nextLevelLine(region, { target: 'slot', position }) : null;
  const h = (up || isBarracks ? 106 : 66) + (nextText(r) ? NEXT_LINE_H : 0);
  const data: BuiltSlotData = { r, position, up, ui };
  const look = (d: BuiltSlotData) => {
    const confirm = d.ui.confirmCancel === demolishKey(d.r.id, d.position);
    const blocked = d.ui.busy || !!demolishBlock(d.r.id, building, d.ui);
    return {
      eff: confirm
        ? demolishWarning(building)
        : SLOT_EFFECT[building](level, d.r.slots?.[d.position]?.ratePerHour),
      effColor: confirm ? COLORS.bad : COLORS.inkSoft,
      label: confirm ? 'أكيد، اهدم' : 'اهدم',
      tone: (blocked ? 'grey' : confirm ? 'red' : 'quiet') as ActionTone,
    };
  };
  const demoW = 78;
  return {
    k: 'custom',
    h,
    sig: `bslot:${r.id}:${position}:${building}:${level}:${up ? 1 : 0}:${ui.onDemolish ? 1 : 0}:${ui.faction}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      ensureSiteTextures(scene);
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      const tex = slotBuildingKey(scene, building, ui.color, ui.faction);
      if (scene.textures.exists(tex)) {
        const img = scene.add.image(w - 30, 31, tex, isSlotProducer(building) ? 0 : undefined);
        img.setScale(38 / Math.max(img.width, img.height));
        row.add(img);
      }
      const tx = w - 58;
      const room = tx - 12 - (ui.onDemolish ? demoW + 8 : 0);
      const title = kitText(
        scene,
        tx,
        20,
        `${SLOT_BUILDING_DEFS[building].nameAr} · مستوى ${arDigits(level)}`,
        {
          size: 16,
          bold: true,
        },
      ).setOrigin(1, 0.5);
      if (title.width > room) title.setScale(room / title.width);
      const first = look(data);
      const eff = kitText(scene, tx, 40, first.eff, { size: 12, color: first.effColor }).setOrigin(1, 0.5);
      if (eff.width > room) eff.setScale(room / eff.width);
      row.add([title, eff]);
      const next = nextLevelText(scene, row, w, 63, nextText(r));

      let demoBtn: Phaser.GameObjects.Container | null = null;
      if (ui.onDemolish) {
        demoBtn = actionPill(scene, 10, 8, demoW, 44, first.label, first.tone, scrolled, () => {
          const d = (latest().data as BuiltSlotData | undefined) ?? data;
          if (d.ui.busy) return;
          const reason = demolishBlock(d.r.id, building, d.ui);
          if (reason) d.ui.onExplain(reason);
          else d.ui.onDemolish?.({ regionId: d.r.id, position: d.position, building });
        });
        row.add(demoBtn);
      }

      let upBtn: Phaser.GameObjects.Container | null = null;
      let cost: Phaser.GameObjects.Container | null = null;
      const btnY = h - 46;
      let maxCostW = 0;
      if (h >= 100) {
        let leftX = 10;
        if (isBarracks) {
          row.add(
            actionPill(scene, leftX, btnY, 72, 40, 'درّب', 'blue', scrolled, () => {
              ((latest().data as BuiltSlotData | undefined) ?? data).ui.onOpenTrain();
            }),
          );
          leftX += 78;
        }
        if (up) {
          const off = ui.busy || !!up.blocked || !!up.short?.length;
          const upW = isBarracks ? 100 : 124;
          const label = up.durationMs ? `رقّي (${shortTime(up.durationMs)})` : 'رقّي';
          upBtn = actionPill(scene, leftX, btnY, upW, 40, label, off ? 'grey' : 'blue', scrolled, () => {
            const d = (latest().data as BuiltSlotData | undefined) ?? data;
            if (d.ui.busy || !d.up) return;
            const reason = offText(d.up, d.ui.economy, gameNow());
            if (reason) d.ui.onExplain(reason);
            else d.ui.onOrder({ regionId: d.r.id, target: 'slot', position: d.position }, d.up);
          });
          row.add(upBtn);
          maxCostW = w - leftX - upW - 22;
          if (up.cost) {
            const shortSet = new Set(up.short?.map((s) => s.id) ?? []);
            cost = drawCostPips(scene, row, w - 12, btnY + 20, up.cost, shortSet, maxCostW);
          }
        } else {
          row.add(
            kitText(scene, w - 12, btnY + 20, 'أعلى مستوى ✓', {
              size: 13,
              bold: true,
              color: COLORS.good,
            }).setOrigin(1, 0.5),
          );
        }
      }
      parent.add(row);
      builtSlotHandles.set(parent, { row, upBtn, demoBtn, eff, next, cost, btnY, maxCostW, w });
    },
    patch: ({ scene, parent, latest }) => {
      const ch = builtSlotHandles.get(parent);
      if (!ch) return false;
      const d = (latest().data as BuiltSlotData | undefined) ?? data;
      const next = look(d);
      ch.eff.setColor(next.effColor);
      if (ch.eff.text !== next.eff) {
        setKitText(ch.eff, next.eff);
        const room = ch.w - 58 - 12 - (ch.demoBtn ? demoW + 8 : 0);
        ch.eff.setScale(ch.eff.width > room ? room / ch.eff.width : 1);
      }
      patchNextLevel(ch.next, ch.w, nextText(d.r));
      if (ch.demoBtn) patchActionPill(ch.demoBtn, next.label, next.tone);
      if (ch.upBtn && d.up) {
        const off = d.ui.busy || !!d.up.blocked || !!d.up.short?.length;
        const label = d.up.durationMs ? `رقّي (${shortTime(d.up.durationMs)})` : 'رقّي';
        patchActionPill(ch.upBtn, label, off ? 'grey' : 'blue');
        if (d.up.cost) {
          const shortSet = new Set(d.up.short?.map((s) => s.id) ?? []);
          if (ch.cost && !patchCostPips(ch.cost, d.up.cost, shortSet, ch.maxCostW)) {
            recycleKitTexts(scene, [ch.cost]);
            ch.cost.destroy();
            ch.cost = drawCostPips(scene, ch.row, ch.w - 12, ch.btnY + 20, d.up.cost, shortSet, ch.maxCostW);
          }
        }
      }
      return true;
    },
  };
}

/** Site CTA text: names the target level, or the missing resource when the button is greyed out. */
export function siteButtonLabel(o: RingOption, level: number): string {
  if (!o.blocked && o.short?.length) {
    return `ناقص ${o.short
      .slice(0, 2)
      .map((x) => STOCK_RESOURCE_NAMES[x.id])
      .join(' و')}`;
  }
  const base = o.kind === 'upgrade' ? `رقّي لمستوى ${arDigits(level + 1)}` : o.label;
  // Parentheses, not "·": in RTL Phaser text the level and the time digits ran together on the playtest screenshot.
  return o.durationMs ? `${base} (${shortTime(o.durationMs)})` : base;
}

type SiteRowData = {
  r: MapViewRegion;
  position: number;
  primary: RingOption | null;
  ui: RegionBuildUi;
};
type SiteRowHandle = {
  row: Phaser.GameObjects.Container;
  btn: Phaser.GameObjects.Container | null;
  sub: Phaser.GameObjects.Text;
  next: Phaser.GameObjects.Text | null;
  cost: Phaser.GameObjects.Container | null;
  btnY: number;
  btnW: number;
  w: number;
};
const siteRowHandles = new WeakMap<Phaser.GameObjects.Container, SiteRowHandle>();

/** One resource site row: stars, hourly output, cost pips, and 1-tap build/upgrade CTA. */
function siteRowBlock(r: MapViewRegion, position: number, ui: RegionBuildUi): Block | null {
  const site = r.sites?.[position];
  if (!site) return null;
  const def = SITE_BUILDINGS[site.kind];
  const entry = siteEntry(ui.economy, r.id, position);
  if (entry) {
    return queuedBuildRow(entry, def.nameAr, SITE_ICON[site.kind].key, ui);
  }
  const level = site.level ?? 0;
  const opts = ringOptions(r, { target: 'site', position }, ui.economy, ui.now, ui.durationMultiplier ?? 1);
  const primary = opts.find((o) => o.kind === 'build' || o.kind === 'upgrade') ?? null;
  const nextText = (region: MapViewRegion) =>
    primary ? nextLevelLine(region, { target: 'site', position }) : null;
  const nowText = (region: MapViewRegion) =>
    level > 0
      ? `+${arDigits(Math.round(region.sites?.[position]?.ratePerHour ?? 0))} في الساعة`
      : 'لسه متبناش — مابيطلعش إنتاج';
  const h = (primary ? 98 : 66) + (nextText(r) ? NEXT_LINE_H : 0);
  const data: SiteRowData = { r, position, primary, ui };
  return {
    k: 'custom',
    h,
    sig: `site:${r.id}:${position}:${level}:${primary?.id ?? 'max'}`,
    data,
    draw: ({ scene, parent, w, scrolled, latest }) => {
      ensureSiteTextures(scene);
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      const ic = SITE_ICON[site.kind];
      if (scene.textures.exists(ic.key)) {
        const img = scene.add.image(w - 30, 32, ic.key, ic.frame ?? 0);
        img.setScale((36 / Math.max(img.width, img.height)) * (site.kind === 'forest' ? 1.25 : 1));
        row.add(img);
      }
      const tx = w - 58;
      // Stars on the left side of the top line (RTL end).
      for (let st = 0; st < 3; st++) {
        row.add(
          scene.add
            .image(18 + (2 - st) * 18, 20, st < site.stars ? STAR_KEY : STAR_EMPTY_KEY)
            .setDisplaySize(16, 16),
        );
      }
      row.add(
        kitText(scene, 44, 35, 'غنى الأرض', { size: 12, color: COLORS.inkSoft, align: 'center' }).setOrigin(
          0.5,
        ),
      );
      const titleText = level > 0 ? `${def.nameAr} · مستوى ${arDigits(level)}` : def.nameAr;
      const title = kitText(scene, tx, 20, titleText, { size: 15, bold: true }).setOrigin(1, 0.5);
      if (title.width > tx - 72) title.setScale((tx - 72) / title.width);
      const sub = kitText(scene, tx, 40, nowText(r), {
        size: 12,
        color: level > 0 ? COLORS.good : COLORS.inkSoft,
        bold: level > 0,
      }).setOrigin(1, 0.5);
      row.add([title, sub]);
      const next = nextLevelText(scene, row, w, 61, nextText(r));

      let btn: Phaser.GameObjects.Container | null = null;
      let cost: Phaser.GameObjects.Container | null = null;
      const btnY = h - 46;
      const btnW = 150;
      if (primary) {
        const off = ui.busy || !!primary.blocked || !!primary.short?.length;
        const label = siteButtonLabel(primary, level);
        btn = actionPill(scene, 10, btnY, btnW, 40, label, off ? 'grey' : 'blue', scrolled, () => {
          const d = (latest().data as SiteRowData | undefined) ?? data;
          if (d.ui.busy || !d.primary) return;
          const reason = offText(d.primary, d.ui.economy, gameNow());
          if (reason) d.ui.onExplain(reason);
          else d.ui.onOrder({ regionId: d.r.id, target: 'site', position: d.position }, d.primary);
        });
        row.add(btn);
        if (primary.cost) {
          const shortSet = new Set(primary.short?.map((s) => s.id) ?? []);
          cost = drawCostPips(scene, row, w - 12, btnY + 20, primary.cost, shortSet, w - btnW - 30);
        }
      }
      parent.add(row);
      siteRowHandles.set(parent, { row, btn, sub, next, cost, btnY, btnW, w });
    },
    patch: ({ scene, parent, latest }) => {
      const ch = siteRowHandles.get(parent);
      if (!ch) return false;
      const d = (latest().data as SiteRowData | undefined) ?? data;
      // The rate can change at the same level: a cut road, a decree, land that calms down.
      if (ch.sub.text !== nowText(d.r)) setKitText(ch.sub, nowText(d.r));
      patchNextLevel(ch.next, ch.w, nextText(d.r));
      if (ch.btn && d.primary) {
        const off = d.ui.busy || !!d.primary.blocked || !!d.primary.short?.length;
        const label = siteButtonLabel(d.primary, d.r.sites?.[d.position]?.level ?? 0);
        patchActionPill(ch.btn, label, off ? 'grey' : 'blue');
        if (d.primary.cost) {
          const shortSet = new Set(d.primary.short?.map((s) => s.id) ?? []);
          if (ch.cost && !patchCostPips(ch.cost, d.primary.cost, shortSet, ch.w - ch.btnW - 30)) {
            recycleKitTexts(scene, [ch.cost]);
            ch.cost.destroy();
            ch.cost = drawCostPips(
              scene,
              ch.row,
              ch.w - 12,
              ch.btnY + 20,
              d.primary.cost,
              shortSet,
              ch.w - ch.btnW - 30,
            );
          }
        }
      }
      return true;
    },
  };
}

/** Never a lone zero: beside Arabic letters the zero reads as a dot. */
const buildersText = (who: string, lane: { active: number; maxActive: number }) => {
  const free = lane.maxActive - lane.active;
  return free <= 0
    ? `كل ${who} شغالين`
    : free >= lane.maxActive
      ? `كل ${who} فاضيين`
      : `بنّايين فاضيين ${arDigits(free)} من ${arDigits(lane.maxActive)}`;
};

/** Tab 1 ("الأرض والبناء"): slot buildings (top, with 2×2 empty-slot grid) + resource sites. */
export function buildTabBlocks(r: MapViewRegion, ui: RegionBuildUi): Block[] {
  const lanes = ui.economy.lanes;
  const landChip =
    r.terrain && r.richness
      ? `${TERRAIN_NAME[r.terrain]} · ${RICHNESS_NAME[r.richness]}`
      : r.terrain
        ? TERRAIN_NAME[r.terrain]
        : r.richness
          ? `أرض ${RICHNESS_NAME[r.richness]}`
          : null;
  const infoChips: { label: string }[] = [
    ...(landChip ? [{ label: landChip }] : []),
    { label: buildersText('البنّايين', lanes.main) },
    ...(r.isCapital
      ? [{ label: lanes.capital.active < lanes.capital.maxActive ? 'بنّا العاصمة فاضي' : 'بنّا العاصمة شغال' }]
      : []),
  ];

  const blocks: Block[] = [{ k: 'chips', items: infoChips }];
  if (r.economy && !r.economy.supplied) {
    if (seasonWarRules())
      blocks.push(dangerChip('محاصر: الطريق للعاصمة مقطوع'), {
        k: 'text',
        text: 'مفيش جنود بيوصلوا له من باقي المملكة، والتدريب أبطأ مرتين، وبيطلّع نص إنتاجه. رجّع الطريق وهيرجع زي ما كان.',
        tone: 'muted',
        size: 14,
      });
    else blocks.push(dangerChip('مقطوع عن العاصمة، بيطلّع نص إنتاجه'));
  }
  const calmAt = r.stabilizingUntil;
  if (calmAt && calmAt > ui.now) {
    blocks.push(timerChip(`settle:${r.id}:${calmAt}`, () => settleCardText(calmAt - gameNow())));
  }

  // Section 1: Slot buildings (barracks, fort, watchtower, storehouse)
  const slots = r.slots ?? [];
  if (slots.length > 0) {
    blocks.push({ k: 'heading', text: 'مباني الإقليم' });
    slots.forEach((slot, position) => {
      const entry = slotEntry(ui.economy, r.id, position);
      if (entry) {
        const b = entry.building as SlotBuilding;
        blocks.push(queuedBuildRow(entry, SLOT_BUILDING_DEFS[b]?.nameAr ?? 'مبنى', b, ui));
        return;
      }
      if (slot.building) {
        blocks.push(builtSlotRow(r, position, slot.building as SlotBuilding, slot.level, ui));
        return;
      }
      const opts = ringOptions(
        r,
        { target: 'slot', position },
        ui.economy,
        ui.now,
        ui.durationMultiplier ?? 1,
      ).filter((o) => o.kind === 'build');
      if (!opts.length) {
        blocks.push({
          k: 'row',
          title: `خانة ${arDigits(position + 1)}`,
          subtitle: 'كل أنواع المباني اتبنت هنا بالفعل',
          h: 56,
        });
        return;
      }
      const expanded = ui.expandedSlot === position;
      blocks.push({
        k: 'row',
        title: `خانة فاضية ${arDigits(position + 1)}`,
        subtitle:
          ui.suggestedSlot === position
            ? expanded
              ? 'اختار ثكنة عشان تبدأ جيشك'
              : 'دوس هنا وابني أول ثكنة'
            : expanded
              ? 'اختار المبنى اللي عايز تبنيه'
              : 'دوس واختار مبنى أو مزرعة أو منجم',
        value: expanded ? '⌄' : '+ ابني',
        h: 60,
        onTap: () => ui.onExpandSlot(expanded ? null : position),
      });
      if (expanded) {
        blocks.push(emptySlotGrid(r, position, opts, ui));
      }
    });
  }

  // Section 2: Resource sites
  const sites = r.sites ?? [];
  blocks.push({ k: 'heading', text: 'مواقع الموارد' });
  if (sites.length) {
    blocks.push({
      k: 'text',
      text: 'النجوم = غنى الأرض وثابتة · المستوى = مبناك وبيترقّى',
      tone: 'muted',
      size: 12,
    });
  }
  if (!sites.length) {
    blocks.push({ k: 'text', text: 'مفيش مواقع موارد هنا.', tone: 'muted', size: 14 });
  } else {
    sites.forEach((_, position) => {
      const b = siteRowBlock(r, position, ui);
      if (b) blocks.push(b);
    });
  }

  return blocks;
}
