/**
 * Building on the map itself (docs/visual-language.md: Ring menu, Build marker, Cost pips, Work dock, Level
 * look). Draws and hit-tests, in Phaser, the pieces that replaced the build rows of the region sheet:
 * - build markers on empty slots and the sprites of built slot buildings (level look);
 * - the ring menu around a tapped own site or slot, with cost pips and the info chip;
 * - the work dock above the bottom edge, one portrait per running build or training batch;
 * - the icons that fly from the HUD to the building when an order is paid.
 * The rules stay in `economyView.ts` and the server; this file only shows them and reports taps.
 * Screen pieces live on the unzoomed `hud` layer (CSS px); ground pieces on the `world` layer.
 */
import Phaser from 'phaser';
import {
  STOCK_RESOURCES,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type SeasonMapView,
  type SlotBuilding,
  type StockCost,
} from '@mamalik/shared';
import { COLORS, kitText, setKitText, WORLD } from '../ui/kit/index.ts';
import { ICON, iconKey, type TsUnit } from '../ui/tsAssets.ts';
import { resourceIcon } from './buildUi.ts';
import { hudCellCenter } from './hudLayout.ts';
import {
  infoLines,
  levelLook,
  offText,
  ringOptions,
  shortTime,
  slotCanBuild,
  type BuildTarget,
  type RingOption,
} from './buildRing.ts';
import { countdown, num } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { SITE_ICON } from './siteArt.ts';
import {
  dockItems,
  visibleDock,
  type DockArt,
  type DockDone,
  type DockItem,
  type MoveStarts,
} from './workDock.ts';
import type { Pt } from './mapGeometry.ts';

type Layer = Phaser.GameObjects.Layer;

/** Round button (SmallBlueRoundButton at 52 px: over the 44 px touch minimum), 44 px between neighbours. */
export const RING_BTN = 52;
const RING_R = 96;
const DOCK_D = 48;
const DOCK_GAP = 8;
const DOCK_PILL_H = 18;
const GOLD = 0xffd54a;
const PIP_ICON = 14;

export type BuildHost = {
  scene: Phaser.Scene;
  world: Layer;
  hud: Layer;
  dpr: number;
  reduced: () => boolean;
  view: () => SeasonMapView;
  decreeMultiplier: () => number;
  screen: (p: Pt) => Pt;
  size: () => { w: number; h: number };
  sitePos: (regionId: string, position: number) => Pt | null;
  slotPos: (regionId: string, position: number) => Pt | null;
  /** Texture of a slot building in my colour. */
  slotTexture: (b: SlotBuilding) => string;
  unitTexture: (u: TsUnit) => string;
  /** Register a ground object that shows only at the close zoom; `drop` forgets them again. */
  addClose: (o: Phaser.GameObjects.GameObject) => void;
  dropClose: (list: Phaser.GameObjects.GameObject[]) => void;
  /** Ease the camera so the world point sits in the lower middle of the screen, ring room above it. */
  focusAt: (p: Pt) => void;
  flyToRegion: (regionId: string) => void;
  /** Flag and badge on a level look (shared with the site sprites). */
  levelMarks: (at: Pt, level: number, list: Phaser.GameObjects.GameObject[]) => void;
  /** When each of my armies set off on an own-land move (the dock's progress ring). */
  moveStarts: () => MoveStarts;
};

export type BuildHandlers = {
  onOrder: (t: BuildTarget, o: RingOption) => void;
  onCancel: (entry: BuildQueueEntryView) => void;
  onExplain: (text: string) => void;
};

type Cell = { opt: RingOption; c: Phaser.GameObjects.Container; x: number; y: number; w: number; h: number };
type DockCell = { item: DockItem; x: number; y: number; c: Phaser.GameObjects.Container };

const UNIT_TEX: Record<string, TsUnit> = {
  levy: 'pawn',
  swordsman: 'warrior',
  spearman: 'warrior',
  archer: 'warrior',
  healer: 'warrior',
};

