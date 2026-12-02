/**
 * The build part of your own region's card (step 4): site rows, slot rows with the slot-building picker, and
 * the kingdom's build queue with live timers and cancel. Rows are drawn with the kit (Card row on paper,
 * Big Blue/Red Button at half scale); every tap answers at once (pressed frame, then a toast or a new row state).
 */
import type Phaser from 'phaser';
import {
  BUILD_LANES,
  SITE_BUILDINGS,
  SLOT_BUILDING_DEFS,
  STOCK_RESOURCE_NAMES,
  maxBatch,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type MapViewRegion,
  type SeasonMapView,
  type SlotBuilding,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, Patch, kitText, setKitText } from '../ui/kit/index.ts';
import { buildingTexture, type Faction } from '../ui/tsAssets.ts';
import type { Block, CustomCtx } from '../ui/panel/blocks.ts';
import { gameNow } from './gameClock.ts';
import { costLine, everySecond, ROW_BTN_H, rowButton } from './buildUi.ts';
import {
  countdown,
  durationText,
  entryName,
  num,
  shortText,
  siteAction,
  siteEntry,
  SLOT_CHOICES,
  slotAction,
  slotEntry,
  type Action,
} from './economyView.ts';
import { SITE_ICON, SITE_NAME, STAR_EMPTY_KEY, STAR_KEY, ensureSiteTextures } from './siteArt.ts';

export type BuildUi = {
  economy: KingdomEconomyView;
  durationMultiplier?: number;
  faction: Faction;
  /** Empty slot whose building picker is open. */
  openSlot: number | null;
  /** Queue entry waiting for a second tap to cancel (it has started: only half comes back). */
  confirmCancel: string | null;
  /** A command is on its way: every action is off until it answers. */
  busy: boolean;
  onSite: (position: number, a: Extract<Action, { ok: true }>) => void;
  onSlot: (position: number, a: Extract<Action, { ok: true }>) => void;
  onOpenSlot: (position: number | null) => void;
  onCancel: (entry: BuildQueueEntryView) => void;
  /** Explain an action that is off (a toast). */
  onExplain: (text: string) => void;
};

/** Two text lines (to y≈56), then the 48 px button row with an 8 px margin: nothing overlaps or clips. */
const ROW_H = 120;
const EMPTY_ROW_H = 64;
const ROW_GAP = 8;
const BTN_W = 112;
const Q_ROW_H = 76;

const SLOT_ART: Record<SlotBuilding, 'barracks' | 'castle' | 'tower' | 'house1'> = {
  barracks: 'barracks',
  fort: 'castle',
  watchtower: 'tower',
  storehouse: 'house1',
};

/** What each slot building does in this loop, in a few words. */
const SLOT_EFFECT: Record<SlotBuilding, (level: number) => string> = {
  barracks: (l) => `بتدرّب جنود: دفعة لحد ${arDigits(maxBatch(l))}`,
  fort: (l) => `سور مستوى ${arDigits(l)} للدفاع`,
  watchtower: () => 'لسه مالوش أثر في الموسم ده',
  storehouse: (l) => `المخزن يشيل ${arDigits(2 * l)} ساعة زيادة`,
};

/** Short time for a button: "3 د", "1 س", "2 س 30 د". */
function shortTime(ms: number): string {
  const min = Math.max(1, Math.round(ms / 60_000));
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h === 0) return `${arDigits(m)} د`;
  return m ? `${arDigits(h)} س ${arDigits(m)} د` : `${arDigits(h)} س`;
}

function fitImage(img: Phaser.GameObjects.Image, box: number) {
  img.setScale(box / Math.max(img.width, img.height));
  return img;
}

function stars(
  scene: Phaser.Scene,
  parent: Phaser.GameObjects.Container,
  right: number,
  y: number,
  n: number,
) {
  for (let k = 0; k < 3; k++)
    parent.add(
      scene.add.image(right - 8 - k * 17, y, k < n ? STAR_KEY : STAR_EMPTY_KEY).setDisplaySize(16, 16),
    );
}

