/**
 * Small kit pieces for the build UI (step 4), all from docs/visual-language.md: the Big Blue/Red Button
 * 9-slice at half art scale (a 48 px row button), a cost line with resource icons, the danger chip and
 * the HUD bar (WoodTable) with the five resources.
 */
import type Phaser from 'phaser';
import {
  STOCK_RESOURCES,
  STOCK_RESOURCE_NAMES,
  stockpileOf,
  fixedHoursMs,
  type KingdomEconomyView,
  type StockCost,
  type StockResource,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { COLORS, Patch, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import { onKitDestroy } from '../ui/kit/text.ts';
import { RESOURCE_ICONS } from '../ui/gameArt.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { durationText, num, rateText, stockNow, stockTrend } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { seasonActive, seasonClock } from './seasonClock.ts';
import { HUD_MAX_W, HUD_ROW_Y } from './hudLayout.ts';
import { netWords } from './trainView.ts';

/** Star gold from the palette, as CSS for text. */
const STAR_GOLD = '#ffd54a';

/** Trend colours on the dark HUD cell: light tints of grass and danger red, readable at 12 px. */
const TREND_COLOR = { up: '#b9e08a', down: '#ff9c8c' } as const;

export const ROW_BTN_H = 48;

/** Icon for a stockpiled resource, fitted into a `size` px box. */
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

type RowBtnHandle = {
  text: Phaser.GameObjects.Text;
  w: number;
  onTap: () => void;
};
const rowBtnHandles = new WeakMap<Phaser.GameObjects.Container, RowBtnHandle>();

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
  if (o.dim) c.setAlpha(0.5);
  const handle: RowBtnHandle = { text, w: o.w, onTap: o.onTap };
  rowBtnHandles.set(c, handle);
  let held = false;
  const press = (on: boolean) => {
    held = on;
    up.setVisible(!on);
    down.setVisible(on);
    text.y = on ? h / 2 + 1 : h / 2 - 3;
  };
  const hit = scene.add.zone(0, 0, o.w, h).setOrigin(0, 0).setInteractive({ useHandCursor: true });
  hit.on('pointerdown', () => press(true));
  hit.on('pointerout', () => press(false));
  hit.on('pointerup', () => {
    const was = held;
    press(false);
    if (was && !o.scrolled()) handle.onTap();
  });
  c.add(hit);
  return c;
}

/** Update a `rowButton`'s label, dim state, or tap callback in place without recreating it. */
export function patchRowButton(
  c: Phaser.GameObjects.Container,
  o: { label?: string; dim?: boolean; onTap?: () => void },
): void {
  const h = rowBtnHandles.get(c);
  if (!h) return;
  if (o.onTap) h.onTap = o.onTap;
  if (o.dim !== undefined) c.setAlpha(o.dim ? 0.5 : 1);
  if (o.label !== undefined && h.text.text !== o.label) {
    setKitText(h.text, o.label);
    const maxW = h.w - 16;
    h.text.setScale(h.text.width > maxW ? maxW / h.text.width : 1);
  }
}

type CostSlot = {
  id: StockResource;
  icon: Phaser.GameObjects.Image | null;
  text: Phaser.GameObjects.Text;
};
const costLineSlots = new WeakMap<Phaser.GameObjects.Container, CostSlot[]>();

/**
 * Cost as icons and numbers, laid right to left from `right`. Short resources are red.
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
  const slots: CostSlot[] = [];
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
    slots.push({ id, icon, text: t });
    x -= 21 + t.width + 10;
  }
  costLineSlots.set(c, slots);
  const used = -x - 10;
  if (used > maxW) c.setScale(Math.max(0.86, maxW / used));
  return c;
}

/**
 * Update an existing `costLine` in place when the set of non-zero resource keys matches.
 * Returns `false` if the resource keys changed and the container should be rebuilt.
 */
export function patchCostLine(
  c: Phaser.GameObjects.Container,
  cost: StockCost,
  short: ReadonlySet<StockResource>,
  maxW: number,
): boolean {
  const slots = costLineSlots.get(c);
  if (!slots) return false;
  const keys = STOCK_RESOURCES.filter((id) => !!cost[id]);
  if (keys.length !== slots.length || keys.some((id, i) => slots[i]?.id !== id)) return false;
  let x = 0;
  for (const slot of slots) {
    const n = cost[slot.id] ?? 0;
    if (slot.icon) slot.icon.setX(x - 9);
    slot.text.setX(x - 21);
    const nextText = num(n);
    if (slot.text.text !== nextText) setKitText(slot.text, nextText);
    slot.text.setColor(short.has(slot.id) ? COLORS.bad : COLORS.ink);
    x -= 21 + slot.text.width + 10;
  }
  const used = Math.max(1, -x - 10);
  c.setScale(used > maxW ? Math.max(0.86, maxW / used) : 1);
  return true;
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
      g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(w - cw, 0, cw, h, h / 2);
      t.setOrigin(0.5, 0.5).setX(w - cw / 2);
      if (t.width > cw - 24) t.setScale((cw - 24) / t.width);
      parent.add([g, t]);
    },
  };
}

