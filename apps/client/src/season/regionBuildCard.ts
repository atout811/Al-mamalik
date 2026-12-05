/**
 * Unified Region Sheet — Tab 1 ("الأرض والبناء") & 3-tab header bar.
 * Slot buildings sit at the top with a 2×2 empty-slot picker (zero pagination), followed by resource sites
 * with 1-tap build/upgrade buttons and live queue progress.
 */
import type Phaser from 'phaser';
import {
  SITE_BUILDINGS,
  SLOT_BUILDING_DEFS,
  STOCK_RESOURCES,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SlotBuilding,
  type StockCost,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, kitText, Patch, setKitText, WORLD } from '../ui/kit/index.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { buildingTexture, type Faction, type TsBuilding } from '../ui/tsAssets.ts';
import {
  offText,
  ringOptions,
  shortTime,
  SLOT_EFFECT,
  type BuildTarget,
  type RingOption,
} from './buildRing.ts';
import { SLOT_SHORT_ROLE } from './buildTray.ts';
import { dangerChip, everySecond, resourceIcon } from './buildUi.ts';
import { countdown, num, siteEntry, slotEntry } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import {
  ensureSiteTextures,
  RICHNESS_NAME,
  SITE_ICON,
  STAR_EMPTY_KEY,
  STAR_KEY,
  TERRAIN_NAME,
} from './siteArt.ts';

export type RegionTab = 'build' | 'train' | 'army';

export type RegionBuildUi = {
  economy: KingdomEconomyView;
  durationMultiplier?: number;
  faction: Faction;
  now: number;
  busy: boolean;
  expandedSlot: number | null;
  confirmCancel: string | null;
  onExpandSlot: (pos: number | null) => void;
  onOrder: (t: BuildTarget, o: RingOption) => void;
  onCancelBuild: (entry: BuildQueueEntryView) => void;
  onExplain: (text: string) => void;
  onOpenTrain: () => void;
};