/** Third line of a row: the action button with its cost, or the order's state while it is queued. */
function actionLine(
  ctx: CustomCtx,
  row: Phaser.GameObjects.Container,
  y: number,
  ui: BuildUi,
  a: Action,
  entry: BuildQueueEntryView | null,
  go: (a: Extract<Action, { ok: true }>) => void,
) {
  const { scene, w } = ctx;
  if (entry) {
    const t = kitText(scene, w - 14, y + ROW_BTN_H / 2, '', { size: 14, bold: true, color: '#7a5208' });
    t.setOrigin(1, 0.5);
    row.add(t);
    everySecond(scene, t, () => {
      setKitText(
        t,
        entry.status === 'in_progress' && entry.completesAt
          ? `بيتبني لمستوى ${arDigits(entry.targetLevel)}، باقي ${countdown(entry.completesAt - gameNow())}`
          : `مستني في الطابور (${arDigits(entry.queuePosition ?? 1)})، ${durationText(entry.durationMs)}`,
      );
    });
    return;
  }
  if (!a.ok) {
    const text =
      a.reason === 'max'
        ? 'وصل لأعلى مستوى'
        : a.reason === 'queue_full'
          ? 'الطابور مليان: استنى لما حاجة تخلص'
          : a.reason === 'taken'
            ? 'فيه واحد منه في الإقليم ده'
            : 'مش متاح دلوقتي';
    row.add(
      kitText(scene, w - 14, y + ROW_BTN_H / 2, text, {
        size: 14,
        bold: true,
        color: COLORS.inkSoft,
      }).setOrigin(1, 0.5),
    );
    return;
  }
  const short = new Set(a.short.map((s) => s.id));
  const off = ui.busy || a.short.length > 0;
  const verb = a.command === 'upgrade' ? 'رقّي' : 'ابني';
  row.add(
    rowButton(scene, {
      x: 10,
      y,
      w: BTN_W,
      label: `${verb} ${shortTime(a.durationMs * (ui.durationMultiplier ?? 1))}`,
      dim: off,
      scrolled: ctx.scrolled,
      onTap: () => {
        if (ui.busy) return;
        if (a.short.length) ui.onExplain(shortText(a.short));
        else go(a);
      },
    }),
  );
  row.add(costLine(scene, w - 14, y + ROW_BTN_H / 2, a.cost, short, w - 14 - BTN_W - 22));
}

function rowFrame(scene: Phaser.Scene, y: number, w: number, h: number, warm: boolean) {
  const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, h, 0.5)]);
  // Empty or actionable rows use a warm highlight (visual-language: Card row).
  if (warm) row.add(scene.add.rectangle(6, 6, w - 12, h - 12, 0xffd54a, 0.14).setOrigin(0, 0));
  return row;
}