/** Paper timer chip whose words follow the clock: `text` is read again every second. */
export function timerChip(id: string, text: () => string): Block {
  const h = 36;
  return {
    k: 'custom',
    h,
    sig: `timer:${id}`,
    draw: ({ scene, parent, w }) => {
      const t = kitText(scene, 0, h / 2, text(), { size: 14, bold: true, align: 'center' });
      const g = scene.add.graphics();
      let shown = '';
      parent.add([g, t]);
      everySecond(scene, parent, () => {
        const next = text();
        if (next === shown) return;
        shown = next;
        setKitText(t, next);
        t.setScale(1);
        const cw = Math.min(w, t.width + 32);
        g.clear();
        g.fillStyle(WORLD.paper, 1).fillRoundedRect(w - cw, 0, cw, h, h / 2);
        g.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(w - cw, 0, cw, h, h / 2);
        t.setX(w - cw / 2);
        if (t.width > cw - 24) t.setScale((cw - 24) / t.width);
      });
    },
  };
}

type SceneTicker = {
  callbacks: Set<() => void>;
  event: Phaser.Time.TimerEvent | null;
  boundDestroy: boolean;
};
const sceneTickers = new WeakMap<Phaser.Scene, SceneTicker>();
const activeTickScenes = new Set<Phaser.Scene>();
let seasonTimersPaused = false;

function startTicker(scene: Phaser.Scene, t: SceneTicker): void {
  if (t.event || seasonTimersPaused || t.callbacks.size === 0) return;
  t.event = scene.time.addEvent({
    delay: 1000,
    loop: true,
    callback: () => {
      for (const cb of [...t.callbacks]) {
        if (t.callbacks.has(cb)) cb();
      }
    },
  });
}

/** Pause or resume all 1 Hz `everySecond` panel tickers (e.g. while an opaque full-screen overlay covers the map). */
export function setSeasonTimersPaused(paused: boolean): void {
  if (seasonTimersPaused === paused) return;
  seasonTimersPaused = paused;
  for (const scene of activeTickScenes) {
    const t = sceneTickers.get(scene);
    if (!t) continue;
    if (paused) {
      t.event?.remove();
      t.event = null;
    } else if (t.callbacks.size > 0) {
      for (const cb of [...t.callbacks]) {
        if (t.callbacks.has(cb)) cb();
      }
      startTicker(scene, t);
    }
  }
}

/**
 * Run `fn` every second while `owner` lives.
 * Shares one 1-second `TimerEvent` per `scene` and cleans up via `onKitDestroy` so pooled `Text` objects
 * never leak timers or defeat `recycleKitTexts`.
 */
export function everySecond(scene: Phaser.Scene, owner: Phaser.GameObjects.GameObject, fn: () => void) {
  fn();
  let ticker = sceneTickers.get(scene);
  if (!ticker) {
    ticker = { callbacks: new Set(), event: null, boundDestroy: false };
    sceneTickers.set(scene, ticker);
  }
  if (!ticker.boundDestroy && typeof scene.events?.once === 'function') {
    ticker.boundDestroy = true;
    const t = ticker;
    scene.events.once('destroy', () => {
      t.callbacks.clear();
      t.event?.remove();
      t.event = null;
      activeTickScenes.delete(scene);
    });
  }
  ticker.callbacks.add(fn);
  activeTickScenes.add(scene);
  startTicker(scene, ticker);
  onKitDestroy(owner, () => {
    const t = sceneTickers.get(scene);
    if (!t) return;
    t.callbacks.delete(fn);
    if (t.callbacks.size === 0) {
      t.event?.remove();
      t.event = null;
      activeTickScenes.delete(scene);
    }
  });
}

