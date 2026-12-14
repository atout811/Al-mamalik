/**
 * The Combat V5 replay (`sim_version` 8): a portrait battlefield drawn from the log's own arena rows (36 x 48 fine
 * cells, the attacker at the bottom, the defender at the top), squads as small Mamluk formations that walk their
 * logged paths, strike, shoot, heal, fall and run, and a steady camera by day (docs/decisions.md 2026-12-07: no
 * automatic zoom, no night).
 *
 * The scene never decides anything. Every frame it asks `sampleV5` for the board at the playhead (a pure function
 * of the log, so pause, speed, scrub and replay need no state) and draws that; one-shot effects (hit flash, dust,
 * heal light, cast banner) fire when the playhead crosses their event. Squad paths are precomputed once.
 */
import Phaser from 'phaser';
import {
  type SimPieceKind,
  type SimSideId,
  type SimUnit,
  type SimV5Event,
  type SimV5Log,
} from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import {
  COLORS,
  KitButton,
  kitBanner,
  kitPanel,
  kitRow,
  kitText,
  kitToast,
  Patch,
  prepareKit,
  setKitText,
  WORLD,
  type BannerColor,
  type ToastKind,
} from '../ui/kit/index.ts';
import { toolSeal } from '../ui/kit/toolSeal.ts';
import { unitArt, unitScale } from '../gallery/unitArt.ts';
import { emblemIconKey } from '../ui/emblemArt.ts';
import { baseFaction, colorTexture, factionsFor, resolveKingdomHex } from '../season/factionArt.ts';
import { play } from '../ui/sound.ts';
import {
  arrowTexture,
  buildingTexture,
  FACTION_HEX,
  fxKey,
  iconKey,
  ICON,
  loadTsAssets,
  registerTsAnimations,
  T_FOAM,
  T_SHADOW,
  unitTexture,
  type Faction,
  type TsFx,
} from '../ui/tsAssets.ts';
import {
  ARENA_FOOTER,
  ARENA_HEADER,
  FOOTER_BUTTON_H,
  RESULT_BTN_K,
  RESULT_ROW_H,
  RESULT_ROW_PITCH,
  resultCardLayout,
} from './layout.ts';
import {
  ABILITY_AR,
  SYNERGY_AR,
  buildV4NarrationCues,
  effectLine,
  lossLine,
  momentBanner,
  narrateV4At,
  openingLine,
  resultEvidence,
  resultTitle,
  type SideNames,
  type V4NarrationCue,
} from './narration.ts';
import { analyzeBattle, whyBullets, whyTitle } from './insight.ts';
import { detectMoments, pickKeyMoments, type KeyMoment } from './moments.ts';
import { losses } from './timeline.ts';
import { formatV4Clock } from './timelineV4.ts';
import { eventRangeV5, projectilesV5, sampleV5, type V5Frame, type V5Projectile } from './timelineV5.ts';
import { asLegacy, v5AsV4 } from './v5Adapter.ts';
import type { ArenaOptions } from './ArenaScene.ts';
import { ARENA_V5_TILESETS, paintArenaGroundV5, type ArenaGroundHandle } from './arenaGroundV5.ts';

export type ArenaOptionsV5 = Omit<ArenaOptions, 'log' | 'visualV2' | 'hybrid'> & { readonly log: SimV5Log };

const HEADER = ARENA_HEADER;
const FOOTER = ARENA_FOOTER;
const NARRATION_H = 40;
const DEPTH_UI = 8000;
const DEPTH_FX = 4000;
const DEPTH_FLOAT = 4500;
const SLIM_K = 0.62;
const STRIP_H = 34;
const FOOTER_BUTTON_SCALE = FOOTER_BUTTON_H / 94;
/** How long the fall and the run-off last (ms of battle time). */
const FALL_MS = 620;
const FLEE_MS = 1100;
const FLEE_CELLS = 9;
/** Floats alive at once, and fx sprites spawned per advance: a 4x replay of a big battle stays smooth. */
const MAX_FLOATS = 7;
const FX_PER_ADVANCE = 10;
/** A playhead jump longer than this is a seek: no one-shot effects. */
const SEEK_GAP_MS = 450;
const BADGE_H = 16;
const MAX_SCARS = 24;
const SYNERGY_PULSE_MS = 650;

const BANNER: Record<Faction, BannerColor> = {
  blue: 'blue',
  red: 'red',
  yellow: 'yellow',
  purple: 'purple',
  black: 'black',
};
/** How long a strike sheet plays, per unit. */
const SWING_MS: Record<SimUnit, number> = {
  levy: 420,
  swordsman: 440,
  spearman: 340,
  cavalry: 340,
  archer: 800,
  healer: 1000,
  catapult: 1000,
};
const FIGURES: Record<SimUnit, number> = {
  levy: 3,
  swordsman: 3,
  spearman: 3,
  cavalry: 2,
  archer: 3,
  healer: 3,
  catapult: 1,
};
type SealGlyph = 'play' | 'pause' | 'skip' | 'replay' | '1x' | '2x' | '4x';

const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

interface Actor {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: SimUnit;
  readonly color: number | null;
  readonly figs: Phaser.GameObjects.Sprite[];
  readonly badge: Phaser.GameObjects.Container;
  readonly badgeText: Phaser.GameObjects.Text;
  readonly chargeBar: Phaser.GameObjects.Graphics;
  /** Last badge values drawn, to avoid redundant text/graphics redraws. */
  lastMen: number;
  lastChargeW: number;
  /** What the figures are playing, so an animation restarts only when it changes. */
  mode: string;
  shown: number;
  /** Last drawn centre, px. */
  px: number;
  py: number;
}

interface PieceArt {
  readonly id: number;
  readonly kind: SimPieceKind;
  readonly gr: Phaser.GameObjects.Graphics;
  readonly tower?: Phaser.GameObjects.Image | undefined;
  readonly ember?: Phaser.GameObjects.Sprite | undefined;
  x: number;
  y: number;
  state: string;
}

export class ArenaSceneV5 extends Phaser.Scene {
  private readonly log: SimV5Log;
  private readonly names: SideNames;
  private readonly color: Record<SimSideId, number | null>;
  private readonly faction: Record<SimSideId, Faction>;
  private readonly tint: Record<SimSideId, number>;
  private readonly cues: readonly V4NarrationCue[];
  private readonly moments: readonly KeyMoment[];
  private reduced = false;
  private w = 0;
  private h = 0;
  /** Pixels per fine cell and the board's top-left. */
  private cell = 10;
  private boardX = 0;
  private boardY = 0;
  private figure = 28;
  private actors: Actor[] = [];
  private pieces = new Map<number, PieceArt>();
  private ground?: ArenaGroundHandle | undefined;
  private under?: Phaser.GameObjects.Graphics | undefined;
  private flights = new Map<number, Phaser.GameObjects.Image>();
  private floats = new Set<Phaser.GameObjects.GameObject>();
  private bars: Partial<
    Record<SimSideId, { fill: Phaser.GameObjects.Graphics; w: number; x: number; y: number }>
  > = {};
  private cohBars: Partial<
    Record<SimSideId, { fill: Phaser.GameObjects.Graphics; w: number; x: number; y: number }>
  > = {};
  private clock?: Phaser.GameObjects.Text;
  private narration?: Phaser.GameObjects.Text;
  private playSeal?: Phaser.GameObjects.Container;
  private speedSeal?: Phaser.GameObjects.Container;
  private footerLayer?: Phaser.GameObjects.Container | undefined;
  private scrub?:
    | {
        readonly x: number;
        readonly y: number;
        readonly w: number;
        readonly fill: Phaser.GameObjects.Graphics;
        readonly thumb: Phaser.GameObjects.Arc;
      }
    | undefined;
  private card: Phaser.GameObjects.GameObject[] = [];
  private banners: Phaser.GameObjects.GameObject[] = [];
  /** Persistent battle scars (arrow shafts, catapult scorches, fort rubble), capped at MAX_SCARS. */
  private scars: Phaser.GameObjects.GameObject[] = [];
  /** Opening synergy pulse rings and pills (auto-removed after SYNERGY_PULSE_MS or on seek/skip). */
  private synergyNodes: Phaser.GameObjects.GameObject[] = [];
  private playing = true;
  private finished = false;
  private speed = 1;
  private t = 0;
  private lastT = 0;
  private fired = new Set<number>();
  private lastSound = 0;
  private fxLeft = FX_PER_ADVANCE;
  private dragging = false;
  private whyShown = false;
  private headKey = '';
  private lastSay = '';

