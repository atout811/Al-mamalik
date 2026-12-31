import type { SimUnit } from '@mamalik/shared';
/**
 * Building on the map itself (Option A, 2026-12-05: Region Spotlight + Bottom Thumb-Zone Build Tray).
 * Replaces overlapping world-space pulsing hammers and radial rings with:
 * - clean standing slot buildings + soft contact shadows at rest (zero resting hammer clutter);
 * - clean tappable ground pedestals ONLY inside the spotlighted region;
 * - a fixed Phaser WoodTable bottom tray (`buildTray.ts`) with 3 zero-overlap RTL cards per page,
 *   building/upgrade costs, instant 90ms squash + Dust_01 juice, and flying paid resource icons;
 * - the work dock above the bottom edge (hidden automatically while the build tray is open).
 */
import type Phaser from 'phaser';
import {
  STOCK_RESOURCES,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type SeasonMapView,
  type SlotBuilding,
  type StockCost,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { markDirty } from '../ui/gameLife.ts';
import { COLORS, kitText, Patch, pedestalKey, selectRingKey, setKitText, WORLD } from '../ui/kit/index.ts';
import { fxKey, ICON, iconKey, T_SHADOW } from '../ui/gameArt.ts';
import { resourceIcon } from './buildUi.ts';
import { hudCellCenter } from './hudLayout.ts';
import {
  levelLook,
  offText,
  shortTime,
  slotCanBuild,
  type BuildTarget,
  type RingOption,
} from './buildRing.ts';
import { seasonByHand } from './seasonClock.ts';
import {
  buildTrayModel,
  SLOT_SHORT_ROLE,
  TRAY_CARDS_PER_PAGE,
  trayGeometry,
  type TrayOverviewItem,
  type TrayRect,
  type TrayViewModel,
} from './buildTray.ts';
import { dockTime, num } from './economyView.ts';
import { gameNow } from './gameClock.ts';
import { SITE_ICON, STAR_EMPTY_KEY, STAR_KEY } from './siteArt.ts';
import {
  dockItems,
  dockRow,
  type DockArt,
  type DockDone,
  type DockItem,
  type MoveStarts,
} from './workDock.ts';
import type { Pt } from './mapGeometry.ts';
import { mapSoldierFrame } from './mapSoldiers.ts';

type Layer = Phaser.GameObjects.Layer;

export const RING_BTN = 52;
const DOCK_D = 48;
const DOCK_GAP = 8;
const DOCK_PILL_H = 18;
const GOLD = 0xffd54a;
const PIP_ICON = 13;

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
  slotTexture: (b: SlotBuilding) => string;
  /** The painted soldier in my colour, or null while it loads. */
  unitTexture: (u: SimUnit) => string | null;
  addClose: (o: Phaser.GameObjects.GameObject) => void;
  dropClose: (list: Phaser.GameObjects.GameObject[]) => void;
  focusAt: (p: Pt) => void;
  flyToRegion: (regionId: string) => void;
  levelMarks: (at: Pt, level: number, list: Phaser.GameObjects.GameObject[]) => void;
  moveStarts: () => MoveStarts;
};

export type BuildHandlers = {
  onOrder: (t: BuildTarget, o: RingOption) => void;
  onCancel: (entry: BuildQueueEntryView) => void;
  onExplain: (text: string) => void;
  onPickTarget: (t: BuildTarget) => boolean;
  onSpotlight?: (regionId: string | null) => void;
  /** The dock's row was rebuilt (its width may have changed). */
  onDock?: () => void;
  onTrain?: (regionId: string) => void;
  onFormation?: (regionId: string) => void;
};

type HitBox = { rect: TrayRect; c: Phaser.GameObjects.Container; onTap: () => void };
type DockCell = { item: DockItem; x: number; y: number; c: Phaser.GameObjects.Container };

/** The dock's own chips, beside the orders: "+n" and the button that clears every finished order. */
const MORE_ID = 'more';
const CLEAR_ID = 'clear';
const isOrder = (item: DockItem): boolean => item.id !== MORE_ID && item.id !== CLEAR_ID;

const inBox = (r: TrayRect, x: number, y: number): boolean =>
  x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

export class MapBuild {
  private marks: Phaser.GameObjects.GameObject[] = [];
  private trayLayer: Phaser.GameObjects.Container | null = null;
  private ringMark: Phaser.GameObjects.Image | null = null;
  private hits: HitBox[] = [];
  private regionId: string | null = null;
  private target: BuildTarget | null = null;
  private page = 0;
  private confirm: string | null = null;
  private busy = false;
  private dock: Phaser.GameObjects.Container | null = null;
  private dockCells: DockCell[] = [];
  private dockSig = '';
  private dockHidden = false;
  private bottomOffset = 72;
  private lastTick = -1e9;
  private readonly done = new Map<string, DockDone>();