/* -------------------------------------------------------------------- HUD */

export const HUD_H = 52;

type HudData = { economy: KingdomEconomyView; onTap: () => void };
const hudTickers = new WeakMap<Phaser.GameObjects.Container, () => void>();

/**
 * The HUD bar: WoodTable with the five resources in one row. Each cell: icon, the amount (counting up
 * lazily each second), a green arrow while it grows or a red one with the net loss per hour while it shrinks, and
 * a thin fill bar (amount / cap) that turns gold near the cap. Rates and caps live in the sheet a tap opens.
 */
export function hudBlock(economy: KingdomEconomyView, onTap: () => void): Block {
  const data: HudData = { economy, onTap };
  return {
    k: 'custom',
    h: HUD_H,
    sig: 'hud',
    data,
    draw: ({ scene, parent, w, latest }) => {
      const bw = Math.min(w, HUD_MAX_W);
      const x0 = (w - bw) / 2;
      // The table's top edge sits above the screen; its wooden body and bottom rim make the bar.
      parent.add(new Patch(scene, 'table', x0 - 6, HUD_H - 94 + 4, bw + 12, 94, 0.5));
      const pad = 8;
      const gap = 4;
      const cw = (bw - 2 * pad - gap * 4) / 5;
      const cells = STOCK_RESOURCES.map((id, i) => {
        // First resource at the right (RTL).
        const cx = x0 + bw - pad - cw / 2 - i * (cw + gap);
        const right = cx + cw / 2;
        const g = scene.add.graphics();
        g.fillStyle(WORLD.ink, 0.55).fillRoundedRect(cx - cw / 2, 5, cw, HUD_H - 12, 8);
        const icon = resourceIcon(scene, right - 13, HUD_ROW_Y, id, 18);
        const amount = kitText(scene, right - 25, HUD_ROW_Y, '', {
          size: 15,
          bold: true,
          color: COLORS.cream,
        }).setOrigin(1, 0.5);
        const trend = kitText(scene, cx, 31, '', {
          size: 12,
          bold: true,
          color: TREND_COLOR.down,
          align: 'center',
        });
        const arrow = scene.add.graphics();
        const bar = scene.add.graphics();
        parent.add([g, ...(icon ? [icon] : []), amount, trend, arrow, bar]);
        return {
          id,
          amount,
          trend,
          arrow,
          bar,
          cx,
          lastTrend: '',
          left: cx - cw / 2 + 6,
          barW: cw - 12,
          lastText: '',
          lastColor: '',
          lastFillW: -1,
          lastNear: false,
        };
      });
      const tick = () => {
        const eco = (latest().data as HudData | undefined)?.economy ?? economy;
        const room = cw - 30;
        const now = gameNow();
        const stopped = now >= (eco.productionEndsAt ?? Infinity);
        for (const line of stockNow(eco, now)) {
          const c = cells.find((x) => x.id === line.id);
          if (!c) continue;
          const nextText = num(line.amount);
          if (nextText !== c.lastText) {
            c.lastText = nextText;
            setKitText(c.amount, nextText);
            c.amount.setScale(c.amount.width > room ? room / c.amount.width : 1);
          }
          // Palette (docs/visual-language.md): star gold near the cap, grass while it fills, on dark wood.
          const nextColor = line.near ? STAR_GOLD : COLORS.cream;
          if (nextColor !== c.lastColor) {
            c.lastColor = nextColor;
            c.amount.setColor(nextColor);
          }
          const trend = stockTrend(line, stopped);
          const trendKey = `${trend.dir}${trend.text}`;
          if (trendKey !== c.lastTrend) {
            c.lastTrend = trendKey;
            setKitText(c.trend, trend.text);
            c.arrow.clear();
            const maxW = cw - 20;
            c.trend.setScale(c.trend.width > maxW ? maxW / c.trend.width : 1);
            c.trend.setX(c.cx - 5);
            if (trend.dir !== 'flat') {
              // Drawn, not a glyph: centred alone, or right of the number, where reading starts.
              const ax = trend.text ? c.cx + 2 + (c.trend.width * c.trend.scaleX) / 2 : c.cx;
              const s = trend.dir === 'up' ? 1 : -1;
              c.arrow
                .fillStyle(parseInt(TREND_COLOR[trend.dir].slice(1), 16), 1)
                .fillTriangle(ax - 4, 30 + 3 * s, ax + 4, 30 + 3 * s, ax, 30 - 4 * s);
            }
          }
          const f = line.cap > 0 ? Math.min(1, line.amount / line.cap) : 0;
          const fillW = f > 0 ? Math.round(c.barW * f) : 0;
          if (fillW !== c.lastFillW || line.near !== c.lastNear) {
            c.lastFillW = fillW;
            c.lastNear = line.near;
            c.bar.clear();
            c.bar.fillStyle(WORLD.ink, 0.9).fillRoundedRect(c.left, 39, c.barW, 4, 2);
            if (fillW > 0)
              c.bar
                .fillStyle(line.near ? 0xffd54a : WORLD.grass, 1)
                .fillRoundedRect(c.left + c.barW - fillW, 39, fillW, 4, 2);
          }
        }
      };
      hudTickers.set(parent, tick);
      everySecond(scene, parent, tick);
      // The whole bar is one button: it opens the resources sheet.
      const hit = scene.add.rectangle(x0, 0, bw, HUD_H, 0xffffff, 0.001).setOrigin(0, 0);
      hit.setInteractive({ useHandCursor: true });
      hit.on('pointerdown', () => parent.setAlpha(0.85));
      hit.on('pointerout', () => parent.setAlpha(1));
      hit.on('pointerup', () => {
        const was = parent.alpha < 1;
        parent.setAlpha(1);
        if (was) ((latest().data as HudData | undefined)?.onTap ?? onTap)();
      });
      parent.add(hit);
    },
    patch: ({ parent }) => {
      const tick = hudTickers.get(parent);
      if (!tick) return false;
      tick();
      return true;
    },
  };
}