export function siteRows(r: MapViewRegion, ui: BuildUi, now: number): Block {
  const sites = r.sites ?? [];
  const actions = sites.map((_, i) => siteAction(r, i, ui.economy, now));
  const entries = sites.map((_, i) => siteEntry(ui.economy, r.id, i));
  const sig = `bsites:${r.id}:${JSON.stringify(sites)}:${ui.busy}:${ui.durationMultiplier}:${JSON.stringify(
    actions.map((a) => (a.ok ? [a.command, a.targetLevel, a.short.map((s) => s.id)] : a.reason)),
  )}:${entries.map((e) => (e ? `${e.id}:${e.status}:${e.completesAt}:${e.queuePosition}` : '-')).join()}`;
  return {
    k: 'custom',
    h: sites.length ? sites.length * (ROW_H + ROW_GAP) - ROW_GAP : 40,
    sig,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      ensureSiteTextures(scene);
      if (!sites.length) {
        parent.add(
          kitText(scene, w - 4, 20, 'مفيش مواقع في الإقليم ده', {
            size: 15,
            color: COLORS.inkSoft,
          }).setOrigin(1, 0.5),
        );
        return;
      }
      sites.forEach((s, i) => {
        const level = s.level ?? 0;
        const def = SITE_BUILDINGS[s.kind];
        const row = rowFrame(scene, i * (ROW_H + ROW_GAP), w, ROW_H, level === 0 && !entries[i]);
        const icon = SITE_ICON[s.kind];
        if (scene.textures.exists(icon.key)) {
          const img = scene.add.image(w - 30, 30, icon.key, icon.frame ?? 0);
          fitImage(img, s.kind === 'forest' ? 46 : 36);
          row.add(img);
        }
        const name = kitText(scene, w - 60, 22, SITE_NAME[s.kind], { size: 16, bold: true }).setOrigin(
          1,
          0.5,
        );
        row.add(name);
        stars(scene, row, w - 60 - name.width - 6, 22, s.stars);
        const res = STOCK_RESOURCE_NAMES[def.resource];
        const what =
          level > 0
            ? `${def.nameAr} مستوى ${arDigits(level)}، +${num(s.ratePerHour ?? 0)} ${res} في الساعة`
            : `مفيش ${def.nameAr} لسه، مبيطلعش ${res}`;
        const line2 = kitText(scene, w - 60, 46, what, {
          size: 14,
          bold: level > 0,
          color: level > 0 ? COLORS.good : COLORS.inkSoft,
        }).setOrigin(1, 0.5);
        if (line2.width > w - 74) line2.setScale((w - 74) / line2.width);
        row.add(line2);
        actionLine(
          ctx,
          row,
          ROW_H - ROW_BTN_H - 8,
          ui,
          actions[i] ?? { ok: false, reason: 'other' },
          entries[i] ?? null,
          (a) => ui.onSite(i, a),
        );
        parent.add(row);
      });
    },
  };
}