export const SLOT_ART: Record<SlotBuilding, TsBuilding> = {
  barracks: 'barracks',
  fort: 'castle',
  watchtower: 'tower',
  storehouse: 'house1',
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

/** Pinned 3-tab segmented bar (`topBar` block) in RTL order: الأرض والبناء · التدريب · الجيش. */
export function regionTabsBar(opts: {
  tab: RegionTab;
  onTab: (t: RegionTab) => void;
  buildBadge?: number;
  trainBadge?: number;
  armyCount?: number;
}): Block {
  const { tab, onTab, buildBadge = 0, trainBadge = 0, armyCount = 0 } = opts;
  return {
    k: 'custom',
    h: 46,
    sig: `rtabs:${tab}:${buildBadge}:${trainBadge}:${armyCount}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const rects = regionTabsGeometry(w);
      rects.forEach((rect, i) => {
        const item = TAB_ITEMS[i];
        if (!item) return;
        const active = item.id === tab;
        const count = item.id === 'build' ? buildBadge : item.id === 'train' ? trainBadge : armyCount;
        const label = count > 0 ? `${item.label} (${arDigits(count)})` : item.label;
        const g = scene.add.graphics();
        g.fillStyle(active ? 0x2d748f : 0xe8dcc0, 1).fillRoundedRect(rect.x, rect.y, rect.w, rect.h, 10);
        g.lineStyle(2.5, active ? 0x1a485a : 0x8a6a3b, 1).strokeRoundedRect(
          rect.x,
          rect.y,
          rect.w,
          rect.h,
          10,
        );
        const t = kitText(scene, rect.x + rect.w / 2, rect.y + rect.h / 2, label, {
          size: 13,
          bold: true,
          color: active ? COLORS.cream : COLORS.ink,
          align: 'center',
        }).setOrigin(0.5);
        if (t.width > rect.w - 10) t.setScale((rect.w - 10) / t.width);
        const zone = scene.add
          .zone(rect.x, rect.y, rect.w, 46)
          .setOrigin(0, 0)
          .setInteractive({ useHandCursor: true });
        zone.on('pointerdown', () => g.setAlpha(0.82));
        zone.on('pointerout', () => g.setAlpha(1));
        zone.on('pointerup', () => {
          g.setAlpha(1);
          if (!scrolled()) onTab(item.id);
        });
        parent.add([g, t, zone]);
      });
    },
  };
}

/** Compact single-row cost pips drawn RTL from `right`. */
function drawCostPips(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  right: number,
  y: number,
  cost: StockCost,
  shortIds: ReadonlySet<string>,
  maxW: number,
) {
  const c = scene.add.container(right, y);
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
    x -= 18 + txt.width + 8;
  }
  const used = Math.max(1, -x - 8);
  if (used > maxW) c.setScale(Math.max(0.76, maxW / used));
  parent.add(c);
}

/** Compact pill action button (`>= 44 px` tall when standalone). */
function actionPill(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  tone: 'blue' | 'red' | 'grey' | 'good',
  scrolled: () => boolean,
  onTap: () => void,
): Phaser.GameObjects.Container {
  const fill = tone === 'red' ? 0x8a2a20 : tone === 'good' ? 0x2e6a3a : tone === 'grey' ? 0x6f685f : 0x2d748f;
  const c = scene.add.container(x, y);
  const bg = scene.add
    .rectangle(w / 2, h / 2, w, h, fill, 1)
    .setRounded(9)
    .setStrokeStyle(2, WORLD.ink, 1);
  const t = kitText(scene, w / 2, h / 2, label, {
    size: 13,
    bold: true,
    color: COLORS.cream,
    align: 'center',
  }).setOrigin(0.5);
  if (t.width > w - 10) t.setScale((w - 10) / t.width);
  const zone = scene.add.zone(0, 0, w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  zone.on('pointerdown', () => c.setAlpha(0.8));
  zone.on('pointerout', () => c.setAlpha(1));
  zone.on('pointerup', () => {
    c.setAlpha(1);
    if (!scrolled()) onTap();
  });
  c.add([bg, t, zone]);
  return c;
}

/** Live queue row for a site or slot currently building/queued. */
function queuedBuildRow(entry: BuildQueueEntryView, title: string, artKey: string, ui: RegionBuildUi): Block {
  const h = 76;
  const confirm = ui.confirmCancel === entry.id;
  return {
    k: 'custom',
    h,
    sig: `qb:${entry.id}:${entry.status}:${entry.completesAt}:${confirm}:${ui.busy}`,
    draw: ({ scene, parent, w, scrolled }) => {
      ensureSiteTextures(scene);
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      const rim = scene.add.graphics();
      rim.lineStyle(2.5, 0xc28a1a, 1).strokeRoundedRect(3, 3, w - 6, h - 6, 8);
      row.add(rim);
      if (scene.textures.exists(artKey)) {
        const img = scene.add.image(w - 30, 36, artKey, 0);
        img.setScale(38 / Math.max(img.width, img.height));
        row.add(img);
      }
      const btnW = 104;
      const right = w - 58;
      const room = right - btnW - 14;
      const head = kitText(scene, right, 22, `${title} · م ${arDigits(entry.targetLevel)}`, {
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

      everySecond(scene, label, () => {
        g.clear();
        if (confirm) setKitText(label, 'دوس تاني للتأكيد (نص التكلفة)');
        else if (entry.status === 'in_progress' && entry.completesAt && entry.startedAt) {
          const left = entry.completesAt - gameNow();
          const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, entry.completesAt - entry.startedAt)));
          setKitText(label, `بيتبني · ${countdown(left)}`);
          const end = right - label.width - 8;
          const len = Math.max(0, end - btnW - 18);
          if (len > 12) {
            g.fillStyle(0x3a2210, 0.2).fillRoundedRect(end - len, 50, len, 8, 4);
            if (f > 0) g.fillStyle(0x2e6a3a, 1).fillRoundedRect(end - len * f, 50, len * f, 8, 4);
          }
        } else {
          setKitText(label, `في الطابور (${arDigits(entry.queuePosition ?? 1)})`);
        }
        if (label.width > room) label.setScale(room / label.width);
      });

      row.add(
        actionPill(
          scene,
          10,
          (h - 44) / 2,
          btnW,
          44,
          confirm ? 'أكيد، الغيه' : 'إلغاء',
          'red',
          scrolled,
          () => {
            if (!ui.busy) ui.onCancelBuild(entry);
          },
        ),
      );
      parent.add(row);
    },
  };
}

/** 2×2 grid of all buildable slot buildings for an empty slot (zero pagination). */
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
  return {
    k: 'custom',
    h,
    sig: `sgrid:${r.id}:${position}:${ui.faction}:${ui.busy}:${options
      .map((o) => `${o.id}:${o.short?.length ?? 0}:${o.blocked ?? ''}`)
      .join()}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const cw = Math.floor((w - gap) / 2);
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
          const tex = buildingTexture(ui.faction, SLOT_ART[opt.building]);
          if (scene.textures.exists(tex)) {
            const img = scene.add.image(cw - 24, 24, tex);
            img.setScale(30 / Math.max(img.width, img.height));
            card.add(img);
          }
        }
        const name = kitText(scene, cw - 44, 17, opt.label, { size: 14, bold: true }).setOrigin(1, 0.5);
        if (name.width > cw - 52) name.setScale((cw - 52) / name.width);
        const role = kitText(scene, cw - 44, 34, opt.building ? SLOT_SHORT_ROLE[opt.building] : '', {
          size: 11,
          color: COLORS.inkSoft,
        }).setOrigin(1, 0.5);
        if (role.width > cw - 52) role.setScale((cw - 52) / role.width);
        card.add([name, role]);

        if (opt.cost) {
          const shortSet = new Set(opt.short?.map((s) => s.id) ?? []);
          drawCostPips(scene, card, cw - 8, 56, opt.cost, shortSet, cw - 16);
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

        const hit = scene.add.zone(0, 0, cw, cardH).setOrigin(0, 0).setInteractive({ useHandCursor: true });
        hit.on('pointerdown', () => card.setAlpha(off ? 0.65 : 0.85));
        hit.on('pointerout', () => card.setAlpha(off ? 0.76 : 1));
        hit.on('pointerup', () => {
          card.setAlpha(off ? 0.76 : 1);
          if (scrolled() || ui.busy) return;
          const reason = offText(opt);
          if (reason) ui.onExplain(reason);
          else ui.onOrder({ regionId: r.id, target: 'slot', position }, opt);
        });
        card.add(hit);
        parent.add(card);
      });
    },
  };
}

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
  const h = up || isBarracks ? 102 : 66;
  return {
    k: 'custom',
    h,
    sig: `bslot:${r.id}:${position}:${building}:${level}:${up?.blocked ?? ''}:${up?.short?.length ?? 0}:${ui.busy}:${ui.faction}`,
    draw: ({ scene, parent, w, scrolled }) => {
      const row = scene.add.container(0, 0, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
      const tex = buildingTexture(ui.faction, SLOT_ART[building]);
      if (scene.textures.exists(tex)) {
        const img = scene.add.image(w - 30, 31, tex);
        img.setScale(38 / Math.max(img.width, img.height));
        row.add(img);
      }
      const tx = w - 58;
      const room = tx - 12;
      const title = kitText(scene, tx, 20, `${SLOT_BUILDING_DEFS[building].nameAr} · م ${arDigits(level)}`, {
        size: 16,
        bold: true,
      }).setOrigin(1, 0.5);
      if (title.width > room) title.setScale(room / title.width);
      const eff = kitText(scene, tx, 40, SLOT_EFFECT[building](level), {
        size: 12,
        color: COLORS.inkSoft,
      }).setOrigin(1, 0.5);
      if (eff.width > room) eff.setScale(room / eff.width);
      row.add([title, eff]);

      if (h >= 100) {
        const btnY = h - 46;
        let leftX = 10;
        if (isBarracks) {
          row.add(actionPill(scene, leftX, btnY, 72, 40, 'درّب', 'blue', scrolled, ui.onOpenTrain));
          leftX += 78;
        }
        if (up) {
          const off = ui.busy || !!up.blocked || !!up.short?.length;
          const upW = isBarracks ? 100 : 124;
          const label = up.durationMs ? `رقّي (${shortTime(up.durationMs)})` : 'رقّي';
          row.add(
            actionPill(scene, leftX, btnY, upW, 40, label, off ? 'grey' : 'blue', scrolled, () => {
              if (ui.busy) return;
              const reason = offText(up);
              if (reason) ui.onExplain(reason);
              else ui.onOrder({ regionId: r.id, target: 'slot', position }, up);
            }),
          );
          if (up.cost) {
            const shortSet = new Set(up.short?.map((s) => s.id) ?? []);
            drawCostPips(scene, row, w - 12, btnY + 20, up.cost, shortSet, w - leftX - upW - 22);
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
    },
  };
}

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
  const h = primary ? 98 : 66;
  return {
    k: 'custom',
    h,
    sig: `site:${r.id}:${position}:${level}:${primary?.id ?? 'max'}:${primary?.blocked ?? ''}:${primary?.short?.length ?? 0}:${ui.busy}`,
    draw: ({ scene, parent, w, scrolled }) => {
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
      const titleText = level > 0 ? `${def.nameAr} · م ${arDigits(level)}` : def.nameAr;
      const title = kitText(scene, tx, 20, titleText, { size: 15, bold: true }).setOrigin(1, 0.5);
      if (title.width > tx - 72) title.setScale((tx - 72) / title.width);
      const rateStr =
        level > 0
          ? `+${arDigits(Math.round(site.ratePerHour ?? 0))} في الساعة`
          : 'لسه متبناش — مابيطلعش إنتاج';
      const sub = kitText(scene, tx, 40, rateStr, {
        size: 12,
        color: level > 0 ? COLORS.good : COLORS.inkSoft,
        bold: level > 0,
      }).setOrigin(1, 0.5);
      row.add([title, sub]);

      if (primary) {
        const btnY = h - 46;
        const btnW = 122;
        const off = ui.busy || !!primary.blocked || !!primary.short?.length;
        const label = primary.durationMs
          ? `${primary.label} (${shortTime(primary.durationMs)})`
          : primary.label;
        row.add(
          actionPill(scene, 10, btnY, btnW, 40, label, off ? 'grey' : 'blue', scrolled, () => {
            if (ui.busy) return;
            const reason = offText(primary);
            if (reason) ui.onExplain(reason);
            else ui.onOrder({ regionId: r.id, target: 'site', position }, primary);
          }),
        );
        if (primary.cost) {
          const shortSet = new Set(primary.short?.map((s) => s.id) ?? []);
          drawCostPips(scene, row, w - 12, btnY + 20, primary.cost, shortSet, w - btnW - 30);
        }
      }
      parent.add(row);
    },
  };
}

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
    { label: `عمّال ${arDigits(lanes.main.active)}/${arDigits(lanes.main.maxActive)}` },
    ...(r.isCapital
      ? [{ label: `العاصمة ${arDigits(lanes.capital.active)}/${arDigits(lanes.capital.maxActive)}` }]
      : []),
  ];

  const blocks: Block[] = [{ k: 'chips', items: infoChips }];
  if (r.economy && !r.economy.supplied) {
    blocks.push(dangerChip('مقطوع عن العاصمة، بيطلّع نص إنتاجه'));
  }

  // Section 1: Slot buildings (barracks, fort, watchtower, storehouse)
  const slots = r.slots ?? [];
  if (slots.length > 0) {
    blocks.push({ k: 'heading', text: 'مباني الإقليم' });
    slots.forEach((slot, position) => {
      const entry = slotEntry(ui.economy, r.id, position);
      if (entry) {
        const b = entry.building as SlotBuilding;
        blocks.push(
          queuedBuildRow(
            entry,
            SLOT_BUILDING_DEFS[b]?.nameAr ?? 'مبنى',
            buildingTexture(ui.faction, SLOT_ART[b] ?? 'house1'),
            ui,
          ),
        );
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
        subtitle: expanded ? 'اختار المبنى اللي عايز تبنيه' : 'دوس لبناء ثكنة أو سور أو برج أو مخزن',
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