  constructor(
    private readonly opts: ArenaOptionsV5,
    private readonly dpr: number,
  ) {
    super('arena');
    this.log = opts.log;
    this.names = { attacker: opts.attacker.name, defender: opts.defender.name };
    this.color = { attacker: opts.attacker.color, defender: opts.defender.color };
    this.faction = { attacker: this.sideFaction('attacker'), defender: this.sideFaction('defender') };
    this.tint = {
      attacker: resolveKingdomHex(opts.attacker.color),
      defender:
        opts.defender.color === null && opts.attacker.color === null
          ? FACTION_HEX.purple
          : resolveKingdomHex(opts.defender.color),
    };
    // The same Arabic cues, moments and why-card the V4 replay tells, read through the V4 view of the log.
    this.cues = buildV4NarrationCues(v5AsV4(this.log), this.names);
    this.moments = [...pickKeyMoments(detectMoments(this.log)).values()];
  }

  // ------------------------------------------------------------------ assets

  private sideFaction(side: SimSideId): Faction {
    const c = this.opts[side].color;
    if (c === null) return side === 'defender' && this.opts.attacker.color === null ? 'purple' : 'black';
    return baseFaction(c);
  }

  private sideTexture(side: SimSideId, keyOf: (f: Faction) => string): string {
    const c = this.color[side];
    if (c === null) return keyOf(this.sideFaction(side));
    return colorTexture(this, c, keyOf);
  }

  preload() {
    const colors = [this.color.attacker, this.color.defender];
    const nonNull = colors.filter((c): c is number => c !== null);
    const set = new Set<Faction>(nonNull.length ? factionsFor(nonNull) : []);
    if (colors.some((c) => c === null)) set.add('black');
    if (colors.every((c) => c === null)) set.add('purple');
    const keys = new Set<string>(['ts:cloud:1', 'ts:rock:2', T_FOAM, T_SHADOW]);
    for (let i = 1; i <= 4; i++) {
      keys.add(`ts:rock:${i}`);
      keys.add(`ts:tree:${i}`);
      keys.add(`ts:bush:${i}`);
      keys.add(`ts:waterrock:${i}`);
    }
    const fx: TsFx[] = ['dust1', 'dust2', 'explosion2', 'fire1', 'splash'];
    loadTsAssets(this, {
      groups: ['ui', 'terrain', 'fx', 'units'],
      factions: [...set],
      units: ['archer', 'monk'],
      anims: ['healFx'],
      arrows: true,
      tilesets: ARENA_V5_TILESETS,
      terrainKeys: [...keys],
      fx,
    });
    const hasTower = this.log.pieces.some((p) => p.kind === 'tower');
    if (hasTower)
      loadTsAssets(this, {
        groups: ['buildings'],
        factions: [this.sideFaction('defender')],
        buildings: ['tower'],
      });
  }

  // ------------------------------------------------------------------ create

  create() {
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.resetState();
    this.cameras.main.setZoom(this.dpr).setScroll(0, 0).setOrigin(0, 0).setBackgroundColor(WORLD.grass);
    prepareKit(this);
    registerTsAnimations(this);
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.layoutBoard();
    this.paintGround();
    this.paintPieces();
    this.under = this.add.graphics().setDepth(-1);
    this.paintActors();
    this.paintHeader();
    this.paintFooter();
    this.events.once('shutdown', () => {
      this.actors = [];
      this.pieces.clear();
      this.flights.clear();
      this.floats.clear();
      this.bars = {};
      this.cohBars = {};
      this.scrub = undefined;
      this.footerLayer = undefined;
      this.card = [];
      this.banners = [];
      this.scars = [];
      this.synergyNodes = [];
      this.ground?.destroy();
      this.ground = undefined;
      this.under = undefined;
      this.input?.off?.('pointermove');
      this.input?.off?.('pointerup');
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (this.dragging && p.isDown) this.seekAt(p.x / this.dpr);
    });
    this.input.on('pointerup', () => (this.dragging = false));
    this.say(`${openingLine(this.opts.place)} · الشريط الدهبي تحت الجنود هو التماسك`);
    this.render(0, false);
    if (this.opts.startWhy && !this.whyShown) {
      this.whyShown = true;
      this.events.once(Phaser.Scenes.Events.UPDATE, () => {
        this.skip();
        this.showWhy(true);
      });
    } else {
      this.showOpeningSynergies();
    }
  }

  private resetState() {
    this.playing = true;
    this.finished = false;
    this.speed = 1;
    this.t = 0;
    this.lastT = 0;
    this.fired.clear();
    this.headKey = '';
    this.lastSay = '';
    this.dragging = false;
    this.applyTime();
  }

  /** The player's speed on the clock the effects and animations run on. */
  private applyTime() {
    this.time.timeScale = this.speed;
    this.tweens.timeScale = this.speed;
    this.anims.globalTimeScale = this.speed;
  }

  toast(text: string, kind: ToastKind = 'info') {
    if (this.sys.isActive()) kitToast(this, text, kind, 2200, HEADER + 40);
  }

  // ------------------------------------------------------------------ layout and ground

  private layoutBoard() {
    const a = this.log.arena;
    const availH = this.h - HEADER - FOOTER - NARRATION_H - 6;
    this.cell = Math.max(4, Math.min(this.w / a.width, availH / a.height));
    this.boardX = (this.w - a.width * this.cell) / 2;
    this.boardY = HEADER + 2 + Math.max(0, (availH - a.height * this.cell) / 2);
    this.figure = this.cell * this.log.scale * 0.9;
  }

  private px(x: number): number {
    return this.boardX + (x + 0.5) * this.cell;
  }
  private py(y: number): number {
    return this.boardY + (y + 0.5) * this.cell;
  }

  /** Daytime ground from the arena rows: biome tilesets, cliffs, sculpted river, bridges, trees and cloud shadows. */
  private paintGround() {
    this.ground?.destroy();
    this.ground = paintArenaGroundV5(this, {
      arena: this.log.arena,
      terrain: this.log.arena.terrain,
      boardX: this.boardX,
      boardY: this.boardY,
      cell: this.cell,
      viewW: this.w,
      viewH: this.h,
      topY: HEADER,
      bottomY: this.h - FOOTER,
      dpr: this.dpr,
      reduced: this.reduced,
      mode: 'replay',
      defenderTint: this.tint.defender,
      attackerTint: this.tint.attacker,
    });
  }

  // ------------------------------------------------------------------ fort pieces

  private paintPieces() {
    const F = this.cell * this.log.scale;
    for (const p of this.log.pieces) {
      const x = this.px(p.x);
      const y = this.py(p.y);
      const gr = this.add.graphics().setDepth(y);
      let tower: Phaser.GameObjects.Image | undefined;
      if (p.kind === 'tower') {
        const key = this.sideTexture('defender', (f) => buildingTexture(f, 'tower'));
        if (this.textures.exists(key))
          tower = this.add
            .image(x, y + F * 0.45, key)
            .setOrigin(0.5, 1)
            .setScale((F * 1.7) / 256)
            .setDepth(y + F * 0.4);
      }
      let ember: Phaser.GameObjects.Sprite | undefined;
      if (this.textures.exists(fxKey('fire1'))) {
        ember = this.add
          .sprite(x, y, fxKey('fire1'), 0)
          .setScale(F / 120)
          .setAlpha(0.8)
          .setDepth(y + F * 0.5)
          .setVisible(false);
        if (!this.reduced && this.anims.exists(fxKey('fire1'))) ember.play(fxKey('fire1'));
      }
      this.pieces.set(p.id, { id: p.id, kind: p.kind, gr, tower, ember, x, y, state: '' });
    }
  }

