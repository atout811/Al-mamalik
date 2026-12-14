/**
 * Combat V5 formation editor (GDD §8 free-form deployment; docs/visual-language.md "Battle setup").
 *
 * The region's real arena, portrait: 36 × 48 fine cells fitted to the phone's width, with the player's
 * deployment band lit and the enemy's band dimmed. Squads are tokens (unit picture + soldier count) that the
 * player drags anywhere legal: the grab offset is kept, a drag shorter than DRAG_PX is a tap, a release near a
 * legal cell snaps to it, and a release on an illegal spot is refused with the reason (red footprint).
 *
 * Gestures: drag a squad (or, in "قطع الحصن" mode, a fort piece); tap a squad to size / split / remove it; tap a
 * unit chip in the strip to add a squad from the soldiers not yet placed; "رتّب تلقائي" lays everyone out the
 * built-in way. The host keeps the draft and talks to the server (FormationEditorV5.tsx). All rules are the
 * shared ones (`draftV5.ts` → `placementProblemV5`), so the editor never offers what the server would refuse.
 */
import Phaser from 'phaser';
import { type FormationKind, type SimCounts, type SimUnit, type SimV5Arena } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import {
  COLORS,
  KitButton,
  kitModal,
  kitText,
  kitToast,
  Patch,
  prepareKit,
  setKitText,
  WORLD,
  type ToastKind,
} from '../ui/kit/index.ts';
import { toolSeal } from '../ui/kit/toolSeal.ts';
import { play } from '../ui/sound.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import {
  buildingTexture,
  iconKey,
  ICON,
  loadTsAssets,
  registerTsAnimations,
  T_FOAM,
  T_SHADOW,
  type Faction,
} from '../ui/tsAssets.ts';
import { rosterUnits } from '../rules.ts';
import { unitArt, unitScale } from '../gallery/unitArt.ts';
import { ARENA_V5_TILESETS, paintArenaGroundV5 } from '../arena/arenaGroundV5.ts';
import { emblemIconKey } from '../ui/emblemArt.ts';
import { baseFaction, colorTexture } from '../season/factionArt.ts';
import { ATTACK_PRESETS, type AttackPresetId } from './forecast.ts';
import { computeSynergyTethersV5 } from './synergiesV5.ts';
import {
  addSquadV5,
  autoDraft,
  cellCentre,
  cellFromPixel,
  dragTarget,
  fitBoard,
  hitItem,
  K,
  moveItem,
  poolOf,
  poolTotal,
  removeSquadV5,
  resizeSquadV5,
  sameDraftV5,
  sideOf,
  sizeLimit,
  splitSquadV5,
  type BoardFit,
  type DragTarget,
  type DraftV5,
  type ItemKind,
} from './draftV5.ts';

export const FV_HEADER = 54;
export const FV_TBAR = 52;
export const FV_FORECAST = 22;
export const FV_STRIP = 62;
export const FV_FOOTER = 66;

const GOLD = 0xf2c14e;
const RED = 0xd9503f;
const DRAG_PX = 8;

export interface FormationSceneV5Opts {
  readonly regionName: string;
  readonly kind: FormationKind;
  readonly faction: Faction;
  readonly color?: number | null;
  /** Owner colour for the squad tokens. */
  readonly tint: number;
  /** The region's arena; null until the server answered. */
  readonly arena: () => SimV5Arena | null;
  /** The soldiers that stand here (defence) or march (attack). */
  readonly garrison: () => SimCounts;
  readonly homeGuard: () => number;
  /** The linked template's name, when there is one (shown in the template chip). */
  readonly templateLabel: () => string;
  readonly draft: () => DraftV5;
  readonly saved: () => DraftV5;
  readonly busy: () => boolean;
  readonly onChange: (d: DraftV5) => void;
  readonly onSave: () => void;
  readonly onSaveAndClose: () => void;
  readonly onTemplates: () => void;
  readonly onClose: () => void;
  readonly onBarracks: () => void;
  readonly forecast?: (cells: DraftV5['cells']) => string;
  /** Attack: the three built-in shapes next to the template chip. */
  readonly onPreset?: (id: AttackPresetId) => void;
}

type Press = {
  item: { kind: ItemKind; index: number };
  x: number;
  y: number;
  id: number;
  dx: number;
  dy: number;
};

function dashLine(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return;
  for (let d = 0; d < len; d += 9) {
    const e = Math.min(len, d + 5);
    g.lineBetween(
      x1 + ((x2 - x1) * d) / len,
      y1 + ((y2 - y1) * d) / len,
      x1 + ((x2 - x1) * e) / len,
      y1 + ((y2 - y1) * e) / len,
    );
  }
}