  constructor(
    private readonly h: BuildHost,
    private readonly on: BuildHandlers,
  ) {}

  // ----------------------------------------------------------------- state

  get ringOpen(): boolean {
    return this.regionId !== null;
  }

  get spotlightRegion(): string | null {
    return this.regionId;
  }

  setBusy(busy: boolean) {
    this.busy = busy;
    if (this.regionId) this.buildTray(false);
    markDirty(this.h.scene.game);
  }

  setDockHidden(hidden: boolean) {
    this.dockHidden = hidden;
    this.syncDockVisibility();
    if (hidden) this.closeRing();
    markDirty(this.h.scene.game);
  }

  setBottomOffset(px: number) {
    const next = Math.max(16, Math.round(px));
    if (next === this.bottomOffset) return;
    this.bottomOffset = next;
    if (this.dockCells.length) this.placeDock();
    markDirty(this.h.scene.game);
  }

  /** Height the dock takes above the bars when its row reaches the buttons at the screen's edge; else 0. */
  dockRoom(w: number): number {
    const n = this.dockCells.length;
    const half = (n * DOCK_D + (n - 1) * DOCK_GAP) / 2;
    return n && w / 2 + half > w - 74 ? DOCK_D + DOCK_PILL_H + 12 : 0;
  }

  hasPendingDock(): boolean {
    return this.dockCells.some((c) => isOrder(c.item) && !c.item.done);
  }

  private syncDockVisibility() {
    this.dock?.setVisible(!this.dockHidden && !this.ringOpen);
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

  // ----------------------------------------------------------------- ground: buildings & spotlight pedestals

  /** Draw standing slot buildings cleanly at rest; show tappable empty pedestals ONLY in spotlight mode. */
  redraw() {
    for (const o of this.marks) this.h.scene.tweens.killTweensOf(o);
    this.h.dropClose(this.marks);
    for (const o of this.marks) o.destroy();
    this.marks = [];
    const view = this.h.view();
    const e = view.economy;
    if (e) {
      for (const r of this.mineRegions()) {
        const focused = r.id === this.regionId;
        (r.slots ?? []).forEach((s, position) => {
          const at = this.h.slotPos(r.id, position);
          if (!at) return;
          if (s.building) {
            this.slotBuilding(at, s.building as SlotBuilding, s.level);
          } else if (
            focused &&
            !e.queue.some((q) => q.regionId === r.id && q.target === 'slot' && q.position === position) &&
            slotCanBuild(r, position, e, gameNow())
          ) {
            this.buildPedestal(at);
          }
        });
      }
    }
    if (this.regionId) this.refreshTray();
    this.syncDock(true);
  }

  private keep<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.h.world.add(o);
    this.h.addClose(o);
    this.marks.push(o);
    return o;
  }

  /** Clean ground pedestal shown only inside the focused/spotlighted region for empty slots. */
  private buildPedestal([x, y]: Pt) {
    const s = this.h.scene;
    const plate = s.add.image(0, 2, pedestalKey(s)).setDisplaySize(44, 29);
    const parts: Phaser.GameObjects.GameObject[] = [plate];
    if (s.textures.exists(iconKey(ICON.hammer))) {
      parts.push(s.add.image(0, -3, iconKey(ICON.hammer)).setDisplaySize(22, 22));
    }
    const c = s.add.container(x, y, parts).setDepth(12 + y);
    this.keep(c);
  }

  /** Standing barracks, fort, watchtower or storehouse on a soft contact shadow. */
  private slotBuilding([x, y]: Pt, b: SlotBuilding, level: number) {
    const s = this.h.scene;
    const key = this.h.slotTexture(b);
    if (!s.textures.exists(key)) return;
    if (s.textures.exists(T_SHADOW)) {
      const sh = s.add
        .image(x, y + 8, T_SHADOW)
        .setDisplaySize(32, 14)
        .setAlpha(0.28)
        .setDepth(10 + y);
      this.keep(sh);
    }
    const look = levelLook(level);
    const img = s.add
      .image(x, y + 8, key)
      .setOrigin(0.5, 0.85)
      .setDepth(12 + y);
    img.setScale((34 * look.scale) / Math.max(img.width, img.height));
    this.keep(img);
    const extra: Phaser.GameObjects.GameObject[] = [];
    this.h.levelMarks([x, y + 8], level, extra);
    for (const o of extra) this.marks.push(o);
  }

  // ----------------------------------------------------------------- Spotlight + Bottom Thumb Tray