/** One slot row: a standing building (upgrade), an order in progress, or an empty slot with its picker. */
export function slotRows(r: MapViewRegion, ui: BuildUi, now: number): Block {
  const slots = r.slots ?? [];
  type Item =
    | {
        k: 'built';
        pos: number;
        b: SlotBuilding;
        level: number;
        a: Action;
        entry: BuildQueueEntryView | null;
      }
    | { k: 'ordered'; pos: number; entry: BuildQueueEntryView }
    | { k: 'empty'; pos: number; open: boolean }
    | { k: 'choice'; pos: number; b: SlotBuilding; a: Action };
  const items: Item[] = [];
  slots.forEach((s, pos) => {
    const entry = slotEntry(ui.economy, r.id, pos);
    if (s.building) {
      const b = s.building as SlotBuilding;
      items.push({ k: 'built', pos, b, level: s.level, a: slotAction(r, pos, ui.economy, now), entry });
    } else if (entry) items.push({ k: 'ordered', pos, entry });
    else {
      const open = ui.openSlot === pos;
      items.push({ k: 'empty', pos, open });
      if (open)
        for (const b of SLOT_CHOICES)
          items.push({ k: 'choice', pos, b, a: slotAction(r, pos, ui.economy, now, b) });
    }
  });
  const heightOf = (it: Item) => (it.k === 'empty' ? EMPTY_ROW_H : ROW_H);
  const total = items.reduce((sum, it) => sum + heightOf(it) + ROW_GAP, 0) - ROW_GAP;
  const sig = `bslots:${r.id}:${ui.busy}:${ui.durationMultiplier}:${JSON.stringify(
    items.map((it) =>
      it.k === 'built' || it.k === 'choice'
        ? [
            it.k,
            it.pos,
            it.b,
            it.k === 'built' ? it.level : 0,
            it.a.ok ? it.a.short.map((s) => s.id) : it.a.reason,
            it.k === 'built' ? it.entry?.id : 0,
          ]
        : it.k === 'ordered'
          ? [it.k, it.pos, it.entry.id, it.entry.status, it.entry.completesAt]
          : [it.k, it.pos, it.open],
    ),
  )}`;
  return {
    k: 'custom',
    h: items.length ? total : 40,
    sig,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      if (!items.length) {
        parent.add(
          kitText(scene, w - 4, 20, 'مفيش خانات بنا في الإقليم ده', {
            size: 15,
            color: COLORS.inkSoft,
          }).setOrigin(1, 0.5),
        );
        return;
      }
      let y = 0;
      const art = (row: Phaser.GameObjects.Container, b: SlotBuilding, x: number, cy: number) => {
        const key = buildingTexture(ui.faction, SLOT_ART[b]);
        if (scene.textures.exists(key)) row.add(fitImage(scene.add.image(x, cy, key), 44));
      };
      for (const it of items) {
        const h = heightOf(it);
        if (it.k === 'empty') {
          const row = rowFrame(scene, y, w, h, true);
          row.add(kitText(scene, w - 18, h / 2, 'خانة فاضية', { size: 16, bold: true }).setOrigin(1, 0.5));
          row.add(
            rowButton(scene, {
              x: 10,
              y: (h - ROW_BTN_H) / 2,
              w: BTN_W,
              label: it.open ? 'اقفل' : 'ابني هنا',
              dim: ui.busy,
              scrolled: ctx.scrolled,
              onTap: () => ui.onOpenSlot(it.open ? null : it.pos),
            }),
          );
          parent.add(row);
        } else if (it.k === 'ordered') {
          const row = rowFrame(scene, y, w, h, false);
          art(row, it.entry.building as SlotBuilding, w - 30, 30);
          row.add(
            kitText(scene, w - 60, 22, entryName(it.entry), { size: 16, bold: true }).setOrigin(1, 0.5),
          );
          row.add(
            kitText(scene, w - 60, 46, 'في الخانة دي', { size: 14, color: COLORS.inkSoft }).setOrigin(1, 0.5),
          );
          actionLine(ctx, row, h - ROW_BTN_H - 8, ui, { ok: false, reason: 'busy' }, it.entry, () => {});
          parent.add(row);
        } else {
          const choice = it.k === 'choice';
          const row = rowFrame(scene, y, w, h, choice);
          const indent = choice ? 12 : 0;
          art(row, it.b, w - 30 - indent, 30);
          const title = choice
            ? SLOT_BUILDING_DEFS[it.b].nameAr
            : `${SLOT_BUILDING_DEFS[it.b].nameAr}، مستوى ${arDigits(it.level)}`;
          row.add(kitText(scene, w - 60 - indent, 22, title, { size: 16, bold: true }).setOrigin(1, 0.5));
          const effect = SLOT_EFFECT[it.b](choice ? 1 : it.level);
          const line2 = kitText(scene, w - 60 - indent, 46, effect, {
            size: 14,
            color: COLORS.inkSoft,
          }).setOrigin(1, 0.5);
          if (line2.width > w - 74 - indent) line2.setScale((w - 74 - indent) / line2.width);
          row.add(line2);
          actionLine(ctx, row, h - ROW_BTN_H - 8, ui, it.a, it.k === 'built' ? it.entry : null, (a) =>
            ui.onSlot(it.pos, a),
          );
          parent.add(row);
        }
        y += h + ROW_GAP;
      }
    },
  };
}

/** "شغال 1 من 2، مستني 0 من 3" for a lane. */
function laneText(e: KingdomEconomyView, lane: 'main' | 'capital'): string {
  const l = e.lanes[lane];
  const name = lane === 'main' ? 'الطابور' : 'طابور العاصمة';
  return `${name}: شغال ${arDigits(l.active)} من ${arDigits(BUILD_LANES[lane].active)}، مستني ${arDigits(l.queued)} من ${arDigits(BUILD_LANES[lane].queued)}`;
}

