/**
 * Combat V6 formation editor scene (Phaser): the side's corner deploy zone of the diagonal field, up to 12 single
 * fighters (type glyph + kingdom level badge), the region reserve as a strip, and the buttons. Drawn with the shared
 * kit; the host (`FormationEditorV6.tsx`) keeps the draft, talks to the server and shows the template sheet.
 * All legality comes from `draftV6.ts` (which wraps `@mamalik/shared`). The V6 character art is not in the repo
 * yet, so fighters are drawn placeholders: a coloured disc with a drawn weapon glyph (visual-language kit style).
 * Touch targets are at least 44 px: fighters 15 px radius + a 24 px hit radius, reserve slots 44 px.
 */
import Phaser from 'phaser';
import { FORMATION_V6, HEX_DEPLOY_CELLS, V6_UNIT_NAMES, type CountsV6, type FormationKind, type V6Unit } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { TERRAIN_ARROWS, TERRAIN_GROUND, TERRAIN_NAME, type TerrainV6 } from '../replayV6/terrainInfo.ts';
import { drawArena, loadArenaArt } from '../replayV6/arenaArt.ts';
import {
  COLORS,
  KitButton,
  kitModal,
  kitText,
  kitToast,
  Patch,
  prepareKit,
  WORLD,
  type ToastKind,
} from '../ui/kit/index.ts';
import { UNIT_FILL, drawFighterToken } from './fighterToken.ts';
import { loadCharacterArt } from './characterArt.ts';
import { toolSeal } from '../ui/kit/toolSeal.ts';
import { play } from '../ui/sound.ts';
import { drawOnTimers, markDirty } from '../ui/gameLife.ts';
import { ICON, iconKey, loadTsAssets, registerTsAnimations } from '../ui/tsAssets.ts';
import {
  benchFighter,
  bringFromReserve,
  fighterAt,
  FIELD_V6,
  moveFighter,
  refusalText,
  reserveList,
  reserveOf,
  sameDraftV6,
  type DraftV6,
  type DropResult,
} from './draftV6.ts';

export const FV6_HEADER = 54;
export const FV6_BAR = 54;
export const FV6_STRIP = 74;
export const FV6_NOTE = 30;
export const FV6_FOOTER = 66;

const GOLD = 0xf2c14e;
const DRAG_PX = 8;
const HIT_R = 26;
const SLOT = 46;
/** Generous inset around the hex deploy grid so no hex ever collides with corner palms, rocks, or riverbanks. */
const PAD_X = 32;
const PAD_Y = 20;
/** Natural 3/4 foreshortening: sy / sx keeps 7x4 hexes crisp and gives each row vertical breathing room. */
const HEX_Y_RATIO = 0.56;
/** Max war-table width so desktop viewports stay framed instead of stretching bars. */
const MAX_CONTENT_W = 520;

export type { TerrainV6 };
export { UNIT_FILL, drawFighterToken };

export interface FormationSceneV6Opts {
  readonly title: string;
  readonly kind: FormationKind;
  readonly terrain: () => TerrainV6;
  readonly tint: number;
  readonly color?: number | null;
  /** The roster that exists: the garrison or the army. Null until the server answered. */
  readonly roster: () => CountsV6 | null;
  readonly levels: () => Partial<Record<V6Unit, number>>;
  readonly templateLabel: () => string;
  readonly draft: () => DraftV6;
  readonly saved: () => DraftV6;
  readonly busy: () => boolean;
  /** One line under the board (preview result). */
  readonly note: () => string;
  readonly onChange: (d: DraftV6) => void;
  readonly onSave: () => void;
  readonly onSaveAndClose: () => void;
  readonly onAuto: () => void;
  readonly onTemplates: () => void;
  readonly onPreview: () => void;
  readonly onClose: () => void;
}

type Press =
  | { from: 'field'; index: number; unit: V6Unit; x: number; y: number; id: number }
  | { from: 'reserve'; unit: V6Unit; x: number; y: number; id: number };