export class MapBuild {
  private marks: Phaser.GameObjects.GameObject[] = [];
  private ringLayer: Phaser.GameObjects.Container | null = null;
  private ringMark: Phaser.GameObjects.Graphics | null = null;
  private infoChip: Phaser.GameObjects.Container | null = null;
  private cells: Cell[] = [];
  private target: BuildTarget | null = null;
  private showInfo = false;
  private confirm: string | null = null;
  private busy = false;
  private dock: Phaser.GameObjects.Container | null = null;
  private dockCells: DockCell[] = [];
  private dockSig = '';
  private dockHidden = false;
  private lastTick = -1e9;
  private readonly done = new Map<string, DockDone>();

  constructor(
    private readonly h: BuildHost,
    private readonly on: BuildHandlers,
  ) {}

  // ----------------------------------------------------------------- state

  get ringOpen(): boolean {
    return this.ring !== null;
  }
  private get ring() {
    return this.ringLayer;
  }

  setBusy(busy: boolean) {
    this.busy = busy;
    for (const c of this.cells) c.c.setAlpha(this.cellAlpha(c.opt));
  }

  setDockHidden(hidden: boolean) {
    this.dockHidden = hidden;
    this.dock?.setVisible(!hidden);
    if (hidden) this.closeRing();
  }

  private mineRegions() {
    const view = this.h.view();
    return view.regions.filter(
      (r) => r.ownerId !== null && r.ownerId === view.myKingdomId && r.fog !== 'unseen',
    );
  }

  private anchorOf(t: BuildTarget): Pt | null {
    return t.target === 'site'
      ? this.h.sitePos(t.regionId, t.position)
      : this.h.slotPos(t.regionId, t.position);
  }

  private options(t: BuildTarget): RingOption[] {
    const view = this.h.view();
    const r = view.regions.find((x) => x.id === t.regionId);
    if (!r || !view.economy) return [];
    return ringOptions(r, t, view.economy, gameNow(), this.h.decreeMultiplier());
  }

  // ----------------------------------------------------------------- ground: markers and slot buildings

  /** Rebuild the build markers and the standing slot buildings from the current map view. */
  redraw() {
    for (const o of this.marks) this.h.scene.tweens.killTweensOf(o);
    this.h.dropClose(this.marks);
    for (const o of this.marks) o.destroy();
    this.marks = [];
    const view = this.h.view();
    const e = view.economy;
    if (e) {
      for (const r of this.mineRegions()) {
        (r.slots ?? []).forEach((s, position) => {
          const at = this.h.slotPos(r.id, position);
          if (!at) return;
          if (s.building) this.slotBuilding(at, s.building as SlotBuilding, s.level);
          else if (
            !e.queue.some((q) => q.regionId === r.id && q.target === 'slot' && q.position === position)
          )
            if (slotCanBuild(r, position, e, gameNow())) this.buildMarker(at);
        });
      }
    }
    if (this.target) this.refreshRing();
    this.syncDock(true);
  }