  private drawPiece(art: PieceArt, hp: number, maxHp: number, broken: boolean) {
    const key = `${broken ? 'b' : Math.ceil((hp / Math.max(1, maxHp)) * 8)}`;
    if (art.state === key) return;
    art.state = key;
    const { gr, x, y } = art;
    const F = this.cell * this.log.scale;
    const worn = hp / Math.max(1, maxHp);
    gr.clear();
    art.ember?.setVisible(broken);
    if (art.kind === 'tower') {
      art.tower?.setVisible(!broken);
      if (broken) {
        gr.setDepth(y);
        for (let i = 0; i < 9; i++) {
          gr.fillStyle(i % 3 === 0 ? 0x6b4528 : 0x8d897c, 1);
          gr.fillRect(
            x - F * 0.4 + hash01(i, x) * F * 0.7,
            y - F * 0.1 + hash01(x, i) * F * 0.5,
            F * 0.2,
            F * 0.1,
          );
        }
      } else if (maxHp > 0) this.pieceBar(gr, x, y + F * 0.5, F * 0.8, worn);
      return;
    }
    const wall = art.kind === 'wall';
    const left = x - F * 0.5;
    const top = y - F * 0.35;
    if (broken) {
      for (let i = 0; i < 10; i++) {
        gr.fillStyle(wall ? (i % 2 ? 0xb5b1a3 : 0x74766d) : i % 2 ? 0xb07a4c : 0x6b4528, 1);
        gr.fillRect(
          left + hash01(i, y) * F * 0.85,
          top + F * 0.2 + hash01(y, i) * F * 0.45,
          F * 0.16,
          F * 0.1,
        );
      }
      return;
    }
    gr.fillStyle(0x2b2118, 0.3).fillEllipse(x, y + F * 0.36, F * 1.08, F * 0.26);
    if (wall) {
      // Chunky Tiny Swords stone battlement wall with warm limestone blocks & sunlit merlons.
      const wh = F * 0.72;
      gr.fillStyle(WORLD.ink, 1).fillRoundedRect(left - 1.5, top - 1.5, F + 3, wh + 3, 2);
      gr.fillStyle(0x9a9688, 1).fillRect(left, top, F, wh);
      // Warm limestone upper face + dark grounded base course
      gr.fillStyle(0xc8c2ad, 1).fillRect(left, top, F, wh * 0.32);
      gr.fillStyle(0x6e6d63, 1).fillRect(left, top + wh * 0.74, F, wh * 0.26);
      // Staggered stone brick courses
      for (let row = 1; row < 3; row++) {
        const ry = top + (wh * row) / 3;
        gr.fillStyle(0x52524a, 0.85).fillRect(left, ry, F, 1.2);
        const shift = row % 2 === 0 ? 0.16 : 0.34;
        for (let col = 0; col < 3; col++) {
          const bx = left + F * (shift + col * 0.33);
          if (bx < left + F - 2) gr.fillRect(bx, ry - wh / 3, 1.2, wh / 3);
        }
      }
      // Three raised stone merlons (crenellations) along the top with sunlit caps
      for (let i = 0; i < 3; i++) {
        const mx = left + F * (0.06 + i * 0.33);
        const mw = F * 0.22;
        const mh = F * 0.16;
        gr.fillStyle(WORLD.ink, 1).fillRect(mx - 1, top - mh - 1, mw + 2, mh + 2);
        gr.fillStyle(0xdcd6c0, 1).fillRect(mx, top - mh, mw, mh * 0.45);
        gr.fillStyle(0xb5b09c, 1).fillRect(mx, top - mh * 0.55, mw, mh * 0.55);
      }
    } else {
      for (let i = 0; i < 5; i++) {
        const sx = left + (F * (i + 0.2)) / 5;
        gr.fillStyle(WORLD.ink, 1).fillTriangle(
          sx - 1,
          top + F * 0.1,
          sx + F * 0.18,
          top + F * 0.1,
          sx + F * 0.09,
          top - F * 0.08,
        );
        gr.fillRect(sx - 1, top + F * 0.1, F * 0.18 + 2, F * 0.5);
        gr.fillStyle(i % 2 ? 0x8a5a3a : 0xb07a4c, 1).fillRect(sx, top + F * 0.1, F * 0.16, F * 0.48);
      }
      gr.fillStyle(0xb07a4c, 1).fillRect(left, top + F * 0.22, F, F * 0.08);
    }
    this.pieceBar(gr, x, top - F * 0.16, F * 0.8, worn);
    if (worn < 0.5)
      gr.lineStyle(2, WORLD.ink, 0.9).lineBetween(
        left + F * 0.2,
        top + F * 0.1,
        left + F * 0.6,
        top + F * 0.55,
      );
  }

  private pieceBar(gr: Phaser.GameObjects.Graphics, x: number, y: number, w: number, worn: number) {
    gr.fillStyle(0x3a2210, 1).fillRect(x - w / 2 - 1, y - 1, w + 2, 5);
    gr.fillStyle(worn > 0.5 ? 0x5a9a4a : worn > 0.25 ? 0xd9a23b : 0xb8453b, 1).fillRect(
      x - w / 2,
      y,
      Math.max(1, w * worn),
      3,
    );
  }

  // ------------------------------------------------------------------ squads

  private figKey(unit: SimUnit, color: number | null, action: 'idle' | 'run' | 'strike' | 'fall'): string {
    return unitArt(this, unit, color, action, this.reduced);
  }

  private paintActors() {
    const scale = (unit: SimUnit) =>
      unitScale(unit, this.figure * (unit === 'catapult' ? 1 : unit === 'cavalry' ? 1 : 0.95));
    this.actors = this.log.squads.map((s) => {
      const color = this.color[s.side] ?? (this.faction[s.side] === 'purple' ? 3 : null);
      const idle = this.figKey(s.unit, color, 'idle');
      const figs = Array.from({ length: FIGURES[s.unit] }, () =>
        this.add
          .sprite(0, 0, idle, 0)
          .setOrigin(0.5, 78 / 88)
          .setScale(scale(s.unit))
          .setVisible(false),
      );
      const bg = this.add.graphics();
      bg.fillStyle(this.tint[s.side], 1).lineStyle(1.5, WORLD.ink, 1);
      bg.fillRoundedRect(-15, -BADGE_H / 2, 30, BADGE_H, 6).strokeRoundedRect(
        -15,
        -BADGE_H / 2,
        30,
        BADGE_H,
        6,
      );
      const chargeBar = this.add.graphics();
      const badgeText = kitText(this, 0, -1, arDigits(s.size), {
        size: 12,
        bold: true,
        color: COLORS.cream,
        align: 'center',
        stroke: '#2b2118',
      });
      if (badgeText.width > 26) badgeText.setScale(26 / badgeText.width);
      const badge = this.add.container(0, 0, [bg, chargeBar, badgeText]).setVisible(false);
      return {
        id: s.id,
        side: s.side,
        unit: s.unit,
        color,
        figs,
        badge,
        badgeText,
        chargeBar,
        lastMen: s.size,
        lastChargeW: -1,
        mode: '',
        shown: -1,
        px: 0,
        py: 0,
      };
    });
  }

  /** Where figure `i` of `n` stands inside the squad's footprint (fractions of it, feet position). */
  private slot(n: number, i: number): { dx: number; dy: number } {
    if (n <= 1) return { dx: 0, dy: 0.12 };
    if (n === 2) return { dx: i === 0 ? -0.2 : 0.2, dy: 0.1 };
    return i === 0 ? { dx: -0.24, dy: 0.2 } : i === 1 ? { dx: 0.24, dy: 0.2 } : { dx: 0, dy: -0.12 };
  }