  open(t: BuildTarget) {
    this.openRegion(t.regionId, t);
  }

  openRegion(regionId: string, initialTarget: BuildTarget | null = null) {
    const view = this.h.view();
    const r = view.regions.find((x) => x.id === regionId);
    if (!r || r.ownerId !== view.myKingdomId || r.fog === 'unseen') return;
    const wasOpen = this.regionId === regionId;
    this.regionId = regionId;
    this.target = initialTarget;
    this.page = 0;
    this.confirm = null;
    this.on.onSpotlight?.(regionId);
    if (!wasOpen) this.redraw();
    else this.buildTray(false);
    this.syncDockVisibility();
    if (!wasOpen) this.buildTray(true);
  }

  selectTarget(t: BuildTarget | null) {
    if (!this.regionId) return;
    this.target = t;
    this.page = 0;
    this.confirm = null;
    this.buildTray(false);
  }

  closeRing() {
    if (!this.regionId && !this.trayLayer && !this.ringMark) return;
    const hadRegion = this.regionId !== null;
    this.regionId = null;
    this.target = null;
    this.page = 0;
    this.confirm = null;
    this.trayLayer?.destroy();
    this.ringMark?.destroy();
    this.trayLayer = this.ringMark = null;
    this.hits = [];
    if (hadRegion) {
      this.on.onSpotlight?.(null);
      this.redraw();
    }
    this.syncDockVisibility();
    markDirty(this.h.scene.game);
  }

  private refreshTray() {
    if (!this.regionId) return;
    const r = this.h.view().regions.find((x) => x.id === this.regionId);
    if (!r || r.ownerId !== this.h.view().myKingdomId) {
      this.closeRing();
      return;
    }
    this.buildTray(false);
  }

  private text(x: number, y: number, str: string, size: number, color: string, bold = true) {
    return kitText(this.h.scene, x, y, str, { size, bold, color, align: 'center' })
      .setOrigin(0.5)
      .setResolution(Math.min(2, Math.max(1, this.h.dpr)));
  }

  private buildTray(animate: boolean) {
    const regionId = this.regionId;
    if (!regionId) return;
    const view = this.h.view();
    const r = view.regions.find((x) => x.id === regionId);
    const e = view.economy;
    if (!r || !e) return;

    this.trayLayer?.destroy();
    this.ringMark?.destroy();
    this.ringMark = null;
    this.hits = [];

    const s = this.h.scene;
    const { w, h } = this.h.size();
    const g = trayGeometry(w, h);
    const model = buildTrayModel(r, this.target, e, gameNow(), this.h.decreeMultiplier());

    // Highlight the currently selected site or slot on the spotlighted map above.
    if (this.target) {
      // Painted gold ring (radius 44 of 128 px) shown at radius ~21 px, breathing softly.
      const mark = s.add.image(0, 0, selectRingKey(s)).setDepth(500).setDisplaySize(61, 61);
      s.tweens.add({
        targets: mark,
        scale: mark.scale * 1.06,
        duration: 700,
        yoyo: true,
        repeat: -1,
        ease: 'Sine.easeInOut',
      });
      this.h.hud.add(mark);
      this.ringMark = mark;
    }

    const tray = s.add.container(0, 0).setDepth(600);
    this.h.hud.add(tray);
    this.trayLayer = tray;

    // Wooden tray background (`WoodTable` 9-slice, matching HUD & Arena).
    const panel = new Patch(s, 'table', g.x - 4, g.y, g.w + 8, g.h + 12, 0.5);
    tray.add(panel);

    // Header title (RTL start = right edge)
    const titleX = g.x + g.w - 14;
    const titleMaxW = Math.max(80, g.w - 208);
    const title = kitText(s, titleX, g.y + 18, model.title, {
      size: 16,
      bold: true,
      color: COLORS.cream,
      align: 'start',
    })
      .setOrigin(1, 0.5)
      .setResolution(Math.min(2, Math.max(1, this.h.dpr)));
    if (title.width > titleMaxW) title.setScale(titleMaxW / title.width);
    const sub = kitText(s, titleX, g.y + 37, model.subtitle, {
      size: 12,
      bold: false,
      color: '#e5d4b3',
      align: 'start',
    })
      .setOrigin(1, 0.5)
      .setResolution(Math.min(2, Math.max(1, this.h.dpr)));
    if (sub.width > titleMaxW) sub.setScale(titleMaxW / sub.width);
    tray.add([title, sub]);

    // Header action buttons (RTL end = left edge)
    tray.add(this.makeRoundClose(g.closeBtn, () => this.closeRing()));
    if (model.mode === 'overview') {
      tray.add(
        this.makePillBtn(g.formBtn, seasonByHand() ? 'الدفاع' : 'تشكيلة', 'blue', () => {
          this.closeRing();
          this.on.onFormation?.(regionId);
        }),
      );
      tray.add(
        this.makePillBtn(g.trainBtn, 'تدريب', 'blue', () => {
          this.closeRing();
          this.on.onTrain?.(regionId);
        }),
      );
    } else {
      tray.add(
        this.makePillBtn(g.backBtn, '‹ الكل', 'blue', () => {
          this.selectTarget(null);
        }),
      );
    }

    if (model.mode === 'overview') {
      this.renderPagedOverview(tray, g, model);
    } else if (model.mode === 'slot_pick') {
      this.renderSlotPicker(tray, g, model);
    } else {
      this.renderInspect(tray, g, model);
    }

    this.layout();
    markDirty(this.h.scene.game);
    if (animate && !this.h.reduced()) {
      tray.y = 48;
      tray.alpha = 0.2;
      s.tweens.add({
        targets: tray,
        y: 0,
        alpha: 1,
        duration: 180,
        ease: 'Cubic.easeOut',
      });
    }
  }