export class FormationSceneV5 extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private B!: BoardFit;
  private arena!: SimV5Arena;
  private draft!: DraftV5;
  private selected: number | null = null;
  private piecesMode = false;
  private waitingForView = false;
  private modalOpen = false;
  private staticNodes: Phaser.GameObjects.GameObject[] = [];
  private layer: Phaser.GameObjects.Container | undefined;
  private ui: Phaser.GameObjects.GameObject[] = [];
  private overlay: Phaser.GameObjects.Graphics | undefined;
  private reasonTag: Phaser.GameObjects.Container | undefined;
  private ghost: Phaser.GameObjects.Container | undefined;
  private press: Press | undefined;
  private dragging = false;
  private target: DragTarget | null = null;
  private counter: Phaser.GameObjects.Text | undefined;
  private saveBtn: KitButton | undefined;
  private tokens = new Map<number, Phaser.GameObjects.Container>();
  private repeat: Phaser.Time.TimerEvent | undefined;

  constructor(
    private readonly opts: FormationSceneV5Opts,
    private readonly dpr: number,
  ) {
    super('formation-v5');
  }

  preload() {
    loadTsAssets(this, {
      groups: ['ui', 'terrain', 'buildings'],
      factions: [this.effectiveFaction],
      tilesets: ARENA_V5_TILESETS,
      terrainKeys: [
        T_FOAM,
        T_SHADOW,
        'ts:tree:1',
        'ts:tree:2',
        'ts:tree:3',
        'ts:tree:4',
        'ts:bush:1',
        'ts:bush:2',
        'ts:bush:3',
        'ts:bush:4',
        'ts:rock:1',
        'ts:rock:2',
        'ts:rock:3',
        'ts:rock:4',
        'ts:waterrock:1',
        'ts:waterrock:2',
        'ts:waterrock:3',
        'ts:waterrock:4',
      ],
      buildings: ['tower'],
    });
  }

  private get effectiveColor(): number | null {
    if (this.opts.color !== undefined) return this.opts.color;
    const idx = (['blue', 'red', 'yellow', 'purple'] as const).indexOf(
      this.opts.faction as 'blue' | 'red' | 'yellow' | 'purple',
    );
    return idx >= 0 ? idx : null;
  }

  private get effectiveFaction(): Faction {
    return baseFaction(this.effectiveColor);
  }

  private get side() {
    return sideOf(this.opts.kind);
  }

  isRenderBusy(): boolean {
    if (!this.sys?.isActive()) return false;
    return this.tweens.getTweens().length > 0 || this.load.isLoading();
  }

  create() {
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(WORLD.grass);
    drawOnTimers(this);
    prepareKit(this);
    registerTsAnimations(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.input.on('pointerdown', this.onDown, this);
    this.input.on('pointermove', this.onMove, this);
    this.input.on('pointerup', this.onUp, this);
    this.input.on('pointerupoutside', this.onUp, this);
    this.input.on('pointercancel', this.onCancel, this);
    this.events.once('shutdown', () => {
      this.input.off('pointerdown', this.onDown, this);
      this.input.off('pointermove', this.onMove, this);
      this.input.off('pointerup', this.onUp, this);
      this.input.off('pointerupoutside', this.onUp, this);
      this.input.off('pointercancel', this.onCancel, this);
      this.stopRepeat();
      this.clearViewNodes();
    });
    // Booted before the server answered: the art is in, the board comes with the first view (`refresh`).
    this.waitingForView = !this.opts.arena();
    if (this.waitingForView) {
      markDirty(this.game);
      return;
    }
    this.initWithView();
  }

  private clearViewNodes() {
    for (const o of this.staticNodes) o.destroy();
    this.staticNodes = [];
    for (const o of this.ui) o.destroy();
    this.ui = [];
    this.layer?.destroy();
    this.ghost?.destroy();
    this.reasonTag?.destroy();
    this.overlay?.destroy();
    this.layer = undefined;
    this.ghost = undefined;
    this.reasonTag = undefined;
    this.overlay = undefined;
    this.counter = undefined;
    this.saveBtn = undefined;
    this.tokens.clear();
  }

  private initWithView() {
    const arena = this.opts.arena();
    if (!arena) return;
    this.arena = arena;
    this.draft = this.opts.draft();
    this.selected = null;
    const top = FV_HEADER + FV_TBAR + (this.opts.forecast ? FV_FORECAST : 0) + 2;
    const bottom = this.h - FV_FOOTER - FV_STRIP - 2;
    this.B = fitBoard(arena, { x: 0, y: top, w: this.w, h: bottom - top });
    const before = this.children.list.length;
    this.paintGround();
    this.paintChrome();
    this.overlay = this.add.graphics().setDepth(3000);
    this.staticNodes.push(...this.children.list.slice(before));
    this.render();
  }

  relayout() {
    if (!this.sys.isActive()) return;
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    if (this.waitingForView || !this.opts.arena()) return;
    this.clearViewNodes();
    this.initWithView();
    markDirty(this.game);
  }

  // ------------------------------------------------------------------ host API

  toast(text: string, kind: ToastKind = 'info') {
    if (!this.sys.isActive()) return;
    kitToast(this, text, kind, 2000, FV_HEADER + 40);
    markDirty(this.game);
  }

  /** The host replaced the draft (template picked, saved, reloaded) or the view arrived. */
  refresh() {
    if (!this.sys.isActive()) return;
    markDirty(this.game);
    if (this.waitingForView) {
      if (!this.opts.arena()) return;
      this.waitingForView = false;
      this.initWithView();
      return;
    }
    this.draft = this.opts.draft();
    if (this.selected !== null && !this.draft.cells[this.selected]) this.selected = null;
    this.render();
  }

  /** Back gesture or the close seal: ask first when something is not saved. */
  requestClose() {
    if (!this.sys.isActive() || this.modalOpen) return;
    if (!this.draft || sameDraftV5(this.draft, this.opts.saved())) {
      this.opts.onClose();
      return;
    }
    this.modalOpen = true;
    markDirty(this.game);
    kitModal(this, {
      title: 'فيه تعديل مش محفوظ',
      body: 'لو خرجت دلوقتي التشكيلة هترجع زي ما كانت.',
      buttons: [
        {
          label: 'احفظ',
          onTap: () => {
            this.modalOpen = false;
            this.opts.onSaveAndClose();
          },
        },
        {
          label: 'اخرج بدون حفظ',
          color: 'red',
          onTap: () => {
            this.modalOpen = false;
            this.opts.onClose();
          },
        },
      ],
    });
  }

  // ------------------------------------------------------------------ static art

  private cellRectPx(x: number, y: number) {
    const c = this.B.cell;
    return { x: this.B.x + x * c, y: this.B.y + y * c, w: c, h: c };
  }

  private paintGround() {
    const { B, arena } = this;
    const c = B.cell;
    paintArenaGroundV5(this, {
      arena,
      boardX: B.x,
      boardY: B.y,
      cell: c,
      viewW: this.w,
      viewH: this.h,
      topY: FV_HEADER,
      bottomY: this.h,
      dpr: this.dpr,
      reduced: true,
      mode: 'planning',
    });
    // Deployment bands: mine lit and outlined, the enemy's dimmed.
    const me = arena.zones[this.side];
    const them = arena.zones[this.side === 'attacker' ? 'defender' : 'attacker'];
    const bandRect = (z: { y0: number; y1: number }) => ({
      x: B.x,
      y: B.y + z.y0 * c,
      w: B.w,
      h: (z.y1 - z.y0 + 1) * c,
    });
    const mine = bandRect(me);
    const theirs = bandRect(them);
    const shade = this.add.graphics().setDepth(-4);
    shade.fillStyle(0x1b1410, 0.42).fillRect(theirs.x, theirs.y, theirs.w, theirs.h);
    shade.fillStyle(0xfff3c2, 0.26).fillRect(mine.x, mine.y, mine.w, mine.h);
    shade.lineStyle(2, GOLD, 0.95);
    const mineEdgeY = this.side === 'attacker' ? mine.y : mine.y + mine.h;
    dashLine(shade, mine.x, mineEdgeY, mine.x + mine.w, mineEdgeY);
    shade.lineStyle(2, WORLD.ink, 0.5).strokeRect(B.x, B.y, B.w, B.h);
    const tag = (text: string, cxIn: number, cy: number, dim: boolean, left = false) => {
      let cx = cxIn;
      const t = kitText(this, cx, cy, text, {
        size: 12,
        bold: true,
        align: 'center',
        color: dim ? COLORS.cream : COLORS.ink,
        ...(dim ? { stroke: '#2b2118' } : {}),
      }).setDepth(-2);
      const bg = this.add.graphics().setDepth(-3);
      const tw = t.width + 14;
      // A tag in the corner keeps clear of the squads that stand in the middle of the band.
      if (left) {
        cx = B.x + 6 + tw / 2;
        t.setX(cx);
      }
      bg.fillStyle(dim ? 0x2b2118 : WORLD.paper, dim ? 0.55 : 0.92)
        .lineStyle(1.5, WORLD.ink, 1)
        .fillRoundedRect(cx - tw / 2, cy - 11, tw, 22, 7)
        .strokeRoundedRect(cx - tw / 2, cy - 11, tw, 22, 7);
    };
    tag('أرض الخصم', this.w / 2, theirs.y + theirs.h / 2, true);
    tag(
      this.opts.kind === 'attack' ? 'منطقة انتشار جيشك' : 'منطقة انتشار دفاعك',
      this.w / 2,
      this.side === 'attacker' ? mine.y + mine.h - 14 : mine.y + 14,
      false,
      true,
    );
  }

  private paintChrome() {
    this.add.existing(new Patch(this, 'table', -6, FV_HEADER - 94, this.w + 12, 94, 0.5)).setDepth(5000);
    toolSeal(this, this.w - 30, FV_HEADER / 2, undefined, iconKey(ICON.close), undefined, () =>
      this.requestClose(),
    ).setDepth(5001);
    this.add
      .image(this.w - 68, FV_HEADER / 2, emblemIconKey(this, this.effectiveColor))
      .setDisplaySize(22, 22)
      .setDepth(5002);
    const guard = this.opts.homeGuard();
    const titleText = `${this.opts.kind === 'attack' ? '' : 'تشكيلة '}${this.opts.regionName}${guard > 0 ? ` · حرس ${arDigits(guard)}` : ''}`;
    const titleMax = this.w - 84 - 110;
    const title = kitText(this, this.w - 84, FV_HEADER / 2, titleText, {
      size: 17,
      bold: true,
      color: COLORS.cream,
      stroke: '#2b2118',
    }).setDepth(5001);
    if (title.width > titleMax) title.setScale(Math.max(0.72, titleMax / title.width));
    const chip = this.add.graphics().setDepth(5001);
    chip.fillStyle(WORLD.paper, 1).lineStyle(1.5, WORLD.ink, 1);
    chip
      .fillRoundedRect(8, FV_HEADER / 2 - 15, 92, 30, 10)
      .strokeRoundedRect(8, FV_HEADER / 2 - 15, 92, 30, 10);
    this.counter = kitText(this, 54, FV_HEADER / 2, '', { size: 13, bold: true, align: 'center' }).setDepth(
      5002,
    );
    // Template bar (paper) and the wood tray + footer.
    const tbarH = FV_TBAR + (this.opts.forecast ? FV_FORECAST : 0);
    this.add.existing(new Patch(this, 'paper', 4, FV_HEADER + 4, this.w - 8, tbarH - 6, 0.5)).setDepth(4000);
    const tableTop = this.h - FV_FOOTER - FV_STRIP;
    this.add
      .existing(new Patch(this, 'table', -6, tableTop, this.w + 12, this.h - tableTop + 10, 0.5))
      .setDepth(4000);
  }

  // ------------------------------------------------------------------ drawing

  private render() {
    for (const o of this.ui) o.destroy();
    this.ui = [];
    this.renderLayer();
    this.drawTemplateBar();
    this.drawStrip();
    this.drawFooter();
    this.drawEmpty();
    markDirty(this.game);
  }

  /** The board's squads and pieces and the header counter: safe while a finger holds a stepper seal. */
  private renderLayer() {
    this.layer?.destroy();
    this.layer = this.add.container(0, 0).setDepth(0);
    this.tokens.clear();
    this.drawPieces();
    this.drawSquads();
    this.drawSynergies();
    this.updateCounter();
    this.refreshSave();
  }

  /** Draws dashed gold/emerald Combat V5 spatial synergy tethers and compact Arabic badges. */
  private drawSynergies() {
    if (this.piecesMode || this.dragging || !this.layer) return;
    const tethers = computeSynergyTethersV5({
      cells: this.draft.cells,
      fortPieces: this.draft.fortPieces,
      side: this.side,
      arena: this.arena,
      selectedIndex: this.selected,
    });
    if (!tethers.length) return;
    const focused = this.selected !== null;
    const g = this.add.graphics().setDepth(900);
    this.layer.add(g);
    const labeled = new Set<string>();
    for (const t of tethers) {
      const a = cellCentre(this.B, t.from.x, t.from.y);
      const b = cellCentre(this.B, t.to.x, t.to.y);
      g.lineStyle(focused ? 3 : 2.2, t.color, focused ? 0.95 : 0.72);
      dashLine(g, a.x, a.y, b.x, b.y);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const labelKey = focused ? `${t.label}:${Math.round(mx / 24)},${Math.round(my / 24)}` : t.label;
      if (labeled.has(labelKey)) continue;
      labeled.add(labelKey);
      const txt = kitText(this, mx, my, t.label, {
        size: 12,
        bold: true,
        align: 'center',
        color: COLORS.ink,
      }).setDepth(902);
      const pw = Math.max(44, txt.width + 12);
      const ph = 20;
      const bg = this.add.graphics().setDepth(901);
      bg.fillStyle(WORLD.paper, focused ? 0.96 : 0.88).lineStyle(1.5, t.color, 1);
      bg.fillRoundedRect(mx - pw / 2, my - ph / 2, pw, ph, 6);
      bg.strokeRoundedRect(mx - pw / 2, my - ph / 2, pw, ph, 6);
      this.layer.add([bg, txt]);
    }
  }

  private updateCounter() {
    if (!this.counter) return;
    const n = this.draft.cells.length;
    setKitText(this.counter, `${arDigits(n)}/${arDigits(this.arena.squadCap)} فرقة`);
    this.counter.setScale(Math.min(1, 84 / this.counter.width));
  }

  private refreshSave() {
    if (!this.saveBtn?.active) return;
    const dirty = !sameDraftV5(this.draft, this.opts.saved());
    const busy = this.opts.busy();
    this.saveBtn.setLabel(busy ? 'بنحفظ…' : dirty ? 'احفظ' : 'محفوظة ✓').setEnabled(dirty && !busy);
  }

  /** One squad token centred on (0, 0): picture of the unit, a ring in the owner's colour, the count. */
  private squadToken(
    unit: SimUnit,
    size: number,
    picked: boolean,
    ghost = false,
  ): Phaser.GameObjects.Container {
    const S = K * this.B.cell;
    const c = this.add.container(0, 0);
    const bg = this.add.graphics();
    bg.fillStyle(this.opts.tint, ghost ? 0.5 : 0.38).lineStyle(
      picked ? 3 : 1.5,
      picked ? GOLD : WORLD.ink,
      1,
    );
    bg.fillRoundedRect(-S / 2, -S / 2, S, S, Math.max(3, S * 0.18));
    bg.strokeRoundedRect(-S / 2, -S / 2, S, S, Math.max(3, S * 0.18));
    c.add(bg);
    const key = unitArt(this, unit, this.effectiveColor, 'idle', true);
    const fig = S * 0.8;
    const sprite = this.add
      .image(0, S * 0.1, key, 0)
      .setOrigin(0.5, 78 / 88)
      .setScale(Math.min(unitScale(unit, fig), (S * 0.92) / 62));
    c.add(sprite);
    const fs = Math.max(9, Math.min(14, Math.round(S * 0.36)));
    const t = kitText(this, 0, S / 2 - fs * 0.45, arDigits(size), {
      size: fs,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#2b2118',
    });
    if (t.width > S - 2) t.setScale((S - 2) / t.width);
    c.add(t);
    c.setData('badge', t);
    return c;
  }

  private drawSquads() {
    this.draft.cells.forEach((s, i) => {
      const p = cellCentre(this.B, s.x, s.y);
      const tok = this.squadToken(s.unit, s.size, this.selected === i).setPosition(p.x, p.y);
      tok.setDepth(s.y / 100);
      if (this.piecesMode) tok.setAlpha(0.6);
      this.layer?.add(tok);
      this.tokens.set(i, tok);
    });
  }

  private drawPieces() {
    const c = this.B.cell;
    const S = K * c;
    this.draft.fortPieces.forEach((p) => {
      const { x, y } = cellCentre(this.B, p.x, p.y);
      const gr = this.add.graphics();
      if (p.piece === 'tower') {
        const key = colorTexture(this, this.effectiveColor, (f) => buildingTexture(f, 'tower'));
        const img = this.add
          .image(x, y + S * 0.5, key)
          .setOrigin(0.5, 1)
          .setScale((S * 1.5) / 256)
          .setAlpha(this.piecesMode ? 1 : 0.9);
        gr.fillStyle(WORLD.ink, 0.22).fillEllipse(x, y + S * 0.48, S * 0.9, S * 0.26);
        this.layer?.add([gr, img]);
      } else if (p.piece === 'wall') {
        gr.fillStyle(0xb5b1a3, 1).lineStyle(2, WORLD.ink, 1);
        gr.fillRect(x - S / 2, y - S * 0.28, S, S * 0.56).strokeRect(x - S / 2, y - S * 0.28, S, S * 0.56);
        gr.lineStyle(1, 0x6e6a5e, 1).lineBetween(x - S / 2, y, x + S / 2, y);
        this.layer?.add(gr);
      } else {
        gr.fillStyle(0x8a5a3a, 1).lineStyle(1.5, WORLD.ink, 1);
        for (let k = 0; k < 3; k++) {
          const px = x - S / 2 + (k * S) / 3 + 1;
          gr.fillRect(px, y - S * 0.3, S / 3 - 3, S * 0.6).strokeRect(px, y - S * 0.3, S / 3 - 3, S * 0.6);
          gr.fillTriangle(px, y - S * 0.3, px + S / 3 - 3, y - S * 0.3, px + (S / 3 - 3) / 2, y - S * 0.42);
        }
        this.layer?.add(gr);
      }
      if (this.piecesMode) {
        const ring = this.add.graphics().lineStyle(2, GOLD, 0.95);
        ring.strokeRoundedRect(x - S / 2 - 1, y - S / 2 - 1, S + 2, S + 2, 5);
        this.layer?.add(ring);
      }
    });
  }

  private chip(
    x: number,
    cy: number,
    w: number,
    text: string,
    on: boolean,
    onTap: () => void,
  ): Phaser.GameObjects.GameObject[] {
    const c = this.add.container(x, cy);
    const g = this.add.graphics();
    g.fillStyle(on ? GOLD : WORLD.paper, 1).lineStyle(2, WORLD.ink, 1);
    g.fillRoundedRect(0, -22, w, 44, 12).strokeRoundedRect(0, -22, w, 44, 12);
    const tx = kitText(this, w / 2, 0, text, { size: 14, bold: true, align: 'center' });
    if (tx.width > w - 12) tx.setScale((w - 12) / tx.width);
    c.add([g, tx]).setDepth(4100);
    const zone = this.add
      .zone(x + w / 2, cy, w, 44)
      .setInteractive({ useHandCursor: true })
      .setDepth(4101);
    zone.on('pointerdown', () => c.setScale(0.97));
    zone.on('pointerout', () => c.setScale(1));
    zone.on('pointerup', () => {
      c.setScale(1);
      if (this.dragging) return;
      play('tap');
      onTap();
    });
    return [c, zone];
  }

  private drawTemplateBar() {
    const cy = FV_HEADER + FV_TBAR / 2;
    const edited = !sameDraftV5(this.draft, this.opts.saved());
    const base = this.opts.templateLabel();
    const label = base ? `${base}${edited ? ' (متعدل)' : ''}` : this.opts.onPreset ? 'قوالب' : 'بدون قالب';
    const hasPieces = this.draft.fortPieces.length > 0;
    if (this.opts.onPreset) {
      const gap = 8;
      const tw = Math.min(130, Math.max(96, (this.w - 24) * 0.3));
      const pw = (this.w - 24 - tw - gap * ATTACK_PRESETS.length) / ATTACK_PRESETS.length;
      this.ui.push(
        ...this.chip(this.w - 12 - tw, cy, tw, `${label}  ▾`, false, () => this.opts.onTemplates()),
      );
      ATTACK_PRESETS.forEach((p, i) => {
        const x = this.w - 12 - tw - (i + 1) * (pw + gap);
        this.ui.push(...this.chip(x, cy, pw, p.nameAr, false, () => this.opts.onPreset?.(p.id)));
      });
    } else {
      const pw = hasPieces ? Math.min(120, this.w * 0.32) : 0;
      const tw = this.w - 24 - (hasPieces ? pw + 8 : 0);
      this.ui.push(
        ...this.chip(this.w - 12 - tw, cy, tw, `${label}  ▾`, false, () => this.opts.onTemplates()),
      );
      if (hasPieces)
        this.ui.push(
          ...this.chip(12, cy, pw, 'قطع الحصن', this.piecesMode, () => {
            this.piecesMode = !this.piecesMode;
            this.selected = null;
            this.render();
          }),
        );
    }
    if (this.opts.forecast) {
      const line = this.opts.forecast(this.draft.cells);
      const tx = kitText(this, this.w / 2, FV_HEADER + FV_TBAR + FV_FORECAST / 2 - 3, line, {
        size: 13,
        bold: true,
        align: 'center',
        color: COLORS.ink,
      }).setDepth(4100);
      if (tx.width > this.w - 28) tx.setScale((this.w - 28) / tx.width);
      this.ui.push(tx);
    }
  }

  /** The wood strip under the board: unit chips to add squads, or the selected squad's controls. */
  private drawStrip() {
    const y0 = this.h - FV_FOOTER - FV_STRIP;
    const cy = y0 + FV_STRIP / 2 + 1;
    if (this.piecesMode) {
      const note = kitText(
        this,
        this.w - 16,
        cy,
        'اسحب قطعة الحصن لمكان تاني. السياج في الصفوف الأمامية بس.',
        { size: 14, bold: true, color: COLORS.cream, stroke: '#2b2118', width: this.w - 32 },
      ).setDepth(4100);
      this.ui.push(note);
      return;
    }
    const sel = this.selected !== null ? this.draft.cells[this.selected] : undefined;
    if (sel && this.selected !== null) {
      this.drawInspector(this.selected, cy);
      return;
    }
    const roster = this.opts.garrison();
    const pool = poolOf(this.draft, roster);
    const units = rosterUnits().filter((u) => (roster[u] ?? 0) > 0);
    if (!units.length) return;
    const gap = 5;
    const cw = Math.min(64, (this.w - 16 - gap * (units.length - 1)) / units.length);
    const total = cw * units.length + gap * (units.length - 1);
    units.forEach((u, i) => {
      const x = this.w - (this.w - total) / 2 - (i + 1) * cw - i * gap;
      const left = pool[u] ?? 0;
      const none = left === 0;
      const card = this.add.container(0, 0).setDepth(4100);
      const bg = this.add.graphics();
      bg.fillStyle(none ? 0xc9bb98 : WORLD.paper, 1).lineStyle(2, WORLD.ink, 1);
      bg.fillRoundedRect(x, cy - 24, cw, 48, 8).strokeRoundedRect(x, cy - 24, cw, 48, 8);
      const key = unitArt(this, u, this.effectiveColor, 'idle', true);
      const fig = this.add
        .image(x + cw / 2, cy + 4, key, 0)
        .setOrigin(0.5, 78 / 88)
        .setScale(Math.min(unitScale(u, 30), (cw * 0.8) / 62))
        .setAlpha(none ? 0.4 : 1);
      const num = kitText(this, x + cw / 2, cy + 15, arDigits(left), {
        size: 12,
        bold: true,
        align: 'center',
        color: COLORS.ink,
        stroke: '#f0e2c0',
      });
      card.add([bg, fig, num]);
      const zone = this.add
        .zone(x + cw / 2, cy, cw, 48)
        .setInteractive({ useHandCursor: true })
        .setDepth(4101);
      zone.on('pointerup', () => {
        if (this.dragging) return;
        play('tap');
        const r = addSquadV5(this.arena, this.side, this.draft, roster, u);
        if (!r.ok) {
          this.toast(r.why, 'bad');
          return;
        }
        this.setDraft(r.draft);
        this.selected = r.index;
        this.render();
      });
      this.ui.push(card, zone);
    });
  }

  private stopRepeat() {
    this.repeat?.remove();
    this.repeat = undefined;
  }

  private drawInspector(index: number, cy: number) {
    const roster = this.opts.garrison();
    const s = this.draft.cells[index];
    if (!s) return;
    const val = kitText(this, 88, cy, arDigits(s.size), {
      size: 22,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    }).setDepth(4100);
    this.ui.push(val);
    const step = (d: number) => {
      const cur = this.draft.cells[index]?.size ?? 0;
      const next = resizeSquadV5(this.draft, roster, index, cur + d);
      const size = next.cells[index]?.size ?? cur;
      if (size === cur) {
        this.stopRepeat();
        return;
      }
      this.setDraft(next);
      setKitText(val, arDigits(size));
      const badge = this.tokens.get(index)?.getData('badge') as Phaser.GameObjects.Text | undefined;
      if (badge?.active) setKitText(badge, arDigits(size));
      this.refreshSave();
      markDirty(this.game);
    };
    const seal = (x: number, label: string, d: number) => {
      const c = toolSeal(this, x, cy, undefined, undefined, label, () => undefined).setDepth(4100);
      c.on('pointerdown', () => {
        play('tap');
        step(d);
        this.stopRepeat();
        this.repeat = this.time.delayedCall(380, () => {
          this.repeat = this.time.addEvent({ delay: 90, loop: true, callback: () => step(d) });
        });
      });
      c.on('pointerup', () => this.stopRepeat());
      c.on('pointerout', () => this.stopRepeat());
      this.ui.push(c);
    };
    seal(32, '−', -1);
    seal(144, '+', 1);
    const left = 176;
    const bw = (this.w - left - 8 - 12) / 3;
    const btn = (i: number, label: string, onTap: () => void, color: 'blue' | 'red' | 'grey' = 'blue') => {
      const k = 0.5;
      this.ui.push(
        new KitButton(this, {
          x: this.w - 8 - bw / 2 - i * (bw + 6),
          y: cy,
          w: bw / k,
          h: 80,
          label,
          color,
          onTap,
        })
          .setScale(k)
          .setDepth(4100),
      );
    };
    btn(0, 'تمام', () => this.select(null), 'grey');
    btn(1, 'قسّم', () => {
      const r = splitSquadV5(this.arena, this.side, this.draft, index);
      if (!r.ok) {
        this.toast(r.why, 'bad');
        return;
      }
      this.setDraft(r.draft);
      this.selected = r.index;
      this.render();
    });
    btn(
      2,
      'شيل',
      () => {
        this.setDraft(removeSquadV5(this.draft, index));
        this.selected = null;
        play('tap');
        this.render();
      },
      'red',
    );
    // The most this squad can hold, as a hint under the value.
    const { max } = sizeLimit(this.draft, roster, index);
    const hint = kitText(this, 88, cy + 22, `لحد ${arDigits(max)}`, {
      size: 11,
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    }).setDepth(4100);
    this.ui.push(hint);
  }

  private drawFooter() {
    const y = this.h - FV_FOOTER;
    const bw = (this.w - 24) / 2;
    const k = 0.62;
    this.saveBtn = new KitButton(this, {
      x: this.w - 8 - bw / 2,
      y: y + FV_FOOTER / 2 - 2,
      w: bw / k,
      h: 86,
      label: 'احفظ',
      color: 'blue',
      onTap: () => this.opts.onSave(),
    })
      .setScale(k)
      .setDepth(4100);
    const auto = new KitButton(this, {
      x: 8 + bw / 2,
      y: y + FV_FOOTER / 2 - 2,
      w: bw / k,
      h: 86,
      label: 'رتّب تلقائي',
      color: 'grey',
      onTap: () => this.autoArrange(),
    })
      .setScale(k)
      .setDepth(4100);
    this.ui.push(this.saveBtn, auto);
    this.refreshSave();
  }

  private drawEmpty() {
    const roster = this.opts.garrison();
    if (poolTotal(roster) > 0 || this.draft.cells.length) return;
    const cw = Math.min(this.w - 48, 300);
    const ch = 170;
    const x = (this.w - cw) / 2;
    const y = this.B.y + (this.B.h - ch) / 2;
    const card = new Patch(this, 'paper', x, y, cw, ch, 0.5);
    const t1 = kitText(this, this.w / 2, y + 34, 'درّب جنود الأول', { size: 20, bold: true, align: 'center' });
    const t2 = kitText(this, this.w / 2, y + 70, 'مفيش جنود هنا. الجنود بيتدربوا في الثكنة.', {
      size: 14,
      align: 'center',
      width: cw - 32,
      color: COLORS.inkSoft,
    });
    this.add.existing(card);
    card.setDepth(4200);
    t1.setDepth(4201);
    t2.setDepth(4201);
    this.ui.push(card, t1, t2);
    if (this.opts.kind === 'defence') {
      const k = 0.6;
      const b = new KitButton(this, {
        x: this.w / 2,
        y: y + ch - 40,
        w: (cw - 40) / k,
        h: 80,
        label: 'روح للثكنة',
        onTap: () => this.opts.onBarracks(),
      })
        .setScale(k)
        .setDepth(4201);
      this.ui.push(b);
    }
  }

  // ------------------------------------------------------------------ state

  private setDraft(d: DraftV5) {
    this.draft = d;
    this.opts.onChange(d);
  }

  private select(i: number | null) {
    this.selected = i;
    this.render();
  }

  private autoArrange() {
    try {
      this.setDraft(autoDraft(this.arena, this.opts.kind, this.draft, this.opts.garrison()));
    } catch {
      this.toast('مفيش ترتيب ينفع للجنود دول على الأرض دي', 'bad');
      return;
    }
    this.selected = null;
    play('tap');
    this.render();
    this.toast('اترتبوا تلقائي ✓', 'good');
  }

  // ------------------------------------------------------------------ gestures

  private world(p: Phaser.Input.Pointer) {
    return { x: p.x / this.dpr, y: p.y / this.dpr };
  }

  private onDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    markDirty(this.game);
    if (this.modalOpen || over.length || this.press) return;
    const { x, y } = this.world(p);
    const item = hitItem(this.B, this.draft, this.piecesMode, x, y);
    if (!item) {
      if (this.selected !== null && y > this.B.y && y < this.B.y + this.B.h) this.select(null);
      return;
    }
    const list = item.kind === 'squad' ? this.draft.cells : this.draft.fortPieces;
    const it = list[item.index];
    if (!it) return;
    const c = cellCentre(this.B, it.x, it.y);
    this.press = { item, x, y, id: p.id, dx: c.x - x, dy: c.y - y };
    this.dragging = false;
  }

  private onMove(p: Phaser.Input.Pointer) {
    const pr = this.press;
    if (!pr || p.id !== pr.id || !p.isDown) return;
    const { x, y } = this.world(p);
    if (!this.dragging) {
      if (Math.hypot(x - pr.x, y - pr.y) < DRAG_PX) return;
      this.dragging = true;
      this.startGhost(pr);
    }
    // The token follows the finger with the grab offset kept; the board cell is the one under its centre.
    const cx = x + pr.dx;
    const cy = y + pr.dy;
    this.ghost?.setPosition(cx, cy);
    const raw = cellFromPixel(this.B, cx, cy);
    const t = dragTarget(this.arena, this.side, this.draft, pr.item.kind, pr.item.index, raw.x, raw.y);
    this.target = t;
    this.drawTarget(t);
    markDirty(this.game);
  }

  private startGhost(pr: Press) {
    const list = pr.item.kind === 'squad' ? this.draft.cells : this.draft.fortPieces;
    const it = list[pr.item.index];
    if (!it) return;
    this.tokens.get(pr.item.index)?.setAlpha(0.25);
    if (pr.item.kind === 'squad') {
      const s = this.draft.cells[pr.item.index];
      if (s) this.ghost = this.squadToken(s.unit, s.size, true, true).setDepth(3500);
    } else {
      const g = this.add.graphics();
      const S = K * this.B.cell;
      g.fillStyle(GOLD, 0.5).lineStyle(2, WORLD.ink, 1);
      g.fillRoundedRect(-S / 2, -S / 2, S, S, 4).strokeRoundedRect(-S / 2, -S / 2, S, S, 4);
      this.ghost = this.add.container(0, 0, [g]).setDepth(3500);
    }
    const c = cellCentre(this.B, it.x, it.y);
    this.ghost?.setPosition(c.x, c.y);
  }

  /** The footprint of the place the item would land on: gold when it may, red (with the reason) when not. */
  private drawTarget(t: DragTarget) {
    const g = this.overlay;
    if (!g) return;
    g.clear();
    const S = K * this.B.cell;
    const c = cellCentre(this.B, t.x, t.y);
    const color = t.ok ? GOLD : RED;
    g.fillStyle(color, t.ok ? 0.28 : 0.4).lineStyle(2.5, color, 1);
    g.fillRoundedRect(c.x - S / 2, c.y - S / 2, S, S, 4).strokeRoundedRect(c.x - S / 2, c.y - S / 2, S, S, 4);
    this.reasonTag?.destroy();
    this.reasonTag = undefined;
    if (!t.ok && t.reason) {
      const text = kitText(this, 0, 0, t.reason, {
        size: 14,
        bold: true,
        align: 'center',
        color: COLORS.cream,
        stroke: '#2b2118',
      });
      const bg = this.add.graphics();
      const tw = Math.min(this.w - 16, text.width + 20);
      if (text.width + 20 > tw) text.setScale((tw - 20) / text.width);
      bg.fillStyle(0x2b2118, 0.82).fillRoundedRect(-tw / 2, -15, tw, 30, 9);
      const above = this.B.y + (this.side === 'attacker' ? 24 : this.B.h - 24);
      this.reasonTag = this.add.container(this.w / 2, above, [bg, text]).setDepth(3600);
    }
  }

  private endDrag() {
    this.dragging = false;
    this.target = null;
    this.ghost?.destroy();
    this.ghost = undefined;
    this.reasonTag?.destroy();
    this.reasonTag = undefined;
    this.overlay?.clear();
  }

  private onUp(p: Phaser.Input.Pointer) {
    this.stopRepeat();
    const pr = this.press;
    if (!pr || p.id !== pr.id) return;
    this.press = undefined;
    markDirty(this.game);
    const { x, y } = this.world(p);
    if (this.dragging) {
      const t = this.target;
      this.endDrag();
      if (t?.ok) {
        this.setDraft(moveItem(this.draft, pr.item.kind, pr.item.index, t.x, t.y));
        play('tap');
        if (pr.item.kind === 'squad') this.selected = pr.item.index;
      } else if (t?.reason) this.toast(t.reason, 'bad');
      this.render();
      return;
    }
    if (Math.hypot(x - pr.x, y - pr.y) >= DRAG_PX) return;
    if (pr.item.kind === 'squad') {
      play('tap');
      this.select(this.selected === pr.item.index ? null : pr.item.index);
    }
  }

  private onCancel() {
    this.stopRepeat();
    const had = this.dragging;
    this.press = undefined;
    if (had) {
      this.endDrag();
      this.render();
    }
  }
}