  private drawSquads(frame: V5Frame, forward: boolean) {
    const F = this.cell * this.log.scale;
    const g = this.under;
    g?.clear();
    for (const sq of frame.squads) {
      const a = this.actors[sq.id];
      if (!a) continue;
      const alive = sq.state === 'field';
      const dead = sq.state === 'dead';
      const cx = this.px(sq.x);
      let cy = this.py(sq.y);
      // If standing on an intact defender tower, perch the squad cleanly ON TOP of the battlements!
      const tower = this.intactTowerAt(frame, sq.x, sq.y);
      const towerLift = tower ? F * 0.76 : 0;
      const towerDepth = tower ? this.py(tower.y) + F * 0.58 : null;
      let alpha = 1;
      let want = 0;
      if (alive)
        want =
          sq.men <= 0
            ? 0
            : Math.max(1, Math.min(a.figs.length, Math.round((a.figs.length * sq.men) / sq.size + 0.4)));
      else if (dead && sq.sinceEnd < FALL_MS) want = a.figs.length;
      else if (sq.state === 'fled' && sq.sinceEnd < FLEE_MS) {
        const k = sq.sinceEnd / FLEE_MS;
        // A broken squad runs for its own back edge and thins out.
        cy += (sq.side === 'attacker' ? 1 : -1) * FLEE_CELLS * this.cell * k * k;
        alpha = 1 - k;
        want = a.figs.length;
      }
      const mode = !alive
        ? dead
          ? 'fall'
          : 'flee'
        : sq.action === 'strike'
          ? `strike${sq.strikeT}`
          : sq.action;
      const facing = sq.state === 'fled' ? (sq.facing === 1 ? 1 : -1) : sq.facing;
      if (want < a.shown && forward && alive && a.shown > 0 && want < a.shown)
        this.loseFigures(a, want, a.shown);
      a.shown = want;
      a.px = cx;
      a.py = cy;
      const changed = mode !== a.mode;
      a.mode = mode;
      for (let i = 0; i < a.figs.length; i++) {
        const f = a.figs[i] as Phaser.GameObjects.Sprite;
        if (i >= want) {
          if (f.visible) f.setVisible(false);
          continue;
        }
        const s = this.slot(want, i);
        const spread = tower ? 0.62 : 1;
        const fx = cx + s.dx * F * spread;
        const fy = cy + s.dy * F * spread + F * 0.18 - towerLift;
        f.setPosition(fx, fy)
          .setDepth(towerDepth !== null ? towerDepth + i * 0.01 : fy)
          .setFlipX(facing < 0)
          .setAlpha(alpha);
        if (!f.visible) f.setVisible(true);
        if (changed) this.playFigure(a, f, i, mode);
      }
      if (alive && sq.men > 0) {
        const badgeY = cy + F * 0.56 - towerLift * 0.9;
        a.badge
          .setPosition(cx, badgeY)
          .setDepth(towerDepth !== null ? towerDepth + 1 : cy + F)
          .setVisible(true);
        if (sq.men !== a.lastMen) {
          a.lastMen = sq.men;
          a.badgeText.setScale(1);
          setKitText(a.badgeText, arDigits(sq.men));
          if (a.badgeText.width > 26) a.badgeText.setScale(26 / a.badgeText.width);
        }
        const cw = Math.round(Math.max(0, Math.min(1, sq.charge / 100)) * 24);
        if (cw !== a.lastChargeW) {
          a.lastChargeW = cw;
          a.chargeBar.clear();
          if (cw > 0) a.chargeBar.fillStyle(0xf2c14e, 1).fillRect(-12, BADGE_H / 2 - 3.5, cw, 2);
        }
        if (g) {
          if (sq.charge >= 99)
            g.fillStyle(0xf2c14e, 0.4).fillEllipse(cx, cy + F * 0.32 - towerLift, F * 1.05, F * 0.45);
          if (sq.wet) g.lineStyle(1.5, 0xdcf8f0, 0.75).strokeEllipse(cx, cy + F * 0.34, F * 0.9, F * 0.3);
        }
      } else if (a.badge.visible) {
        a.badge.setVisible(false);
      }
    }
  }

  /** Return the intact tower piece under `(gx, gy)` if this squad is manning it, else null. */
  private intactTowerAt(frame: V5Frame, gx: number, gy: number) {
    for (const p of frame.pieces) {
      if (p.kind !== 'tower' || p.broken) continue;
      if (Math.hypot(gx - p.x, gy - p.y) <= 2.2) return p;
    }
    return null;
  }

  private playFigure(a: Actor, f: Phaser.GameObjects.Sprite, i: number, mode: string) {
    if (this.reduced) {
      f.setTexture(this.figKey(a.unit, a.color, 'idle'), 0);
      return;
    }
    if (mode === 'idle') {
      f.play({ key: this.figKey(a.unit, a.color, 'idle'), startFrame: (a.id * 3 + i) % 4 }, true);
    } else if (mode === 'run' || mode === 'flee') {
      f.play({ key: this.figKey(a.unit, a.color, 'run'), startFrame: (a.id + i * 2) % 6, repeat: -1 }, true);
    } else if (mode === 'fall') {
      f.play({ key: this.figKey(a.unit, a.color, 'fall'), duration: FALL_MS, delay: i * 60 });
    } else {
      f.play({
        key: this.figKey(a.unit, a.color, 'strike'),
        duration: SWING_MS[a.unit],
        delay: this.reduced ? 0 : i * 35,
      });
    }
  }

  /** Soldiers fell: the figures that leave drop where they stood (a one-shot, not a state). */
  private loseFigures(a: Actor, want: number, had: number) {
    if (this.reduced || this.fxLeft <= 0) return;
    for (let i = want; i < had && this.fxLeft > 0; i++) {
      const f = a.figs[i];
      if (!f || !f.visible) continue;
      this.fxLeft--;
      const ghost = this.add
        .sprite(f.x, f.y, this.figKey(a.unit, a.color, 'fall'), 0)
        .setOrigin(0.5, 78 / 88)
        .setScale(f.scaleX, f.scaleY)
        .setFlipX(f.flipX)
        .setDepth(f.depth);
      ghost.play({ key: this.figKey(a.unit, a.color, 'fall'), duration: 520 });
      this.tweens.add({
        targets: ghost,
        alpha: 0,
        delay: 380,
        duration: 320,
        onComplete: () => ghost.destroy(),
      });
    }
  }

  // ------------------------------------------------------------------ projectiles

  private drawFlights(list: readonly V5Projectile[], frame: V5Frame) {
    const F = this.cell * this.log.scale;
    const seen = new Set<number>();
    for (const p of list) {
      const id = p.startT * 256 + p.s;
      seen.add(id);
      let img = this.flights.get(id);
      if (!img) {
        const key = p.kind === 'arrow' ? this.sideTexture(p.side, arrowTexture) : 'ts:rock:2';
        if (!this.textures.exists(key)) continue;
        img = this.add
          .image(0, 0, key)
          .setDepth(DEPTH_FX)
          .setScale(p.kind === 'arrow' ? 0.3 * (this.cell / 10.8) : 0.2 * (this.cell / 10.8));
        this.flights.set(id, img);
      }
      const fromTower = this.intactTowerAt(frame, p.from.x, p.from.y) ? F * 0.76 : 0;
      const x0 = this.px(p.from.x);
      const y0 = this.py(p.from.y) - this.figure * 0.4 - fromTower;
      const x1 = this.px(p.to.x);
      const y1 = this.py(p.to.y) - this.figure * 0.25;
      const k = p.progress;
      const lift = Math.min(this.cell * 14, Math.hypot(x1 - x0, y1 - y0) * (p.kind === 'arrow' ? 0.3 : 0.55));
      img.setPosition(x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - lift * 4 * k * (1 - k));
      if (p.kind === 'arrow') img.setRotation(Math.atan2(y1 - y0 - lift * 4 * (1 - 2 * k), x1 - x0));
      else img.setRotation(k * 9);
    }
    for (const [id, img] of this.flights) {
      if (seen.has(id)) continue;
      img.destroy();
      this.flights.delete(id);
    }
  }

  // ------------------------------------------------------------------ frame

  /** Draw the board at `t`; with `forward`, fire the one-shot effects of the events crossed since the last frame. */
  private render(t: number, forward: boolean) {
    const frame = sampleV5(this.log, t);
    this.fxLeft = FX_PER_ADVANCE;
    if (forward && t - this.lastT <= SEEK_GAP_MS && t > this.lastT) this.fireEvents(this.lastT, t, frame);
    this.drawSquads(frame, forward && t - this.lastT <= SEEK_GAP_MS);
    for (const p of frame.pieces) {
      const art = this.pieces.get(p.id);
      if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
    }
    this.drawFlights(projectilesV5(this.log, t), frame);
    this.updateHeader(frame);
    this.updateScrub(t);
    const line = narrateV4At(this.cues, t, openingLine(this.opts.place));
    if (line !== this.lastSay) this.say(line);
    this.lastT = t;
  }

  override update(time: number, delta: number) {
    this.ground?.tick(time, Math.min(delta, 100) / 1000);
    if (!this.playing || this.finished || this.dragging) return;
    const next = Math.min(this.log.durationMs, this.t + Math.min(delta, 100) * this.speed);
    this.t = next;
    this.render(next, true);
    if (next >= this.log.durationMs) this.finish(false);
  }

  // ------------------------------------------------------------------ one-shot effects

  private fireEvents(from: number, to: number, frame: V5Frame) {
    const [lo, hi] = eventRangeV5(this.log, from, to);
    for (let i = lo; i < hi; i++) {
      const e = this.log.events[i] as SimV5Event;
      switch (e.kind) {
        case 'hit':
          this.onHit(e);
          break;
        case 'wall':
          this.pieceHit(e.piece, e.crit === true, e.broken === true);
          break;
        case 'heal':
          this.onHeal(e.target, e.s, e.back);
          break;
        case 'cast':
          this.onCast(e);
          break;
        case 'rout':
          this.floatOn(e.s, 'هربوا!', '#ffe7a8');
          break;
        case 'death':
          this.puff('dust2', e.s, 0.5);
          this.tick('hit');
          break;
        case 'break':
          this.banner(
            `${this.names[e.side]} انهار`,
            e.side === 'attacker' ? 'red' : BANNER[this.faction[e.side]],
          );
          this.tick('hitHeavy');
          break;
        default:
          break;
      }
    }
    for (const m of this.moments) {
      const mt = m.tMs ?? 0;
      if (mt > from && mt <= to && !this.fired.has(mt)) {
        this.fired.add(mt);
        this.banner(momentBanner(this.log, m), m.kind === 'comeback' ? BANNER[this.faction[m.side]] : 'red');
      }
    }
    void frame;
  }