  private renderPagedOverview(
    tray: Phaser.GameObjects.Container,
    g: ReturnType<typeof trayGeometry>,
    model: Extract<TrayViewModel, { mode: 'overview' }>,
  ) {
    const items = model.items;
    const totalPages = Math.max(1, Math.ceil(items.length / TRAY_CARDS_PER_PAGE));
    if (this.page >= totalPages) this.page = 0;
    const slice = items.slice(this.page * TRAY_CARDS_PER_PAGE, (this.page + 1) * TRAY_CARDS_PER_PAGE);

    slice.forEach((item, idx) => {
      const rect = g.cardRect(idx, slice.length);
      tray.add(this.overviewCard(rect, item));
    });

    if (totalPages > 1) {
      this.renderPager(tray, g, totalPages);
    }
  }

  private overviewCard(rect: TrayRect, item: TrayOverviewItem): Phaser.GameObjects.Container {
    const s = this.h.scene;
    const c = s.add.container(rect.x, rect.y);
    const bg = s.add
      .rectangle(rect.w / 2, rect.h / 2, rect.w, rect.h, WORLD.paper, 1)
      .setRounded(10)
      .setStrokeStyle(2, item.tone === 'gold' ? 0xc28a1a : WORLD.ink, 1);
    c.add(bg);

    // Art icon
    const iconY = 34;
    if (item.siteKind) {
      const ic = SITE_ICON[item.siteKind];
      if (s.textures.exists(ic.key)) {
        const img = s.add.image(rect.w / 2, iconY, ic.key, ic.frame ?? 0);
        img.setScale((38 / Math.max(img.width, img.height)) * (item.siteKind === 'forest' ? 1.2 : 1));
        c.add(img);
      }
    } else if (item.slotBuilding) {
      const key = this.h.slotTexture(item.slotBuilding);
      if (s.textures.exists(key)) {
        const img = s.add.image(rect.w / 2, iconY, key);
        img.setScale(38 / Math.max(img.width, img.height));
        c.add(img);
      }
    } else if (s.textures.exists(iconKey(ICON.hammer))) {
      const ring = s.add.circle(rect.w / 2, iconY, 19, 0xead8b1, 1).setStrokeStyle(2, WORLD.ink, 0.7);
      c.add(ring);
      c.add(s.add.image(rect.w / 2, iconY, iconKey(ICON.hammer)).setDisplaySize(22, 22));
    }

    // Stars for sites
    if (item.stars !== undefined) {
      for (let st = 0; st < 3; st++) {
        c.add(
          s.add
            .image(rect.w / 2 + (1 - st) * 14, 62, st < item.stars ? STAR_KEY : STAR_EMPTY_KEY)
            .setDisplaySize(12, 12),
        );
      }
    }

    const title = this.text(rect.w / 2, item.stars !== undefined ? 82 : 76, item.title, 13, COLORS.ink);
    if (title.width > rect.w - 10) title.setScale((rect.w - 10) / title.width);
    c.add(title);

    // Action/level pill at bottom of card
    const pillColor =
      item.tone === 'gold'
        ? 0xf2c14e
        : item.tone === 'good'
          ? 0x2e6a3a
          : item.tone === 'warn'
            ? 0x3d8aa6
            : 0x8a5a3a;
    const pillTextColor = item.tone === 'gold' ? COLORS.ink : COLORS.cream;
    const pill = s.add
      .rectangle(rect.w / 2, rect.h - 18, rect.w - 16, 22, pillColor, 1)
      .setRounded(7)
      .setStrokeStyle(1.5, WORLD.ink, 1);
    const badge = this.text(rect.w / 2, rect.h - 18, item.badge, 12, pillTextColor);
    c.add([pill, badge]);

    this.hits.push({ rect, c, onTap: () => this.selectTarget(item.target) });
    return c;
  }