export class FormationSceneV6 extends Phaser.Scene {
  private w = 0;
  private h = 0;
  private cx0 = 0; // left edge of centered content column
  private cw = 0; // width of centered content column (<= MAX_CONTENT_W)
  private sx = 3; // px per field X unit
  private sy = 1.32; // px per field Y unit (3/4 foreshortened hex ratio)
  private bx = 0;
  private by = 0;
  private boardRect = new Phaser.Geom.Rectangle(0, 0, 0, 0);
  private tokenR = 18;
  private draft: DraftV6 = { fighters: [] };
  private ui: Phaser.GameObjects.GameObject[] = [];
  private staticNodes: Phaser.GameObjects.GameObject[] = [];
  private layer: Phaser.GameObjects.Container | undefined;
  private ghost: Phaser.GameObjects.Container | undefined;
  private overlay: Phaser.GameObjects.Graphics | undefined;
  private saveBtn: KitButton | undefined;
  private press: Press | null = null;
  private dragging = false;
  private selected: number | null = null;
  private modalOpen = false;
  private waiting = true;
  private stripRect = new Phaser.Geom.Rectangle(0, 0, 0, 0);
  private slotCentres: { x: number; y: number }[] = [];
  /** Test hook: what the last release did. */
  lastDrop: DropResult | null = null;

  constructor(
    private readonly opts: FormationSceneV6Opts,
    private readonly dpr: number,
  ) {
    super('formation-v6');
  }

  preload() {
    loadTsAssets(this, { groups: ['ui'], factions: ['blue'] });
    loadCharacterArt(this);
    loadArenaArt(this, this.opts.terrain());
  }

  isRenderBusy(): boolean {
    return !!this.sys?.isActive() && (this.tweens.getTweens().length > 0 || this.load.isLoading());
  }