/** "يتملى بعد 3 س" / "مليان: الإنتاج مستني" for a resource line. */
function fillText(line: ReturnType<typeof stockNow>[number]): string {
  if (line.rate < 0) {
    if (line.amount < 1) return 'خلص: الجيش بياكل أكتر من الإنتاج';
    const ms = (line.amount / -line.rate) * 3_600_000;
    return `بينقص ${rateText(-line.rate).replace('+', '')} في الساعة، يخلص بعد ${durationText(ms)}`;
  }
  if (line.full) return 'مليان: الإنتاج واقف لحد ما تصرف';
  if (line.rate <= 0) return 'مفيش إنتاج';
  const ms = ((line.cap - line.amount) / line.rate) * 3_600_000;
  return `${rateText(line.rate)} في الساعة، يتملى بعد ${durationText(ms)}`;
}

const stockTickers = new WeakMap<Phaser.GameObjects.Container, () => void>();

/** The resources sheet: each resource's stock, cap, rate and when it fills up. */
export function stockSheet(
  economy: KingdomEconomyView,
  onClose: () => void,
  onMarket?: () => void,
): PanelModel {
  const rowH = 64;
  const gap = 8;
  return {
    title: 'المخزون',
    maxHeight: 0.7,
    onClose,
    // The market button is pinned under the title so it is never pushed below the fold (it used to be clipped).
    ...(onMarket
      ? {
          topBar: [
            {
              k: 'button' as const,
              label: 'سوق الدهب',
              color: 'blue' as const,
              onTap: onMarket,
            },
          ],
        }
      : {}),
    blocks: [
      {
        k: 'custom',
        h: STOCK_RESOURCES.length * (rowH + gap) - gap,
        sig: 'stock',
        data: economy,
        draw: ({ scene, parent, w, latest }) => {
          const rows = STOCK_RESOURCES.map((id, i) => {
            const y = i * (rowH + gap);
            const row = scene.add.container(0, y, [new Patch(scene, 'paper', 0, 0, w, rowH, 0.5)]);
            const icon = resourceIcon(scene, w - 28, rowH / 2, id, 28);
            if (icon) row.add(icon);
            const t1 = kitText(scene, w - 56, 21, '', { size: 16, bold: true }).setOrigin(1, 0.5);
            const t2 = kitText(scene, w - 56, 45, '', { size: 14, color: COLORS.inkSoft }).setOrigin(1, 0.5);
            row.add([t1, t2]);
            parent.add(row);
            return { id, t1, t2, lastT1: '', lastT1Color: '', lastT2: '', lastT2Color: '' };
          });
          const tick = () => {
            const eco = (latest().data as KingdomEconomyView | undefined) ?? economy;
            for (const line of stockNow(eco, gameNow())) {
              const r = rows.find((x) => x.id === line.id);
              if (!r) continue;
              const nextT1 = `${STOCK_RESOURCE_NAMES[line.id]}: ${num(line.amount)} من ${num(line.cap)}`;
              if (nextT1 !== r.lastT1) {
                r.lastT1 = nextT1;
                setKitText(r.t1, nextT1);
              }
              const nextT1Color = line.near ? '#7a5208' : COLORS.ink;
              if (nextT1Color !== r.lastT1Color) {
                r.lastT1Color = nextT1Color;
                r.t1.setColor(nextT1Color);
              }
              const nextT2 = fillText(line);
              if (nextT2 !== r.lastT2) {
                r.lastT2 = nextT2;
                setKitText(r.t2, nextT2);
                r.t2.setScale(r.t2.width > w - 70 ? (w - 70) / r.t2.width : 1);
              }
              const nextT2Color = line.full ? COLORS.bad : COLORS.inkSoft;
              if (nextT2Color !== r.lastT2Color) {
                r.lastT2Color = nextT2Color;
                r.t2.setColor(nextT2Color);
              }
            }
          };
          stockTickers.set(parent, tick);
          everySecond(scene, parent, tick);
        },
        patch: ({ parent }) => {
          const tick = stockTickers.get(parent);
          if (!tick) return false;
          tick();
          return true;
        },
      },
      ...upkeepBlocks(economy),
      {
        k: 'text',
        text: `المخزن بيشيل إنتاج ${durationText(fixedHoursMs(seasonClock(), stockpileOf(seasonActive()).hours))}. لما مورد يتملى، إنتاجه بيقف لحد ما تصرف منه. المخزن (المبنى) بيكبّره.`,
        tone: 'muted',
        size: 14,
      },
    ],
  };
}