  private renderSlotPicker(
    tray: Phaser.GameObjects.Container,
    g: ReturnType<typeof trayGeometry>,
    model: Extract<TrayViewModel, { mode: 'slot_pick' }>,
  ) {
    const opts = model.options;
    const totalPages = Math.max(1, Math.ceil(opts.length / TRAY_CARDS_PER_PAGE));
    if (this.page >= totalPages) this.page = 0;
    const slice = opts.slice(this.page * TRAY_CARDS_PER_PAGE, (this.page + 1) * TRAY_CARDS_PER_PAGE);

    slice.forEach((opt, idx) => {
      const rect = g.cardRect(idx, slice.length);
      tray.add(this.slotOptionCard(rect, model.target, opt));
    });

    if (totalPages > 1) this.renderPager(tray, g, totalPages);
  }

  private slotOptionCard(rect: TrayRect, target: BuildTarget, opt: RingOption): Phaser.GameObjects.Container {
    const s = this.h.scene;
    const c = s.add.container(rect.x, rect.y);
    const off = this.busy || !!opt.blocked || !!opt.short?.length;
    const bg = s.add
      .rectangle(rect.w / 2, rect.h / 2, rect.w, rect.h, WORLD.paper, 1)
      .setRounded(10)
      .setStrokeStyle(2, off ? 0x8a5a3a : WORLD.ink, 1);
    c.add(bg);
    if (off) c.setAlpha(0.76);

    if (opt.building && s.textures.exists(this.h.slotTexture(opt.building))) {
      const img = s.add.image(rect.w / 2, 24, this.h.slotTexture(opt.building));
      img.setScale(32 / Math.max(img.width, img.height));
      c.add(img);
    }

    const name = this.text(rect.w / 2, 49, opt.label, 13, COLORS.ink);
    if (name.width > rect.w - 8) name.setScale((rect.w - 8) / name.width);
    c.add(name);

    const roleStr = opt.building ? SLOT_SHORT_ROLE[opt.building] : '';
    const role = this.text(rect.w / 2, 65, roleStr, 11, COLORS.inkSoft, false);
    if (role.width > rect.w - 8) role.setScale((rect.w - 8) / role.width);
    c.add(role);

    this.drawCostRows(c, rect.w / 2, 84, opt, rect.w - 10);

    const btnColor = off ? 0x6f685f : 0x2d748f;
    const btn = s.add
      .rectangle(rect.w / 2, rect.h - 15, rect.w - 14, 22, btnColor, 1)
      .setRounded(7)
      .setStrokeStyle(1.5, WORLD.ink, 1);
    const btnLabel = opt.durationMs ? `ابني · ${shortTime(opt.durationMs)}` : 'ابني';
    const bt = this.text(rect.w / 2, rect.h - 15, btnLabel, 11, COLORS.cream);
    if (bt.width > rect.w - 20) bt.setScale((rect.w - 20) / bt.width);
    c.add([btn, bt]);

    this.hits.push({
      rect,
      c,
      onTap: () => this.fireOption(c, target, opt),
    });
    return c;
  }