  create() {
    this.cameras.main.setZoom(this.dpr).setOrigin(0, 0).setBackgroundColor(0x2b2118);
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
      this.clearNodes();
    });
    this.waiting = !this.opts.roster();
    if (this.waiting) {
      markDirty(this.game);
      return;
    }
    this.build();
  }

  // ------------------------------------------------------------------ host API

  toast(text: string, kind: ToastKind = 'info') {
    if (!this.sys.isActive()) return;
    kitToast(this, text, kind, 2000, FV6_HEADER + 40);
    markDirty(this.game);
  }

  refresh() {
    if (!this.sys.isActive()) return;
    markDirty(this.game);
    if (this.waiting) {
      if (!this.opts.roster()) return;
      this.waiting = false;
      this.build();
      return;
    }
    this.draft = this.opts.draft();
    if (this.selected !== null && !this.draft.fighters[this.selected]) this.selected = null;
    this.render();
  }

  relayout() {
    if (!this.sys.isActive()) return;
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    if (this.waiting || !this.opts.roster()) return;
    this.clearNodes();
    this.build();
    markDirty(this.game);
  }

  requestClose() {
    if (!this.sys.isActive() || this.modalOpen) return;
    if (!this.draft || sameDraftV6(this.draft, this.opts.saved())) {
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

  // ------------------------------------------------------------------ layout and static art

  private clearNodes() {
    for (const o of this.staticNodes) o.destroy();
    for (const o of this.ui) o.destroy();
    this.staticNodes = [];
    this.ui = [];
    this.layer?.destroy();
    this.ghost?.destroy();
    this.overlay?.destroy();
    this.layer = this.ghost = this.overlay = undefined;
    this.saveBtn = undefined;
  }

  private build() {
    this.draft = this.opts.draft();
    this.selected = null;
    this.cw = Math.min(this.w, MAX_CONTENT_W);
    this.cx0 = (this.w - this.cw) / 2;
    const top = FV6_HEADER + FV6_BAR + 4;
    const bottom = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP - 4;
    const availH = Math.max(180, bottom - top);
    const frameW = this.cw - 16;
    const frameH = availH - 8;
    const frameX = this.cx0 + 8;
    const frameY = top + 4;
    this.boardRect.setTo(frameX, frameY, frameW, frameH);

    // Match ReplaySceneHex's 10-row battlefield: enemy bank at top, river/clash in the middle,
    // and YOUR 4 deploy rows (r=6 front .. r=9 back) cleanly inset in the lower sandy clearing below the river.
    const deployTop = frameY + frameH * 0.57;
    const deployAvailH = Math.max(116, frameY + frameH - deployTop - PAD_Y);
    const maxSx = (frameW - 2 * PAD_X) / FIELD_V6.w;
    const maxSy = deployAvailH / 92;
    this.sx = Math.min(maxSx, maxSy / HEX_Y_RATIO);
    this.sy = Math.min(maxSy, this.sx * HEX_Y_RATIO);

    const bw = FIELD_V6.w * this.sx;
    const bh = 100 * this.sy;
    this.bx = frameX + (frameW - bw) / 2;
    // Anchor bottom backline (y=14, r=9) neatly above the bottom edge so corner palms stay completely clear.
    this.by = frameY + frameH - PAD_Y - bh;
    const hrX = (13 * this.sx) / Math.sqrt(3);
    this.tokenR = Math.round(Math.min(21, Math.max(15, hrX * 0.72)));

    const before = this.children.list.length;
    this.paintBoard();
    this.paintChrome();
    this.overlay = this.add.graphics().setDepth(3000);
    this.staticNodes.push(...this.children.list.slice(before));
    this.render();
  }

  private fx = (x: number) => this.bx + x * this.sx;
  /** Frontline (r=6, y=86) sits at the top of your deploy zone facing the river/enemy; backline (r=9, y=14) at the bottom. */
  private fy = (y: number) => this.by + (100 - y) * this.sy;

  private hexRadii() {
    // Exact pointy-top hex tessellation with a subtle 5% visual gutter so each pad reads cleanly.
    return {
      rx: ((13 * this.sx) / Math.sqrt(3)) * 0.94,
      ry: ((24 * this.sy) / 1.5) * 0.94,
    };
  }

  private hexPoints(cx: number, cy: number, rx: number, ry: number): Phaser.Math.Vector2[] {
    const pts: Phaser.Math.Vector2[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (Math.PI / 3) * i + Math.PI / 6;
      pts.push(new Phaser.Math.Vector2(cx + Math.cos(a) * rx, cy + Math.sin(a) * ry));
    }
    return pts;
  }

  private paintBoard() {
    const t = this.opts.terrain();
    const { x: fx0, y: fy0, width: fw, height: fh } = this.boardRect;
    const frame = this.add.graphics().setDepth(-7);
    const g = this.add.graphics().setDepth(-5);

    // Recessed cedar & hammered-brass outer frame around the painted battlefield.
    frame.fillStyle(0x140d08, 1).fillRoundedRect(fx0 - 5, fy0 - 5, fw + 10, fh + 10, 14);
    frame.lineStyle(2.5, 0xd9a441, 0.85).strokeRoundedRect(fx0 - 3, fy0 - 3, fw + 6, fh + 6, 12);
    frame.lineStyle(1, 0x3a2210, 1).strokeRoundedRect(fx0 - 1, fy0 - 1, fw + 2, fh + 2, 10);

    const painted = drawArena(this, t, fx0, fy0, fw, fh, -6);
    if (!painted) {
      g.fillStyle(TERRAIN_GROUND[t], 1).fillRect(fx0, fy0, fw, fh);
      this.paintTerrainMarks(g, t);
    }

    // No hard dark box cutting the arena — let the painted battlefield breathe cleanly.
    // Just a soft, diegetic top ribbon badge for the enemy direction + subtle etched-gold frontline mark.
    const { rx, ry } = this.hexRadii();
    const frontY = this.fy(86) - ry - 6;

    // Subtle etched battlefront line right above your frontline row (r=6), inset to match the board width.
    const lineL = this.fx(6) - rx * 0.4;
    const lineR = this.fx(94) + rx * 0.4;
    g.lineStyle(1.5, 0x3a2210, 0.28);
    this.dash(g, lineL, frontY + 1, lineR, frontY + 1);
    g.lineStyle(1.5, 0xe8c474, 0.55);
    this.dash(g, lineL, frontY, lineR, frontY);
    g.fillStyle(0xe8c474, 0.72).fillCircle(lineL - 3, frontY, 2.5).fillCircle(lineR + 3, frontY, 2.5);

    // Compact diegetic enemy-direction crest pill at top center (no floating cartoon flag sticker).
    const pillW = 128;
    const pillH = 24;
    const pillX = fx0 + (fw - pillW) / 2;
    const pillY = fy0 + 10;
    g.fillStyle(0x26170e, 0.76).fillRoundedRect(pillX, pillY, pillW, pillH, 12);
    g.lineStyle(1.2, 0xc9963b, 0.72).strokeRoundedRect(pillX, pillY, pillW, pillH, 12);
    kitText(this, fx0 + fw / 2, pillY + pillH / 2, this.opts.kind === 'attack' ? 'جبهة الخصم' : 'جهة هجوم العدو', {
      size: 12,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#1b120b',
    }).setDepth(-4);

    // Diegetic etched-earth 7x4 hex sockets: quiet warm-ink carvings when idle (never harsh white wireframes).
    for (const cell of HEX_DEPLOY_CELLS) {
      const cx = this.fx(cell.x);
      const cy = this.fy(cell.y);
      const isFront = cell.r === 6;
      const pts = this.hexPoints(cx, cy, rx * 0.92, ry * 0.92);
      const hiPts = this.hexPoints(cx + 0.8, cy + 0.8, rx * 0.92, ry * 0.92);
      // Warm carved-sand shadow + subtle sunlit bevel lip
      g.fillStyle(0x3a2210, isFront ? 0.09 : 0.06).fillPoints(pts, true);
      g.lineStyle(1.2, 0xfff0c8, isFront ? 0.24 : 0.14).strokePoints(hiPts, true);
      g.lineStyle(1.2, 0x3a2210, isFront ? 0.26 : 0.18).strokePoints(pts, true);
    }
  }

  private dash(g: Phaser.GameObjects.Graphics, x1: number, y1: number, x2: number, y2: number) {
    const len = Math.hypot(x2 - x1, y2 - y1);
    for (let d = 0; d < len; d += 10) {
      const e = Math.min(len, d + 6);
      g.lineBetween(
        x1 + ((x2 - x1) * d) / len,
        y1 + ((y2 - y1) * d) / len,
        x1 + ((x2 - x1) * e) / len,
        y1 + ((y2 - y1) * e) / len,
      );
    }
  }

  /** A few drawn marks on the edges so the terrain is read at a glance (never in the middle: fighters need it). */
  private paintTerrainMarks(g: Phaser.GameObjects.Graphics, t: TerrainV6) {
    const edge: [number, number][] = [
      [93, 6],
      [96, 24],
      [91, 40],
      [4, 100],
      [8, 80],
    ];
    for (const [x, y] of edge) {
      const px = this.fx(x);
      const py = this.fy(y);
      if (t === 'forest') {
        g.fillStyle(0x2f6b34, 1).lineStyle(1.5, WORLD.ink, 1);
        g.fillTriangle(px, py - 15, px - 10, py + 6, px + 10, py + 6).strokeTriangle(
          px,
          py - 15,
          px - 10,
          py + 6,
          px + 10,
          py + 6,
        );
        g.fillStyle(0x7a4a2a, 1).fillRect(px - 2, py + 6, 4, 5);
      } else if (t === 'mountain') {
        g.fillStyle(0x7d7667, 1).lineStyle(1.5, WORLD.ink, 1);
        g.fillTriangle(px - 12, py + 8, px - 1, py - 13, px + 11, py + 8).strokeTriangle(
          px - 12,
          py + 8,
          px - 1,
          py - 13,
          px + 11,
          py + 8,
        );
      } else if (t === 'river') {
        g.lineStyle(3, 0x3b7fb0, 0.9);
        g.beginPath();
        g.moveTo(px - 12, py);
        for (let i = 1; i <= 4; i++) g.lineTo(px - 12 + i * 6, py + (i % 2 ? -3 : 0));
        g.strokePath();
      } else {
        g.fillStyle(0x6f9a38, 1)
          .fillCircle(px, py, 5)
          .fillCircle(px + 6, py + 2, 4);
      }
    }
  }

  private paintChrome() {
    this.add.existing(new Patch(this, 'table', this.cx0 - 6, FV6_HEADER - 94, this.cw + 12, 94, 0.5)).setDepth(5000);
    toolSeal(this, this.cx0 + this.cw - 30, FV6_HEADER / 2, undefined, iconKey(ICON.close), undefined, () =>
      this.requestClose(),
    ).setDepth(5001);
    const titleMax = this.cw - 84 - 12;
    const title = kitText(this, this.cx0 + this.cw - 62, FV6_HEADER / 2, this.opts.title, {
      size: 18,
      bold: true,
      color: COLORS.cream,
      stroke: '#2b2118',
    }).setDepth(5001);
    if (title.width > titleMax) title.setScale(Math.max(0.7, titleMax / title.width));
    const tableTop = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP;
    this.add
      .existing(new Patch(this, 'table', this.cx0 - 6, tableTop, this.cw + 12, this.h - tableTop + 10, 0.5))
      .setDepth(4000);
  }

  // ------------------------------------------------------------------ drawing

  private render() {
    for (const o of this.ui) o.destroy();
    this.ui = [];
    this.renderLayer();
    this.drawBar();
    this.drawStrip();
    this.drawNote();
    this.drawFooter();
    markDirty(this.game);
  }

  private renderLayer() {
    this.layer?.destroy();
    this.layer = this.add.container(0, 0).setDepth(10);
    const lv = this.opts.levels();
    const { rx, ry } = this.hexRadii();
    // Sort by screen y (descending field y = higher on screen, ascending screen y = closer to camera).
    const order = this.draft.fighters.map((f, i) => ({ f, i })).sort((a, b) => this.fy(a.f.y) - this.fy(b.f.y));
    for (const { f, i } of order) {
      const px = this.fx(f.x);
      const py = this.fy(f.y);
      const sh = this.add.graphics();
      if (i === this.selected) {
        sh.fillStyle(GOLD, 0.24).fillPoints(this.hexPoints(px, py, rx, ry), true);
        sh.lineStyle(2.5, GOLD, 0.95).strokePoints(this.hexPoints(px, py, rx, ry), true);
      }
      sh.fillStyle(0x1b120b, 0.34).fillEllipse(px, py + this.tokenR * 0.52, this.tokenR * 1.45, this.tokenR * 0.62);
      this.layer.add(sh);
      const tok = drawFighterToken(this, f.unit, lv[f.unit] ?? 1, {
        r: this.tokenR,
        ring: i === this.selected ? GOLD : null,
      });
      tok.setPosition(px, py - 4);
      this.layer.add(tok);
    }
  }

  /** Terrain chip (small field picture + the two characters with arrows), template chip and the counter. */
  private drawBar() {
    const cy = FV6_HEADER + FV6_BAR / 2;
    const t = this.opts.terrain();
    const edited = !sameDraftV6(this.draft, this.opts.saved());
    const base = this.opts.templateLabel();
    const label = base ? `${base}${edited ? ' (متعدل)' : ''}` : 'قوالب';
    const terrainW = 152;
    const tw = this.cw - 16 - 8 - terrainW;
    this.ui.push(
      ...this.chip(this.cx0 + this.cw - 8 - tw, cy, tw, `${label}  ▾`, false, () => this.opts.onTemplates()),
    );
    // Terrain chip (left): dark cedar & brass pill with terrain swatch + favored/countered fighters.
    const c = this.add.container(this.cx0 + 8, cy).setDepth(4100);
    const g = this.add.graphics();
    g.fillStyle(0x2b1a10, 1).lineStyle(2, 0xd9a441, 0.85);
    g.fillRoundedRect(0, -20, terrainW, 40, 10).strokeRoundedRect(0, -20, terrainW, 40, 10);
    g.fillStyle(TERRAIN_GROUND[t], 1)
      .lineStyle(1.5, 0x3a2210, 1)
      .fillRoundedRect(terrainW - 32, -14, 24, 28, 7)
      .strokeRoundedRect(terrainW - 32, -14, 24, 28, 7);
    c.add(g);
    c.add(kitText(this, terrainW - 38, 0, TERRAIN_NAME[t], { size: 13, bold: true, color: COLORS.cream }));
    TERRAIN_ARROWS[t].forEach((a, i) => {
      const ax = 22 + i * 28;
      const tok = drawFighterToken(this, a.unit, 1, { r: 9, badge: false });
      tok.setPosition(ax, 2);
      const ar = this.add.graphics();
      ar.fillStyle(a.up ? 0x5ab847 : 0xd65347, 1).lineStyle(1, 0x1b120b, 1);
      if (a.up) ar.fillTriangle(ax - 5, -9, ax + 5, -9, ax, -17);
      else ar.fillTriangle(ax - 5, 11, ax + 5, 11, ax, 19);
      c.add([tok, ar]);
    });
    this.ui.push(c);
    this.drawCounter();
  }

  /** "7 / 12 في الساحة" pill on the left of the strip's label row (never clips off-screen). */
  private drawCounter() {
    const n = this.draft.fighters.length;
    const y0 = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP;
    const txt = `${arDigits(n)} / ${arDigits(FORMATION_V6.maxFighters)} في الساحة`;
    const g = this.add.graphics().setDepth(4090);
    g.fillStyle(0x1b120b, 0.72).lineStyle(1.2, 0xd9a441, 0.75);
    g.fillRoundedRect(this.cx0 + 10, y0 + 4, 112, 20, 10).strokeRoundedRect(this.cx0 + 10, y0 + 4, 112, 20, 10);
    const t = kitText(this, this.cx0 + 66, y0 + 14, txt, {
      size: 12,
      bold: true,
      align: 'center',
      color: COLORS.gold,
      stroke: '#1b120b',
    }).setDepth(4100);
    this.ui.push(g, t);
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
    g.fillStyle(on ? GOLD : 0x2b1a10, 1).lineStyle(2, 0xd9a441, 0.85);
    g.fillRoundedRect(0, -20, w, 40, 10).strokeRoundedRect(0, -20, w, 40, 10);
    g.lineStyle(1, 0x1b120b, 0.6).strokeRoundedRect(2, -18, w - 4, 36, 8);
    const tx = kitText(this, w / 2, 0, text, {
      size: 14,
      bold: true,
      align: 'center',
      color: on ? COLORS.ink : COLORS.cream,
    });
    if (tx.width > w - 16) tx.setScale((w - 16) / tx.width);
    c.add([g, tx]).setDepth(4100);
    const zone = this.add
      .zone(x + w / 2, cy, w, 42)
      .setInteractive({ useHandCursor: true })
      .setDepth(4101);
    zone.on('pointerdown', () => c.setScale(0.97));
    zone.on('pointerout', () => c.setScale(1));
    zone.on('pointerup', () => {
      c.setScale(1);
      if (this.dragging || this.modalOpen) return;
      play('tap');
      onTap();
    });
    return [c, zone];
  }

  /** The reserve strip: up to 6 ornate war-table pedestals, marked as not fighting. */
  private drawStrip() {
    const roster = this.opts.roster() ?? {};
    const reserve = reserveOf(this.draft, roster);
    const list = reserveList(reserve);
    const y0 = this.h - FV6_FOOTER - FV6_NOTE - FV6_STRIP;
    const slots = FORMATION_V6.reserveMax;
    const gap = 8;
    const inner = this.cw - 20;
    const sw = Math.min(SLOT + 8, (inner - gap * (slots - 1)) / slots);
    const rowW = sw * slots + gap * (slots - 1);
    const x0 = this.cx0 + (this.cw - rowW) / 2;
    const cy = y0 + 50;
    this.stripRect.setTo(this.cx0, y0, this.cw, FV6_STRIP);
    const label = kitText(
      this,
      this.cx0 + this.cw - 12,
      y0 + 14,
      this.opts.kind === 'attack'
        ? `زيادة عن ${arDigits(FORMATION_V6.maxFighters)}: مش داخلة المعركة`
        : 'الاحتياط (مش بيحارب)',
      { size: 13, bold: true, color: COLORS.cream, stroke: '#1b120b' },
    ).setDepth(4100);
    this.ui.push(label);
    const g = this.add.graphics().setDepth(4050);
    this.slotCentres = [];
    for (let i = 0; i < slots; i++) {
      const x = x0 + i * (sw + gap);
      this.slotCentres.push({ x: x + sw / 2, y: cy });
      // Recessed gilded socket pedestal
      g.fillStyle(0x160e09, 0.78).fillRoundedRect(x, cy - 22, sw, 44, 10);
      g.lineStyle(1.8, 0xc8963c, 0.68).strokeRoundedRect(x, cy - 22, sw, 44, 10);
      g.lineStyle(1, 0x3a2210, 0.9).strokeRoundedRect(x + 2, cy - 20, sw - 4, 40, 8);
      if (!list[i]) {
        // Subtle diamond socket mark in empty pedestals
        g.fillStyle(0xd9a441, 0.16).fillCircle(x + sw / 2, cy, 4);
      }
    }
    this.ui.push(g);
    const lv = this.opts.levels();
    list.slice(0, slots).forEach((u, i) => {
      const tok = drawFighterToken(this, u, lv[u] ?? 1, { r: 15, dim: true });
      const c = this.slotCentres[i];
      if (c) tok.setPosition(c.x, c.y).setDepth(4060);
      this.ui.push(tok);
    });
    if (list.length > slots) {
      const more = kitText(this, x0 - 4, cy, `+${arDigits(list.length - slots)}`, {
        size: 13,
        bold: true,
        color: COLORS.gold,
      }).setDepth(4100);
      this.ui.push(more);
    }
  }

  private drawNote() {
    const text = this.opts.note() || this.selectedLine();
    if (!text) return;
    const y = this.h - FV6_FOOTER - FV6_NOTE / 2;
    const tx = kitText(this, this.cx0 + this.cw / 2, y, text, {
      size: 14,
      bold: true,
      align: 'center',
      color: COLORS.cream,
      stroke: '#1b120b',
    }).setDepth(4100);
    if (tx.width > this.cw - 20) tx.setScale((this.cw - 20) / tx.width);
    this.ui.push(tx);
  }

  private selectedLine(): string {
    const f = this.selected !== null ? this.draft.fighters[this.selected] : undefined;
    if (!f) return 'اسحب الجندي على أي خلية عشان ترتب صفوفك';
    return `${V6_UNIT_NAMES[f.unit].nameAr} · مستوى ${arDigits(this.opts.levels()[f.unit] ?? 1)}`;
  }

  private drawFooter() {
    const y = this.h - FV6_FOOTER;
    const gap = 8;
    const bw = (this.cw - 20 - gap * 2) / 3;
    const k = 0.62;
    const mk = (i: number, label: string, color: 'blue' | 'grey', onTap: () => void) =>
      new KitButton(this, {
        x: this.cx0 + this.cw - 10 - bw / 2 - i * (bw + gap),
        y: y + FV6_FOOTER / 2 - 2,
        w: bw / k,
        h: 84,
        label,
        color,
        onTap,
      })
        .setScale(k)
        .setDepth(4100);
    this.saveBtn = mk(0, 'احفظ', 'blue', () => this.opts.onSave());
    const auto = mk(1, 'تلقائي', 'grey', () => this.opts.onAuto());
    const prev = mk(2, 'جرّب', 'grey', () => this.opts.onPreview());
    this.ui.push(this.saveBtn, auto, prev);
    this.refreshSave();
  }

  refreshSave() {
    if (!this.saveBtn?.active) return;
    const dirty = !sameDraftV6(this.draft, this.opts.saved());
    const busy = this.opts.busy();
    this.saveBtn.setLabel(busy ? 'بنحفظ…' : dirty ? 'احفظ' : 'محفوظة ✓').setEnabled(dirty && !busy);
  }

  // ------------------------------------------------------------------ touch

  private world(p: Phaser.Input.Pointer) {
    return { x: p.x / this.dpr, y: p.y / this.dpr };
  }

  private toField(px: number, py: number) {
    return { x: (px - this.bx) / this.sx, y: 100 - (py - this.by) / this.sy };
  }

  private nearestHexCell(px: number, py: number) {
    let best = HEX_DEPLOY_CELLS[0]!;
    let bd = Infinity;
    for (const cell of HEX_DEPLOY_CELLS) {
      const d = Math.hypot(this.fx(cell.x) - px, this.fy(cell.y) - py);
      if (d < bd) {
        bd = d;
        best = cell;
      }
    }
    return best;
  }

  private slotAt(px: number, py: number): number {
    let best = -1;
    let bd = SLOT / 2 + 4;
    this.slotCentres.forEach((c, i) => {
      const d = Math.hypot(c.x - px, c.y - py);
      if (d <= bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private onDown(p: Phaser.Input.Pointer, over: Phaser.GameObjects.GameObject[]) {
    markDirty(this.game);
    if (this.modalOpen || over.length || this.press || this.waiting) return;
    const { x, y } = this.world(p);
    // Reserve slot first (it sits below the board).
    const slot = this.slotAt(x, y);
    if (slot >= 0) {
      const list = reserveList(reserveOf(this.draft, this.opts.roster() ?? {}));
      const unit = list[slot];
      if (unit) this.press = { from: 'reserve', unit, x, y, id: p.id };
      return;
    }
    const f = this.toField(x, y);
    // Screen-space hit test so fighters feel natural under the finger regardless of 3/4 y-scale.
    let i = -1;
    let bd = HIT_R;
    this.draft.fighters.forEach((ft, idx) => {
      const d = Math.hypot(this.fx(ft.x) - x, this.fy(ft.y) - y);
      if (d <= bd) {
        bd = d;
        i = idx;
      }
    });
    if (i < 0) {
      void fighterAt;
      void f;
      if (this.selected !== null) {
        this.selected = null;
        this.render();
      }
      return;
    }
    const hit = this.draft.fighters[i];
    if (hit) this.press = { from: 'field', index: i, unit: hit.unit, x, y, id: p.id };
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
    // The token rides a little above the finger so it stays visible.
    const gx = x;
    const gy = y - 14;
    this.ghost?.setPosition(gx, gy);
    this.paintTarget(gx, gy, pr);
    markDirty(this.game);
  }

  private startGhost(pr: Press) {
    this.ghost?.destroy();
    this.ghost = drawFighterToken(this, pr.unit, this.opts.levels()[pr.unit] ?? 1, {
      r: Math.max(20, this.tokenR + 2),
      ring: GOLD,
    }).setDepth(6000);
    this.ghost.setPosition(pr.x, pr.y - 14);
  }

  /** Live drag feedback: softly illuminate valid hex sockets only while dragging, and glow the snapped target cell. */
  private paintTarget(px: number, py: number, pr: Press) {
    const o = this.overlay;
    if (!o) return;
    o.clear();
    const res = this.resolveDrop(px, py, pr);
    if (res === 'strip') {
      o.lineStyle(2.5, GOLD, 0.95).strokeRoundedRect(this.cx0 + 6, this.stripRect.y + 2, this.cw - 12, FV6_STRIP - 4, 10);
      return;
    }
    const { rx, ry } = this.hexRadii();
    const targetCell = this.nearestHexCell(px, py);
    for (const cell of HEX_DEPLOY_CELLS) {
      if (cell.c === targetCell.c && cell.r === targetCell.r) continue;
      const pts = this.hexPoints(this.fx(cell.x), this.fy(cell.y), rx * 0.92, ry * 0.92);
      o.fillStyle(GOLD, 0.08).fillPoints(pts, true);
      o.lineStyle(1.2, GOLD, 0.34).strokePoints(pts, true);
    }
    const pts = this.hexPoints(this.fx(targetCell.x), this.fy(targetCell.y), rx * 0.94, ry * 0.94);
    const col = res.ok ? 0x5ab847 : 0xd65347;
    o.fillStyle(col, 0.28).fillPoints(pts, true);
    o.lineStyle(2.5, col, 0.95).strokePoints(pts, true);
  }

  /** What dropping at screen point (px, py) would do — snaps cleanly to the nearest hex deploy cell! */
  private resolveDrop(px: number, py: number, pr: Press): DropResult | 'strip' {
    if (py >= this.stripRect.y && this.stripRect.width > 0) {
      if (pr.from === 'reserve') return { ok: false, reason: 'none', draft: this.draft };
      const r = benchFighter(this.draft, pr.index, this.opts.kind);
      return r.ok ? 'strip' : r;
    }
    const cell = this.nearestHexCell(px, py);
    const dist = Math.hypot(this.fx(cell.x) - px, this.fy(cell.y) - py);
    const { rx } = this.hexRadii();
    const target = dist <= rx * 2.1 ? { x: cell.x, y: cell.y } : this.toField(px, py);
    return pr.from === 'field'
      ? moveFighter(this.draft, pr.index, target.x, target.y)
      : bringFromReserve(this.draft, pr.unit, reserveOf(this.draft, this.opts.roster() ?? {}), target.x, target.y);
  }

  private onUp(p: Phaser.Input.Pointer) {
    const pr = this.press;
    if (!pr || p.id !== pr.id) return;
    this.press = null;
    this.overlay?.clear();
    this.ghost?.destroy();
    this.ghost = undefined;
    const { x, y } = this.world(p);
    if (!this.dragging) {
      this.dragging = false;
      if (pr.from === 'field') {
        this.selected = this.selected === pr.index ? null : pr.index;
        play('tap');
        this.render();
      }
      return;
    }
    this.dragging = false;
    const res = this.resolveDrop(x, y - 14, pr);
    if (res === 'strip') {
      const r = benchFighter(this.draft, (pr as Extract<Press, { from: 'field' }>).index, this.opts.kind);
      this.lastDrop = r;
      if (r.ok) this.commit(r.draft, null);
      return;
    }
    this.lastDrop = res;
    if (res.ok) {
      play('tap');
      this.commit(res.draft, res.swapped ?? null);
    } else {
      this.snapBack(res.reason, pr);
    }
  }

  private onCancel() {
    this.press = null;
    this.dragging = false;
    this.overlay?.clear();
    this.ghost?.destroy();
    this.ghost = undefined;
    markDirty(this.game);
  }

  private commit(d: DraftV6, swapped: V6Unit | null) {
    this.draft = d;
    this.selected = null;
    this.opts.onChange(d);
    this.render();
    if (swapped) this.toast(`${V6_UNIT_NAMES[swapped].nameAr} راح للاحتياط`, 'info');
  }

  /** Refused drop: the fighter stays where it was, the target flashes red, one short reason. */
  private snapBack(reason: Parameters<typeof refusalText>[0], pr: Press) {
    const o = this.overlay;
    if (o && pr.from === 'field') {
      const f = this.draft.fighters[pr.index];
      if (f) {
        o.lineStyle(4, 0xb8453b, 1).strokeCircle(this.fx(f.x), this.fy(f.y), 22);
        this.time.delayedCall(350, () => o.clear());
      }
    }
    this.toast(refusalText(reason), 'bad');
    markDirty(this.game);
  }

  // test/automation hooks (no effect in play)
  fighterScreenPos(i: number) {
    const f = this.draft.fighters[i];
    return f ? { x: this.fx(f.x) * this.dpr, y: this.fy(f.y) * this.dpr } : null;
  }
  reserveScreenPos(i: number) {
    const c = this.slotCentres[i];
    return c ? { x: c.x * this.dpr, y: c.y * this.dpr } : null;
  }
}
