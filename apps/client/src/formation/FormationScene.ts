/**
 * Formation editor (step 8, GDD §8 "الدفاع: تشكيلة لكل إقليم"; docs/visual-language.md "Battle setup"):
 * my half of the arena on the region's terrain, a dashed 3 × 5 grid, fort pieces, the reserve strip and a wood
 * tray of unit cards with what is left of the garrison.
 *
 * Gestures (touch and mouse alike, all hit-tested here from the pointer):
 * - drag a tray card onto a cell (or the reserve) to make a squad; the drop target gets a gold outline;
 * - drag a squad to another cell (swaps), or onto the reserve strip;
 * - tap a squad: the tray turns into its inspector (size stepper, to reserve / board, remove);
 * - tap a tray card, then a cell: the same as dragging (for anyone who can't drag);
 * - "قطع الحصن" mode: drag (or tap, tap) fort pieces between their allowed cells.
 * The host keeps the draft (it survives a resize restart and the training arena) and talks to the server.
 */
import Phaser from 'phaser';
import {
  BATTLE_SIM,
  boardSquadCap,
  FORMATION,
  squadMaxFor,
  TRAIN_UNITS,
  type RegionFormationView,
  type SimSideId,
  type SimTerrain,
  type SimUnit,
  type TerrainEffectKind,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import {
  COLORS,
  KitButton,
  kitBanner,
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
  unitTexture,
  type Faction,
  type TsUnit,
} from '../ui/tsAssets.ts';
import { paintRiver } from '../ui/riverArt.ts';
import { squadSlots } from '../arena/layout.ts';
import { isCombatV3, isCombatV4, rosterUnits } from '../rules.ts';
import { CATAPULT_W, catapultIconKey, ensureCatapultArt } from '../ui/catapultArt.ts';
import { CAVALRY_H, CAVALRY_W, cavalryFrameKey, cavalryIconKey, ensureCavalryArt } from '../ui/cavalryArt.ts';
import { emblemIconKey } from '../ui/emblemArt.ts';
import { registerPaletteSwapFilter } from '../ui/shaders/paletteSwapFilter.ts';
import { baseFaction, colorTexture } from '../season/factionArt.ts';
import { applyPreset, ATTACK_PRESETS, type AttackPresetId } from './forecast.ts';
import { drawTerrainGlyph } from './terrainGlyph.ts';
import { featureSpot, FORD_LABEL, terrainMarks, type TerrainMarks } from './terrainMarks.ts';
import {
  addSquad,
  boardCount,
  garrisonTotal,
  movePiece,
  moveSquad,
  pieceAt,
  remaining,
  removeSquad,
  reserveCount,
  reserveIndexes,
  resizeSquad,
  sameDraft,
  sameSquads,
  sizeRange,
  squadAt,
  squadLimit,
  trayBlocked,
  type Cell,
  type Draft,
  type DraftContext,
  type DraftResult,
} from './draft.ts';
import {
  cellAt,
  FE_FORECAST,
  FE_HEADER,
  FE_RESERVE,
  FE_TBAR,
  formationLayout,
  inRect,
  RESERVE_LABEL_W,
  reserveSlot,
  trayCard,
  type FormationLayout,
  type Rect,
} from './layout.ts';

const { cols: COLS, rows: ROWS, gap: GAP } = BATTLE_SIM.board;
const GOLD = 0xf2c14e;
const DRAG_PX = 8;

const SPRITE: Record<SimUnit, TsUnit> = {
  levy: 'pawn',
  swordsman: 'warrior',
  spearman: 'lancer',
  archer: 'archer',
  healer: 'monk',
  catapult: 'pawn', // placeholder: Combat V2 catapult art is UI work
  cavalry: 'lancer',
};
const SPRITE_SCALE: Record<TsUnit, number> = { pawn: 1, warrior: 1, lancer: 0.69, archer: 1, monk: 1 };
const PIECE_NAME = { fence: 'سياج', wall: 'سور', tower: 'برج' } as const;

export interface FormationSceneOpts {
  readonly regionName: string;
  /** Step 9: an army's attack formation (8 squads, no fort). */
  readonly kind?: 'defence' | 'attack';
  /** Picks the river's ford lane: the defended region's id (the sim's `arena.fordKey`). */
  readonly fordKey?: string | undefined;
  readonly faction: Faction;
  /** Optional 0–11 kingdom colour (null = neutral); drives 12-colour palette swap + emblem. */
  readonly color?: number | null;
  /** Owner colour for count badges. */
  readonly tint: number;
  /** The draft to start from (the host keeps it across restarts). */
  readonly draft: () => Draft;
  /** Last saved state (for the unsaved-changes guard and the save button). */
  readonly saved: () => Draft;
  readonly view: () => RegionFormationView;
  readonly busy: () => boolean;
  readonly onChange: (d: Draft) => void;
  readonly onSave: () => void;
  /** The unsaved-changes guard: save, then leave once the server said yes. */
  readonly onSaveAndClose: () => void;
  readonly onTrial: () => void;
  readonly onTemplates: () => void;
  readonly onClose: () => void;
  readonly onBarracks: () => void;
  /** Plan preview (batch 2): the one-line matchup forecast for these squads; omitted = no line. */
  readonly forecast?: (cells: Draft['cells']) => string;
  /** Attack mode: the three built-in shapes (إسفين، سور، كمّاشة) in the template bar. */
  readonly presets?: boolean;
}

type Press =
  | { kind: 'tray'; unit: SimUnit }
  | { kind: 'squad'; index: number }
  | { kind: 'piece'; index: number }
  | { kind: 'cell'; cell: Cell }
  | { kind: 'reserve' }
  /** A terrain mark: tap says what the cell does. */
  | { kind: 'hint'; text: string };

/** Tap radius around a cell's terrain mark (a 44 px target, clipped to the cell corner). */
const ICON_HIT = 22;

type Sel =
  { kind: 'tray'; unit: SimUnit } | { kind: 'squad'; index: number } | { kind: 'piece'; index: number };

/** Dashed line helper. */
function dashLine(
  g: Phaser.GameObjects.Graphics,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  dash = 6,
  gap = 4,
) {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return;
  for (let d = 0; d < len; d += dash + gap) {
    const e = Math.min(len, d + dash);
    g.lineBetween(
      x1 + ((x2 - x1) * d) / len,
      y1 + ((y2 - y1) * d) / len,
      x1 + ((x2 - x1) * e) / len,
      y1 + ((y2 - y1) * e) / len,
    );
  }
}

/** Dashed rectangle outline. */
function dashRect(g: Phaser.GameObjects.Graphics, r: Rect, dash = 6, gap = 4) {
  dashLine(g, r.x, r.y, r.x + r.w, r.y, dash, gap);
  dashLine(g, r.x + r.w, r.y, r.x + r.w, r.y + r.h, dash, gap);
  dashLine(g, r.x + r.w, r.y + r.h, r.x, r.y + r.h, dash, gap);
  dashLine(g, r.x, r.y + r.h, r.x, r.y, dash, gap);
}

const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

function sameHover(a: Cell | 'reserve' | null, b: Cell | 'reserve' | null): boolean {
  if (a === b) return true;
  if (!a || !b || a === 'reserve' || b === 'reserve') return false;
  return a.col === b.col && a.row === b.row;
}

function squadTier(unit: SimUnit, size: number): number {
  if (unit === 'catapult') return 1;
  if (unit === 'cavalry') return size >= 5 ? 2 : 1;
  return size >= 10 ? 3 : size >= 5 ? 2 : 1;
}

type SquadNode = {
  art: Phaser.GameObjects.Container;
  badgeText: Phaser.GameObjects.Text;
  unit: SimUnit;
  size: number;
  tier: number;
  x: number;
  y: number;
  cw: number;
  ch: number;
  fig: number;
  selected: boolean;
  inReserve: boolean;
};

export class FormationScene extends Phaser.Scene {
  private L!: FormationLayout;
  private w = 0;
  private h = 0;
  private reduced = false;
  private draft!: Draft;
  private sel: Sel | null = null;
  /** Terrain marks on my cells (tap targets). */
  private iconSpots: { x: number; y: number; text: string }[] = [];
  private fordRow: number | null = null;
  private riverField = false;
  private piecesMode = false;
  private staticNodes: Phaser.GameObjects.GameObject[] = [];
  private layer: Phaser.GameObjects.Container | undefined;
  /** Tray cards and inspector text: above the wood tray. */
  private top: Phaser.GameObjects.Container | undefined;
  private ui: Phaser.GameObjects.GameObject[] = [];
  private gridGfx: Phaser.GameObjects.Graphics | undefined;
  private gridQuiet = false;
  private synergyNodes: Phaser.GameObjects.GameObject[] = [];
  private squadNodes = new Map<number, SquadNode>();
  private groundAnims: Phaser.GameObjects.Sprite[] = [];
  private layerAnims: Phaser.GameObjects.Sprite[] = [];
  private animsSettled = false;
  private settleTimer: Phaser.Time.TimerEvent | undefined;
  private inspectorVal: Phaser.GameObjects.Text | undefined;
  private forecastText: Phaser.GameObjects.Text | undefined;
  private press: { what: Press; x: number; y: number; id: number } | undefined;
  private dragging = false;
  private ghost: Phaser.GameObjects.Container | undefined;
  private hover: Cell | 'reserve' | null = null;
  private highlight: Phaser.GameObjects.Graphics | undefined;
  private repeat: Phaser.Time.TimerEvent | undefined;
  private modalOpen = false;
  private counter: Phaser.GameObjects.Text | undefined;
  private saveBtn: KitButton | undefined;
  private waitingForView = false;

  constructor(
    private readonly opts: FormationSceneOpts,
    private readonly dpr: number,
  ) {
    super('formation');
  }

  preload() {
    loadTsAssets(this, {
      groups: ['ui', 'units', 'terrain', 'buildings'],
      factions: [this.effectiveFaction],
      anims: ['idle'],
      arrows: false,
      terrainKeys: [
        'ts:tree:1',
        'ts:tree:2',
        'ts:rock:1',
        'ts:rock:2',
        'ts:rock:3',
        'ts:rock:4',
        'ts:cloud:3',
        'ts:cloud:5',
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

  private hasWebGL(): boolean {
    const r = this.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
    return Boolean(r && r.type === Phaser.WEBGL && r.gl);
  }

  isRenderBusy(): boolean {
    if (!this.sys?.isActive()) return false;
    if (this.tweens.getTweens().length > 0 || this.load.isLoading()) return true;
    return !this.reduced && !this.animsSettled && this.groundAnims.length + this.layerAnims.length > 0;
  }

  private bumpActivity() {
    markDirty(this.game);
    if (this.reduced) return;
    if (this.animsSettled) {
      this.animsSettled = false;
      this.anims.resumeAll();
    }
    this.settleTimer?.remove();
    this.settleTimer = this.time.delayedCall(800, () => {
      if (!this.sys?.isActive() || this.dragging || this.press || this.repeat) return;
      this.animsSettled = true;
      this.anims.pauseAll();
    });
  }

  create() {
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.animsSettled = this.reduced;
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(WORLD.grass);
    drawOnTimers(this);
    prepareKit(this);
    registerTsAnimations(this);
    registerPaletteSwapFilter(this);
    ensureCatapultArt(this, this.effectiveFaction);
    ensureCavalryArt(this, this.effectiveFaction);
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
      this.settleTimer?.remove();
      this.settleTimer = undefined;
      this.clearViewNodes();
    });
    // Booted before the server answered: the art is in, the board comes with the first view (`refresh`).
    this.waitingForView = !this.opts.view();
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
    this.top?.destroy();
    this.ghost?.destroy();
    this.layer = undefined;
    this.top = undefined;
    this.ghost = undefined;
    this.highlight = undefined;
    this.counter = undefined;
    this.saveBtn = undefined;
    this.inspectorVal = undefined;
    this.forecastText = undefined;
    this.gridGfx = undefined;
    this.synergyNodes = [];
    this.squadNodes.clear();
    this.groundAnims = [];
    this.layerAnims = [];
    this.iconSpots = [];
  }

  private initWithView() {
    this.riverField = this.opts.view().terrain === 'river';
    this.draft = this.opts.draft();
    this.L = formationLayout(
      this.w,
      this.h,
      COLS,
      ROWS,
      this.riverField,
      !!this.opts.forecast,
      reserveCount(this.draft) > 0,
      this.ctx.fullDeployment,
    );
    this.sel = null;
    const before = this.children.list.length;
    this.paintGround();
    this.paintChrome();
    this.highlight = this.add.graphics().setDepth(3000);
    this.staticNodes.push(...this.children.list.slice(before));
    this.render();
  }

  relayout() {
    if (!this.sys.isActive()) return;
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    if (this.waitingForView || !this.opts.view()) return;
    this.clearViewNodes();
    this.initWithView();
    this.bumpActivity();
  }

  // ------------------------------------------------------------------ host API

  toast(text: string, kind: ToastKind = 'info') {
    if (this.sys.isActive()) {
      kitToast(this, text, kind, 1800, FE_HEADER + 40);
      this.bumpActivity();
    }
  }

  /** The host replaced the draft (template picked, saved, reloaded). */
  refresh() {
    if (!this.sys.isActive()) return;
    this.bumpActivity();
    if (this.waitingForView) {
      if (!this.opts.view()) return;
      this.waitingForView = false;
      this.initWithView();
      return;
    }
    this.draft = this.opts.draft();
    if (this.sel?.kind === 'squad' && !this.draft.cells[this.sel.index]) this.sel = null;
    if (this.sel?.kind === 'piece' && !this.draft.fortPieces[this.sel.index]) this.sel = null;
    this.render();
  }

  /** Back gesture or the close seal: ask first when something is not saved. */
  requestClose() {
    if (!this.sys.isActive() || this.modalOpen) return;
    if (sameDraft(this.draft, this.opts.saved())) {
      this.opts.onClose();
      return;
    }
    this.modalOpen = true;
    this.bumpActivity();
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

  // ------------------------------------------------------------------ geometry

  private get ctx(): DraftContext {
    const v = this.opts.view();
    return {
      garrison: v.garrison,
      fortLevel: v.fortLevel,
      kind: this.opts.kind ?? 'defence',
      fullDeployment: isCombatV4(),
    };
  }

  private cellRect(c: Cell): Rect {
    return {
      x: this.L.boardX + c.col * this.L.cellW,
      y: this.L.boardY + c.row * this.L.cellH,
      w: this.L.cellW,
      h: this.L.cellH,
    };
  }

  private cellCenter(c: Cell) {
    const r = this.cellRect(c);
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }

  private world(p: Phaser.Input.Pointer) {
    return { x: p.x / this.dpr, y: p.y / this.dpr };
  }

  // ------------------------------------------------------------------ static art

  private paintGround() {
    const { L } = this;
    const terrain = this.opts.view().terrain;
    const g = this.add.graphics().setDepth(-10);
    if (!this.riverField)
      for (let r = 0; r < ROWS; r++) {
        g.fillStyle(r % 2 ? 0x86ad44 : 0x94ba50, 0.55);
        g.fillRect(0, L.boardY + r * L.cellH, this.w, L.cellH);
      }
    g.fillStyle(0x6f9a3a, 0.8);
    for (let i = 0; i < 60; i++) {
      const x = hash01(i, 1) * this.w;
      const y = FE_HEADER + hash01(i, 2) * (L.reserve.y - FE_HEADER);
      g.fillRect(x, y, 3, 2).fillRect(x + 2, y - 2, 2, 2);
    }
    // No-man's land toward the enemy: river, rocks or trees as the sim places them, seen from my side
    // (an attacker sees the board mirrored: its own front column is always next to the gap).
    const gapX = (near: boolean) => L.gap.x + ((near ? 1.5 : 0.5) / GAP) * L.gap.w;
    const marks = this.marks();
    const ford = marks.gap.find((mark) => mark.effect === 'ford');
    this.fordRow = marks.fordRow;
    const riverX = L.gap.x + L.gap.w * 0.73;
    if (this.riverField) {
      const top = L.tbar.y + L.tbar.h - 2;
      const bottom = L.reserve.y;
      const riverWidth = L.gap.w * 0.35;
      paintRiver(this, {
        centerX: riverX,
        width: riverWidth,
        top,
        bottom,
        boardY: L.boardY,
        cellH: L.cellH,
        rows: ROWS,
        fordRow: ford?.row,
        mirrored: this.me === 'attacker',
      });
      const fog = this.add.graphics().setDepth(-5);
      const bankX = riverX - riverWidth * 0.77;
      fog.fillStyle(0x465f54, 0.43).fillRect(0, top, bankX, bottom - top);
      for (let i = 0; i < 4; i++)
        fog.fillStyle(0x465f54, 0.1 - i * 0.02).fillRect(bankX + i * 3, top, 3, bottom - top);
      this.add
        .sprite(bankX * 0.65, top + (bottom - top) * 0.66, 'ts:tree:2', 0)
        .setScale(0.31)
        .setDepth(-6);
      this.add
        .image(bankX * 0.43, top + (bottom - top) * 0.28, 'ts:cloud:3')
        .setScale(0.22)
        .setDepth(-4);
      this.add
        .image(bankX * 0.48, top + (bottom - top) * 0.8, 'ts:cloud:5')
        .setScale(0.18)
        .setFlipX(true)
        .setDepth(-4);
      this.add
        .image(this.w - 15, bottom - 13, 'ts:rock:1')
        .setScale(0.33)
        .setDepth(-6);
      const tagX = L.gap.x + Math.min(51, bankX - L.gap.x - 40);
      const tagY = top + 22;
      const tag = this.add.graphics().setDepth(-3);
      tag.fillStyle(WORLD.paper, 1).lineStyle(1.5, WORLD.ink, 1);
      tag.fillRoundedRect(tagX - 38, tagY - 12, 76, 24, 7);
      tag.strokeRoundedRect(tagX - 38, tagY - 12, 76, 24, 7);
      kitText(this, tagX, tagY, 'أرض الخصم', { size: 13, bold: true, align: 'center' }).setDepth(-2);
      if (ford) this.paintFordLabel(riverX, L.boardY + (ford.row + 0.5) * L.cellH, ford.text);
      const water = marks.gap.find((mark) => mark.effect === 'water');
      if (water) this.terrainIcon(riverX, L.boardY + (water.row + 0.5) * L.cellH, 'water', water.text, true);
      return;
    }
    for (const f of BATTLE_SIM.terrain[terrain as SimTerrain]) {
      const spot = featureSpot(f.x, this.me);
      if (spot.kind === 'theirs') continue;
      const mine = spot.kind === 'mine' ? spot.col : -1;
      const cx = spot.kind === 'mine' ? this.cellCenter({ col: spot.col, row: f.y }).x : gapX(spot.near);
      const cy = L.boardY + (f.y + 0.5) * L.cellH;
      if (f.kind === 'tree') {
        const key = `ts:tree:${1 + ((f.x + f.y) % 2)}`;
        const t = this.add
          .sprite(mine >= 0 ? cx + L.cellW * 0.32 : cx, cy + L.cellH * 0.45, key, 0)
          .setOrigin(0.5, 0.92)
          .setScale(0.26 * (L.cellW / 60))
          .setDepth(-6);
        if (!this.reduced && this.anims.exists(key)) {
          t.play({ key, startFrame: (f.x * 3 + f.y) % 8 });
          this.groundAnims.push(t);
        }
      } else if (f.kind === 'rock') {
        this.add
          .image(cx, cy, `ts:rock:${1 + ((f.x + f.y) % 4)}`)
          .setScale(0.5 * (L.gap.w / GAP / 44))
          .setDepth(-6);
      }
    }
    // The enemy comes from this side, hidden under clouds.
    const fog = this.add.graphics().setDepth(-5);
    for (let i = 0; i < 6; i++) {
      fog.fillStyle(0x1b1410, 0.08 * (6 - i));
      fog.fillRect(L.gap.x + (i * L.gap.w) / 12, L.boardY - 6, L.gap.w / 12 + 1, L.cellH * ROWS + 12);
    }
    if (this.textures.exists('ts:cloud:3')) {
      this.add
        .image(L.gap.x + L.gap.w * 0.45, L.boardY + L.cellH * 0.9, 'ts:cloud:3')
        .setScale(0.16)
        .setAlpha(0.88)
        .setDepth(-4);
      this.add
        .image(L.gap.x + L.gap.w * 0.5, L.boardY + L.cellH * 4.1, 'ts:cloud:5')
        .setScale(0.15)
        .setAlpha(0.85)
        .setDepth(-4);
    }
    // Marks on my cells sit above the squads; a tap on one (with nothing picked) says what the cell does.
    this.iconSpots = marks.cells.map((m) => {
      const r = this.cellRect({ col: m.col, row: m.row });
      const spot = { x: r.x + r.w - 13, y: r.y + 13, text: m.text };
      this.terrainIcon(spot.x, spot.y, m.effect, m.text, false);
      return spot;
    });
    const chipY = L.boardY + (Math.floor(ROWS / 2) + 0.5) * L.cellH;
    const chip = this.add.graphics().setDepth(-4);
    chip.fillStyle(WORLD.paper, 1).lineStyle(1.5, WORLD.ink, 1);
    chip.fillRoundedRect(L.gap.x + 2, chipY - 13, L.gap.w - 6, 26, 8);
    chip.strokeRoundedRect(L.gap.x + 2, chipY - 13, L.gap.w - 6, 26, 8);
    const enemy = kitText(this, L.gap.x + 2 + (L.gap.w - 6) / 2, chipY, 'عدو مخفي', {
      size: 11,
      bold: true,
      align: 'center',
    }).setDepth(-3);
    if (enemy.width > L.gap.w - 10) enemy.setScale((L.gap.w - 10) / enemy.width);
  }

  private get me(): SimSideId {
    return this.opts.kind === 'attack' ? 'attacker' : 'defender';
  }

  private marks(): TerrainMarks {
    return terrainMarks(this.opts.view().terrain as SimTerrain, this.me, this.opts.fordKey);
  }

  /** The terrain hint of a cell of my half, if terrain changes it. */
  private cellHint(c: Cell): string | null {
    return this.marks().cells.find((m) => m.col === c.col && m.row === c.row)?.text ?? null;
  }

  private paintFordLabel(x: number, y: number, text: string) {
    const { L } = this;
    const lw = Math.min(L.gap.w + 10, 96);
    const label = this.add.container(x, y - L.cellH * 0.36).setDepth(3100);
    const bg = this.add.graphics();
    bg.fillStyle(WORLD.paper, 1).lineStyle(1.5, WORLD.ink, 1);
    bg.fillRoundedRect(-lw / 2, -11, lw, 22, 7).strokeRoundedRect(-lw / 2, -11, lw, 22, 7);
    const t = kitText(this, 0, 0, FORD_LABEL, { size: 12, bold: true, align: 'center' });
    if (t.width > lw - 8) t.setScale((lw - 8) / t.width);
    label.add([bg, t]);
    label.setSize(Math.max(44, lw), 44).setInteractive({ useHandCursor: true });
    label.on('pointerup', () => this.toast(text));
  }

  /** A small round terrain mark; tapping it (44 px target) says what the cell does. */
  private terrainIcon(x: number, y: number, effect: TerrainEffectKind, text: string, tappable: boolean) {
    const c = this.add.container(x, y).setDepth(tappable ? -1 : 2400);
    const g = this.add.graphics();
    drawTerrainGlyph(g, effect);
    c.add(g);
    if (!tappable) return;
    c.setSize(44, 44).setInteractive({ useHandCursor: true });
    c.on('pointerup', () => {
      play('tap');
      this.toast(text);
    });
  }

  private paintChrome() {
    const { L } = this;
    // Header: WoodTable band (docs/visual-language.md HUD bar), back seal on the start side.
    this.add.existing(new Patch(this, 'table', -6, FE_HEADER - 94, this.w + 12, 94, 0.5)).setDepth(5000);
    toolSeal(this, this.w - 30, FE_HEADER / 2, undefined, iconKey(ICON.close), undefined, () =>
      this.requestClose(),
    ).setDepth(5001);
    this.add
      .image(this.w - 68, FE_HEADER / 2, emblemIconKey(this, this.effectiveColor))
      .setDisplaySize(22, 22)
      .setDepth(5002);
    const name = this.opts.regionName;
    const guard = this.opts.view().homeGuard;
    const titleText = `تشكيلة ${name}${guard > 0 ? ` · حرس ${arDigits(guard)}` : ''}`;
    const titleStart = this.ctx.fullDeployment ? 106 : 84;
    const titleMax = this.w - titleStart - 84;
    if (this.riverField) {
      const scale = 0.46;
      kitBanner(
        this,
        titleStart + titleMax / 2,
        FE_HEADER / 2 + 2,
        titleMax / scale,
        titleText,
        this.opts.faction,
        33,
      )
        .setScale(scale)
        .setDepth(5001);
    } else {
      const title = kitText(this, this.w - 84, FE_HEADER / 2, titleText, {
        size: 17,
        bold: true,
        color: COLORS.cream,
        stroke: '#2b2118',
      }).setDepth(5001);
      if (title.width > titleMax) {
        const s = Math.max(0.74, titleMax / title.width);
        title.setScale(s);
        for (let n = name.length - 1; title.width * s > titleMax && n > 1; n--)
          setKitText(title, `تشكيلة ${name.slice(0, n).trimEnd()}…`);
      }
    }
    const chip = (x: number, w: number) => {
      const c = this.add.graphics().setDepth(5001);
      c.fillStyle(WORLD.paper, 1).lineStyle(1.5, WORLD.ink, 1);
      c.fillRoundedRect(x, FE_HEADER / 2 - 15, w, 30, 10).strokeRoundedRect(x, FE_HEADER / 2 - 15, w, 30, 10);
      return kitText(this, x + w / 2, FE_HEADER / 2, '', { size: 14, bold: true, align: 'center' }).setDepth(
        5002,
      );
    };
    this.counter = chip(8, this.ctx.fullDeployment ? 94 : 72);
    // Template bar (paper) and footer (wood).
    this.add
      .existing(new Patch(this, 'paper', 4, L.tbar.y + 4, this.w - 8, L.tbar.h - 6, 0.5))
      .setDepth(4000);
    const tableTop = this.riverField ? L.reserve.y : L.tray.y;
    this.add
      .existing(new Patch(this, 'table', -6, tableTop, this.w + 12, this.h - tableTop + 10, 0.5))
      .setDepth(this.riverField ? -1 : 4000);
  }

  // ------------------------------------------------------------------ drawing

  /** Everything: the board layer and the interactive kit objects (seals, chips, buttons). */
  private render() {
    if (!this.ctx.fullDeployment && this.L.reserve.h < FE_RESERVE && reserveCount(this.draft) > 0) {
      this.clearViewNodes();
      this.initWithView();
      return;
    }
    for (const o of this.ui) o.destroy();
    this.ui = [];
    this.forecastText = undefined;
    this.renderLayer();
    if (this.sel?.kind === 'squad') this.drawInspectorControls(this.sel.index);
    this.drawTemplateBar();
    this.drawFooter();
    this.drawEmpty();
    this.bumpActivity();
  }

  /** The board, reserve, tray and counters only: safe while a finger holds a stepper seal. */
  private renderLayer() {
    this.layer?.destroy();
    this.top?.destroy();
    this.layer = this.add.container(0, 0).setDepth(0);
    this.top = this.add.container(0, 0).setDepth(4050);
    this.gridGfx = undefined;
    this.synergyNodes = [];
    this.squadNodes.clear();
    this.layerAnims = [];
    this.inspectorVal = undefined;
    this.drawGrid();
    this.drawPieces();
    this.drawSquads();
    this.drawSynergies();
    this.drawReserve();
    if (this.sel?.kind === 'squad') this.drawInspectorText(this.sel.index);
    else this.drawTray();
    this.updateCounters();
    this.drawHighlight();
    this.refreshSave();
  }

  private refreshSave() {
    if (!this.saveBtn?.active) return;
    const dirty = !sameDraft(this.draft, this.opts.saved());
    const busy = this.opts.busy();
    this.saveBtn.setLabel(busy ? 'بنحفظ…' : dirty ? 'احفظ' : 'محفوظة ✓').setEnabled(dirty && !busy);
  }

  private updateCounters() {
    const total = this.draft.cells.length;
    if (this.counter) {
      setKitText(
        this.counter,
        this.ctx.fullDeployment
          ? `${arDigits(this.draft.cells.reduce((n, c) => n + c.size, 0))} جندي على اللوح`
          : `${arDigits(total)}/${arDigits(FORMATION.maxSquads)} فرق`,
      );
      this.counter.setScale(Math.min(1, (this.ctx.fullDeployment ? 86 : 64) / this.counter.width));
    }
  }

  private drawGrid() {
    if (!this.gridGfx) {
      this.gridGfx = this.add.graphics();
      this.layer?.add(this.gridGfx);
    }
    const g = this.gridGfx;
    g.clear();
    const quiet = this.riverField && !this.sel && !this.dragging && !this.piecesMode;
    this.gridQuiet = quiet;
    for (let col = 0; col < COLS; col++)
      for (let row = 0; row < ROWS; row++) {
        const r = this.cellRect({ col, row });
        if (quiet) {
          g.fillStyle(WORLD.ink, 0.22);
          g.fillRect(r.x + 3, r.y + 3, 7, 2).fillRect(r.x + 3, r.y + 3, 2, 7);
        } else {
          g.lineStyle(1.5, WORLD.ink, this.riverField ? 0.27 : 0.45);
          dashRect(g, { x: r.x + 2, y: r.y + 2, w: r.w - 4, h: r.h - 4 });
        }
      }
  }

  private drawPieces() {
    const { cellW: cw, cellH: ch } = this.L;
    this.draft.fortPieces.forEach((p, i) => {
      const { x, y } = this.cellCenter(p);
      const picked = this.sel?.kind === 'piece' && this.sel.index === i;
      const gr = this.add.graphics();
      if (p.piece === 'tower') {
        const towerKey = colorTexture(this, this.effectiveColor, (f) => buildingTexture(f, 'tower'));
        const img = this.add
          .image(x, y + ch * 0.18, towerKey)
          .setOrigin(0.5, 1)
          .setScale((ch * 1.1) / 256)
          .setAlpha(this.piecesMode ? 1 : 0.85);
        gr.fillStyle(WORLD.ink, 0.22).fillEllipse(x, y + ch * 0.19, cw * 0.62, ch * 0.16);
        this.layer?.add([gr, img]);
      } else {
        const pw = cw * (p.piece === 'wall' ? 0.2 : 0.16);
        const left = x - cw * 0.5 + 3;
        const top = y - ch * 0.44;
        const hh = ch * 0.88;
        if (p.piece === 'fence') {
          gr.fillStyle(0x8a5a3a, 1).lineStyle(1.5, WORLD.ink, 1);
          for (let k = 0; k < 4; k++) {
            const sy = top + (k * hh) / 4;
            gr.fillRect(left, sy + 3, pw, hh / 4 - 3).strokeRect(left, sy + 3, pw, hh / 4 - 3);
            gr.fillTriangle(left, sy + 3, left + pw, sy + 3, left + pw / 2, sy - 2);
          }
        } else {
          gr.fillStyle(0xb5b1a3, 1).lineStyle(2, WORLD.ink, 1);
          gr.fillRect(left, top, pw, hh).strokeRect(left, top, pw, hh);
          gr.lineStyle(1, 0x6e6a5e, 1);
          for (let k = 1; k < 5; k++)
            gr.lineBetween(left + 1, top + (k * hh) / 5, left + pw - 1, top + (k * hh) / 5);
        }
        this.layer?.add(gr);
      }
      if (picked) {
        const r = this.cellRect(p);
        const s = this.add.graphics().lineStyle(3, GOLD, 1);
        s.strokeRoundedRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
        this.layer?.add(s);
      }
    });
  }

  /** Three figures and a count badge, like the arena's battle squad. */
  private squadArt(
    unit: SimUnit,
    size: number,
    x: number,
    y: number,
    cw: number,
    chh: number,
    fig: number,
    selected = false,
  ) {
    const c = this.add.container(x, y);
    const slots = squadSlots(cw, chh);
    const color = this.effectiveColor;
    const baseF = this.effectiveFaction;
    const figNodes: (Phaser.GameObjects.Image | Phaser.GameObjects.Sprite)[] = [];
    if (unit === 'catapult') {
      // One machine in the cell (never three): drawn in code, faction pennant, count badge as for any squad.
      ensureCatapultArt(this, baseF);
      const catKey = colorTexture(this, color, catapultIconKey);
      const img = this.add.image(0, slots.figs[1]?.dy ?? 0, catKey).setOrigin(0.5, 0.7);
      img.setScale(Math.min(cw * 0.9, 58) / CATAPULT_W).setFlipX(true);
      c.add(img);
      figNodes.push(img);
    } else if (unit === 'cavalry') {
      ensureCavalryArt(this, baseF);
      const horseKey = colorTexture(this, color, (f) => cavalryFrameKey(f, 0));
      const riderKey = colorTexture(this, color, (f) => unitTexture(f, 'lancer', 'idle' as never));
      const cavSlots = (size >= 5 ? [slots.figs[0], slots.figs[2]] : [slots.figs[1]]).filter(
        (s): s is { dx: number; dy: number } => Boolean(s),
      );
      const horseScale = Math.min(cw * 0.68, fig * 1.45) / CAVALRY_W;
      const horseH = CAVALRY_H * horseScale;
      cavSlots.forEach((s, i) => {
        const horse = this.add
          .image(s.dx, s.dy + horseH * 0.14, horseKey)
          .setOrigin(0.5, 0.86)
          .setScale(horseScale)
          .setFlipX(true);
        c.add(horse);
        const rider = this.add
          .sprite(s.dx, s.dy - horseH * 0.04, riderKey, 0)
          .setOrigin(0.5, 0.66)
          .setScale((fig / 76) * SPRITE_SCALE.lancer * 0.56)
          .setFlipX(true);
        if (!this.reduced && this.anims.exists(riderKey)) {
          rider.play({ key: riderKey, startFrame: (i * 3 + size) % 6 });
          this.layerAnims.push(rider);
        }
        c.add(rider);
        figNodes.push(horse, rider);
      });
    } else {
      const u = SPRITE[unit];
      const key = colorTexture(this, color, (f) => unitTexture(f, u, 'idle' as never));
      const shown = size >= 10 ? 3 : size >= 5 ? 2 : 1;
      slots.figs.slice(3 - shown).forEach((s, i) => {
        const f = this.add.sprite(s.dx, s.dy, key, 0).setOrigin(0.5, 0.66);
        f.setScale((fig / 76) * SPRITE_SCALE[u]).setFlipX(true);
        if (!this.reduced && this.anims.exists(key)) {
          f.play({ key, startFrame: (i * 3 + size) % 6 });
          this.layerAnims.push(f);
        }
        c.add(f);
        figNodes.push(f);
      });
    }
    if (selected && !this.reduced && this.hasWebGL()) {
      for (const node of figNodes) {
        node.enableFilters();
        const glow = node.filters?.internal.addGlow(GOLD, 3, 0, 1, false, 4, 4);
        glow?.setPaddingOverride(null);
      }
    }
    const bg = this.add.graphics();
    bg.fillStyle(this.opts.tint, 1).lineStyle(1.5, WORLD.ink, 1);
    bg.fillRoundedRect(-17, slots.badge.dy - 9, 34, 18, 6).strokeRoundedRect(
      -17,
      slots.badge.dy - 9,
      34,
      18,
      6,
    );
    const t = kitText(this, 0, slots.badge.dy, arDigits(size), {
      size: 13,
      bold: true,
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    });
    c.add([bg, t]);
    if (t.width > 30) t.setScale(30 / t.width);
    c.setData('badgeText', t);
    return c;
  }

  private drawSquads() {
    const { cellW, cellH, figure } = this.L;
    this.draft.cells.forEach((s, i) => {
      if (s.col === null || s.row === null) return;
      const picked = this.sel?.kind === 'squad' && this.sel.index === i;
      const r = this.cellRect({ col: s.col, row: s.row });
      if (picked) {
        const g = this.add.graphics();
        g.fillStyle(GOLD, 0.25).fillRoundedRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
        g.lineStyle(3, GOLD, 1).strokeRoundedRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
        this.layer?.add(g);
      }
      const ax = r.x + r.w / 2;
      const ay = r.y + r.h / 2;
      const art = this.squadArt(s.unit, s.size, ax, ay, cellW, cellH, figure, picked);
      if (this.piecesMode) art.setAlpha(0.45);
      if (this.dragging && this.press?.what.kind === 'squad' && this.press.what.index === i)
        art.setAlpha(0.3);
      this.layer?.add(art);
      this.squadNodes.set(i, {
        art,
        badgeText: art.getData('badgeText') as Phaser.GameObjects.Text,
        unit: s.unit,
        size: s.size,
        tier: squadTier(s.unit, s.size),
        x: ax,
        y: ay,
        cw: cellW,
        ch: cellH,
        fig: figure,
        selected: picked,
        inReserve: false,
      });
    });
  }

  private clearSynergies() {
    for (const n of this.synergyNodes) n.destroy();
    this.synergyNodes = [];
  }

  private updateSquadNodeSize(index: number, newSize: number) {
    const entry = this.squadNodes.get(index);
    if (!entry) return;
    const nextTier = squadTier(entry.unit, newSize);
    if (nextTier === entry.tier && entry.badgeText?.active) {
      entry.size = newSize;
      setKitText(entry.badgeText, arDigits(newSize));
      entry.badgeText.setScale(Math.min(1, 30 / entry.badgeText.width));
      return;
    }
    const nextArt = this.squadArt(
      entry.unit,
      newSize,
      entry.x,
      entry.y,
      entry.cw,
      entry.ch,
      entry.fig,
      entry.selected,
    );
    nextArt.setAlpha(entry.art.alpha);
    if (this.layer) {
      const idx = this.layer.getIndex(entry.art);
      if (idx >= 0) this.layer.addAt(nextArt, idx);
      else this.layer.add(nextArt);
    }
    entry.art.destroy();
    entry.art = nextArt;
    entry.badgeText = nextArt.getData('badgeText') as Phaser.GameObjects.Text;
    entry.size = newSize;
    entry.tier = nextTier;
  }

  /** Draws 3 px dashed gold/emerald Combat V3 synergy tethers when a qualifying squad is selected. */
  private drawSynergies() {
    if (!isCombatV3() || this.piecesMode || this.dragging || this.sel?.kind !== 'squad') return;
    const sel = this.draft.cells[this.sel.index];
    if (!sel || sel.col === null || sel.row === null) return;
    const selCell = { unit: sel.unit, size: sel.size, col: sel.col, row: sel.row };
    const onBoard = this.draft.cells.filter(
      (c): c is { unit: SimUnit; size: number; col: number; row: number } => c.col !== null && c.row !== null,
    );
    const terrain = this.opts.view().terrain as SimTerrain;
    const hasTowerAt = (col: number, row: number) =>
      this.draft.fortPieces.some((p) => p.piece === 'tower' && p.col === col && p.row === row);
    const isHighGround = (c: { unit: SimUnit; col: number }) =>
      this.me === 'defender' &&
      terrain === 'mountain' &&
      c.unit === 'archer' &&
      c.col >= BATTLE_SIM.terrainRules.highGroundFromCol;
    const isGuardedEligible = (c: { unit: SimUnit; col: number; row: number }) =>
      (c.unit === 'archer' || c.unit === 'catapult') && !hasTowerAt(c.col, c.row) && !isHighGround(c);

    const tethers: { from: Cell; to: Cell; color: number; label: string }[] = [];
    const seen = new Set<string>();
    const addTether = (a: Cell, b: Cell, color: number, label: string) => {
      const k1 = `${a.col},${a.row}-${b.col},${b.row}:${label}`;
      const k2 = `${b.col},${b.row}-${a.col},${a.row}:${label}`;
      if (seen.has(k1) || seen.has(k2)) return;
      seen.add(k1);
      tethers.push({ from: a, to: b, color, label });
    };

    if (selCell.unit === 'spearman' || selCell.unit === 'swordsman') {
      for (const q of onBoard) {
        if (
          (q.unit === 'spearman' || q.unit === 'swordsman') &&
          q.col === selCell.col &&
          Math.abs(q.row - selCell.row) === 1
        ) {
          addTether(selCell, q, GOLD, 'تلاحم');
        }
      }
    }

    if (isGuardedEligible(selCell)) {
      const front = onBoard.find(
        (q) =>
          (q.unit === 'levy' || q.unit === 'swordsman' || q.unit === 'spearman') &&
          q.col === selCell.col - 1 &&
          q.row === selCell.row,
      );
      if (front) addTether(selCell, front, GOLD, 'حماية');
    } else if (selCell.unit === 'levy' || selCell.unit === 'swordsman' || selCell.unit === 'spearman') {
      const back = onBoard.find(
        (q) => isGuardedEligible(q) && q.col === selCell.col + 1 && q.row === selCell.row,
      );
      if (back) addTether(selCell, back, GOLD, 'حماية');
    }

    const EMERALD = 0x2e8b57;
    if (selCell.unit === 'healer') {
      const adj = onBoard.filter(
        (q) => q.unit !== 'healer' && Math.abs(q.col - selCell.col) + Math.abs(q.row - selCell.row) === 1,
      );
      if (adj.length >= 2) {
        for (const q of adj) addTether(selCell, q, EMERALD, 'حرم الحكيم');
      }
    } else {
      for (const h of onBoard) {
        if (h.unit !== 'healer') continue;
        if (Math.abs(h.col - selCell.col) + Math.abs(h.row - selCell.row) !== 1) continue;
        const adjCount = onBoard.filter(
          (q) => q.unit !== 'healer' && Math.abs(q.col - h.col) + Math.abs(q.row - h.row) === 1,
        ).length;
        if (adjCount >= 2) addTether(selCell, h, EMERALD, 'حرم الحكيم');
      }
    }

    if (!tethers.length) return;
    const g = this.add.graphics();
    this.layer?.add(g);
    this.synergyNodes.push(g);
    const labeled = new Set<string>();
    for (const t of tethers) {
      const a = this.cellCenter(t.from);
      const b = this.cellCenter(t.to);
      g.lineStyle(3, t.color, 0.95);
      dashLine(g, a.x, a.y, b.x, b.y, 6, 4);
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const labelKey = `${t.label}:${Math.round(mx)},${Math.round(my)}`;
      if (labeled.has(labelKey)) continue;
      labeled.add(labelKey);
      const txt = kitText(this, mx, my, t.label, {
        size: 11,
        bold: true,
        align: 'center',
        color: COLORS.ink,
      });
      const pw = Math.max(40, txt.width + 12);
      const ph = 18;
      const bg = this.add.graphics();
      bg.fillStyle(WORLD.paper, 0.96).lineStyle(1.5, t.color, 1);
      bg.fillRoundedRect(mx - pw / 2, my - ph / 2, pw, ph, 6);
      bg.strokeRoundedRect(mx - pw / 2, my - ph / 2, pw, ph, 6);
      this.layer?.add([bg, txt]);
      this.synergyNodes.push(bg, txt);
    }
  }

  private drawReserve() {
    if (this.ctx.fullDeployment) return;
    const { L } = this;
    const R = L.reserve;
    const g = this.add.graphics();
    g.fillStyle(WORLD.ink, 0.35).fillRoundedRect(R.x, R.y + 2, R.w, R.h - 4, 10);
    this.layer?.add(g);
    const label = kitText(
      this,
      R.x + R.w - 8,
      R.y + R.h / 2 - 9,
      `احتياط ${arDigits(reserveCount(this.draft))}`,
      {
        size: 14,
        bold: true,
        color: COLORS.cream,
        stroke: '#2b2118',
      },
    );
    const cap = boardSquadCap(this.ctx.kind ?? 'defence', this.ctx.fortLevel);
    const hint = kitText(this, R.x + R.w - 8, R.y + R.h / 2 + 11, `الساحة ${arDigits(cap)}`, {
      size: 12,
      color: COLORS.cream,
      stroke: '#2b2118',
    });
    this.layer?.add([label, hint]);
    for (const t of [label, hint])
      if (t.width > RESERVE_LABEL_W - 4) t.setScale((RESERVE_LABEL_W - 4) / t.width);
    let k = 0;
    const n = this.reserveSlots();
    for (const i of reserveIndexes(this.draft)) {
      const s = this.draft.cells[i] as Draft['cells'][number];
      const r = reserveSlot(L, k++, n);
      const picked = this.sel?.kind === 'squad' && this.sel.index === i;
      const bg = this.add.graphics();
      bg.fillStyle(WORLD.paper, 1).lineStyle(picked ? 3 : 1.5, picked ? GOLD : WORLD.ink, 1);
      bg.fillRoundedRect(r.x, r.y, r.w, r.h, 8).strokeRoundedRect(r.x, r.y, r.w, r.h, 8);
      this.layer?.add(bg);
      const ax = r.x + r.w / 2;
      const ay = r.y + r.h / 2 - 2;
      const cw = r.w * 1.2;
      const fig = r.h * 0.42;
      const art = this.squadArt(s.unit, s.size, ax, ay, cw, r.h, fig, picked);
      if (this.dragging && this.press?.what.kind === 'squad' && this.press.what.index === i)
        art.setAlpha(0.3);
      this.layer?.add(art);
      this.squadNodes.set(i, {
        art,
        badgeText: art.getData('badgeText') as Phaser.GameObjects.Text,
        unit: s.unit,
        size: s.size,
        tier: squadTier(s.unit, s.size),
        x: ax,
        y: ay,
        cw,
        ch: r.h,
        fig,
        selected: picked,
        inReserve: true,
      });
    }
    if (this.draft.cells.length < squadLimit(this.ctx) && !this.piecesMode) {
      const r = reserveSlot(L, k, n);
      const d = this.add.graphics().lineStyle(1.5, 0xf4ead2, 0.7);
      dashRect(d, r, 5, 4);
      this.layer?.add(d);
    }
  }

  /** Slots drawn in the reserve strip: each reserve squad, plus the empty drop slot while there is room. */
  private reserveSlots(): number {
    const free = this.draft.cells.length < squadLimit(this.ctx) && !this.piecesMode ? 1 : 0;
    return reserveIndexes(this.draft).length + free;
  }

  private drawTray() {
    const ctx = this.ctx;
    if (this.piecesMode) {
      const al = (k: 'fence' | 'wall' | 'tower') => this.draft.fortPieces.filter((p) => p.piece === k).length;
      const parts = (['fence', 'wall', 'tower'] as const)
        .filter((k) => al(k) > 0)
        .map((k) => `${PIECE_NAME[k]} ${arDigits(al(k))}`);
      const note = new Patch(this, 'paper', 8, this.L.tray.y + 10, this.w - 16, this.L.tray.h - 20, 0.5);
      this.top?.add(note);
      const a = kitText(this, this.w - 20, this.L.tray.y + 36, `قطع الحصن: ${parts.join(' · ')}`, {
        size: 15,
        bold: true,
      });
      const b = kitText(
        this,
        this.w - 20,
        this.L.tray.y + 66,
        'اسحب القطعة لخانة تانية. السياج في الصف الأمامي بس.',
        {
          size: 14,
          width: this.w - 40,
          color: COLORS.inkSoft,
        },
      );
      this.top?.add([a, b]);
      return;
    }
    const left = remaining(this.draft, ctx);
    const roster = rosterUnits();
    const color = this.effectiveColor;
    const baseF = this.effectiveFaction;
    ensureCatapultArt(this, baseF);
    ensureCavalryArt(this, baseF);
    const catKey = colorTexture(this, color, catapultIconKey);
    const cavKey = colorTexture(this, color, cavalryIconKey);
    roster.forEach((u, i) => {
      const r = trayCard(this.L, i, roster.length);
      const count = left[u] ?? 0;
      // Greyed only when none are left (a few under the squad minimum still show, and explain on tap).
      const none = count === 0;
      const picked = this.sel?.kind === 'tray' && this.sel.unit === u;
      const card = this.add.container(0, 0);
      const bg = this.add.graphics();
      bg.fillStyle(none ? 0xc9bb98 : WORLD.paper, 1).lineStyle(picked ? 3 : 2, picked ? GOLD : WORLD.ink, 1);
      bg.fillRoundedRect(r.x, r.y, r.w, r.h, 8).strokeRoundedRect(r.x, r.y, r.w, r.h, 8);
      card.add(bg);
      const key = colorTexture(this, color, (f) => unitTexture(f, SPRITE[u], 'idle' as never));
      const compact = r.h < 60;
      if (compact) {
        const iconX = r.x + r.w - 19;
        const iconY = r.y + r.h / 2;
        const fig =
          u === 'catapult'
            ? this.add
                .image(iconX, iconY + 2, catKey)
                .setOrigin(0.5, 0.55)
                .setScale(Math.min(28, r.h - 10) / CATAPULT_W)
                .setFlipX(true)
                .setAlpha(none ? 0.4 : 1)
            : u === 'cavalry'
              ? this.add
                  .image(iconX, iconY + 2, cavKey)
                  .setOrigin(0.5, 0.55)
                  .setScale(Math.min(28, r.h - 10) / CAVALRY_W)
                  .setFlipX(true)
                  .setAlpha(none ? 0.4 : 1)
              : this.add
                  .sprite(iconX, iconY + 2, key, 0)
                  .setOrigin(0.5, 0.56)
                  .setScale((26 / 76) * (u === 'spearman' ? 0.54 : SPRITE_SCALE[SPRITE[u]]))
                  .setFlipX(true)
                  .setAlpha(none ? 0.4 : 1);
        card.add(fig);
        const tx = r.x + (r.w - 34) / 2;
        const name = kitText(this, tx, r.y + 12, TRAIN_UNITS[u].pluralAr, {
          size: 11,
          bold: true,
          align: 'center',
          color: COLORS.ink,
        });
        if (name.width > r.w - 38) name.setScale((r.w - 38) / name.width);
        const pillW = Math.min(r.w - 38, 34);
        const pill = this.add.graphics();
        pill.fillStyle(none ? 0xe6dcc3 : 0xfbf3df, 1).lineStyle(1.5, WORLD.ink, 1);
        pill.fillRoundedRect(tx - pillW / 2, r.y + 23, pillW, 16, 6);
        pill.strokeRoundedRect(tx - pillW / 2, r.y + 23, pillW, 16, 6);
        const num = kitText(this, tx, r.y + 31, arDigits(count), {
          size: 12,
          bold: true,
          align: 'center',
          color: COLORS.ink,
        });
        card.add([name, pill, num]);
      } else {
        const fig =
          u === 'catapult'
            ? this.add
                .image(r.x + r.w / 2, r.y + r.h * 0.3, catKey)
                .setOrigin(0.5, 0.7)
                .setScale(Math.min(r.w * 0.9, 46) / CATAPULT_W)
                .setFlipX(true)
                .setAlpha(none ? 0.4 : 1)
            : u === 'cavalry'
              ? this.add
                  .image(r.x + r.w / 2, r.y + r.h * 0.3, cavKey)
                  .setOrigin(0.5, 0.7)
                  .setScale(Math.min(r.w * 0.9, 46) / CAVALRY_W)
                  .setFlipX(true)
                  .setAlpha(none ? 0.4 : 1)
              : this.add
                  .sprite(r.x + r.w / 2, r.y + r.h * 0.34, key, 0)
                  .setOrigin(0.5, 0.62)
                  .setScale(
                    (Math.min(r.w * 0.55, 36) / 76) * (u === 'spearman' ? 0.54 : SPRITE_SCALE[SPRITE[u]]),
                  )
                  .setFlipX(true)
                  .setAlpha(none ? 0.4 : 1);
        card.add(fig);
        const name = kitText(this, r.x + r.w / 2, r.y + r.h - 38, TRAIN_UNITS[u].pluralAr, {
          size: 13,
          bold: true,
          align: 'center',
          color: COLORS.ink,
        });
        if (name.width > r.w - 6) name.setScale((r.w - 6) / name.width);
        // Remaining count on an ink-bordered pill, always shown (zero when none).
        const pillW = Math.min(r.w - 10, 40);
        const pill = this.add.graphics();
        pill.fillStyle(none ? 0xe6dcc3 : 0xfbf3df, 1).lineStyle(1.5, WORLD.ink, 1);
        pill.fillRoundedRect(r.x + (r.w - pillW) / 2, r.y + r.h - 24, pillW, 20, 8);
        pill.strokeRoundedRect(r.x + (r.w - pillW) / 2, r.y + r.h - 24, pillW, 20, 8);
        const num = kitText(this, r.x + r.w / 2, r.y + r.h - 14, arDigits(count), {
          size: 15,
          bold: true,
          align: 'center',
          color: COLORS.ink,
        });
        card.add([name, pill, num]);
      }
      this.top?.add(card);
    });
  }

  private drawInspectorText(index: number) {
    const s = this.draft.cells[index];
    if (!s) return;
    const { min, max } = sizeRange(this.draft, this.ctx, index);
    const y1 = this.L.tray.y + 28;
    const val = (this.inspectorVal = kitText(this, 88, y1, arDigits(s.size), {
      size: 22,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    }));
    this.top?.add(val);
    const name = kitText(this, this.w - 16, y1, `${TRAIN_UNITS[s.unit].pluralAr}`, {
      size: 17,
      bold: true,
      color: COLORS.cream,
      stroke: '#2b2118',
    });
    const range = kitText(
      this,
      this.w - 16 - name.width - 10,
      y1,
      `من ${arDigits(min)} لـ ${arDigits(max)}`,
      {
        size: 13,
        color: COLORS.cream,
        stroke: '#2b2118',
      },
    );
    this.top?.add([name, range]);
    if (range.x - range.width < 180) range.setVisible(false);
  }

  private stopRepeat() {
    this.repeat?.remove();
    this.repeat = undefined;
  }

  private drawInspectorControls(index: number) {
    const s = this.draft.cells[index];
    if (!s) return;
    const ctx = this.ctx;
    const T = this.L.tray;
    const y1 = T.y + 28;
    const y2 = T.y + 82;
    // Stepper on the end side: − value + (hold to repeat).
    const step = (d: number) => {
      const cur = this.draft.cells[index]?.size ?? 0;
      const r = resizeSquad(this.draft, ctx, index, cur + d);
      if (!r.ok || r.draft.cells[index]?.size === cur) {
        this.stopRepeat();
        return;
      }
      this.setDraft(r.draft);
      const nextSize = r.draft.cells[index]?.size ?? cur;
      this.updateSquadNodeSize(index, nextSize);
      if (this.inspectorVal?.active) setKitText(this.inspectorVal, arDigits(nextSize));
      if (this.forecastText?.active && this.opts.forecast) {
        const line = this.opts.forecast(this.draft.cells);
        setKitText(this.forecastText, line);
        this.forecastText.setScale(1);
        if (this.forecastText.width > this.w - 28)
          this.forecastText.setScale((this.w - 28) / this.forecastText.width);
      }
      this.refreshSave();
      this.bumpActivity();
    };
    const seal = (x: number, label: string, d: number) => {
      const c = toolSeal(this, x, y1, undefined, undefined, label, () => undefined).setDepth(4100);
      c.on('pointerdown', () => {
        play('tap');
        step(d);
        this.stopRepeat();
        // Hold to keep counting: a short wait, then steps of one.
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
    // Actions row.
    const bw = (this.w - 16 - 16) / 3;
    const btn = (i: number, label: string, onTap: () => void, color: 'blue' | 'red' | 'grey' = 'blue') => {
      const k = 0.55;
      const b = new KitButton(this, {
        x: this.w - 8 - bw / 2 - i * (bw + 8),
        y: y2,
        w: bw / k,
        h: 80,
        label,
        color,
        onTap,
      })
        .setScale(k)
        .setDepth(4100);
      this.ui.push(b);
    };
    btn(0, 'تمام', () => this.select(null), 'grey');
    if (ctx.fullDeployment) {
      btn(1, 'أقصى عدد', () => step(sizeRange(this.draft, ctx, index).max));
    } else
      btn(1, s.col === null ? 'للساحة' : 'للاحتياط', () => {
        if (s.col !== null) {
          this.apply(moveSquad(this.draft, ctx, index, null));
          return;
        }
        const free = this.firstFreeCell();
        if (!free) {
          this.toast('مفيش خانة فاضية', 'bad');
          return;
        }
        this.apply(moveSquad(this.draft, ctx, index, free));
      });
    btn(
      2,
      'شيل الفرقة',
      () => {
        this.setDraft(removeSquad(this.draft, index));
        this.sel = null;
        play('tap');
        this.render();
      },
      'red',
    );
  }

  private firstFreeCell(): Cell | null {
    for (let col = 0; col < COLS; col++)
      for (let row = 0; row < ROWS; row++) if (squadAt(this.draft, { col, row }) < 0) return { col, row };
    return null;
  }

  private drawTemplateBar() {
    const v = this.opts.view();
    const T = this.L.tbar;
    const t = v.templates.find((x) => x.id === v.templateId);
    const edited = t && !sameSquads(this.draft, this.opts.saved());
    const presets = this.opts.presets ? ATTACK_PRESETS : [];
    const label = t
      ? `${presets.length ? '' : 'القالب: '}${t.name}${edited ? ' (متعدل)' : ''}`
      : presets.length
        ? 'قوالب'
        : v.source === 'auto' && sameSquads(this.draft, this.opts.saved())
          ? 'القالب: تلقائي'
          : 'بدون قالب';
    const cy = T.y + FE_TBAR / 2;
    const chip = (x: number, w: number, text: string, on: boolean, onTap: () => void) => {
      const c = this.add.container(x, cy);
      const g = this.add.graphics();
      g.fillStyle(on ? GOLD : WORLD.paper, 1).lineStyle(2, WORLD.ink, 1);
      g.fillRoundedRect(0, -22, w, 44, 12).strokeRoundedRect(0, -22, w, 44, 12);
      const tx = kitText(this, w / 2, 0, text, { size: 14, bold: true, align: 'center' });
      if (tx.width > w - 12) tx.setScale((w - 12) / tx.width);
      c.add([g, tx]).setDepth(4100);
      // The touch target is a plain zone over the chip (44 px tall, the whole width).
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
      this.ui.push(c, zone);
    };
    const hasPieces = this.draft.fortPieces.length > 0;
    if (presets.length) {
      // Attack: the template menu on the start side, then one tap per built-in shape (8 px apart).
      const gap = 8;
      const tw = Math.min(130, Math.max(96, (this.w - 24) * 0.3));
      const pw = (this.w - 24 - tw - gap * presets.length) / presets.length;
      chip(this.w - 12 - tw, tw, `${label}  ▾`, false, () => this.opts.onTemplates());
      presets.forEach((p, i) => {
        const x = this.w - 12 - tw - (i + 1) * (pw + gap);
        chip(x, pw, p.nameAr, false, () => this.preset(p.id));
      });
    } else {
      const pw = hasPieces ? Math.min(120, this.w * 0.32) : 0;
      const tw = this.w - 24 - (hasPieces ? pw + 8 : 0);
      chip(this.w - 12 - tw, tw, `${label}  ▾`, false, () => this.opts.onTemplates());
      if (hasPieces)
        chip(12, pw, 'قطع الحصن', this.piecesMode, () => {
          this.piecesMode = !this.piecesMode;
          this.sel = null;
          this.render();
        });
    }
    // Plan preview: one line under the chips (paper band, ink text, 13 px+).
    if (this.opts.forecast) {
      const line = this.opts.forecast(this.draft.cells);
      const tx = (this.forecastText = kitText(this, this.w / 2, T.y + FE_TBAR + FE_FORECAST / 2 - 3, line, {
        size: 13,
        bold: true,
        align: 'center',
        color: COLORS.ink,
      }).setDepth(4100));
      if (tx.width > this.w - 28) tx.setScale((this.w - 28) / tx.width);
      this.ui.push(tx);
    }
  }

  /** A built-in attack shape, filled from this army's soldiers in one tap (the shared fill rule). */
  private preset(id: AttackPresetId) {
    const cells = applyPreset(id, this.ctx.garrison);
    if (!cells.length) {
      this.toast('مفيش جنود كفاية للتشكيلة دي', 'bad');
      return;
    }
    this.sel = null;
    this.piecesMode = false;
    this.setDraft({ cells, fortPieces: [] });
    play('tap');
    this.render();
    const name = ATTACK_PRESETS.find((p) => p.id === id)?.nameAr ?? '';
    this.toast(`تشكيلة ال${name} جاهزة ✓`, 'good');
  }

  private drawFooter() {
    const F = this.L.footer;
    const dirty = !sameDraft(this.draft, this.opts.saved());
    const busy = this.opts.busy();
    const bw = (this.w - 24) / 2;
    const k = 0.62;
    const save = (this.saveBtn = new KitButton(this, {
      x: this.w - 8 - bw / 2,
      y: F.y + F.h / 2 - 2,
      w: bw / k,
      h: 86,
      label: busy ? 'بنحفظ…' : dirty ? 'احفظ' : 'محفوظة ✓',
      color: 'blue',
      disabled: !dirty || busy,
      onTap: () => this.opts.onSave(),
    }))
      .setScale(k)
      .setDepth(4100);
    const trial = new KitButton(this, {
      x: 8 + bw / 2,
      y: F.y + F.h / 2 - 2,
      w: bw / k,
      h: 86,
      label: 'جرّب في ساحة التدريب',
      color: 'grey',
      onTap: () => {
        if (!boardCount(this.draft)) {
          this.toast('حط فرقة على الساحة الأول', 'bad');
          return;
        }
        this.opts.onTrial();
      },
    })
      .setScale(k)
      .setDepth(4100);
    this.ui.push(save, trial);
  }

  private drawEmpty() {
    if (garrisonTotal(this.ctx.garrison) > 0 || this.draft.cells.length) return;
    const { L } = this;
    const cw = Math.min(this.w - 48, 300);
    const ch = 170;
    const x = (this.w - cw) / 2;
    const y = L.boardY + (L.cellH * ROWS - ch) / 2;
    const card = new Patch(this, 'paper', x, y, cw, ch, 0.5);
    const t1 = kitText(this, this.w / 2, y + 34, 'درّب جنود الأول', { size: 20, bold: true, align: 'center' });
    const t2 = kitText(this, this.w / 2, y + 70, 'الحامية هنا فاضية. الجنود بيتدربوا في الثكنة.', {
      size: 14,
      align: 'center',
      width: cw - 32,
      color: COLORS.inkSoft,
    });
    const k = 0.6;
    const b = new KitButton(this, {
      x: this.w / 2,
      y: y + ch - 40,
      w: (cw - 40) / k,
      h: 80,
      label: 'روح للثكنة',
      onTap: () => this.opts.onBarracks(),
    }).setScale(k);
    this.add.existing(card);
    card.setDepth(4200);
    t1.setDepth(4201);
    t2.setDepth(4201);
    b.setDepth(4201);
    this.ui.push(card, t1, t2, b);
  }

  private drawHighlight() {
    const g = this.highlight;
    if (!g) return;
    g.clear();
    const kind = this.dragging ? this.press?.what.kind : this.sel?.kind;
    if (!kind) return;
    if (this.fordRow !== null && (kind === 'tray' || kind === 'squad')) {
      const { gap, boardY, cellH, boardX, cellW } = this.L;
      const x = gap.x + gap.w * 0.61;
      const width = boardX + COLS * cellW - x;
      if (this.hover && this.hover !== 'reserve' && this.hover.row !== this.fordRow) {
        const hoverY = boardY + this.hover.row * cellH;
        g.fillStyle(WORLD.water, 0.25).fillRoundedRect(x, hoverY + 2, width, cellH - 4, 6);
      }
      const fordY = boardY + this.fordRow * cellH;
      const overFord = this.hover !== 'reserve' && this.hover?.row === this.fordRow;
      g.fillStyle(GOLD, overFord ? 0.23 : 0.1).fillRoundedRect(x, fordY + 2, width, cellH - 4, 6);
      g.lineStyle(overFord ? 3 : 2, GOLD, 0.95);
      dashRect(g, { x, y: fordY + 2, w: width, h: cellH - 4 }, 7, 4);
    }
    // Faint gold on every place the piece or squad may go; a solid outline on the one under the finger.
    if (kind === 'piece') {
      const idx = this.dragging
        ? (this.press?.what as { index: number }).index
        : (this.sel as { index: number }).index;
      const p = this.draft.fortPieces[idx];
      if (!p) return;
      for (let col = 0; col < COLS; col++)
        for (let row = 0; row < ROWS; row++)
          if (FORMATION.pieceCols[p.piece].includes(col)) this.outline(g, { col, row }, false);
    } else if (kind === 'tray' || (kind === 'squad' && this.dragging)) {
      const placementColor = this.fordRow === null ? GOLD : WORLD.ink;
      for (let col = 0; col < COLS; col++)
        for (let row = 0; row < ROWS; row++)
          if (kind === 'squad' || squadAt(this.draft, { col, row }) < 0)
            this.outline(g, { col, row }, false, placementColor);
    }
    if (this.hover === 'reserve') {
      g.lineStyle(3, GOLD, 1).strokeRoundedRect(
        this.L.reserve.x,
        this.L.reserve.y + 2,
        this.L.reserve.w,
        this.L.reserve.h - 4,
        10,
      );
    } else if (this.hover) this.outline(g, this.hover, true);
  }

  private outline(g: Phaser.GameObjects.Graphics, c: Cell, strong: boolean, color: number = GOLD) {
    const r = this.cellRect(c);
    if (strong) {
      g.fillStyle(GOLD, 0.25).fillRoundedRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
      g.lineStyle(3, GOLD, 1).strokeRoundedRect(r.x + 2, r.y + 2, r.w - 4, r.h - 4, 6);
    } else {
      g.lineStyle(2, color, color === GOLD ? 0.7 : 0.35);
      dashRect(g, { x: r.x + 4, y: r.y + 4, w: r.w - 8, h: r.h - 8 }, 5, 4);
    }
  }

  // ------------------------------------------------------------------ state

  private setDraft(d: Draft) {
    this.draft = d;
    this.opts.onChange(d);
  }

  private apply(r: DraftResult, sound = true): boolean {
    if (!r.ok) {
      this.toast(r.why, 'bad');
      return false;
    }
    this.setDraft(r.draft);
    if (this.sel?.kind === 'squad' && r.index !== undefined) this.sel = { kind: 'squad', index: r.index };
    if (sound) play('tap');
    this.render();
    return true;
  }

  private select(s: Sel | null) {
    this.sel = s;
    this.render();
  }

  // ------------------------------------------------------------------ input

  private hitTest(x: number, y: number): Press | null {
    if (!this.sel && !this.piecesMode) {
      const icon = this.iconSpots.find((i) => Math.hypot(i.x - x, i.y - y) <= ICON_HIT);
      if (icon) return { kind: 'hint', text: icon.text };
    }
    const c = cellAt(this.L, x, y, COLS, ROWS);
    if (c) {
      if (this.piecesMode) {
        const p = pieceAt(this.draft, c);
        return p >= 0 ? { kind: 'piece', index: p } : { kind: 'cell', cell: c };
      }
      const s = squadAt(this.draft, c);
      return s >= 0 ? { kind: 'squad', index: s } : { kind: 'cell', cell: c };
    }
    if (!this.ctx.fullDeployment && inRect(this.L.reserve, x, y) && !this.piecesMode) {
      let k = 0;
      const n = this.reserveSlots();
      for (const index of reserveIndexes(this.draft)) {
        if (inRect(reserveSlot(this.L, k++, n), x, y)) return { kind: 'squad', index };
      }
      return { kind: 'reserve' };
    }
    if (this.sel?.kind !== 'squad' && !this.piecesMode && inRect(this.L.tray, x, y)) {
      const roster = rosterUnits();
      for (let i = 0; i < roster.length; i++) {
        const u = roster[i];
        if (u && inRect(trayCard(this.L, i, roster.length), x, y)) return { kind: 'tray', unit: u };
      }
    }
    return null;
  }

  private onDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    this.bumpActivity();
    if (this.modalOpen || over.length || this.press) return;
    const { x, y } = this.world(p);
    const what = this.hitTest(x, y);
    if (!what) return;
    this.press = { what, x, y, id: p.id };
    this.dragging = false;
  }

  private onMove(p: Phaser.Input.Pointer) {
    const pr = this.press;
    if (!pr || p.id !== pr.id || !p.isDown) return;
    const { x, y } = this.world(p);
    if (!this.dragging) {
      if (Math.hypot(x - pr.x, y - pr.y) < DRAG_PX) return;
      const w = pr.what;
      if (w.kind === 'cell' || w.kind === 'reserve' || w.kind === 'hint') return;
      if (w.kind === 'tray') {
        const why = trayBlocked(this.draft, this.ctx, w.unit);
        if (why) {
          this.toast(why, 'bad');
          this.press = undefined;
          return;
        }
      }
      this.dragging = true;
      this.startGhost(w);
      if (w.kind === 'squad') this.squadNodes.get(w.index)?.art.setAlpha(0.3);
      this.clearSynergies();
      if (this.riverField && this.gridQuiet) this.drawGrid();
      this.drawHighlight();
      this.bumpActivity();
    }
    this.ghost?.setPosition(x, y - 18);
    markDirty(this.game);
    const c = cellAt(this.L, x, y, COLS, ROWS);
    const next: Cell | 'reserve' | null =
      c ??
      (!this.ctx.fullDeployment && inRect(this.L.reserve, x, y) && pr.what.kind !== 'piece'
        ? 'reserve'
        : null);
    if (!sameHover(next, this.hover)) {
      this.hover = next;
      this.drawHighlight();
    }
  }

  private onUp(p: Phaser.Input.Pointer) {
    this.stopRepeat();
    const pr = this.press;
    if (!pr || p.id !== pr.id) return;
    this.press = undefined;
    this.bumpActivity();
    const { x, y } = this.world(p);
    if (this.dragging) {
      this.dragging = false;
      this.ghost?.destroy();
      this.ghost = undefined;
      const target = this.hover;
      this.hover = null;
      this.drawHighlight();
      this.drop(pr.what, target);
      return;
    }
    if (Math.hypot(x - pr.x, y - pr.y) >= DRAG_PX) return;
    this.tap(pr.what);
  }

  private onCancel() {
    this.stopRepeat();
    const pr = this.press;
    this.press = undefined;
    if (this.dragging) {
      this.dragging = false;
      this.ghost?.destroy();
      this.ghost = undefined;
      this.hover = null;
      if (pr?.what.kind === 'squad')
        this.squadNodes.get(pr.what.index)?.art.setAlpha(this.piecesMode ? 0.45 : 1);
      this.drawSynergies();
      if (this.riverField && !this.sel && !this.piecesMode && !this.gridQuiet) this.drawGrid();
      this.drawHighlight();
    }
    this.bumpActivity();
  }

  private startGhost(w: Press) {
    const { cellW, cellH, figure } = this.L;
    let art: Phaser.GameObjects.Container | undefined;
    if (w.kind === 'tray') {
      const size = Math.min(
        FORMATION.squadDefault,
        remaining(this.draft, this.ctx)[w.unit] ?? 0,
        squadMaxFor(w.unit),
      );
      art = this.squadArt(w.unit, size, 0, 0, cellW, cellH, figure);
    } else if (w.kind === 'squad') {
      const s = this.draft.cells[w.index];
      if (s) art = this.squadArt(s.unit, s.size, 0, 0, cellW, cellH, figure);
    } else if (w.kind === 'piece') {
      const p = this.draft.fortPieces[w.index];
      art = this.add.container(0, 0);
      const g = this.add.graphics().fillStyle(GOLD, 0.6).lineStyle(2, WORLD.ink, 1);
      g.fillRoundedRect(-30, -16, 60, 32, 8).strokeRoundedRect(-30, -16, 60, 32, 8);
      art.add([
        g,
        kitText(this, 0, 0, p ? PIECE_NAME[p.piece] : '', { size: 14, bold: true, align: 'center' }),
      ]);
    }
    if (!art) return;
    art.setDepth(6000).setScale(1.12);
    this.ghost = art;
    play('tap');
  }

  private drop(w: Press, target: Cell | 'reserve' | null) {
    const ctx = this.ctx;
    if (!target) {
      if (w.kind === 'squad') this.squadNodes.get(w.index)?.art.setAlpha(this.piecesMode ? 0.45 : 1);
      this.drawSynergies();
      if (this.riverField && !this.sel && !this.piecesMode && !this.gridQuiet) this.drawGrid();
      this.bumpActivity();
      return;
    }
    if (w.kind === 'tray') {
      const r = addSquad(this.draft, ctx, w.unit, target === 'reserve' ? null : target);
      if (this.apply(r) && r.ok && r.index !== undefined) this.select({ kind: 'squad', index: r.index });
    } else if (w.kind === 'squad') {
      this.apply(moveSquad(this.draft, ctx, w.index, target === 'reserve' ? null : target));
    } else if (w.kind === 'piece' && target !== 'reserve') {
      this.apply(movePiece(this.draft, w.index, target));
    } else {
      this.drawSynergies();
      if (this.riverField && !this.sel && !this.piecesMode && !this.gridQuiet) this.drawGrid();
      this.bumpActivity();
    }
  }

  private tap(w: Press) {
    const ctx = this.ctx;
    const sel = this.sel;
    switch (w.kind) {
      case 'tray': {
        const why = trayBlocked(this.draft, ctx, w.unit);
        if (why) {
          this.toast(why, 'bad');
          return;
        }
        play('tap');
        this.select(sel?.kind === 'tray' && sel.unit === w.unit ? null : { kind: 'tray', unit: w.unit });
        return;
      }
      case 'squad':
        play('tap');
        this.select(
          sel?.kind === 'squad' && sel.index === w.index ? null : { kind: 'squad', index: w.index },
        );
        return;
      case 'piece':
        play('tap');
        this.select(
          sel?.kind === 'piece' && sel.index === w.index ? null : { kind: 'piece', index: w.index },
        );
        return;
      case 'cell':
        if (sel?.kind === 'tray') {
          const r = addSquad(this.draft, ctx, sel.unit, w.cell);
          if (this.apply(r) && r.ok && r.index !== undefined) this.select({ kind: 'squad', index: r.index });
        } else if (sel?.kind === 'squad') this.apply(moveSquad(this.draft, ctx, sel.index, w.cell));
        else if (sel?.kind === 'piece') {
          if (this.apply(movePiece(this.draft, sel.index, w.cell))) this.select(null);
        } else if (!this.piecesMode)
          this.toast(this.cellHint(w.cell) ?? 'اسحب نوع من تحت لخانة، أو دوس عليه وبعدين على الخانة');
        return;
      case 'hint':
        play('tap');
        this.toast(w.text);
        return;
      case 'reserve':
        if (sel?.kind === 'tray') this.apply(addSquad(this.draft, ctx, sel.unit, null));
        else if (sel?.kind === 'squad') this.apply(moveSquad(this.draft, ctx, sel.index, null));
        return;
    }
  }
}