  private renderInspect(
    tray: Phaser.GameObjects.Container,
    g: ReturnType<typeof trayGeometry>,
    model: Extract<TrayViewModel, { mode: 'inspect' }>,
  ) {
    const s = this.h.scene;
    const rect = g.singleCard;
    const c = s.add.container(rect.x, rect.y);
    const bg = s.add
      .rectangle(rect.w / 2, rect.h / 2, rect.w, rect.h, WORLD.paper, 1)
      .setRounded(12)
      .setStrokeStyle(2, WORLD.ink, 1);
    c.add(bg);

    // Right side: sprite + title + effect line
    if (model.siteKind) {
      const ic = SITE_ICON[model.siteKind];
      if (s.textures.exists(ic.key)) {
        const img = s.add.image(rect.w - 34, 42, ic.key, ic.frame ?? 0);
        img.setScale((44 / Math.max(img.width, img.height)) * (model.siteKind === 'forest' ? 1.2 : 1));
        c.add(img);
      }
    } else if (model.slotBuilding) {
      const key = this.h.slotTexture(model.slotBuilding);
      if (s.textures.exists(key)) {
        const img = s.add.image(rect.w - 34, 42, key);
        img.setScale(44 / Math.max(img.width, img.height));
        c.add(img);
      }
    }

    const tx = rect.w - 66;
    const tw = Math.max(120, rect.w - 82);
    const title = kitText(s, tx, 26, model.title, { size: 16, bold: true, color: COLORS.ink, align: 'start' })
      .setOrigin(1, 0.5)
      .setResolution(Math.min(2, Math.max(1, this.h.dpr)));
    if (title.width > tw) title.setScale(tw / title.width);
    const eff = kitText(s, tx, 50, model.effectLine, {
      size: 13,
      bold: false,
      color: COLORS.inkSoft,
      align: 'start',
      width: tw,
    })
      .setOrigin(1, 0.5)
      .setResolution(Math.min(2, Math.max(1, this.h.dpr)));
    c.add([title, eff]);

    if (model.primary) {
      const opt = model.primary;
      const confirming = opt.kind === 'cancel' && opt.entry && this.confirm === opt.entry.id;
      const off = this.busy || (opt.kind !== 'cancel' && (!!opt.blocked || !!opt.short?.length));
      if (opt.cost) {
        this.drawCostRows(c, rect.w - 110, 88, opt, rect.w - 28, true);
      }
      const btnW = Math.min(180, Math.floor(rect.w * 0.48));
      const btnH = 44;
      const btnRect: TrayRect = { x: rect.x + 12, y: rect.y + rect.h - btnH - 12, w: btnW, h: btnH };
      const localBtnX = 12 + btnW / 2;
      const localBtnY = rect.h - btnH / 2 - 12;
      const btnFill = opt.kind === 'cancel' ? 0x8a2a20 : off ? 0x6f685f : 0x2d748f;
      const btnBg = s.add
        .rectangle(localBtnX, localBtnY, btnW, btnH, btnFill, 1)
        .setRounded(10)
        .setStrokeStyle(2, confirming ? GOLD : WORLD.ink, 1);
      const label = confirming
        ? 'أكيد؟ دوس تاني'
        : opt.kind === 'cancel'
          ? 'إلغاء البناء'
          : opt.durationMs
            ? `${opt.label} · ${shortTime(opt.durationMs)}`
            : opt.label;
      const bt = this.text(localBtnX, localBtnY, label, 14, COLORS.cream);
      if (bt.width > btnW - 14) bt.setScale((btnW - 14) / bt.width);
      c.add([btnBg, bt]);
      this.hits.push({
        rect: btnRect,
        c,
        onTap: () => this.fireOption(c, model.target, opt),
      });
    } else if (model.maxed) {
      const donePill = s.add
        .rectangle(rect.w / 2, rect.h - 28, 160, 34, 0x2e6a3a, 1)
        .setRounded(10)
        .setStrokeStyle(2, WORLD.ink, 1);
      c.add([donePill, this.text(rect.w / 2, rect.h - 28, 'وصل لأعلى مستوى ✓', 13, COLORS.cream)]);
    }

    tray.add(c);
  }

  private drawCostRows(
    c: Phaser.GameObjects.Container,
    cx: number,
    y: number,
    opt: RingOption,
    maxW: number,
    singleRow = false,
  ) {
    if (!opt.cost) return;
    const s = this.h.scene;
    const short = new Set(opt.short?.map((q) => q.id));
    const pips = STOCK_RESOURCES.filter((id) => opt.cost?.[id]).map((id) => ({
      id,
      txt: this.text(0, 0, num(opt.cost?.[id] ?? 0), 11, short.has(id) ? COLORS.bad : COLORS.ink),
    }));
    const perRow = singleRow ? 4 : 2;
    const rows: (typeof pips)[] = [];
    for (let i = 0; i < pips.length; i += perRow) rows.push(pips.slice(i, i + perRow));
    rows.forEach((row, rIdx) => {
      const rw = row.reduce((sum, p) => sum + PIP_ICON + 2 + p.txt.width + 6, -6);
      const scale = rw > maxW ? maxW / rw : 1;
      const rowC = s.add.container(cx, y + rIdx * 16).setScale(scale);
      let px = -rw / 2;
      for (const p of row) {
        const icon = resourceIcon(s, px + PIP_ICON / 2, 0, p.id, PIP_ICON);
        if (icon) rowC.add(icon);
        p.txt.setPosition(px + PIP_ICON + 2 + p.txt.width / 2, 0);
        rowC.add(p.txt);
        px += PIP_ICON + 2 + p.txt.width + 6;
      }
      c.add(rowC);
    });
  }