/** The army's running cost: food and gold per hour against what the land makes (the rates above are the net). */
function upkeepBlocks(e: KingdomEconomyView): Block[] {
  const { food, gold } = e.upkeep;
  if (food <= 0 && gold <= 0)
    return [
      { k: 'text', text: 'مفيش جيش بياكل: الجنود هيكلّفوك أكل ومرتبات كل ساعة.', tone: 'muted', size: 14 },
    ];
  const line = (name: string, cost: number, net: number) =>
    `${name}: الجيش بياخد ${arDigits(Math.round(cost * 10) / 10).replace('.', '٫')} في الساعة، الصافي ${netWords(net)}`;
  return [
    {
      k: 'card',
      title: 'مصاريف الجيش',
      children: [
        {
          k: 'text',
          text: line('الأكل', food, e.stock.food.ratePerHour),
          size: 14,
          tone: e.stock.food.ratePerHour < 0 ? 'bad' : 'ink',
        },
        {
          k: 'text',
          text: line('المرتبات (دهب)', gold, e.stock.gold.ratePerHour),
          size: 14,
          tone: e.stock.gold.ratePerHour < 0 ? 'bad' : 'ink',
        },
        {
          k: 'text',
          text: 'لو الأكل خلص، العساكر بتهرب كل ساعة (خمسة في المية من كل فرقة).',
          tone: 'muted',
          size: 14,
        },
      ],
    },
  ];
}