  private onHit(e: Extract<SimV5Event, { kind: 'hit' }>) {
    const a = this.actors[e.target];
    if (!a) return;
    if (e.piece !== undefined) this.pieceHit(e.piece, e.crit === true, e.broken === true);
    if (e.dmg <= 0) return;
    if (!this.reduced) {
      for (const f of a.figs) {
        if (!f.visible) continue;
        f.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
        this.time.delayedCall(80, () => f.active && f.clearTint().setTintMode(Phaser.TintModes.MULTIPLY));
      }
    }
    if (e.charge) this.puff('dust1', e.s, 0.45);
    if (e.killed > 0) this.floatOn(e.target, `-${arDigits(e.killed)}`, e.crit ? '#ffd24a' : '#ffe7e0');
    else if (e.crit) this.floatOn(e.target, 'ضربة قوية!', '#ffd24a');
    this.tick(e.crit ? 'hitHeavy' : 'hit');
    const shooter = this.log.squads[e.s]?.unit;
    if (shooter === 'catapult') {
      this.puff('explosion2', e.target, 0.4);
      this.addScar('scorch', a.px, a.py + this.cell * 0.35);
    } else if (shooter === 'archer') {
      const from = this.actors[e.s];
      const angle = from ? Math.atan2(a.py - from.py, a.px - from.px) : 0.4;
      const jx = (hash01(e.t, e.target) - 0.5) * this.cell * 1.6;
      const jy = (hash01(e.target, e.t) - 0.5) * this.cell * 1.1;
      this.addScar('arrow', a.px + jx, a.py + this.cell * 0.25 + jy, angle);
    }
  }

  private onHeal(target: number, healer: number, back: number) {
    const b = this.actors[target];
    if (!b || this.fxLeft <= 0) return;
    this.fxLeft--;
    const glow = this.add
      .ellipse(b.px, b.py + this.cell, this.cell * 3.4, this.cell * 2.2, 0xbfffb0, 0.5)
      .setDepth(DEPTH_FX - 1);
    this.tweens.add({ targets: glow, alpha: 0, scale: 1.3, duration: 650, onComplete: () => glow.destroy() });
    const h = this.actors[healer];
    const key = h ? this.sideTexture(h.side, (f) => unitTexture(f, 'monk', 'healFx' as never)) : '';
    if (!this.reduced && key && this.anims.exists(key)) {
      const s = this.add
        .sprite(b.px, b.py - this.cell, key)
        .setScale(this.figure / 60)
        .setDepth(DEPTH_FX);
      s.play(key).once('animationcomplete', () => s.destroy());
    }
    if (back > 0) this.floatOn(target, `+${arDigits(back)}`, '#c9f7b8');
  }