  private renderPager(
    tray: Phaser.GameObjects.Container,
    g: ReturnType<typeof trayGeometry>,
    totalPages: number,
  ) {
    tray.add(
      this.makePillBtn(g.prevBtn, '‹ السابق', 'blue', () => {
        this.page = (this.page - 1 + totalPages) % totalPages;
        this.buildTray(false);
      }),
    );
    tray.add(
      this.makePillBtn(g.nextBtn, 'التالي ›', 'blue', () => {
        this.page = (this.page + 1) % totalPages;
        this.buildTray(false);
      }),
    );
    const label = this.text(
      g.x + g.w / 2,
      g.prevBtn.y + g.prevBtn.h / 2,
      `${arDigits(this.page + 1)} / ${arDigits(totalPages)}`,
      12,
      COLORS.cream,
    );
    tray.add(label);
  }

  private makeRoundClose(rect: TrayRect, onTap: () => void): Phaser.GameObjects.Container {
    const s = this.h.scene;
    const c = s.add.container(rect.x + rect.w / 2, rect.y + rect.h / 2);
    const k = rect.w / 128;
    const up = s.add.image(0, 0, 'ts:ui:roundRed').setScale(k);
    c.add(up);
    const ic = iconKey(ICON.close);
    if (s.textures.exists(ic)) c.add(s.add.image(0, 0, ic).setScale(0.34));
    this.hits.push({ rect, c, onTap });
    return c;
  }

  private makePillBtn(
    rect: TrayRect,
    label: string,
    _tone: 'blue',
    onTap: () => void,
  ): Phaser.GameObjects.Container {
    const s = this.h.scene;
    const c = s.add.container(rect.x, rect.y);
    const bg = s.add
      .rectangle(rect.w / 2, rect.h / 2, rect.w, rect.h, 0x2d748f, 1)
      .setRounded(9)
      .setStrokeStyle(2, WORLD.ink, 1);
    const t = this.text(rect.w / 2, rect.h / 2, label, 12, COLORS.cream);
    if (t.width > rect.w - 10) t.setScale((rect.w - 10) / t.width);
    c.add([bg, t]);
    this.hits.push({ rect, c, onTap });
    return c;
  }

  private fireOption(c: Phaser.GameObjects.Container, t: BuildTarget, opt: RingOption) {
    if (opt.kind === 'cancel' && opt.entry) {
      if (opt.entry.status === 'in_progress' && this.confirm !== opt.entry.id) {
        this.confirm = opt.entry.id;
        this.on.onExplain('لو لغيته هيرجعلك نص التكلفة بس. دوس تاني للتأكيد');
        this.buildTray(false);
        return;
      }
      this.on.onCancel(opt.entry);
      return;
    }
    const off = offText(opt);
    if (off) {
      this.shake(c);
      this.on.onExplain(off);
      return;
    }
    if (this.busy) return;
    this.pulseCard(c);
    this.on.onOrder(t, opt);
  }

  private pulseCard(c: Phaser.GameObjects.Container) {
    if (this.h.reduced()) return;
    this.h.scene.tweens.add({
      targets: c,
      scaleX: 0.94,
      scaleY: 0.94,
      duration: 60,
      yoyo: true,
      ease: 'Quad.easeOut',
    });
  }

  private shake(c: Phaser.GameObjects.Container) {
    if (this.h.reduced()) return;
    const x0 = c.x;
    this.h.scene.tweens.add({
      targets: c,
      x: x0 + 6,
      duration: 50,
      yoyo: true,
      repeat: 3,
      onComplete: () => {
        if (c.scene) c.x = x0;
      },
    });
  }

  layout() {
    if (!this.regionId) return;
    if (this.ringMark && this.target) {
      const at = this.anchorOf(this.target);
      if (at) {
        const [ax, ay] = this.h.screen(at);
        this.ringMark.setPosition(ax, ay);
      }
    }
  }

  // ----------------------------------------------------------------- picking & tap