/** The kingdom's build queue: both lanes, each order with a live timer and cancel. */
export function queueBlocks(map: SeasonMapView, ui: BuildUi): Block[] {
  const e = ui.economy;
  const queue = [...e.queue].sort(
    (a, b) =>
      (a.status === 'in_progress' ? 0 : 1) - (b.status === 'in_progress' ? 0 : 1) ||
      (a.completesAt ?? 0) - (b.completesAt ?? 0) ||
      (a.queuePosition ?? 0) - (b.queuePosition ?? 0),
  );
  const lanes: ('main' | 'capital')[] = ['main', 'capital'];
  const blocks: Block[] = lanes.map((l) => ({ k: 'text', text: laneText(e, l), size: 14, tone: 'muted' }));
  if (!queue.length) {
    blocks.push({
      k: 'text',
      text: 'مفيش بنا شغال دلوقتي. اختار موقع أو خانة وابني.',
      tone: 'muted',
      size: 14,
    });
    return blocks;
  }
  const nameOf = (id: string) => map.regions.find((r) => r.id === id)?.name ?? 'إقليم';
  blocks.push({
    k: 'custom',
    h: queue.length * (Q_ROW_H + ROW_GAP) - ROW_GAP,
    sig: `bqueue:${ui.busy}:${ui.confirmCancel}:${queue.map((q) => `${q.id}:${q.status}:${q.completesAt}:${q.queuePosition}`).join()}`,
    draw: (ctx) => {
      const { scene, parent, w } = ctx;
      queue.forEach((q, i) => {
        const running = q.status === 'in_progress';
        const confirm = ui.confirmCancel === q.id;
        const row = rowFrame(scene, i * (Q_ROW_H + ROW_GAP), w, Q_ROW_H, false);
        const title = `${entryName(q)} ← مستوى ${arDigits(q.targetLevel)}`;
        const right = w - 14;
        const room = w - 14 - BTN_W - 24;
        const t1 = kitText(scene, right, 22, title, { size: 16, bold: true }).setOrigin(1, 0.5);
        if (t1.width > room) t1.setScale(room / t1.width);
        row.add(t1);
        const where = kitText(scene, right, 44, nameOf(q.regionId), {
          size: 12,
          color: COLORS.inkSoft,
        }).setOrigin(1, 0.5);
        if (where.width > room) where.setScale(room / where.width);
        row.add(where);
        // Progress (running) or place in line (waiting).
        const barW = room;
        const g = scene.add.graphics();
        row.add(g);
        const label = kitText(scene, right, 62, '', {
          size: 12,
          bold: true,
          color: confirm ? COLORS.bad : '#7a5208',
        }).setOrigin(1, 0.5);
        row.add(label);
        everySecond(scene, label, () => {
          g.clear();
          if (confirm) {
            setKitText(label, 'لو لغيته هيرجعلك نص التكلفة بس');
          } else if (running && q.completesAt && q.startedAt) {
            const left = q.completesAt - gameNow();
            const f = Math.min(1, Math.max(0, 1 - left / Math.max(1, q.completesAt - q.startedAt)));
            setKitText(label, `باقي ${countdown(left)}`);
            // RTL: the bar fills from the right, left of the time label.
            const end = right - label.width - 10;
            const len = Math.max(0, end - (right - barW));
            g.fillStyle(0x3a2210, 0.2).fillRoundedRect(end - len, 58, len, 8, 4);
            if (f > 0) g.fillStyle(0x2e6a3a, 1).fillRoundedRect(end - len * f, 58, len * f, 8, 4);
          } else {
            setKitText(label, `مستني (${arDigits(q.queuePosition ?? 1)})، ${durationText(q.durationMs)}`);
          }
        });
        row.add(
          rowButton(scene, {
            x: 10,
            y: (Q_ROW_H - ROW_BTN_H) / 2,
            w: BTN_W,
            color: 'red',
            label: confirm ? 'أيوه، الغيه' : 'إلغاء',
            dim: ui.busy,
            scrolled: ctx.scrolled,
            onTap: () => {
              if (!ui.busy) ui.onCancel(q);
            },
          }),
        );
        parent.add(row);
      });
    },
  });
  return blocks;
}