  private keep<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.h.world.add(o);
    this.h.addClose(o);
    this.marks.push(o);
    return o;
  }

  /** Dashed paper circle with a hammer: an empty slot you can build in. Slow 2 s pulse. */
  private buildMarker([x, y]: Pt) {
    const s = this.h.scene;
    const g = s.add.graphics();
    g.fillStyle(WORLD.paper, 0.85).fillCircle(0, 0, 15);
    g.lineStyle(2, WORLD.ink, 1);
    const dashes = 12;
    for (let i = 0; i < dashes; i++) {
      const a0 = (i / dashes) * Math.PI * 2;
      g.beginPath()
        .arc(0, 0, 15, a0, a0 + (Math.PI * 2) / dashes / 1.8)
        .strokePath();
    }
    const parts: Phaser.GameObjects.GameObject[] = [g];
    if (s.textures.exists(iconKey(ICON.hammer)))
      parts.push(s.add.image(0, 0, iconKey(ICON.hammer)).setDisplaySize(20, 20));
    const c = s.add.container(x, y, parts).setDepth(11 + y);
    this.keep(c);
    if (!this.h.reduced())
      s.tweens.add({
        targets: c,
        scale: 1.12,
        duration: 1000,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
  }

  /** A standing barracks, fort, storehouse or tower: its pack sprite, bigger per level, a flag at level 3. */
  private slotBuilding([x, y]: Pt, b: SlotBuilding, level: number) {
    const s = this.h.scene;
    const key = this.h.slotTexture(b);
    if (!s.textures.exists(key)) return;
    const look = levelLook(level);
    const img = s.add
      .image(x, y + 8, key)
      .setOrigin(0.5, 0.85)
      .setDepth(12 + y);
    img.setScale((30 * look.scale) / Math.max(img.width, img.height));
    this.keep(img);
    const extra: Phaser.GameObjects.GameObject[] = [];
    this.h.levelMarks([x, y + 8], level, extra);
    for (const o of extra) this.marks.push(o);
  }

  // ----------------------------------------------------------------- ring menu

  /** Open the ring around a site or slot of mine: the camera eases in, the buttons pop out. */
  open(t: BuildTarget) {
    const at = this.anchorOf(t);
    if (!at) return;
    this.closeRing();
    this.target = t;
    this.showInfo = false;
    this.confirm = null;
    this.h.focusAt(at);
    this.buildRing();
  }

  closeRing() {
    this.target = null;
    this.confirm = null;
    this.showInfo = false;
    this.ringLayer?.destroy();
    this.ringMark?.destroy();
    this.infoChip?.destroy();
    this.ringLayer = this.ringMark = this.infoChip = null;
    this.cells = [];
  }

  private refreshRing() {
    if (!this.target) return;
    if (!this.options(this.target).length) this.closeRing();
    else this.buildRing(false);
  }

  private buildRing(animate = true) {
    const t = this.target;
    if (!t) return;
    this.ringLayer?.destroy();
    this.ringMark?.destroy();
    this.infoChip?.destroy();
    const s = this.h.scene;
    const options = this.options(t);
    if (!options.length) {
      this.closeRing();
      return;
    }
    const mark = s.add.graphics();
    mark.lineStyle(5, WORLD.ink, 0.6).strokeCircle(0, 0, 17);
    mark.lineStyle(3, GOLD, 1).strokeCircle(0, 0, 17);
    const ring = s.add.container(0, 0);
    this.h.hud.add([mark, ring]);
    this.ringMark = mark;
    this.ringLayer = ring;
    this.cells = [];
    const n = options.length;
    options.forEach((opt, i) => {
      const a = n === 1 ? -Math.PI / 2 : -Math.PI * (5 / 6) + (i * (Math.PI * (2 / 3))) / (n - 1);
      const x = Math.cos(a) * RING_R;
      const y = Math.sin(a) * RING_R;
      const c = this.cell(opt, x, y);
      ring.add(c.c);
      this.cells.push(c);
      if (animate && !this.h.reduced()) {
        c.c.setScale(0.4).setAlpha(0);
        s.tweens.add({
          targets: c.c,
          scale: 1,
          alpha: this.cellAlpha(opt),
          duration: 160,
          delay: i * 40,
          ease: 'Back.easeOut',
        });
      }
    });
    this.makeInfo(t);
    this.layout();
  }

  private cellAlpha(o: RingOption) {
    return this.busy || o.blocked || o.short?.length ? 0.72 : 1;
  }

  private text(x: number, y: number, str: string, size: number, color: string) {
    return kitText(this.h.scene, x, y, str, { size, bold: true, color, align: 'center' })
      .setOrigin(0.5)
      .setResolution(this.h.dpr * 2);
  }

  /** One round button with its label chip (name, time) and cost pips under it. */
  private cell(opt: RingOption, x: number, y: number): Cell {
    const s = this.h.scene;
    const red = opt.kind === 'cancel';
    const k = RING_BTN / 128;
    const up = s.add.image(0, 0, red ? 'ts:ui:roundRed' : 'ts:ui:roundBlue').setScale(k);
    const down = s.add.image(0, 0, red ? 'ts:ui:roundRedPressed' : 'ts:ui:roundBluePressed').setScale(k);
    down.setVisible(false);
    const parts: Phaser.GameObjects.GameObject[] = [up, down];
    if (opt.building && s.textures.exists(this.h.slotTexture(opt.building))) {
      const img = s.add.image(0, -2, this.h.slotTexture(opt.building));
      img.setScale(34 / Math.max(img.width, img.height));
      parts.push(img);
    } else if (opt.kind === 'info') {
      parts.push(this.text(0, -1, 'i', 24, COLORS.cream));
    } else {
      const icon = iconKey(red ? ICON.close : ICON.hammer);
      if (s.textures.exists(icon)) parts.push(s.add.image(0, -1, icon).setScale(0.42));
    }
    // Chip under the button: label (and time), then the cost pips, two to a row.
    const confirming = opt.kind === 'cancel' && opt.entry && this.confirm === opt.entry.id;
    const label = confirming
      ? 'أكيد؟'
      : opt.durationMs
        ? `${opt.label} · ${shortTime(opt.durationMs)}`
        : opt.label;
    const lines: {
      w: number;
      h: number;
      draw: (cx: number, cy: number, c: Phaser.GameObjects.Container) => void;
    }[] = [];
    const lab = this.text(0, 0, label, 12, COLORS.ink);
    lines.push({ w: lab.width, h: 16, draw: (cx, cy, c) => (c.add(lab), lab.setPosition(cx, cy)) });
    if (opt.cost) {
      const short = new Set(opt.short?.map((q) => q.id));
      const pips = STOCK_RESOURCES.filter((id) => opt.cost?.[id]).map((id) => ({
        id,
        txt: this.text(0, 0, num(opt.cost?.[id] ?? 0), 12, short.has(id) ? COLORS.bad : COLORS.ink),
      }));
      for (let r = 0; r < pips.length; r += 2) {
        const row = pips.slice(r, r + 2);
        const w = row.reduce((sum, p) => sum + PIP_ICON + 2 + p.txt.width + 6, -6);
        lines.push({
          w,
          h: 17,
          draw: (cx, cy, c) => {
            let px = cx - w / 2;
            for (const p of row) {
              const icon = resourceIcon(s, px + PIP_ICON / 2, cy, p.id, PIP_ICON);
              if (icon) c.add(icon);
              p.txt.setPosition(px + PIP_ICON + 2 + p.txt.width / 2, cy);
              c.add(p.txt);
              px += PIP_ICON + 2 + p.txt.width + 6;
            }
          },
        });
      }
    }
    const w = Math.ceil(Math.max(RING_BTN, ...lines.map((l) => l.w + 14)));
    const h = lines.reduce((sum, l) => sum + l.h, 0) + 6;
    const top = RING_BTN / 2 + 3;
    const bg = s.add.rectangle(0, top + h / 2, w, h, WORLD.paper, 1).setRounded(9);
    bg.setStrokeStyle(2, confirming ? 0x8a2a20 : WORLD.ink, 1);
    const c = s.add.container(x, y, [...parts.slice(0, 2), bg]);
    let ly = top + 3;
    for (const l of lines) {
      l.draw(0, ly + l.h / 2, c);
      ly += l.h;
    }
    for (const p of parts.slice(2)) c.add(p);
    c.setAlpha(this.cellAlpha(opt));
    return { opt, c, x, y, w, h: top + h + RING_BTN / 2 };
  }

  private makeInfo(t: BuildTarget) {
    if (!this.showInfo) return;
    const r = this.h.view().regions.find((x) => x.id === t.regionId);
    if (!r) return;
    const lines = infoLines(r, t);
    const s = this.h.scene;
    const texts = lines.map((l, i) => this.text(0, 0, l, i === 0 ? 14 : 12, COLORS.ink));
    const w = Math.ceil(Math.max(...texts.map((x) => x.width)) + 20);
    const hh = lines.length * 18 + 10;
    const bg = s.add.rectangle(0, 0, w, hh, WORLD.paper, 1).setRounded(10).setStrokeStyle(2, WORLD.ink, 1);
    const c = s.add.container(0, 0, [bg]);
    texts.forEach((x, i) => {
      x.setPosition(0, -hh / 2 + 5 + 9 + i * 18);
      c.add(x);
    });
    this.h.hud.add(c);
    this.infoChip = c;
  }

  /** Place the ring on the anchor's screen spot; called every time the camera moves. */
  layout() {
    const t = this.target;
    if (!t || !this.ringLayer || !this.ringMark) return;
    const at = this.anchorOf(t);
    if (!at) return;
    const { w } = this.h.size();
    const [ax, ay] = this.h.screen(at);
    const cx = Phaser.Math.Clamp(ax, 135, Math.max(135, w - 135));
    this.ringMark.setPosition(ax, ay);
    this.ringLayer.setPosition(cx, ay);
    this.infoChip?.setPosition(Phaser.Math.Clamp(ax, 90, Math.max(90, w - 90)), ay + 46);
  }

  private ringHit(sx: number, sy: number): Cell | null {
    const o = this.ringLayer;
    if (!o) return null;
    for (const c of this.cells) {
      const bx = o.x + c.x;
      const by = o.y + c.y;
      const inBtn = Math.hypot(sx - bx, sy - by) <= RING_BTN / 2 + 4;
      const inChip =
        Math.abs(sx - bx) <= c.w / 2 && sy >= by + RING_BTN / 2 && sy <= by + c.h - RING_BTN / 2 + 2;
      if (inBtn || inChip) return c;
    }
    return null;
  }

  private shake(c: Phaser.GameObjects.Container) {
    if (this.h.reduced()) return;
    const x0 = c.x;
    this.h.scene.tweens.add({
      targets: c,
      x: { from: x0 - 5, to: x0 + 5 },
      duration: 55,
      yoyo: true,
      repeat: 2,
      onComplete: () => c.setX(x0),
    });
  }

  private press(c: Cell) {
    const [up, down] = c.c.list as Phaser.GameObjects.Image[];
    if (!up || !down) return;
    up.setVisible(false);
    down.setVisible(true);
    this.h.scene.time.delayedCall(140, () => {
      if (!up.scene) return;
      up.setVisible(true);
      down.setVisible(false);
    });
  }

  private fire(c: Cell) {
    const t = this.target;
    const opt = c.opt;
    if (!t) return;
    this.press(c);
    if (opt.kind === 'info') {
      this.showInfo = !this.showInfo;
      this.buildRing(false);
      return;
    }
    if (opt.kind === 'cancel' && opt.entry) {
      if (opt.entry.status === 'in_progress' && this.confirm !== opt.entry.id) {
        this.confirm = opt.entry.id;
        this.on.onExplain('لو لغيته هيرجعلك نص التكلفة بس. دوس تاني للتأكيد');
        this.buildRing(false);
        return;
      }
      this.on.onCancel(opt.entry);
      this.closeRing();
      return;
    }
    const off = offText(opt);
    if (off) {
      this.shake(c.c);
      this.on.onExplain(off);
      return;
    }
    if (this.busy) return;
    this.on.onOrder(t, opt);
  }

  // ----------------------------------------------------------------- picking

  /** The own site or slot under a screen point (a finger's width), or null. */
  private pick(sx: number, sy: number): BuildTarget | null {
    const e = this.h.view().economy;
    if (!e) return null;
    let best: BuildTarget | null = null;
    let bestD = 26;
    for (const r of this.mineRegions()) {
      const near = (t: BuildTarget, at: Pt | null) => {
        if (!at) return;
        const [x, y] = this.h.screen(at);
        const d = Math.hypot(sx - x, sy - (y - 6));
        if (d < bestD) {
          bestD = d;
          best = t;
        }
      };
      (r.sites ?? []).forEach((_, position) =>
        near({ regionId: r.id, target: 'site', position }, this.h.sitePos(r.id, position)),
      );
      (r.slots ?? []).forEach((s, position) => {
        const t: BuildTarget = { regionId: r.id, target: 'slot', position };
        if (
          s.building ||
          slotCanBuild(r, position, e, gameNow()) ||
          e.queue.some((q) => q.regionId === r.id && q.target === 'slot' && q.position === position)
        )
          near(t, this.h.slotPos(r.id, position));
      });
    }
    return best;
  }

  /**
   * A tap at a screen point. Returns true when it was used (ring button, outside-the-ring close, dock
   * portrait, or a site/slot that opened a ring) so the map does not also open a region card.
   */
  tap(sx: number, sy: number, canPick: boolean): boolean {
    if (this.ringLayer) {
      const hit = this.ringHit(sx, sy);
      if (hit) this.fire(hit);
      else this.closeRing();
      return true;
    }
    if (!this.dockHidden) {
      const d = this.dockCells.find(
        (c) =>
          Math.abs(sx - c.x) <= DOCK_D / 2 + 5 &&
          sy >= c.y - DOCK_D / 2 - 5 &&
          sy <= c.y + DOCK_D / 2 + DOCK_PILL_H + 6,
      );
      if (d) {
        if (d.item.id !== 'more') {
          this.done.delete(d.item.id);
          this.h.flyToRegion(d.item.regionId);
          this.syncDock(true);
        }
        return true;
      }
    }
    if (!canPick) return false;
    const t = this.pick(sx, sy);
    if (!t) return false;
    this.open(t);
    return true;
  }

  // ----------------------------------------------------------------- pay animation

  /** The paid resources fly from their HUD cells to the building (nothing under reduced motion). */
  paid(cost: StockCost | undefined, t: BuildTarget) {
    if (!cost || this.h.reduced()) return;
    const at = this.anchorOf(t);
    if (!at) return;
    const s = this.h.scene;
    const { w } = this.h.size();
    const [tx, ty] = this.h.screen(at);
    let i = 0;
    STOCK_RESOURCES.forEach((id, index) => {
      if (!cost[id]) return;
      const [fx, fy] = hudCellCenter(index, w);
      const icon = resourceIcon(s, fx, fy, id, 20);
      if (!icon) return;
      this.h.hud.add(icon);
      s.tweens.add({
        targets: icon,
        x: tx,
        y: ty - 6,
        scale: icon.scale * 0.6,
        alpha: 0.2,
        duration: 650,
        delay: i++ * 70,
        ease: 'Cubic.easeIn',
        onComplete: () => icon.destroy(),
      });
    });
  }

  // ----------------------------------------------------------------- work dock

  /** A build or training batch just finished: its portrait stays with a gold ✓ until it is tapped. */
  markDone(d: DockDone) {
    this.done.set(d.id, d);
    this.syncDock(true);
  }

  private items(): DockItem[] {
    const view = this.h.view();
    return dockItems(
      view.economy as KingdomEconomyView | undefined,
      gameNow(),
      [...this.done.values()],
      view.armies,
      this.h.moveStarts(),
    );
  }

  /** Once a frame: refresh the dock's rings and timers twice a second. */
  tick(time: number) {
    if (time - this.lastTick < 500) return;
    this.lastTick = time;
    this.syncDock(false);
  }

  private syncDock(force: boolean) {
    const items = this.items();
    const sig = items.map((i) => `${i.id}${i.done ? '!' : ''}`).join();
    if (force || sig !== this.dockSig || !this.dock) {
      this.dockSig = sig;
      this.buildDock(items);
    }
    this.paintDock(items);
  }

  private portrait(art: DockArt): Phaser.GameObjects.Image | null {
    const s = this.h.scene;
    if (art.type === 'slot') {
      if (!s.textures.exists(this.h.slotTexture(art.building))) return null;
      const img = s.add.image(0, 3, this.h.slotTexture(art.building));
      return img.setScale(30 / Math.max(img.width, img.height));
    }
    if (art.type === 'site') {
      const icon = SITE_ICON[art.site];
      if (!s.textures.exists(icon.key)) return null;
      const img = s.add.image(0, 1, icon.key, icon.frame ?? 0);
      return img.setScale(32 / Math.max(img.width, img.height));
    }
    const key = this.h.unitTexture(art.type === 'army' ? 'warrior' : (UNIT_TEX[art.unit] ?? 'warrior'));
    if (!s.textures.exists(key)) return null;
    const img = s.add.image(0, 2, key, 0);
    return img.setScale(96 / img.width);
  }

  private buildDock(items: DockItem[]) {
    this.dock?.destroy();
    this.dockCells = [];
    if (!items.length) {
      this.dock = null;
      return;
    }
    const s = this.h.scene;
    const { shown, more } = visibleDock(items);
    const dock = s.add.container(0, 0);
    this.h.hud.add(dock);
    dock.setVisible(!this.dockHidden);
    const cells = [...shown, ...(more ? [{ id: 'more' } as DockItem] : [])];
    cells.forEach((item) => {
      const c = s.add.container(0, 0);
      const disc = s.add.circle(0, 0, DOCK_D / 2 - 2, WORLD.paper, 1).setStrokeStyle(2, WORLD.ink, 1);
      c.add(disc);
      if (item.id === 'more') {
        c.add(this.text(0, 0, `+${num(more)}`, 14, COLORS.ink));
      } else {
        const img = this.portrait(item.art);
        if (img) c.add(img);
        c.add(s.add.graphics().setName('ring'));
        const pill = s.add.rectangle(0, DOCK_D / 2 + 2 + DOCK_PILL_H / 2, 50, DOCK_PILL_H, WORLD.paper, 1);
        pill.setRounded(DOCK_PILL_H / 2).setStrokeStyle(2, WORLD.ink, 1);
        c.add(pill);
        c.add(
          this.text(0, DOCK_D / 2 + 2 + DOCK_PILL_H / 2, '', 12, item.done ? '#7a5208' : COLORS.ink).setName(
            'time',
          ),
        );
        if (item.done) {
          const badge = s.add.container(DOCK_D / 2 - 6, -DOCK_D / 2 + 6);
          const g = s.add.graphics();
          g.fillStyle(GOLD, 1).fillCircle(0, 0, 11).lineStyle(2, WORLD.ink, 1).strokeCircle(0, 0, 11);
          g.lineStyle(3, WORLD.ink, 1).beginPath().moveTo(-5, 0).lineTo(-1, 4).lineTo(6, -4).strokePath();
          badge.add(g);
          c.add(badge);
          if (!this.h.reduced())
            s.tweens.add({
              targets: badge,
              y: badge.y - 5,
              duration: 380,
              yoyo: true,
              repeat: -1,
              ease: 'Sine.easeOut',
            });
        }
      }
      dock.add(c);
      this.dockCells.push({ item, x: 0, y: 0, c });
    });
    this.dock = dock;
    this.placeDock();
  }

  /** RTL row, first portrait at the right, centred above the bottom edge. */
  private placeDock() {
    const { w, h } = this.h.size();
    const n = this.dockCells.length;
    const total = n * DOCK_D + (n - 1) * DOCK_GAP;
    const y = h - 16 - DOCK_PILL_H - 2 - DOCK_D / 2;
    this.dockCells.forEach((cell, i) => {
      cell.x = w / 2 + total / 2 - DOCK_D / 2 - i * (DOCK_D + DOCK_GAP);
      cell.y = y;
      cell.c.setPosition(cell.x, cell.y);
    });
  }

  private paintDock(items: DockItem[]) {
    const byId = new Map(items.map((i) => [i.id, i]));
    for (const cell of this.dockCells) {
      const item = byId.get(cell.item.id);
      if (!item || cell.item.id === 'more') continue;
      cell.item = item;
      const g = cell.c.getByName('ring') as Phaser.GameObjects.Graphics;
      const r = DOCK_D / 2 - 2;
      g.clear();
      g.lineStyle(4, WORLD.ink, 0.25)
        .beginPath()
        .arc(0, 0, r - 1, 0, Math.PI * 2)
        .strokePath();
      if (item.progress > 0)
        g.lineStyle(4, item.done ? GOLD : 0x2e6a3a, 1)
          .beginPath()
          .arc(0, 0, r - 1, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * item.progress)
          .strokePath();
      const t = cell.c.getByName('time') as Phaser.GameObjects.Text;
      const label = item.done ? 'خلص' : countdown(item.leftMs);
      if (t.getData('label') !== label) {
        t.setData('label', label);
        setKitText(t, label);
      }
    }
  }

  /** Called when the screen size or camera changes (the dock stays at the bottom; the ring follows its anchor). */
  layoutAll() {
    this.layout();
    if (this.dockCells.length) this.placeDock();
  }
}