  /** The own site or slot under a screen point, or null. Optionally restricted to one region. */
  pick(sx: number, sy: number, onlyRegionId?: string): BuildTarget | null {
    const e = this.h.view().economy;
    if (!e) return null;
    let best: BuildTarget | null = null;
    let bestD = onlyRegionId ? 34 : 26;
    for (const r of this.mineRegions()) {
      if (onlyRegionId && r.id !== onlyRegionId) continue;
      const near = (t: BuildTarget, at: Pt | null) => {
        if (!at) return;
        const [x, y] = this.h.screen(at);
        const d = Math.hypot(sx - x, sy - (y - 4));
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

  /** Handle taps on the bottom tray, spotlighted sites/slots, or work dock. */
  tap(sx: number, sy: number, canPick: boolean): boolean {
    if (this.regionId && this.trayLayer) {
      const { w, h } = this.h.size();
      const g = trayGeometry(w, h);
      if (sx >= g.x && sx <= g.x + g.w && sy >= g.y) {
        const hit = this.hits.find((b) => inBox(b.rect, sx, sy));
        if (hit) hit.onTap();
        return true;
      }
      // Tap above the tray: either select another site/slot in the spotlighted region or close spotlight.
      const inside = this.pick(sx, sy, this.regionId);
      if (inside) {
        this.selectTarget(inside);
        return true;
      }
      this.closeRing();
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
        if (d.item.id === CLEAR_ID) {
          // Every finished one, also those behind the "+n" chip; running orders stay.
          for (const item of this.items()) if (item.done) this.done.delete(item.id);
          this.syncDock(true);
          markDirty(this.h.scene.game);
        } else if (isOrder(d.item)) {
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
    return this.on.onPickTarget(t);
  }

  // ----------------------------------------------------------------- pay animation & juice

  /** Resource icons fly from the HUD into the building + 90ms Dust_01 build juice. */
  paid(cost: StockCost | undefined, t: BuildTarget) {
    const at = this.anchorOf(t);
    if (!at) return;
    const s = this.h.scene;
    if (!this.h.reduced()) {
      const dustKey = fxKey('dust1');
      if (s.textures.exists(dustKey)) {
        const fx = s.add.sprite(at[0], at[1], dustKey, 0).setDepth(5002).setScale(0.65);
        this.h.world.add(fx);
        fx.play(dustKey);
        fx.once('animationcomplete', () => fx.destroy());
      }
    }
    if (!cost) return;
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
    markDirty(s.game);
  }

  // ----------------------------------------------------------------- work dock

  markDone(d: DockDone) {
    this.done.set(d.id, d);
    this.syncDock(true);
    markDirty(this.h.scene.game);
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
    const key = this.h.unitTexture(art.type === 'army' ? 'swordsman' : art.unit);
    if (!key) return null;
    return s.add.image(0, 1, key, mapSoldierFrame('se', 'idle', 0)).setDisplaySize(42, 42);
  }

  private buildDock(items: DockItem[]) {
    this.dock?.destroy();
    this.dockCells = [];
    if (!items.length) {
      this.dock = null;
      this.on.onDock?.();
      return;
    }
    const s = this.h.scene;
    const { clear, shown, more } = dockRow(items);
    const dock = s.add.container(0, 0);
    this.h.hud.add(dock);
    dock.setVisible(!this.dockHidden && !this.ringOpen);
    const cells = [
      ...(clear ? [{ id: CLEAR_ID } as DockItem] : []),
      ...shown,
      ...(more ? [{ id: MORE_ID } as DockItem] : []),
    ];
    cells.forEach((item) => {
      const c = s.add.container(0, 0);
      const disc = s.add.circle(0, 0, DOCK_D / 2 - 2, WORLD.paper, 1).setStrokeStyle(2, WORLD.ink, 1);
      c.add(disc);
      if (item.id === MORE_ID) {
        c.add(this.text(0, 0, `+${num(more)}`, 14, COLORS.ink));
      } else if (item.id === CLEAR_ID) {
        disc.setFillStyle(GOLD, 1);
        const g = s.add.graphics().lineStyle(4, WORLD.ink, 1);
        for (const dx of [-5, 5])
          g.beginPath()
            .moveTo(dx - 8, 1)
            .lineTo(dx - 2, 7)
            .lineTo(dx + 8, -6)
            .strokePath();
        c.add(g);
        const y = DOCK_D / 2 + 2 + DOCK_PILL_H / 2;
        const pill = s.add.rectangle(0, y, 50, DOCK_PILL_H, WORLD.paper, 1);
        pill.setRounded(DOCK_PILL_H / 2).setStrokeStyle(2, WORLD.ink, 1);
        c.add([pill, this.text(0, y, 'شيلهم', 12, COLORS.ink)]);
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
    this.on.onDock?.();
  }

  private placeDock() {
    const { w, h } = this.h.size();
    const n = this.dockCells.length;
    const total = n * DOCK_D + (n - 1) * DOCK_GAP;
    const y = h - this.bottomOffset - DOCK_PILL_H - 2 - DOCK_D / 2;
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
      if (!item || !isOrder(cell.item)) continue;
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
      const label = item.done ? 'خلص' : dockTime(item.leftMs);
      if (t.getData('label') !== label) {
        t.setData('label', label);
        setKitText(t, label);
        // "5 h 48 m" is wider than the pill.
        t.setScale(1);
        if (t.width > 42) t.setScale(42 / t.width);
      }
    }
  }

  layoutAll() {
    this.layout();
    if (this.dockCells.length) this.placeDock();
  }
}