  private onCast(e: Extract<SimV5Event, { kind: 'cast' }>) {
    const a = this.actors[e.s];
    if (!a) return;
    const word = ABILITY_AR[e.ability];
    if (word) this.floatOn(e.s, word, '#ffe7a8', 13, true);
    if (this.fxLeft <= 0) return;
    this.fxLeft--;
    const ring = this.add
      .circle(a.px, a.py, this.cell * 1.5, 0xf2c14e, 0.35)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH_FX - 1);
    this.tweens.add({ targets: ring, alpha: 0, scale: 3.2, duration: 720, onComplete: () => ring.destroy() });
    this.tick('hitHeavy');
  }

  private pieceHit(id: number, heavy: boolean, broken: boolean) {
    const art = this.pieces.get(id);
    if (!art) return;
    art.state = '';
    if (this.fxLeft > 0) {
      this.fxLeft--;
      const key = fxKey(broken || heavy ? 'explosion2' : 'dust1');
      if (this.anims.exists(key)) {
        const s = this.add
          .sprite(art.x, art.y, key)
          .setScale(this.cell / (broken || heavy ? 30 : 22))
          .setDepth(DEPTH_FX);
        s.play(key).once('animationcomplete', () => s.destroy());
      }
    }
    if (broken) this.addScar('rubble', art.x, art.y + this.cell * 0.35);
    else if (heavy) this.addScar('scorch', art.x, art.y + this.cell * 0.3);
    this.tick(broken ? 'buildStart' : 'hit');
  }

  /** Persistent battle scars (arrow shafts, catapult scorches, fort rubble), capped at MAX_SCARS. */
  private addScar(kind: 'arrow' | 'scorch' | 'rubble', x: number, y: number, angle = 0) {
    if (this.scars.length >= MAX_SCARS) return;
    const F = this.cell * this.log.scale;
    const g = this.add.graphics().setDepth(kind === 'scorch' ? -2.4 : kind === 'rubble' ? -2.3 : -2.2);
    if (kind === 'scorch') {
      const rw = F * 0.75;
      const rh = F * 0.32;
      g.fillStyle(0x2b2118, 0.34).fillEllipse(x, y, rw, rh);
      g.fillStyle(0x4a3828, 0.26).fillEllipse(x, y, rw * 0.55, rh * 0.55);
    } else if (kind === 'rubble') {
      for (let i = 0; i < 4; i++) {
        const ox = (hash01(x + i, y) - 0.5) * F * 0.9;
        const oy = (hash01(y, x + i) - 0.5) * F * 0.45;
        g.fillStyle(i % 2 === 0 ? 0x8d897c : 0x6b4528, 0.78).fillRect(x + ox, y + oy, F * 0.16, F * 0.1);
      }
    } else {
      const len = Math.max(6, F * 0.26);
      const dx = Math.cos(angle) * len;
      const dy = Math.sin(angle) * len;
      g.lineStyle(1.4, 0x4b2f1b, 0.78).lineBetween(x - dx * 0.5, y - dy * 0.5, x + dx * 0.5, y + dy * 0.5);
      g.fillStyle(0xf0e2c0, 0.8).fillCircle(x - dx * 0.5, y - dy * 0.5, 1.3);
    }
    this.scars.push(g);
  }

  /** Opening synergy pulse (650 ms) with up to 3 Arabic paper/ink pills (>= 12 px), respecting reduced motion. */
  private showOpeningSynergies() {
    const opening = this.log.events
      .filter(
        (e): e is Extract<SimV5Event, { kind: 'synergy' }> =>
          e.t === 0 && e.kind === 'synergy' && e.squads.length > 0,
      )
      .slice(0, 3);
    if (!opening.length) return;
    const F = this.cell * this.log.scale;
    const nodes: Phaser.GameObjects.GameObject[] = [];
    for (const item of opening) {
      const color = item.synergy === 'healerSanctuary' ? 0x5a9a4a : 0xf2c14e;
      for (const id of item.squads) {
        const a = this.actors[id];
        if (!a) continue;
        const ring = this.add
          .ellipse(a.px, a.py + F * 0.2, F * 1.15, F * 0.46)
          .setFillStyle(color, 0.2)
          .setStrokeStyle(2, color, 0.9)
          .setDepth(-0.5);
        nodes.push(ring);
      }
      const anchor = this.actors[item.squads[0] ?? -1];
      if (!anchor) continue;
      const label = SYNERGY_AR[item.synergy];
      const px = Math.max(40, Math.min(this.w - 40, anchor.px));
      const py = Math.max(HEADER + 16, anchor.py - F * 0.85);
      const txt = kitText(this, 0, 0, label, {
        size: 12,
        bold: true,
        align: 'center',
        color: COLORS.ink,
      });
      const pw = Math.max(46, Math.ceil(txt.width + 14));
      const ph = 20;
      const bg = this.add.graphics();
      bg.fillStyle(WORLD.paper, 0.96).lineStyle(1.5, color, 1);
      bg.fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 6).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 6);
      const pill = this.add.container(px, py, [bg, txt]).setDepth(DEPTH_FLOAT);
      nodes.push(pill);
    }
    this.synergyNodes.push(...nodes);
    const cleanup = () => {
      for (const n of nodes) n.destroy();
      this.synergyNodes = this.synergyNodes.filter((n) => !nodes.includes(n));
    };
    if (this.reduced) {
      this.time.delayedCall(SYNERGY_PULSE_MS, cleanup);
    } else {
      this.tweens.add({
        targets: nodes,
        alpha: 0,
        delay: SYNERGY_PULSE_MS,
        duration: 220,
        onComplete: cleanup,
      });
    }
  }

  private puff(name: TsFx, squad: number, k: number) {
    const a = this.actors[squad];
    const key = fxKey(name);
    if (!a || this.reduced || this.fxLeft <= 0 || !this.anims.exists(key)) return;
    this.fxLeft--;
    const s = this.add
      .sprite(a.px, a.py + this.cell, key)
      .setScale(k * (this.cell / 10.8))
      .setDepth(DEPTH_FX);
    s.play(key).once('animationcomplete', () => s.destroy());
  }

  private tick(name: 'hit' | 'hitHeavy' | 'buildStart') {
    const now = performance.now();
    if (now - this.lastSound < 110 || this.speed > 2) return;
    this.lastSound = now;
    play(name);
  }

  private floatOn(squad: number, text: string, color: string, size = 13, pill = false) {
    const a = this.actors[squad];
    if (!a || this.floats.size >= MAX_FLOATS) return;
    const t = kitText(this, 0, 0, text, { size, bold: true, color, align: 'center', stroke: '#2b2118' });
    let node: Phaser.GameObjects.GameObject = t;
    if (pill) {
      const pw = Math.ceil(t.width + 14);
      const ph = Math.ceil(t.height + 6);
      const bg = this.add.graphics();
      bg.fillStyle(0x2b2118, 0.86).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 7);
      node = this.add.container(0, 0, [bg, t]);
    }
    const x = Math.max(24, Math.min(this.w - 24, a.px));
    const y = a.py - this.figure * 0.9;
    (node as Phaser.GameObjects.Container).setPosition(x, y).setDepth(DEPTH_FLOAT);
    this.floats.add(node);
    this.tweens.add({
      targets: node,
      y: this.reduced ? y : y - 18,
      alpha: 0,
      duration: 900,
      delay: 150,
      onComplete: () => {
        this.floats.delete(node);
        node.destroy();
      },
    });
  }

  private banner(text: string, color: BannerColor) {
    const ribbon = kitBanner(
      this,
      this.w / 2,
      this.boardY + this.cell * 20,
      Math.min(this.w - 24, 340),
      text,
      color,
    );
    ribbon.setDepth(DEPTH_UI - 1).setScale(this.reduced ? 0.72 : 0.2);
    this.banners.push(ribbon);
    if (!this.reduced) this.tweens.add({ targets: ribbon, scale: 0.72, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: ribbon,
      alpha: 0,
      delay: 1250,
      duration: 220,
      onComplete: () => {
        this.banners = this.banners.filter((b) => b !== ribbon);
        ribbon.destroy();
      },
    });
  }

  /** Drops every transient object (a seek, a skip or a replay). */
  private clearTransient() {
    this.tweens.killAll();
    this.time.removeAllEvents();
    for (const f of this.floats) f.destroy();
    this.floats.clear();
    for (const b of this.banners) b.destroy();
    this.banners = [];
    for (const n of this.synergyNodes) n.destroy();
    this.synergyNodes = [];
    for (const img of this.flights.values()) img.destroy();
    this.flights.clear();
    for (const a of this.actors) {
      a.mode = '';
      a.shown = -1;
      for (const f of a.figs) f.clearTint().setTintMode(Phaser.TintModes.MULTIPLY).setAlpha(1);
    }
    for (const art of this.pieces.values()) art.state = '';
  }

  // ------------------------------------------------------------------ header, narration, footer

  private paintHeader() {
    this.add.existing(new Patch(this, 'table', -6, HEADER - 94, this.w + 12, 94, 0.5)).setDepth(DEPTH_UI);
    const barW = Math.min(150, (this.w - 116) / 2);
    const sides: [SimSideId, number][] = [
      ['attacker', 12],
      ['defender', this.w - 12 - barW],
    ];
    for (const [side, x] of sides) {
      const emblemX = side === 'attacker' ? x + 9 : x + barW - 9;
      this.add
        .image(emblemX, 20, emblemIconKey(this, this.color[side]))
        .setDisplaySize(18, 18)
        .setDepth(DEPTH_UI + 2);
      const nameMax = Math.max(40, barW - 22);
      const name = kitText(this, side === 'attacker' ? x + 22 : x + barW - 22, 20, this.names[side], {
        size: 14,
        bold: true,
        color: COLORS.cream,
        align: side === 'attacker' ? 'start' : 'end',
        stroke: '#2b2118',
      });
      name.setOrigin(side === 'attacker' ? 0 : 1, 0.5).setDepth(DEPTH_UI + 1);
      if (name.width > nameMax) name.setScale(nameMax / name.width);
      const base = this.add.graphics().setDepth(DEPTH_UI + 1);
      base.fillStyle(0x3a2210, 1).fillRoundedRect(x, 40, barW, 12, 6);
      base.lineStyle(1.5, 0x1b1410, 1).strokeRoundedRect(x, 40, barW, 12, 6);
      this.bars[side] = { fill: this.add.graphics().setDepth(DEPTH_UI + 2), w: barW, x, y: 40 };
      const cbase = this.add.graphics().setDepth(DEPTH_UI + 1);
      cbase.fillStyle(0x3a2210, 1).fillRoundedRect(x, 56, barW, 6, 3);
      cbase.lineStyle(1.5, 0x1b1410, 1).strokeRoundedRect(x, 56, barW, 6, 3);
      this.cohBars[side] = { fill: this.add.graphics().setDepth(DEPTH_UI + 2), w: barW, x, y: 56 };
    }
    this.clock = kitText(this, this.w / 2, 32, '', {
      size: 20,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    }).setDepth(DEPTH_UI + 1);
    const ny = this.h - FOOTER - NARRATION_H - 2;
    this.add.existing(new Patch(this, 'paper', 8, ny, this.w - 16, NARRATION_H, 0.5)).setDepth(DEPTH_UI);
    this.narration = kitText(this, this.w / 2, ny + NARRATION_H / 2, '', {
      size: 14,
      bold: true,
      align: 'center',
      width: this.w - 48,
    }).setDepth(DEPTH_UI + 1);
  }

  private updateHeader(frame: V5Frame) {
    const key = [
      Math.round(frame.strength.attacker * 200),
      Math.round(frame.strength.defender * 200),
      Math.round(frame.cohesion.attacker),
      Math.round(frame.cohesion.defender),
      Math.floor(frame.tMs / 1000),
    ].join(':');
    if (key === this.headKey) return;
    this.headKey = key;
    for (const side of ['attacker', 'defender'] as const) {
      const bar = this.bars[side];
      if (bar) {
        const fillW = Math.max(0, (bar.w - 4) * frame.strength[side]);
        bar.fill.clear();
        if (fillW > 0) {
          bar.fill.fillStyle(this.tint[side], 1);
          const x = side === 'attacker' ? bar.x + 2 : bar.x + bar.w - 2 - fillW;
          bar.fill.fillRoundedRect(x, bar.y + 1, fillW, 10, Math.min(5, fillW / 2));
        }
      }
      const cb = this.cohBars[side];
      if (cb) {
        const fillW = Math.max(0, (cb.w - 4) * (frame.cohesion[side] / 100));
        cb.fill.clear();
        if (fillW > 0) {
          cb.fill.fillStyle(frame.cohesion[side] <= 30 ? 0xd9a23b : 0xf2c14e, 1);
          const x = side === 'attacker' ? cb.x + 2 : cb.x + cb.w - 2 - fillW;
          cb.fill.fillRoundedRect(x, cb.y + 1, fillW, 4, Math.min(2, fillW / 2));
        }
      }
    }
    if (this.clock) {
      this.clock.setScale(1);
      setKitText(this.clock, formatV4Clock(frame.tMs, frame.durationMs));
      const barW = Math.min(150, (this.w - 116) / 2);
      const maxW = Math.max(48, this.w - 2 * (12 + barW) - 8);
      if (this.clock.width > maxW) this.clock.setScale(maxW / this.clock.width);
    }
  }

  private say(text: string) {
    this.lastSay = text;
    if (this.narration) setKitText(this.narration, text);
  }

  private paintFooter() {
    const top = this.h - FOOTER;
    const footer = this.add.container(0, 0).setDepth(DEPTH_UI);
    this.footerLayer = footer;
    footer.add(new Patch(this, 'table', -6, top, this.w + 12, Math.max(94, FOOTER + 8), 0.5));
    const trackX = 20;
    const trackW = Math.max(80, this.w - 40);
    const trackY = top + 10;
    const bg = this.add.graphics();
    bg.fillStyle(0x3a2210, 1).fillRoundedRect(trackX, trackY - 3, trackW, 6, 3);
    bg.lineStyle(1, 0x1b1410, 1).strokeRoundedRect(trackX, trackY - 3, trackW, 6, 3);
    const fill = this.add.graphics();
    const thumb = this.add.circle(trackX, trackY, 7, 0xf2c14e, 1).setStrokeStyle(2, 0x1b1410, 1);
    const hit = this.add
      .rectangle(trackX + trackW / 2, trackY, trackW, 24, 0x000000, 0)
      .setInteractive({ useHandCursor: true });
    hit.on('pointerdown', (p: Phaser.Input.Pointer) => {
      this.dragging = true;
      this.seekAt(p.x / this.dpr);
    });
    footer.add([bg, fill, thumb, hit]);
    this.scrub = { x: trackX, y: trackY, w: trackW, fill, thumb };

    const sealY = top + 42;
    const k = 0.85;
    const gap = Math.min(64, (this.w - 32) / 4);
    const n = this.opts.publicPage ? 3 : 4;
    const slots = Array.from({ length: n }, (_, j) => this.w / 2 + gap * ((n - 1) / 2 - j));
    let i = 0;
    if (!this.opts.publicPage)
      footer.add(
        toolSeal(this, slots[i++] ?? 0, sealY, undefined, iconKey(ICON.close), undefined, () =>
          this.opts.onClose(),
        ).setScale(k),
      );
    this.playSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggle(), 'pause').setScale(k);
    this.speedSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggleSpeed(), '1x').setScale(k);
    const skip = this.sealAt(slots[i++] ?? 0, sealY, () => this.skip(), 'skip').setScale(k);
    footer.add([this.playSeal, this.speedSeal, skip]);
    this.refreshSeals();

    const btnY = top + 90;
    const bk = FOOTER_BUTTON_SCALE * 0.9;
    const slim = (x: number, w: number, label: string, onTap: () => void) =>
      new KitButton(this, { x, y: btnY, w: w / bk, h: 94, label, color: 'blue', onTap }).setScale(bk);
    if (this.opts.publicPage) {
      const bw = Math.min(190, (this.w - 32) / 2);
      footer.add([
        slim(this.w / 2 + bw / 2 + 4, bw, 'افتح اللعبة', () => this.opts.onOpenGame?.()),
        slim(this.w / 2 - bw / 2 - 4, bw, 'ابعتها للجروب', () => this.opts.onShare()),
      ]);
    } else
      footer.add(slim(this.w / 2, Math.min(240, this.w - 32), 'ابعتها للجروب', () => this.opts.onShare()));
  }

  private sealAt(x: number, y: number, onTap: () => void, glyph: SealGlyph): Phaser.GameObjects.Container {
    const seal = toolSeal(this, x, y, undefined, undefined, ' ', onTap).setDepth(DEPTH_UI + 1);
    const gr = this.add.graphics();
    const text = kitText(this, 0, -1, '', { size: 18, bold: true, color: COLORS.cream, align: 'center' });
    seal.add([gr, text]);
    seal.setData('glyph', { gr, text });
    this.paintSeal(seal, glyph);
    return seal;
  }

  private paintSeal(seal: Phaser.GameObjects.Container | undefined, glyph: SealGlyph) {
    const parts = seal?.getData('glyph') as
      { gr: Phaser.GameObjects.Graphics; text: Phaser.GameObjects.Text } | undefined;
    if (!parts) return;
    const { gr, text } = parts;
    gr.clear().fillStyle(0xf4ead2, 1).lineStyle(3, 0xf4ead2, 1);
    setKitText(
      text,
      glyph === '1x'
        ? `${arDigits(1)}×`
        : glyph === '2x'
          ? `${arDigits(2)}×`
          : glyph === '4x'
            ? `${arDigits(4)}×`
            : '',
    );
    if (glyph === 'play') gr.fillTriangle(-6, -9, -6, 8, 9, -0.5);
    else if (glyph === 'pause') gr.fillRect(-8, -8, 5, 16).fillRect(3, -8, 5, 16);
    else if (glyph === 'skip') {
      gr.fillTriangle(-10, -8, -10, 7, 0, -0.5).fillTriangle(0, -8, 0, 7, 9, -0.5);
      gr.fillRect(9, -8, 3, 15);
    } else if (glyph === 'replay') {
      gr.beginPath().arc(0, -1, 8, Phaser.Math.DegToRad(-60), Phaser.Math.DegToRad(240), false).strokePath();
      gr.fillPoints(
        [new Phaser.Math.Vector2(3, -11), new Phaser.Math.Vector2(9, -6), new Phaser.Math.Vector2(2, -4)],
        true,
      );
    }
  }

  private refreshSeals() {
    this.paintSeal(this.playSeal, this.finished ? 'replay' : this.playing ? 'pause' : 'play');
    this.paintSeal(this.speedSeal, this.speed === 1 ? '1x' : this.speed === 2 ? '2x' : '4x');
  }

  private updateScrub(t: number) {
    const bar = this.scrub;
    if (!bar) return;
    const fillW = Math.max(0, bar.w * Math.max(0, Math.min(1, t / Math.max(1, this.log.durationMs))));
    bar.fill.clear();
    if (fillW > 0) bar.fill.fillStyle(0xf2c14e, 1).fillRoundedRect(bar.x, bar.y - 3, fillW, 6, 3);
    bar.thumb.setPosition(bar.x + fillW, bar.y);
  }

  // ------------------------------------------------------------------ controls

  private seekAt(px: number) {
    const bar = this.scrub;
    if (!bar) return;
    this.seek(Math.round(Math.max(0, Math.min(1, (px - bar.x) / bar.w)) * this.log.durationMs));
  }

  /** Jumps the playhead (scrub bar): state is a pure function of the time, so nothing else to rebuild. */
  seek(tMs: number) {
    const t = Math.max(0, Math.min(this.log.durationMs, tMs));
    this.clearTransient();
    if (t === 0) {
      for (const s of this.scars) s.destroy();
      this.scars = [];
    }
    if (this.finished && t < this.log.durationMs) {
      for (const o of this.card) o.destroy();
      this.card = [];
      this.footerLayer?.setVisible(true);
      this.finished = false;
    }
    this.t = t;
    this.lastT = t;
    this.fired.clear();
    for (const m of this.moments) if ((m.tMs ?? 0) <= t) this.fired.add(m.tMs ?? 0);
    this.render(t, false);
    this.say(
      t >= this.log.durationMs
        ? resultTitle(this.log, this.names)
        : narrateV4At(this.cues, t, openingLine(this.opts.place)),
    );
    this.refreshSeals();
  }

  private toggle() {
    if (this.finished) {
      this.replay();
      return;
    }
    this.playing = !this.playing;
    if (this.playing) {
      this.tweens.resumeAll();
      this.anims.resumeAll();
    } else {
      this.tweens.pauseAll();
      this.anims.pauseAll();
    }
    this.refreshSeals();
  }

  private toggleSpeed() {
    this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
    this.applyTime();
    this.refreshSeals();
  }

  private skip() {
    if (this.finished) {
      this.finish(true);
      return;
    }
    this.anims.resumeAll();
    this.seek(this.log.durationMs);
    this.finish(true);
  }

  private replay() {
    this.footerLayer?.setVisible(true);
    this.anims.resumeAll();
    this.scene.restart();
  }

  private finish(now: boolean) {
    if (this.finished) {
      if (now && this.card.length === 0) this.showResult(true);
      return;
    }
    this.finished = true;
    this.playing = false;
    this.speed = 1;
    this.applyTime();
    this.refreshSeals();
    const winner = this.log.summary.winner;
    if (this.opts.viewer) play(this.opts.viewer === winner ? 'win' : 'lose');
    this.say(resultTitle(this.log, this.names));
    if (now) this.showResult(true);
    else this.time.delayedCall(500, () => this.showResult(false));
  }

  // ------------------------------------------------------------------ result and why cards

  private insightCache: ReturnType<typeof analyzeBattle> | undefined;
  private get insight(): ReturnType<typeof analyzeBattle> {
    this.insightCache ??= analyzeBattle(this.log, this.opts.viewer);
    return this.insightCache;
  }

  private showResult(instant: boolean) {
    if (!this.sys.isActive()) return;
    this.footerLayer?.setVisible(false);
    for (const o of this.card) o.destroy();
    const { log, names } = this;
    const legacy = asLegacy(log);
    const winner = log.summary.winner;
    const pw = Math.min(this.w - 24, 360);
    const x0 = (this.w - pw) / 2;
    const attacker = losses(legacy, 'attacker');
    const consequence = effectLine(this.opts.effect, winner, this.opts.kind, attacker.left + attacker.fled);
    const effect = kitText(this, this.w / 2, 0, consequence, {
      size: 15,
      bold: true,
      align: 'center',
      width: pw - 48,
      color: winner === 'attacker' && this.opts.kind === 'march' ? COLORS.bad : COLORS.ink,
    });
    const evidence = kitText(this, this.w / 2, 0, resultEvidence(log), {
      size: 13,
      align: 'center',
      width: pw - 48,
      color: COLORS.inkSoft,
    });
    const L = resultCardLayout(this.h, effect.height, evidence.height);
    effect.setY(L.effectY);
    evidence.setY(L.evidenceY);
    const dim = this.add.rectangle(0, HEADER, this.w, this.h - HEADER, COLORS.shade, 0.5).setOrigin(0, 0);
    dim.setInteractive();
    const panel = kitPanel(this, x0, L.top, pw, L.ph, 'paper');
    const ribbon = kitBanner(
      this,
      this.w / 2,
      L.ribbonY,
      Math.min(pw + 20, this.w - 8),
      resultTitle(log, names),
      BANNER[this.faction[winner]],
      26,
    );
    ribbon.setScale(0.8);
    const rows = (['attacker', 'defender'] as const).map((side, i) => {
      const l = side === 'attacker' ? attacker : losses(legacy, side);
      return kitRow(this, {
        x: x0 + 20,
        y: L.rowsY + i * RESULT_ROW_PITCH,
        w: pw - 40,
        h: RESULT_ROW_H,
        title: `${side === 'attacker' ? 'المهاجم' : 'المدافع'} · ${names[side]}`,
        subtitle: lossLine(l),
        value: `نجا ${arDigits(l.left + l.fled)}`,
      });
    });
    const why = new KitButton(this, {
      x: this.w / 2,
      y: L.whyY,
      w: (pw - 40) / RESULT_BTN_K,
      h: 94,
      label: `${whyTitle(this.insight, names)}  ‹`,
      color: 'blue',
      onTap: () => this.showWhy(false),
    }).setScale(RESULT_BTN_K);
    const bw = (pw - 52) / 2;
    const again = new KitButton(this, {
      x: x0 + pw - 20 - bw / 2,
      y: L.bottomBtnY,
      w: bw / RESULT_BTN_K,
      h: 94,
      label: 'اتفرج تاني',
      color: 'grey',
      onTap: () => this.replay(),
    }).setScale(RESULT_BTN_K);
    const second = new KitButton(this, {
      x: x0 + 20 + bw / 2,
      y: L.bottomBtnY,
      w: bw / RESULT_BTN_K,
      h: 94,
      label: this.opts.onAgain ? 'جيش تاني' : this.opts.publicPage ? 'افتح اللعبة' : 'ارجع',
      color: 'blue',
      onTap: () =>
        this.opts.onAgain
          ? this.opts.onAgain()
          : this.opts.publicPage
            ? this.opts.onOpenGame?.()
            : this.opts.onClose(),
    }).setScale(RESULT_BTN_K);
    this.card = [dim, panel, ribbon, effect, evidence, ...rows, why, again, second];
    this.card.forEach((o, i) => (o as Phaser.GameObjects.Image).setDepth(DEPTH_UI + 10 + i));
    if (!this.reduced && !instant) {
      for (const o of this.card) (o as Phaser.GameObjects.Image).setAlpha(0);
      this.tweens.add({ targets: this.card, alpha: 1, duration: 220 });
    }
  }

  private showWhy(instant: boolean) {
    if (!this.sys.isActive()) return;
    this.footerLayer?.setVisible(false);
    for (const o of this.card) o.destroy();
    const { names } = this;
    const insight = this.insight;
    const bullets = whyBullets(insight, names);
    const pw = Math.min(this.w - 24, 360);
    const x0 = (this.w - pw) / 2;
    const parts: Phaser.GameObjects.GameObject[] = [];
    const texts = (bullets.length ? bullets : ['معركة قصيرة: مفيش سبب واحد واضح']).map((b) =>
      kitText(this, x0 + pw - 24, 0, `• ${b}`, { size: 14, width: pw - 48 }),
    );
    const textH = texts.reduce((n, t) => n + t.height + 10, 0);
    const ph = textH + STRIP_H + 160;
    const top = Math.max(HEADER + 46, (this.h - FOOTER - ph) / 2 + 20);
    const dim = this.add.rectangle(0, HEADER, this.w, this.h - HEADER, COLORS.shade, 0.5).setOrigin(0, 0);
    dim.setInteractive();
    const panel = kitPanel(this, x0, top, pw, ph, 'paper');
    const color = this.faction[insight.personal ? insight.me : insight.winner];
    const ribbon = kitBanner(
      this,
      this.w / 2,
      top - 2,
      Math.min(pw + 20, this.w - 8),
      whyTitle(insight, names),
      BANNER[color],
      26,
    );
    ribbon.setScale(0.8);
    parts.push(dim, panel, ribbon);
    let y = top + 52;
    for (const t of texts) {
      t.setY(y + t.height / 2);
      y += t.height + 10;
      parts.push(t);
    }
    y += 8;
    const label = kitText(this, x0 + pw - 24, y + 6, 'مين كان متقدم كل ثانية', {
      size: 12,
      color: COLORS.inkSoft,
    });
    const g = this.add.graphics();
    const sx = x0 + 24;
    const sw = pw - 48;
    const mid = y + 16 + STRIP_H / 2;
    g.fillStyle(0x3a2210, 0.12).fillRoundedRect(sx, y + 16, sw, STRIP_H, 6);
    g.lineStyle(1, WORLD.ink, 0.5).lineBetween(sx, mid, sx + sw, mid);
    const n = Math.max(1, insight.strip.length);
    const bar = sw / n;
    const loser = insight.winner === 'attacker' ? 'defender' : 'attacker';
    insight.strip.forEach((v, i) => {
      const hgt = Math.max(1, Math.min(1, Math.abs(v)) * (STRIP_H / 2 - 2));
      const bx = sx + sw - (i + 1) * bar + Math.min(1, bar * 0.15);
      g.fillStyle(this.tint[v >= 0 ? insight.winner : loser], 1);
      if (v >= 0) g.fillRect(bx, mid - hgt, Math.max(1, bar * 0.7), hgt);
      else g.fillRect(bx, mid, Math.max(1, bar * 0.7), hgt);
    });
    const turn = insight.turning;
    if (turn)
      g.lineStyle(2, 0xf2c14e, 1).strokeCircle(
        sx + sw - (turn.round - 0.5) * bar,
        mid,
        Math.max(5, bar * 0.6),
      );
    parts.push(label, g);
    const btnY = top + ph - 40;
    const back = (x: number, w: number) =>
      new KitButton(this, {
        x,
        y: btnY,
        w: w / SLIM_K,
        h: 86,
        label: 'رجوع',
        color: 'grey',
        onTap: () => this.showResult(true),
      }).setScale(SLIM_K);
    if (this.opts.onRetry) {
      const bw = (pw - 52) / 2;
      const retry = new KitButton(this, {
        x: x0 + pw - 20 - bw / 2,
        y: btnY,
        w: bw / SLIM_K,
        h: 86,
        label: 'جرّب تاني في ساحة التدريب',
        color: 'blue',
        onTap: () => this.opts.onRetry?.(),
      }).setScale(SLIM_K);
      parts.push(retry, back(x0 + 20 + bw / 2, bw));
    } else parts.push(back(this.w / 2, Math.min(200, pw - 40)));
    this.card = parts;
    this.card.forEach((o, i) => (o as Phaser.GameObjects.Image).setDepth(DEPTH_UI + 10 + i));
    if (!this.reduced && !instant) {
      for (const o of this.card) (o as Phaser.GameObjects.Image).setAlpha(0);
      this.tweens.add({ targets: this.card, alpha: 1, duration: 180 });
    }
  }

  /** Test and debug hook: the playhead in ms. */
  get playhead(): number {
    return this.t;
  }
}
