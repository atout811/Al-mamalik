/**
 * The arena (step 6, GDD §8 "مشهد المعركة"): two 3×5 halves facing each other on the region's terrain, and the
 * replay of a v2 sim log. "The battle is the show" (docs/visual-language.md § Motion): run, attack, shoot and
 * heal animations, arcing arrows, dust, crits as a special moment, routs, deaths, fort pieces taking hits.
 * Header: two strength bars and the round counter. One narration line. Footer: round controls and share.
 * Everything is Phaser; the React host only mounts the game and does the clipboard / share call.
 */
import Phaser from 'phaser';
import type { SimEvent, SimLog, SimSideId, SimUnit, TerrainId } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { WALL_FRAMES } from '../kingdom/townLayout.ts';
import {
  COLORS,
  KitButton,
  kitBanner,
  kitPanel,
  kitRow,
  kitText,
  kitToast,
  Patch,
  playerColor,
  prepareKit,
  setKitText,
  WORLD,
  type BannerColor,
  type ToastKind,
} from '../ui/kit/index.ts';
import { toolSeal } from '../ui/kit/toolSeal.ts';
import {
  CATAPULT_ARM,
  CATAPULT_ARM_ORIGIN,
  CATAPULT_PIVOT,
  CATAPULT_W,
  CATAPULT_H,
  catapultArmKey,
  catapultFrameKey,
  ensureCatapultArt,
} from '../ui/catapultArt.ts';
import { play } from '../ui/sound.ts';
import {
  arrowTexture,
  buildingTexture,
  fxKey,
  iconKey,
  tilesetTexture,
  ICON,
  loadTsAssets,
  registerTsAnimations,
  unitTexture,
  UNIT_DEFS,
  type Faction,
  type TsUnit,
} from '../ui/tsAssets.ts';
import { paintRiver } from '../ui/riverArt.ts';
import {
  effectLine,
  lossLine,
  momentBanner,
  momentLine,
  narrateRound,
  openingLine,
  resultEvidence,
  resultTitle,
  terrainLines,
  type SideNames,
} from './narration.ts';
import {
  attackStart,
  bobAt,
  BOB_PX,
  footOffset,
  gait,
  leanAt,
  SETTLE_PX,
  stepAt,
  walkEase,
  WALK_LEAN_DEG,
  ENTER_MS,
  FigureAnimator,
  SHUFFLE_MS,
  stagger,
  WALK_MS_PER_CELL,
  type AnimRequest,
} from './figureMotion.ts';
import { BREATH_SCALE, breath, floatOffset, FloatSlots } from './floats.ts';
import {
  ARENA_FOOTER,
  ARENA_HEADER,
  arenaLayout,
  BADGE_H,
  FOOTER_BUTTON_H,
  FOOTER_BUTTON_Y,
  FOOTER_SEAL_Y,
  leanOf,
  lungeReach,
  RESULT_BTN_K,
  RESULT_ROW_H,
  RESULT_ROW_PITCH,
  resultCardLayout,
  squadSlots,
  type ArenaLayout,
  type Lean,
} from './layout.ts';
import { buildFrames, figureCount, leans, losses, type Frame, type SquadFrame } from './timeline.ts';
import { paintArenaGroundTexture, paintFortV2 } from './sceneryArt.ts';
import {
  hybridCameraPose,
  hybridWidePose,
  selectHybridMoments,
  type HybridPose,
  type HybridMoment,
} from './hybridCamera.ts';
import { paintHybridStage } from './hybridStage.ts';
import { dressArena, logSeed, type Prop } from './dressing.ts';
import { analyzeBattle, whyBullets, whyTitle } from './insight.ts';
import {
  detectMoments,
  isHeavyHit,
  PACE_TEMPO,
  pickKeyMoments,
  roundPace,
  type KeyMoment,
} from './moments.ts';

export interface ArenaSide {
  readonly name: string;
  /** Player colour index; null = neutral (bandits, training dummy). */
  readonly color: number | null;
}

export interface ArenaOptions {
  readonly log: SimLog;
  /** DEV-only presentation experiment; never changes the replay log. */
  readonly visualV2?: boolean;
  readonly hybrid?: boolean;
  readonly title: string;
  /** Where it was fought, for the opening line. */
  readonly place: string;
  readonly attacker: ArenaSide;
  readonly defender: ArenaSide;
  readonly kind: 'march' | 'training';
  readonly effect: Parameters<typeof effectLine>[0];
  /** The viewer's side (sound of the ending); null on the public page. */
  readonly viewer: SimSideId | null;
  /** Public share page: no close button; "open the game" instead. */
  readonly publicPage: boolean;
  readonly onClose: () => void;
  readonly onShare: () => void;
  readonly onOpenGame?: () => void;
  /** Training: back to the dummy picker. */
  readonly onAgain?: () => void;
  /** Training: the same dummy army again, on the same ground (the why card's button). */
  readonly onRetry?: () => void;
  /** The region's real map terrain, for the dressing around the board; null = from the sim terrain. */
  readonly mapTerrain?: TerrainId | null;
  /** Open straight on the result and its why card (from the inbox). */
  readonly startWhy?: boolean;
}

/** Round rhythm at 1× (ms): walk one cell, then strike; the beat closes the round. */
const ROUND_BEAT = 320;
const MOMENT_HOLD = 700;
/** Key moments: the hit-stop (real ms), the time scale while it holds, and the camera's lean-in. */
const HIT_STOP_MS = 300;
const HIT_STOP_SCALE = 0.04;
const PUNCH_ZOOM = 1.18;
/** The slim button scale for the why card (52 px tall art, the tap target included). */
const SLIM_K = 0.62;
/** The why card's strength strip height. */
const STRIP_H = 34;
/** Archer: draw-and-release frames before the arrow leaves, then its flight. */
const ARROW_RELEASE = 420;
const ARROW_FLIGHT = 330;
const HEADER = ARENA_HEADER;
const FOOTER = ARENA_FOOTER;
const DEPTH_FX = 4000;
type RiverStep = Extract<SimEvent, { t: 'ford' | 'wade' }>;
/** Wading walks take this much longer. */
const WADE_SLOW = 1.4;
/** A ripple ring every … ms while a squad stands in water. */
const RIPPLE_MS = 850;
const DEPTH_UI = 8000;
/** Catapult (Combat V2): the arm swings, then the stone flies on an arc; the hit lands when it arrives. */
const ENGINE_RELEASE = 190;
const ENGINE_FLIGHT = 520;
const ENGINE_LAND = ENGINE_RELEASE + ENGINE_FLIGHT;
const ENGINE_SWING_MS = 1000;

const SPRITE: Record<SimUnit, TsUnit> = {
  levy: 'pawn',
  swordsman: 'warrior',
  spearman: 'lancer',
  archer: 'archer',
  healer: 'monk',
  // The catapult's crew are Pawns; the machine itself is drawn in code (ui/catapultArt.ts).
  catapult: 'pawn',
};
const STRIKE: Record<TsUnit, string> = {
  pawn: 'axe',
  warrior: 'attack',
  lancer: 'attack',
  archer: 'shoot',
  monk: 'heal',
};
/** The lancer sheet is drawn larger (320 px frames) than the others (192 px). */
/** When a strike lands after the attack frames start, per sprite (timed to the pack's frames at 10 fps). */
const LAND_AFTER: Record<TsUnit, number> = {
  pawn: 170,
  warrior: 170,
  lancer: 200,
  archer: ARROW_RELEASE + ARROW_FLIGHT,
  monk: 350,
};
/** How long the strike sheet plays before the figure stands ready again. */
const SWING_MS: Record<TsUnit, number> = { pawn: 400, warrior: 420, lancer: 320, archer: 800, monk: 1000 };
const SPRITE_SCALE: Record<TsUnit, number> = { pawn: 1, warrior: 1, lancer: 0.69, archer: 1, monk: 1 };
const PLAYER_FACTION: readonly Faction[] = ['blue', 'red', 'yellow', 'purple'];
type SealGlyph = 'play' | 'pause' | 'skip' | 'replay' | '1x' | '2x';
/** The share button art (94 px tall at full size) is drawn at this scale in the compact footer. */
const FOOTER_BUTTON_SCALE = FOOTER_BUTTON_H / 94;

type Engine = {
  readonly box: Phaser.GameObjects.Container;
  readonly arm: Phaser.GameObjects.Image;
  /** Fading out after its squad broke or died: still drawn until the fade ends. */
  fading: boolean;
};

type Actor = {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: TsUnit;
  readonly faction: Faction;
  readonly size: number;
  readonly figs: Phaser.GameObjects.Sprite[];
  readonly badge: Phaser.GameObjects.Container;
  readonly badgeText: Phaser.GameObjects.Text;
  x: number;
  y: number;
  men: number;
  gone: boolean;
  /** Facing: 1 = right, -1 = left. */
  dir: 1 | -1;
  /** One animation gate per figure: nothing overrides the run frames while it walks. */
  readonly motion: FigureAnimator[];
  /** Where it stands inside its cell (layout.ts): stepped back from a clash, or closed up. */
  lean: Lean;
  /** At most 2 floating numbers/callouts at a time, never stacked. */
  readonly floats: FloatSlots<Phaser.GameObjects.GameObject>;
  /** Standing in river water (ripples at its feet). */
  wet: boolean;
  /** Standing on top of a standing fort tower (Combat V2 / archer perch). */
  onTower: boolean;
  /** Combat V2 catapult: the drawn machine the crew stand around. */
  engine?: Engine | undefined;
  ripple?: Phaser.Time.TimerEvent | undefined;
};

type PieceArt = {
  readonly kind: 'fence' | 'wall' | 'tower';
  readonly gr: Phaser.GameObjects.Graphics;
  readonly tower?: Phaser.GameObjects.Image | undefined;
  x: number;
  y: number;
};

/** Deterministic 0–1 hash for decoration placement (no Math.random: same picture every time). */
const hash01 = (a: number, b: number): number => {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function factionFor(color: number | null, avoid?: Faction): Faction {
  if (color === null) return avoid === 'black' ? 'purple' : 'black';
  const f = PLAYER_FACTION[color % PLAYER_FACTION.length] ?? 'blue';
  if (f !== avoid) return f;
  return PLAYER_FACTION[(color + 1) % PLAYER_FACTION.length] ?? 'red';
}

const BANNER: Record<Faction, BannerColor> = {
  blue: 'blue',
  red: 'red',
  yellow: 'yellow',
  purple: 'purple',
  black: 'black',
};

export class ArenaScene extends Phaser.Scene {
  private readonly frames: Frame[];
  private readonly moments: Map<number, KeyMoment>;
  /** Terrain moments told in the narration line (rate-limited, see narration.ts). */
  private readonly terrainSays: Map<number, string>;
  private readonly names: SideNames;
  private readonly faction: Record<SimSideId, Faction>;
  private readonly tint: Record<SimSideId, number>;
  private reduced = false;
  private actors = new Map<number, Actor>();
  private pieces = new Map<number, PieceArt>();
  private round = 0;
  private playing = true;
  private speed = 1;
  private finished = false;
  private w = 0;
  private h = 0;
  private cellW = 40;
  private cellH = 60;
  private boardX = 0;
  private boardY = 0;
  private figScale = 0.4;
  /** Effects (dust, arrows, splashes) grow with the figures. */
  private fxScale = 1;
  private L!: ArenaLayout;
  private roundText?: Phaser.GameObjects.Text;
  private troopCounts: Partial<Record<SimSideId, Phaser.GameObjects.Text>> = {};
  private narration?: Phaser.GameObjects.Text;
  private bars: Partial<
    Record<SimSideId, { fill: Phaser.GameObjects.Graphics; w: number; x: number; y: number }>
  > = {};
  /** Combat V2: a slim gold bar under each strength bar (cohesion, 0..100). Empty in a version 4 replay. */
  private cohesionBars: Partial<
    Record<SimSideId, { fill: Phaser.GameObjects.Graphics; w: number; x: number; y: number }>
  > = {};
  private playSeal?: Phaser.GameObjects.Container;
  private speedSeal?: Phaser.GameObjects.Container;
  private footerLayer?: Phaser.GameObjects.Container | undefined;
  private card: Phaser.GameObjects.GameObject[] = [];
  private next?: Phaser.Time.TimerEvent;
  /** The walk tween each figure is in, so a new walk can cut it short. */
  private walking = new Map<Phaser.GameObjects.Sprite, Phaser.Tweens.Tween>();
  private breaths = new Map<Phaser.GameObjects.Sprite, Phaser.Tweens.Tween>();
  /** Short-lived terrain art (ripples, drips, pops), cleared on skip. */
  private transient = new Set<Phaser.GameObjects.GameObject>();
  private hudCamera: Phaser.Cameras.Scene2D.Camera | undefined;
  private hybridMoments: ReadonlyMap<number, HybridMoment> = new Map();
  /** Round pacing on top of the player's speed: movement-only rounds run fast, falls and breaks dwell. */
  private tempo = 1;
  /** A key moment's hit-stop is holding the clock (real-time timer). */
  private stopTimer: number | undefined;
  /** Draws the header, narration, footer and cards; the main camera is the battlefield, free to lean in. */
  private uiCam: Phaser.Cameras.Scene2D.Camera | undefined;
  private zoom = { k: 1, x: 0, y: 0 };
  /** The inbox's "ليه؟" opened the why card once; a replay then plays normally. */
  private whyShown = false;

  constructor(
    private readonly opts: ArenaOptions,
    private readonly dpr: number,
  ) {
    super('arena');
    this.frames = buildFrames(opts.log);
    this.moments = pickKeyMoments(detectMoments(opts.log));
    this.terrainSays = terrainLines(opts.log, { attacker: opts.attacker.name, defender: opts.defender.name });
    this.names = { attacker: opts.attacker.name, defender: opts.defender.name };
    const a = factionFor(opts.attacker.color);
    this.faction = { attacker: a, defender: factionFor(opts.defender.color, a) };
    this.tint = {
      attacker: opts.attacker.color === null ? WORLD.neutral : playerColor(opts.attacker.color),
      defender: opts.defender.color === null ? WORLD.neutral : playerColor(opts.defender.color),
    };
  }

  preload() {
    loadTsAssets(this, {
      groups: ['ui', 'units', 'terrain', 'fx', 'buildings'],
      factions: [this.faction.attacker, this.faction.defender],
      tilesets: [1],
    });
  }

  create() {
    this.reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.finished = false;
    this.playing = true;
    this.round = 0;
    this.speed = 1;
    this.cameras.main.setZoom(this.dpr).setScroll(0, 0).setOrigin(0, 0).setBackgroundColor(WORLD.grass);
    prepareKit(this);
    registerTsAnimations(this);
    this.tempo = 1;
    this.stopTimer = undefined;
    this.zoom = { k: 1, x: 0, y: 0 };
    this.applyTime();
    if (!this.opts.hybrid) {
      this.uiCam = this.cameras
        .add(0, 0, this.scale.width, this.scale.height, false, 'ui')
        .setZoom(this.dpr)
        .setOrigin(0, 0);
      this.events.on(Phaser.Scenes.Events.PRE_RENDER, this.splitCameras, this);
    }
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.layoutBoard();
    if (this.opts.hybrid) this.setupHybridCamera();
    this.paintGround();
    this.paintPieces();
    this.paintSquads();
    this.paintHeader();
    this.paintFooter();
    this.events.once('shutdown', () => {
      this.events.off('prerender', this.syncHybridLayers, this);
      this.hudCamera = undefined;
      this.events.off(Phaser.Scenes.Events.PRE_RENDER, this.splitCameras, this);
      window.clearTimeout(this.stopTimer);
      this.stopTimer = undefined;
      this.uiCam = undefined;
      this.actors.clear();
      this.pieces.clear();
      this.walking.clear();
      this.breaths.clear();
      this.bars = {};
      this.cohesionBars = {};
      this.troopCounts = {};
      this.footerLayer = undefined;
      this.card = [];
    });
    this.showFrame(this.frames[0]);
    this.say(
      this.frames[0]?.cohesion
        ? `${openingLine(this.opts.place)} · الشريط الدهبي تحت الجنود هو التماسك`
        : openingLine(this.opts.place),
    );
    if (this.opts.startWhy && !this.whyShown) {
      // Once the scene runs (cards only draw on an active scene): straight to the result's why card.
      this.whyShown = true;
      this.events.once(Phaser.Scenes.Events.UPDATE, () => {
        this.skip();
        this.showWhy(true);
      });
      return;
    }
    this.next = this.time.delayedCall(900, () => this.playRound(1));
  }

  /** The player's speed × the round's pace, or almost frozen during a hit-stop. */
  private applyTime() {
    const k = this.speed * this.tempo * (this.stopTimer !== undefined ? HIT_STOP_SCALE : 1);
    this.time.timeScale = k;
    this.tweens.timeScale = k;
    this.anims.globalTimeScale = k;
  }

  /** Header, narration, footer, ribbons and cards (depth from DEPTH_UI − 2 up) draw on the UI camera only. */
  private splitCameras() {
    const ui = this.uiCam;
    if (!ui) return;
    const world = this.cameras.main;
    for (const o of this.children.list) {
      const depth = (o as Phaser.GameObjects.GameObject & { depth?: number }).depth ?? 0;
      o.cameraFilter = depth >= DEPTH_UI - 2 ? world.id : ui.id;
    }
  }

  /** Called by the host on a share result or any message for the player. */
  toast(text: string, kind: ToastKind = 'info') {
    if (this.sys.isActive()) kitToast(this, text, kind, 2200, HEADER + 40);
  }

  // ------------------------------------------------------------------ layout

  private layoutBoard() {
    this.L = arenaLayout(this.w, this.h, this.opts.log.board, this.opts.visualV2, this.opts.hybrid);
    this.cellW = this.L.cellW;
    this.cellH = this.L.cellH;
    this.boardX = this.L.boardX;
    this.boardY = this.L.boardY;
    // A figure stands about 76 px tall (feet to head) inside its 192 px frame.
    this.figScale = this.L.figure / 76;
    this.fxScale = this.L.figure / 35;
  }

  private cx(x: number) {
    return this.boardX + (x + 0.5) * this.cellW;
  }

  private cy(y: number) {
    return this.boardY + (y + 0.5) * this.cellH;
  }

  /** The battle camera never changes the fixed HUD, pointer targets, or the authoritative log. */
  private setupHybridCamera() {
    this.cameras.main
      .setViewport(0, HEADER * this.dpr, this.scale.width, (this.L.narrationY - HEADER) * this.dpr)
      .setBackgroundColor(0x334c43);
    this.hudCamera = this.cameras
      .add(0, 0, this.scale.width, this.scale.height)
      .setZoom(this.dpr)
      .setOrigin(0, 0);
    this.hybridMoments = new Map(selectHybridMoments(this.log, this.frames, this.reduced));
    this.restoreHybridWide();
    this.events.on('prerender', this.syncHybridLayers, this);
  }

  private syncHybridLayers() {
    const hud = this.hudCamera;
    if (!hud) return;
    for (const object of this.children.list) {
      const depth = (object as Phaser.GameObjects.GameObject & { depth?: number }).depth ?? 0;
      object.cameraFilter = depth >= DEPTH_UI - 2 ? this.cameras.main.id : hud.id;
    }
  }

  private setHybridPose(pose: HybridPose) {
    const world = this.cameras.main;
    const zoom = pose.zoom * this.dpr;
    world
      .setZoom(zoom)
      .setScroll(pose.centerX - world.width / (2 * zoom), pose.centerY - world.height / (2 * zoom));
  }

  private restoreHybridWide() {
    if (this.opts.hybrid && this.hudCamera) this.setHybridPose(hybridWidePose(this.L));
  }

  private cinematicRound(round: number, attackAt: number, settle: number): number {
    const moment = this.hybridMoments.get(round);
    if (!moment || !this.hudCamera || this.reduced) return 0;
    const wide = hybridWidePose(this.L);
    const close = hybridCameraPose(this.L, this.log.board, moment);
    if (close.zoom <= 1.01) return 0;
    const zoomAt = Math.max(0, attackAt - 220);
    const blend = (from: HybridPose, to: HybridPose, value: number) =>
      this.setHybridPose({
        zoom: from.zoom + (to.zoom - from.zoom) * value,
        centerX: from.centerX + (to.centerX - from.centerX) * value,
        centerY: from.centerY + (to.centerY - from.centerY) * value,
      });
    this.time.delayedCall(zoomAt, () =>
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 220,
        ease: 'Sine.easeInOut',
        onUpdate: (t) => blend(wide, close, t.getValue() ?? 0),
      }),
    );
    this.time.delayedCall(Math.max(settle + 280, zoomAt + 240), () =>
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: 240,
        ease: 'Sine.easeInOut',
        onUpdate: (t) => blend(close, wide, t.getValue() ?? 0),
        onComplete: () => this.restoreHybridWide(),
      }),
    );
    return 580;
  }

  // ------------------------------------------------------------------ ground

  private paintGround() {
    const { log } = this;
    const stage = this.opts.hybrid
      ? paintHybridStage(this, this.L, log, this.game.renderer.type === Phaser.WEBGL)
      : undefined;
    if (!stage && this.opts.visualV2 && this.game.renderer.type === Phaser.WEBGL) {
      this.add
        .tileSprite(0, HEADER, this.w, this.L.narrationY - HEADER, tilesetTexture(1), WALL_FRAMES.grass)
        .setOrigin(0)
        .setDepth(-11);
    }
    const g = this.add.graphics().setDepth(-10);
    // Soft mown lanes so the rows read without a grid.
    for (let r = 0; r < log.board.rows; r++) {
      g.fillStyle(r % 2 ? 0x86ad44 : 0x94ba50, this.opts.visualV2 ? 0.28 : 0.55);
      g.fillRect(
        stage?.left ?? 0,
        this.boardY + r * this.cellH,
        stage ? stage.right - stage.left : this.w,
        this.cellH,
      );
    }
    if (this.opts.visualV2) paintArenaGroundTexture(g, this.L, log);
    // Grass tufts.
    g.fillStyle(0x6f9a3a, 0.8);
    for (let i = 0; !stage && i < 90; i++) {
      const x = hash01(i, 1) * this.w;
      const y = HEADER + hash01(i, 2) * (this.h - HEADER - FOOTER);
      g.fillRect(x, y, 3, 2).fillRect(x + 2, y - 2, 2, 2);
    }
    const terrain = log.terrain;
    const features = log.features;
    const water = features.filter((f) => f.kind === 'water');
    for (const col of new Set(water.map((f) => f.x))) {
      paintRiver(this, {
        centerX: this.cx(col),
        width: this.cellW,
        top: stage?.top ?? HEADER,
        bottom: stage?.bottom ?? this.L.narrationY,
        boardY: this.boardY,
        cellH: this.cellH,
        rows: log.board.rows,
        fordRow: water.some((f) => f.x === col && f.y === log.ford) ? undefined : log.ford,
      });
    }
    for (const f of features) {
      if (f.kind === 'tree') this.tree(this.cx(f.x), this.cy(f.y) + this.cellH * 0.45, 0.32, f.x * 7 + f.y);
      if (f.kind === 'rock') this.rock(this.cx(f.x), this.cy(f.y), f.x + f.y);
    }
    // Dressing beyond the board, by the region's real map terrain (cosmetic, seeded: same battle, same look).
    const dress = dressArena(this.opts.mapTerrain, terrain, logSeed(log), this.w);
    if (dress.wash) {
      const wash = this.add.graphics().setDepth(-9);
      wash
        .fillStyle(dress.wash.color, dress.wash.alpha)
        .fillRect(0, HEADER, this.w, this.h - HEADER - FOOTER);
    }
    const edgeTop = this.boardY - 4;
    const edgeBottom = this.boardY + log.board.rows * this.cellH + 6;
    for (const p of stage ? [] : dress.props) {
      // Tall trees in front stand lower, so they never hide the last row's badges.
      const front = edgeBottom + (p.kind === 'tree' ? 30 : 8) + p.depth * 14;
      const field = this.boardY + (0.15 + p.depth * 0.75) * log.board.rows * this.cellH;
      const y = p.band === 'top' ? edgeTop - p.depth * 10 : p.band === 'field' ? field : front;
      this.prop(p, p.x * this.w, y);
    }
  }

  /** One dressing prop, feet at (x, y). The top band stands behind the board, the bottom band in front of it. */
  private prop(p: Prop, x: number, y: number) {
    // Field pieces lie flat under every squad and are drawn small.
    const k = (this.cellW / 44) * (p.band === 'field' ? 0.55 : 1);
    const depth = p.band === 'top' ? -5 + p.depth : p.band === 'field' ? -8 : y;
    const img = (key: string, scale: number, originY = 0.85) =>
      this.textures.exists(key)
        ? this.add
            .image(x, y, key, 0)
            .setOrigin(0.5, originY)
            .setScale(scale * k * p.scale)
            .setFlipX(p.flip)
            .setDepth(depth)
        : undefined;
    switch (p.kind) {
      case 'tree': {
        const key = `ts:tree:${p.n}`;
        if (!this.textures.exists(key)) return;
        const t = this.add
          .sprite(x, y, key, 0)
          .setOrigin(0.5, 0.92)
          .setScale((p.n > 2 ? 0.34 : 0.28) * k * p.scale)
          .setFlipX(p.flip)
          .setDepth(depth);
        if (!this.reduced && this.anims.exists(key)) t.play({ key, startFrame: Math.floor(p.depth * 8) });
        return;
      }
      case 'bush':
        img(`ts:bush:${p.n}`, 0.3, 0.7);
        return;
      case 'rock':
        img(`ts:rock:${p.n}`, 0.5, 0.8);
        return;
      case 'goldstone':
        img(`ts:goldstone:${p.n}`, 0.32, 0.8);
        return;
      case 'stump':
        img(`ts:stump:${p.n}`, 0.3, 0.8);
        return;
      case 'sheep': {
        const s = this.textures.exists('ts:sheep:idle')
          ? this.add
              .sprite(x, y, 'ts:sheep:idle', 0)
              .setOrigin(0.5, 0.75)
              .setScale(0.36 * k * p.scale)
              .setFlipX(p.flip)
              .setDepth(depth)
          : undefined;
        if (s && !this.reduced && this.anims.exists('ts:sheep:idle'))
          s.play({ key: 'ts:sheep:idle', startFrame: Math.floor(p.depth * 6) });
        return;
      }
      case 'rubble': {
        // Fallen masonry, drawn like the arena's broken walls.
        const g = this.add.graphics().setDepth(depth);
        g.fillStyle(0x9d998b, 1).lineStyle(1, WORLD.ink, 1);
        for (let i = 0; i < 3 + p.n; i++) {
          const bw = (7 + ((i * 5 + p.n) % 6)) * k;
          const bx = x - 12 * k + ((i * 9) % 22) * k;
          const by = y - ((i * 7) % 8) * k - 4 * k;
          g.fillRect(bx, by, bw, 5 * k).strokeRect(bx, by, bw, 5 * k);
        }
        return;
      }
      case 'house':
      case 'tower':
      case 'castle': {
        const b =
          p.kind === 'house' ? ((['house1', 'house2', 'house3'] as const)[p.n - 1] ?? 'house1') : p.kind;
        const tall = p.kind === 'castle' ? 1.25 : p.kind === 'tower' ? 1.4 : 0.85;
        const key = buildingTexture(this.faction.defender, b);
        if (!this.textures.exists(key)) return;
        const art = this.add.image(x, y, key).setOrigin(0.5, 1).setDepth(depth);
        art.setScale((this.cellH * tall) / art.height);
        return;
      }
    }
  }

  private insightCache: ReturnType<typeof analyzeBattle> | undefined;
  private get insight(): ReturnType<typeof analyzeBattle> {
    this.insightCache ??= analyzeBattle(this.log, this.opts.viewer);
    return this.insightCache;
  }

  private get log(): SimLog {
    return this.opts.log;
  }

  private tree(x: number, bottomY: number, scale: number, seed: number) {
    const key = `ts:tree:${1 + (seed % 2)}`;
    const t = this.add
      .sprite(x, bottomY, key, 0)
      .setOrigin(0.5, 0.92)
      .setScale(scale * (this.cellW / 44))
      .setDepth(bottomY);
    if (!this.reduced && this.anims.exists(key)) t.play({ key, startFrame: seed % 8 });
  }

  private rock(x: number, y: number, seed: number) {
    this.add
      .image(x, y, `ts:rock:${1 + (seed % 4)}`)
      .setScale(0.55 * (this.cellW / 44))
      .setDepth(y - 1);
  }

  // ------------------------------------------------------------------ fort pieces

  private paintPieces() {
    for (const p of this.log.pieces) {
      const x = this.cx(p.x);
      const y = this.cy(p.y);
      // Fence and wall stand on the cell's front edge, in front of the squad behind them.
      const gr = this.add.graphics().setDepth(y + this.cellH * 0.5);
      let tower: Phaser.GameObjects.Image | undefined;
      if (p.kind === 'tower') {
        const key = buildingTexture(this.faction.defender, 'tower');
        tower = this.add
          .image(x, y + this.cellH * 0.42, key)
          .setOrigin(0.5, 1)
          .setScale((this.cellH * 1.45) / 256)
          .setDepth(y - this.cellH * 0.6);
      }
      this.pieces.set(p.id, { kind: p.kind, gr, tower, x, y });
    }
  }

  private drawPiece(art: PieceArt, hp: number, maxHp: number, broken: boolean) {
    const { gr, x, y } = art;
    const cw = this.cellW;
    const ch = this.cellH;
    gr.clear();
    if (art.kind === 'tower') {
      if (broken) {
        art.tower?.setVisible(false);
        gr.setDepth(y - ch * 0.45);
        gr.fillStyle(0x8d897c, 1).lineStyle(1, WORLD.ink, 1);
        for (let i = 0; i < 8; i++) {
          const rx = x - cw * 0.34 + hash01(i, x) * cw * 0.54;
          const ry = y - ch * 0.05 + hash01(x, i) * ch * 0.34;
          gr.fillStyle(i % 3 === 0 ? 0x6b4528 : 0x8d897c, 1);
          gr.fillRect(rx, ry, cw * 0.2, ch * 0.07).strokeRect(rx, ry, cw * 0.2, ch * 0.07);
        }
        return;
      }
      art.tower?.setVisible(true);
      // Slim HP strip under the tower base when the tower is breakable (Combat V2: maxHp > 0).
      if (maxHp > 0) {
        const worn = hp / Math.max(1, maxHp);
        const bw = cw * 0.72;
        const bx = x - bw / 2;
        const by = y + ch * 0.34;
        gr.setDepth(y - ch * 0.58);
        gr.fillStyle(0x3a2210, 1).fillRect(bx - 1, by - 1, bw + 2, 5);
        gr.fillStyle(worn > 0.5 ? 0x5a9a4a : worn > 0.25 ? 0xd9a23b : 0xb8453b, 1);
        gr.fillRect(bx, by, Math.max(1, bw * worn), 3);
      }
      return;
    }
    if (this.opts.visualV2) {
      paintFortV2(gr, { kind: art.kind, x, y, cellW: cw, cellH: ch, hp, maxHp, broken });
      return;
    }
    const pw = cw * (art.kind === 'wall' ? 0.3 : 0.24);
    const left = x - cw * 0.5 - pw * 0.45;
    const top = y - ch * 0.48;
    const height = ch * 0.92;
    if (broken) {
      // Rubble stays as a visible state (motion principle 2).
      gr.fillStyle(art.kind === 'wall' ? 0x8d897c : 0x6b4528, 1).lineStyle(1, WORLD.ink, 1);
      for (let i = 0; i < 7; i++) {
        const rx = left + hash01(i, x) * pw * 0.7;
        const ry = y - ch * 0.1 + hash01(x, i) * ch * 0.45;
        gr.fillRect(rx, ry, pw * 0.35, ch * 0.07).strokeRect(rx, ry, pw * 0.35, ch * 0.07);
      }
      return;
    }
    const worn = hp / Math.max(1, maxHp);
    if (art.kind === 'fence') {
      // A palisade of pointed stakes with two cross rails.
      const stakes = 5;
      const sw = pw / 2.2;
      for (let i = 0; i < stakes; i++) {
        const sy = top + (i * height) / stakes;
        const sx = left + (i % 2) * (pw - sw);
        const sh = height / stakes + 2;
        gr.fillStyle(0x8a5a3a, 1).lineStyle(1.5, WORLD.ink, 1);
        gr.fillRect(sx, sy + 4, sw, sh - 4).strokeRect(sx, sy + 4, sw, sh - 4);
        gr.fillTriangle(sx, sy + 4, sx + sw, sy + 4, sx + sw / 2, sy - 2);
        gr.strokeTriangle(sx, sy + 4, sx + sw, sy + 4, sx + sw / 2, sy - 2);
      }
      gr.fillStyle(0xb07a4c, 1).lineStyle(1, WORLD.ink, 1);
      for (const ry of [top + height * 0.3, top + height * 0.72])
        gr.fillRect(left - 2, ry, pw + 4, 4).strokeRect(left - 2, ry, pw + 4, 4);
    } else {
      // Stone wall with crenels on the attacker's side.
      gr.fillStyle(0xb5b1a3, 1).lineStyle(2, WORLD.ink, 1);
      gr.fillRect(left, top, pw, height).strokeRect(left, top, pw, height);
      gr.fillStyle(0xb5b1a3, 1);
      for (let i = 0; i < 4; i++) {
        const cy0 = top + (i + 0.25) * (height / 4);
        gr.fillRect(left - 4, cy0, 5, height / 8).strokeRect(left - 4, cy0, 5, height / 8);
      }
      gr.lineStyle(1, 0x6e6a5e, 1);
      for (let i = 1; i < 6; i++)
        gr.lineBetween(left + 1, top + (i * height) / 6, left + pw - 1, top + (i * height) / 6);
    }
    if (worn < 0.6) {
      gr.lineStyle(2, WORLD.ink, 0.9);
      gr.lineBetween(left + pw * 0.2, top + height * 0.2, left + pw * 0.7, top + height * 0.45);
      if (worn < 0.3)
        gr.lineBetween(left + pw * 0.8, top + height * 0.55, left + pw * 0.25, top + height * 0.85);
    }
    // Health strip above the piece: the hit state at a glance.
    gr.fillStyle(0x3a2210, 1).fillRect(left - 2, top - 7, pw + 4, 5);
    gr.fillStyle(worn > 0.5 ? 0x5a9a4a : worn > 0.25 ? 0xd9a23b : 0xb8453b, 1);
    gr.fillRect(left - 1, top - 6, Math.max(1, (pw + 2) * worn), 3);
  }

  // ------------------------------------------------------------------ squads

  private paintSquads() {
    for (const s of this.log.squads) {
      const unit = SPRITE[s.unit];
      const faction = this.faction[s.side];
      const figs = (s.unit === 'catapult' ? [0] : [0, 1, 2]).map(() => {
        const f = this.add.sprite(0, 0, unitTexture(faction, unit, 'idle' as never), 0);
        f.setScale(this.figScale * SPRITE_SCALE[unit] * (s.unit === 'catapult' ? 0.85 : 1)).setFlipX(
          s.side === 'defender',
        );
        // Feet at the anchor: Tiny Swords figures stand at about two thirds of their frame.
        f.setOrigin(0.5, 0.66);
        f.setVisible(false);
        return f;
      });
      const bg = this.add.graphics();
      bg.fillStyle(this.tint[s.side], 1).lineStyle(1.5, WORLD.ink, 1);
      bg.fillRoundedRect(-15, -BADGE_H / 2, 30, BADGE_H, 6).strokeRoundedRect(
        -15,
        -BADGE_H / 2,
        30,
        BADGE_H,
        6,
      );
      const badgeText = kitText(this, 0, 0, arDigits(s.size), {
        size: 12,
        bold: true,
        color: COLORS.cream,
        align: 'center',
        stroke: '#2b2118',
      });
      const badge = this.add.container(0, 0, [bg, badgeText]).setVisible(false);
      const actor: Actor = {
        id: s.id,
        side: s.side,
        unit,
        faction,
        size: s.size,
        figs,
        badge,
        badgeText,
        x: 0,
        y: 0,
        men: s.size,
        gone: false,
        dir: s.side === 'attacker' ? 1 : -1,
        motion: [],
        lean: 'none',
        floats: new FloatSlots(),
        wet: false,
        onTower: false,
      };
      for (const f of figs) actor.motion.push(new FigureAnimator((req) => this.applyAnim(actor, f, req)));
      if (s.unit === 'catapult') actor.engine = this.makeEngine(faction);
      this.actors.set(s.id, actor);
    }
  }

  /** A slow seeded breathing pulse on every figure, so squads that don't act still live (not under reduced motion). */
  private breathe(actor: Actor) {
    if (this.reduced) return;
    const base = this.figScale * SPRITE_SCALE[actor.unit] * (actor.engine ? 0.85 : 1);
    actor.figs.forEach((f, i) => {
      this.breaths.get(f)?.remove();
      f.setScale(base);
      const { period, phase } = breath(hash01, actor.id, i);
      const tw = this.tweens.add({
        targets: f,
        scaleY: base * (1 + BREATH_SCALE),
        duration: period / 2,
        delay: phase,
        ease: 'Sine.easeInOut',
        yoyo: true,
        repeat: -1,
      });
      this.breaths.set(f, tw);
    });
  }

  /** Idle now, or once the figure's walk ends. */
  private idle(actor: Actor, fig: Phaser.GameObjects.Sprite) {
    this.anim(actor, fig).request({ kind: 'idle' });
  }

  private anim(actor: Actor, fig: Phaser.GameObjects.Sprite): FigureAnimator {
    const gate = actor.motion[actor.figs.indexOf(fig)];
    if (!gate) throw new Error('figure without an animation gate');
    return gate;
  }

  /** The only place a figure's animation changes (called through its FigureAnimator). */
  private applyAnim(actor: Actor, fig: Phaser.GameObjects.Sprite, req: AnimRequest) {
    if (!fig.active) return;
    if (req.kind === 'idle') {
      const key = unitTexture(actor.faction, actor.unit, 'idle' as never);
      if (this.reduced) fig.setTexture(key, 0);
      else fig.play({ key, startFrame: (actor.id * 3 + actor.figs.indexOf(fig)) % 4 }, true);
      return;
    }
    if (req.kind === 'run') {
      const key = unitTexture(actor.faction, actor.unit, 'run' as never);
      if (this.reduced) fig.setTexture(key, 0);
      // Not "ignore if playing": a new walk sets its own frame rate (2 steps per cell).
      else
        fig.play({
          key,
          repeat: -1,
          startFrame: req.startFrame ?? 0,
          ...(req.frameRate ? { frameRate: req.frameRate } : {}),
        });
      return;
    }
    if (!fig.visible || actor.gone) return;
    // Restart every time it acts (never "ignore if playing"), so each shot or swing shows.
    fig.play(unitTexture(actor.faction, actor.unit, STRIKE[actor.unit] as never));
    const melee = actor.unit === 'warrior' || actor.unit === 'pawn' || actor.unit === 'lancer';
    if (melee && !this.reduced) {
      const reach = actor.dir * lungeReach(this.cellW);
      this.tweens.add({
        targets: fig,
        x: fig.x + reach,
        duration: 140,
        ease: 'Quad.easeOut',
        yoyo: true,
        hold: 40,
      });
    }
    // Looping sheets (the levy's axe) stop after one swing; then stand ready, still facing the target.
    this.time.delayedCall(SWING_MS[actor.unit], () => {
      if (fig.active && fig.visible && !actor.gone) this.idle(actor, fig);
    });
  }

  /** Shorter tweens under reduced motion. */
  private ms(n: number): number {
    return this.reduced ? Math.round(n * 0.4) : n;
  }

  /** Where figure `i` of a squad standing at (x, y) puts its feet: the cell slot plus a small seeded offset. */
  private slotPos(actor: Actor, i: number, x = actor.x, y = actor.y): { x: number; y: number } {
    const lean = actor.onTower ? 0 : this.homeDir(actor) * leanOf(actor.lean) * this.cellW;
    if (actor.onTower) {
      // Stand on the wooden deck inside the tower battlements.
      const dx = ([-0.14, 0.14, 0][i] ?? 0) * this.cellW;
      const dy = ([-0.47, -0.43, -0.39][i] ?? -0.42) * this.cellH;
      return { x: x + dx, y: y + dy };
    }
    if (actor.engine) {
      // One crewman stands slightly behind the machine so the catapult silhouette stays clear.
      return {
        x: x + lean - this.homeDir(actor) * 0.22 * this.cellW,
        y: y + 0.04 * this.cellH,
      };
    }
    const o = squadSlots(this.cellW, this.cellH, this.opts.visualV2).figs[i] ?? { dx: 0, dy: 0 };
    const k = actor.id * 3 + i;
    return {
      x: x + lean + o.dx + (hash01(k, 11) - 0.5) * 0.06 * this.cellW,
      y: y + o.dy + (hash01(k, 17) - 0.5) * 0.06 * this.cellH,
    };
  }

  private homeDir(actor: Actor): 1 | -1 {
    return actor.side === 'attacker' ? 1 : -1;
  }

  /** Turn the squad's figures towards `targetX` (sprites face right; flipped faces left). */
  private face(actor: Actor, targetX: number) {
    if (Math.abs(targetX - actor.x) > 1) actor.dir = targetX < actor.x ? -1 : 1;
    for (const f of actor.figs) f.setFlipX(actor.dir < 0);
  }

  /** Put the squad at board cell (x, y) at once. */
  private placeAt(actor: Actor, x: number, y: number) {
    this.setWet(actor, !actor.gone && this.isWater(x, y));
    actor.x = this.cx(x);
    actor.y = this.cy(y);
    this.layoutFigs(actor);
  }

  private layoutFigs(actor: Actor) {
    actor.figs.forEach((f, i) => {
      const p = this.slotPos(actor, i);
      // Archers on a tower always draw above the tower roof (`y - 0.6*cellH`), sorted back-to-front.
      const depth = actor.onTower ? actor.y - this.cellH * 0.5 + i : p.y;
      f.setPosition(p.x, p.y).setDepth(depth);
    });
    this.placeBadge(actor);
  }

  private placeBadge(actor: Actor) {
    const p = this.badgePos(actor);
    actor.badge.setPosition(p.x, p.y).setDepth(actor.y + this.cellH);
  }

  private badgePos(actor: Actor): { x: number; y: number } {
    if (actor.onTower) return { x: actor.x, y: actor.y + this.cellH * 0.08 };
    const slots = squadSlots(this.cellW, this.cellH, this.opts.visualV2);
    const lean = this.homeDir(actor) * leanOf(actor.lean) * this.cellW;
    return { x: actor.x + lean + slots.badge.dx, y: actor.y + slots.badge.dy };
  }

  /** Shows as many figures as the head count asks; with `animate`, the ones that go fall where they stood. */
  private setMen(actor: Actor, men: number, animate = false) {
    actor.men = men;
    const show = Math.min(actor.figs.length, figureCount(men, actor.size));
    actor.figs.forEach((f, i) => {
      const was = f.visible;
      const want = i < show && !actor.gone;
      if (was && !want && animate) this.fall(f, i * 60);
      else f.setVisible(want);
      if (want && !was) {
        const p = this.slotPos(actor, i);
        f.setPosition(p.x, p.y).setDepth(actor.onTower ? actor.y - this.cellH * 0.5 + i : p.y);
        f.setAlpha(1)
          .setAngle(0)
          .setFlipX(actor.dir < 0);
        this.idle(actor, f);
      }
    });
    setKitText(actor.badgeText, arDigits(men));
    actor.badge.setVisible(men > 0 && !actor.gone);
  }

  /** One figure falls and fades where it stood (never pops out). */
  private fall(f: Phaser.GameObjects.Sprite, delay = 0) {
    if (!f.visible) return;
    f.stop();
    this.tweens.add({
      targets: f,
      angle: f.flipX ? 85 : -85,
      y: f.y + 3,
      alpha: 0,
      delay: this.reduced ? 0 : delay,
      duration: this.ms(480),
      ease: 'Quad.easeIn',
      onComplete: () => f.setVisible(false).setAlpha(1).setAngle(0),
    });
  }

  /** Draws a frame without motion (start, skip to result). */
  private showFrame(frame: Frame | undefined) {
    if (!frame) return;
    const stand = leans(frame, frame, new Map(), false);
    for (const o of this.transient) o.destroy();
    this.transient.clear();
    for (const a of this.actors.values()) {
      a.ripple?.remove();
      a.ripple = undefined;
      a.wet = false;
    }
    for (const s of frame.squads) {
      const actor = this.actors.get(s.id);
      if (!actor) continue;
      actor.gone = s.state !== 'field';
      actor.onTower = this.isOnStandingTower(s, frame);
      this.resetEngine(actor);
      actor.dir = this.homeDir(actor);
      actor.lean = stand.get(s.id) ?? 'none';
      for (const t of actor.floats.items()) t.destroy();
      actor.floats.clear();
      if (s.x !== null && s.y !== null) this.placeAt(actor, s.x, s.y);
      for (const f of actor.figs) {
        f.setAlpha(1).setAngle(0).clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
        f.setFlipX(actor.dir < 0);
        this.anim(actor, f).reset();
        this.applyAnim(actor, f, { kind: 'idle' });
      }
      this.setMen(actor, s.men);
      this.breathe(actor);
    }
    for (const p of frame.pieces) {
      const art = this.pieces.get(p.id);
      if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
    }
    this.refreshTowers(frame, false);
    this.updateHeader(frame);
  }

  private isOnStandingTower(s: SquadFrame, frame: Frame): boolean {
    if (s.state !== 'field' || s.x === null || s.y === null) return false;
    return frame.pieces.some((p) => p.kind === 'tower' && !p.broken && p.x === s.x && p.y === s.y);
  }

  /** Dims empty standing towers and drops surviving archers to the ground if their tower broke. */
  private refreshTowers(frame: Frame, animateDrop: boolean) {
    for (const p of frame.pieces) {
      if (p.kind !== 'tower' || p.broken) continue;
      const art = this.pieces.get(p.id)?.tower;
      if (!art) continue;
      const manned = frame.squads.some((s) => s.state === 'field' && s.x === p.x && s.y === p.y && s.men > 0);
      if (manned) art.setAlpha(1).clearTint();
      else art.setAlpha(0.72).setTint(0xb8b2a6);
    }
    for (const s of frame.squads) {
      const actor = this.actors.get(s.id);
      if (!actor || actor.gone) continue;
      const want = this.isOnStandingTower(s, frame);
      if (actor.onTower === want) continue;
      const dropped = actor.onTower && !want;
      actor.onTower = want;
      if (!dropped || !animateDrop || this.reduced) {
        this.layoutFigs(actor);
        continue;
      }
      if (!this.reduced) this.fx('dust1', actor.x, actor.y + this.cellH * 0.15, 0.35);
      actor.figs.forEach((f, i) => {
        if (!f.visible) return;
        const to = this.slotPos(actor, i);
        this.tweens.add({
          targets: f,
          x: to.x,
          y: to.y,
          duration: this.ms(260),
          ease: 'Bounce.easeOut',
          onComplete: () => f.setDepth(to.y),
        });
      });
      const bp = this.badgePos(actor);
      this.tweens.add({
        targets: actor.badge,
        x: bp.x,
        y: bp.y,
        duration: this.ms(260),
        ease: 'Sine.easeOut',
        onComplete: () => this.placeBadge(actor),
      });
    }
  }

  // ------------------------------------------------------------------ playback

  /**
   * One round, in a readable rhythm: reserves enter and squads walk first, then strikes (melee lunges, arrows
   * in flight, heals), then deaths and routs, then a short beat. Times are at 1×; the scene's time scale does 2×.
   */
  private playRound(r: number) {
    const events = this.log.rounds[r - 1];
    const frame = this.frames[r];
    if (!events || !frame) {
      this.finish();
      return;
    }
    this.round = r;
    if (this.roundText) setKitText(this.roundText, `الجولة ${arDigits(r)}`);
    const key = this.moments.get(r);
    // Pacing: rounds of pure movement fast-forward, rounds where a squad falls or a piece breaks dwell.
    this.tempo = PACE_TEMPO[roundPace(events)];
    this.applyTime();
    this.say(
      key
        ? momentLine(this.log, key, this.names)
        : (this.terrainSays.get(r) ?? narrateRound(this.log, r, this.names).text),
    );

    const moves = events.filter((e) => e.t === 'move' || e.t === 'enter');
    const movers = new Set(moves.map((e) => e.s));
    // Where each squad stands in its cell while this round is fought, and once its fallen have gone.
    const prev = this.frames[r - 1] ?? frame;
    const before = new Map([...this.actors].map(([id, a]) => [id, a.lean] as const));
    const during = leans(prev, frame, before, true);
    const after = leans(prev, frame, during, false);
    const walks: number[] = [];
    for (const [id, lean] of during) {
      const a = this.actors.get(id);
      if (!a) continue;
      const changed = a.lean !== lean;
      a.lean = lean;
      // A squad that stays put but meets a new foe steps back from the edge: melee never stands on a foe.
      if (changed && !movers.has(id) && !a.gone) walks.push(this.shuffle(a, r));
    }
    // Highlight the first ford and deep-water entry in this round without covering every moving squad.
    const crossings = [events.find((e) => e.t === 'ford'), events.find((e) => e.t === 'wade')];
    let fordSound = false;
    let waterSound = false;
    for (const e of events) {
      if (e.t === 'enter') walks.push(this.enter(e.s, e.x, e.y, r));
      else if (e.t === 'move') {
        const crossing = crossings.find((step) => step?.s === e.s && step.x === e.x && step.y === e.y);
        const actor = this.actors.get(e.s);
        const fordCue: boolean = !fordSound && !!actor && crossing?.t === 'ford';
        const waterCue: boolean = !waterSound && !!actor && !actor.wet && this.isWater(e.x, e.y);
        fordSound ||= fordCue;
        waterSound ||= waterCue;
        walks.push(this.move(e.s, e.x, e.y, r, WALK_MS_PER_CELL, crossing, fordCue || waterCue));
      }
    }
    // Strikes wait for every walk of the round (stagger included): moves first, then attacks.
    const attackAt = attackStart(walks);
    let lastLand = 0;
    let heavy = false;
    let breaking = false;
    const strikers = new Set<number>();
    for (const e of events) {
      if (e.t !== 'hit' && e.t !== 'wall' && e.t !== 'heal') continue;
      const a = this.actors.get(e.s);
      if (!a) continue;
      const land = a.engine ? ENGINE_LAND : LAND_AFTER[a.unit];
      if ((e.t === 'hit' || e.t === 'wall') && e.broken && !breaking) {
        breaking = true;
        this.time.delayedCall(attackAt + land, () => play('buildStart'));
      }
      lastLand = Math.max(lastLand, land);
      if (!strikers.has(e.s)) {
        strikers.add(e.s);
        this.time.delayedCall(attackAt, () => this.strike(e));
        if (e.t === 'hit' && (e.high || (a.onTower && a.unit === 'archer')))
          this.time.delayedCall(attackAt, () => this.highAccent(a));
      }
      if (e.t === 'hit') {
        heavy ||= !!e.crit;
        if (a.engine)
          this.time.delayedCall(attackAt + ENGINE_RELEASE, () =>
            this.lob(e.s, { squad: e.to, piece: e.piece }),
          );
        else if (a.unit === 'archer')
          this.time.delayedCall(attackAt + ARROW_RELEASE, () =>
            this.arrow(
              e.s,
              e.to,
              this.opts.visualV2 && e.kill === 0 && (e.pieceDmg ?? 0) > 0 ? e.piece : undefined,
            ),
          );
        this.time.delayedCall(attackAt + land, () => this.land(e));
      } else if (e.t === 'wall') {
        if (a.engine)
          this.time.delayedCall(attackAt + ENGINE_RELEASE, () => this.lob(e.s, { piece: e.piece }));
        this.time.delayedCall(attackAt + land, () => this.pieceHit(e.piece, e.crit === true, !!a.engine));
      } else {
        this.time.delayedCall(attackAt + land, () => this.heal(e.s, e.to, e.back));
      }
    }
    if (strikers.size && !breaking)
      this.time.delayedCall(attackAt + lastLand, () => play(heavy ? 'hitHeavy' : 'hit'));

    // Deaths, routs and the true counts from the frame, so the picture never drifts from the log.
    const settle = (strikers.size ? attackAt + lastLand : moves.length ? attackAt : 0) + 120;
    this.time.delayedCall(settle, () => {
      for (const e of events) if (e.t === 'rout') this.rout(e.s);
      for (const e of events) if (e.t === 'die') this.die(e.s);
      for (const p of frame.pieces) {
        const art = this.pieces.get(p.id);
        if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
      }
      for (const s of frame.squads) {
        const actor = this.actors.get(s.id);
        if (actor && s.state === 'field') this.setMen(actor, s.men, true);
      }
      this.refreshTowers(frame, true);
      this.updateHeader(frame);
      // The fallen are gone: the squad behind closes up, a clash that ended lets its line step forward again.
      for (const [id, lean] of after) {
        const a = this.actors.get(id);
        if (!a || a.gone || a.lean === lean) continue;
        a.lean = lean;
        this.shuffle(a, r);
      }
    });
    const closing = [...after].some(([id, lean]) => during.get(id) !== lean);

    // The key moment leans in just before the fall, so the hit-stop holds the blow.
    if (key) this.time.delayedCall(Math.max(0, settle - 60), () => this.moment(key, !breaking));
    const beat = closing ? Math.max(ROUND_BEAT, this.ms(SHUFFLE_MS) + 120) : ROUND_BEAT;
    const cinematicHold = this.cinematicRound(r, attackAt, settle);
    const length = Math.max(settle + beat, 700) + (key ? MOMENT_HOLD : 0) + cinematicHold;
    this.next = this.time.delayedCall(length, () => this.playRound(r + 1));
  }

  /** Returns how long the walk takes (ms at 1×). */
  private enter(id: number, x: number, y: number, round: number): number {
    const a = this.actors.get(id);
    if (!a) return 0;
    a.gone = false;
    this.resetEngine(a);
    a.dir = this.homeDir(a);
    // Reserves come in from their own back edge.
    a.onTower =
      this.frames[round - 1]?.pieces.some((p) => p.kind === 'tower' && !p.broken && p.x === x && p.y === y) ??
      false;
    a.x = a.side === 'attacker' ? -24 : this.w + 24;
    a.y = this.cy(y);
    this.layoutFigs(a);
    this.setMen(a, a.men);
    return this.move(id, x, y, round, ENTER_MS);
  }

  /** Walk to cell (x, y): every figure runs its own run frames, a little staggered and bobbing, then idles. */
  private move(
    id: number,
    x: number,
    y: number,
    round: number,
    duration: number,
    crossing?: RiverStep,
    crossingSound = false,
  ): number {
    const a = this.actors.get(id);
    if (!a) return 0;
    const tx = this.cx(x);
    const ty = this.cy(y);
    this.face(a, tx);
    const into = this.isWater(x, y);
    // Wading is slow: into the river, through it, or out of it.
    const dur = this.ms(into || a.wet ? duration * WADE_SLOW : duration);
    if (!this.reduced && a.x > 0 && a.x < this.w) this.fx('dust1', a.x, a.y + this.cellH * 0.22, 0.4);
    const cells = Math.max(1, Math.hypot(tx - a.x, ty - a.y) / this.cellW);
    a.x = tx;
    a.y = ty;
    a.onTower =
      this.frames[round - 1]?.pieces.some((p) => p.kind === 'tower' && !p.broken && p.x === x && p.y === y) ??
      false;
    const longest = this.walkFigs(a, round, dur, cells);
    // The splash as they step in, at the bank.
    if (into && !a.wet && !this.reduced)
      this.time.delayedCall(longest + dur * 0.55, () => {
        if (!a.gone) this.fx('splash', a.x - a.dir * this.cellW * 0.3, ty + this.cellH * 0.15, 0.45);
      });
    this.time.delayedCall(dur + longest, () => {
      if (a.gone) return;
      if (crossingSound) play(into ? 'waterStep' : 'step');
      this.setWet(a, into, true);
      if (crossing?.t === 'ford') this.floatOn(a, 'المخاضة', '#ffe7a8', 13, true);
      if (crossing?.t === 'wade') this.floatOn(a, 'عبور بطيء', '#d0f3ff', 13, true);
      if (this.reduced) return;
      if (into) this.fx('splash', tx, ty + this.cellH * 0.2, 0.35);
      else if (crossing?.t !== 'ford') this.fx('dust1', tx, ty + this.cellH * 0.22, 0.35);
    });
    return dur;
  }

  private isWater(x: number, y: number): boolean {
    return this.log.features.some((f) => f.kind === 'water' && f.x === x && f.y === y);
  }

  /** In or out of the river: ripples while it stands in water; drips as it climbs out (`drip`). */
  private setWet(a: Actor, wet: boolean, drip = false) {
    if (wet === a.wet) return;
    a.wet = wet;
    a.ripple?.remove();
    a.ripple = undefined;
    if (wet) {
      this.ripple(a);
      if (!this.reduced)
        a.ripple = this.time.addEvent({ delay: RIPPLE_MS, loop: true, callback: () => this.ripple(a) });
    } else if (drip && !this.reduced) this.drips(a);
  }

  /** One ring spreading on the water around the squad's feet (a still ring under reduced motion). */
  private ripple(a: Actor) {
    if (a.gone || !a.wet) return;
    const x = this.badgePos(a).x;
    const ring = this.add
      .ellipse(x, a.y + this.cellH * 0.22, this.cellW * 0.7, this.cellH * 0.14)
      .setFillStyle()
      .setStrokeStyle(1.5, 0xeaf7ff, 0.9)
      .setDepth(a.y - this.cellH * 0.45);
    this.transient.add(ring);
    if (this.reduced) {
      // One still ring, removed when the squad leaves the water.
      const check = this.time.addEvent({
        delay: 300,
        loop: true,
        callback: () => {
          if (!a.wet || a.gone) {
            ring.destroy();
            check.remove();
          }
        },
      });
      return;
    }
    this.tweens.add({
      targets: ring,
      scale: 1.7,
      alpha: 0,
      duration: RIPPLE_MS * 1.2,
      ease: 'Quad.easeOut',
      onComplete: () => {
        this.transient.delete(ring);
        ring.destroy();
      },
    });
  }

  /** Water drips off the figures as they leave the river. */
  private drips(a: Actor) {
    a.figs.forEach((f, i) => {
      if (!f.visible) return;
      for (let k = 0; k < 3; k++) {
        const d = this.add
          .rectangle(f.x + (k - 1) * 4, f.y - this.L.figure * (0.25 + 0.1 * k), 2, 3, 0x7cc4f0)
          .setDepth(DEPTH_FX);
        this.transient.add(d);
        this.tweens.add({
          targets: d,
          y: f.y - 2,
          alpha: 0,
          delay: k * 130 + i * 70,
          duration: 420,
          ease: 'Quad.easeIn',
          onComplete: () => {
            this.transient.delete(d);
            d.destroy();
          },
        });
      }
    });
  }

  /** Trees took part of the arrows: a leaf-and-shield pop over the target. */
  private coverPop(b: Actor) {
    const p = this.badgePos(b);
    const c = this.add.container(p.x + this.cellW * 0.32, b.y - this.L.figure * 0.55).setDepth(DEPTH_FX + 2);
    const g = this.add.graphics();
    g.fillStyle(0x8fa3b8, 1).lineStyle(1.5, WORLD.ink, 1);
    g.beginPath();
    g.moveTo(-6, -7);
    g.lineTo(6, -7);
    g.lineTo(6, 1);
    g.lineTo(0, 8);
    g.lineTo(-6, 1);
    g.closePath();
    g.fillPath().strokePath();
    g.fillStyle(0x4f9a3c, 1).lineStyle(1, WORLD.ink, 1);
    g.fillEllipse(2, -1, 9, 5).strokeEllipse(2, -1, 9, 5);
    c.add(g);
    this.transient.add(c);
    c.setScale(this.reduced ? 1 : 0.3);
    if (!this.reduced) this.tweens.add({ targets: c, scale: 1.1, duration: 180, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: c,
      alpha: 0,
      y: c.y - 8,
      delay: 520,
      duration: this.ms(320),
      onComplete: () => {
        this.transient.delete(c);
        c.destroy();
      },
    });
  }

  /** High ground: a small gold "↑" over the archer as it shoots. */
  private highAccent(a: Actor) {
    const p = this.badgePos(a);
    const g = this.add.graphics().setDepth(DEPTH_FX + 2);
    g.fillStyle(0xf2c14e, 1).lineStyle(1.5, WORLD.ink, 1);
    g.fillTriangle(0, -7, -6, 0, 6, 0).strokeTriangle(0, -7, -6, 0, 6, 0);
    g.fillRect(-2, 0, 4, 7).strokeRect(-2, 0, 4, 7);
    const topY = a.onTower ? a.y - this.cellH * 0.42 : a.y;
    g.setPosition(p.x - this.cellW * 0.32, topY - this.L.figure * 0.95);
    this.transient.add(g);
    this.tweens.add({
      targets: g,
      y: g.y - (this.reduced ? 0 : 10),
      alpha: 0,
      delay: 300,
      duration: this.ms(600),
      onComplete: () => {
        this.transient.delete(g);
        g.destroy();
      },
    });
  }

  /** A short in-cell step (back from a new clash, or forward into a fallen friend's place): two steps. */
  private shuffle(a: Actor, round: number): number {
    if (a.gone) return 0;
    const dur = this.ms(SHUFFLE_MS);
    this.walkFigs(a, round, dur, 0.3);
    return dur;
  }

  private runFrames(a: Actor): number {
    return (UNIT_DEFS[a.unit].anims as Record<string, { frames: number }>)['run']?.frames ?? 6;
  }

  /** Bob height on a footfall, in px, grown with the figure. */
  private get bobPx(): number {
    return this.reduced ? 0 : BOB_PX * (this.L.figure / 56);
  }

  /**
   * Every visible figure runs from where it stands to its slot (cell + lean), staggered and bobbing, through
   * its animation gate; a walk still under way is cut short first. Returns the largest stagger.
   */
  private walkFigs(a: Actor, round: number, dur: number, cells: number): number {
    const frames = this.runFrames(a);
    const { steps, frameRate } = gait(frames, cells, dur);
    const bob = this.bobPx;
    const settle = this.reduced ? 0 : SETTLE_PX * (this.L.figure / 56);
    let longest = 0;
    a.figs.forEach((f, i) => {
      if (!f.visible) return;
      this.walking.get(f)?.stop();
      const from = { x: f.x, y: f.y };
      const to = this.slotPos(a, i);
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const ux = dist > 1 ? (to.x - from.x) / dist : 0;
      const uy = dist > 1 ? (to.y - from.y) / dist : 0;
      const delay = this.reduced ? 0 : stagger(hash01, a.id, i, round, this.opts.visualV2);
      longest = Math.max(longest, delay);
      const gate = this.anim(a, f);
      // The middle figure sets off on the other foot, so the 3 never step in unison.
      this.time.delayedCall(delay, () => gate.startMove(frameRate, footOffset(i, frames)));
      let step = 0;
      const tw = this.tweens.addCounter({
        from: 0,
        to: 1,
        delay,
        duration: dur,
        // Linear time: the feet play at a steady rate; the body accelerates out and settles in (walkEase).
        ease: 'Linear',
        onUpdate: (t) => {
          const k = t.getValue() ?? 0;
          const { p, over } = walkEase(k, this.opts.visualV2 && !this.reduced);
          const lift = bobAt(k, steps) * bob;
          const px = from.x + (to.x - from.x) * p + ux * over * settle;
          const py = from.y + (to.y - from.y) * p + uy * over * settle;
          f.setPosition(px, py - lift).setDepth(py);
          if (this.reduced) return;
          f.setAngle(a.dir * WALK_LEAN_DEG * leanAt(k));
          // A small puff at the feet on every other footfall (alternating between the figures).
          const now = stepAt(k, steps);
          if (now > step) {
            step = now;
            if ((now + i) % 2 === 0 && now < steps && px > 0 && px < this.w)
              this.fx('dust1', px, py + 2, 0.16);
          }
        },
        onComplete: () => {
          f.setPosition(to.x, to.y).setAngle(0);
          this.walking.delete(f);
          gate.endMove();
        },
      });
      this.walking.set(f, tw);
    });
    const bp = this.badgePos(a);
    this.tweens.killTweensOf(a.badge);
    this.tweens.add({
      targets: a.badge,
      x: bp.x,
      y: bp.y,
      duration: dur,
      delay: longest,
      ease: 'Sine.easeInOut',
      onComplete: () => this.placeBadge(a),
    });
    return longest;
  }

  /** Attack frames, facing the target; melee lunges in and back with the swing. */
  private strike(e: Extract<SimEvent, { t: 'hit' | 'wall' | 'heal' }>) {
    const a = this.actors.get(e.s);
    if (!a || a.gone) return;
    const tx = e.t === 'wall' ? (this.pieces.get(e.piece)?.x ?? a.x) : (this.actors.get(e.to)?.x ?? a.x);
    this.face(a, tx);
    if (a.engine) {
      this.fireEngine(a);
      return;
    }
    a.figs.forEach((f, i) => {
      if (!f.visible) return;
      // Through the gate: a figure still walking swings only once its walk is over.
      this.time.delayedCall(this.reduced ? 0 : i * 45, () => {
        if (f.visible && !a.gone) this.anim(a, f).request({ kind: 'strike' });
      });
    });
  }

  /** Arrows on an arc, turning along their path, with a small dust puff where they land. */
  private arrow(fromId: number, toId: number, pieceId?: number) {
    const a = this.actors.get(fromId);
    const b = this.actors.get(toId);
    if (!a || !b) return;
    const piece = pieceId === undefined ? undefined : this.pieces.get(pieceId);
    const ex = piece ? (piece.kind === 'tower' ? piece.x : piece.x - this.cellW * 0.45) : this.badgePos(b).x;
    const ey =
      (piece?.kind === 'tower' ? piece.y - this.cellH * 0.35 : (piece?.y ?? b.y)) - this.cellH * 0.08;
    a.figs.forEach((f, i) => {
      if (!f.visible) return;
      // The release: a small recoil, so every volley reads as a shot.
      if (!this.reduced) this.tweens.add({ targets: f, x: f.x - a.dir * 2.5, duration: 60, yoyo: true });
      const sx = f.x + a.dir * 6;
      const sy = f.y - this.L.figure * 0.55;
      const jitter = (hash01(fromId * 7 + i, toId) - 0.5) * this.cellH * 0.3;
      const lift = Math.max(18, Math.abs(ex - sx) * 0.32);
      const art = this.add
        .image(sx, sy, arrowTexture(a.faction))
        .setScale(0.3 * this.fxScale)
        .setDepth(DEPTH_FX);
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: this.ms(ARROW_FLIGHT),
        delay: this.reduced ? 0 : i * 35,
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          const x = sx + (ex - sx) * t;
          const y = sy + (ey + jitter - sy) * t - lift * 4 * t * (1 - t);
          const dy = ey + jitter - sy - lift * 4 * (1 - 2 * t);
          art.setPosition(x, y).setRotation(Math.atan2(dy, ex - sx));
        },
        onComplete: () => {
          if (!this.reduced) this.fx('dust1', art.x, art.y + this.cellH * 0.18, 0.25);
          art.destroy();
        },
      });
    });
  }

  /** A blow lands: knockback and a red flash; a crit is a white flash, a bigger gold number and a tiny shake. */
  private land(e: Extract<SimEvent, { t: 'hit' }>) {
    const b = this.actors.get(e.to);
    const a = this.actors.get(e.s);
    if (!b) return;
    const away = a ? (b.x >= a.x ? 1 : -1) : -b.dir;
    const figs = b.figs.filter(
      (f) => f.visible && (!this.opts.visualV2 || e.piece === undefined || e.kill > 0),
    );
    for (const f of figs) {
      if (e.crit) f.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      else f.setTint(0xff6a5a);
      this.time.delayedCall(e.crit ? 110 : 140, () => f.clearTint().setTintMode(Phaser.TintModes.MULTIPLY));
      if (!this.reduced) this.tweens.add({ targets: f, x: f.x + away * 3, duration: 80, yoyo: true });
    }
    if (e.piece !== undefined) this.pieceHit(e.piece, false, !!a?.engine);
    if (this.opts.visualV2 && !this.reduced && e.kill > 0 && a && a.unit !== 'archer') {
      // One grounded impact at the actual target, not a fabricated attack or casualty.
      this.fx('dust1', b.x - away * this.cellW * 0.15, b.y + this.cellH * 0.12, e.crit ? 0.48 : 0.3);
    }
    if (e.kill > 0)
      // A blow struck from the water is weaker: smaller, water-tinted number.
      this.floatOn(
        b,
        `−${arDigits(e.kill)}`,
        e.crit ? COLORS.gold : e.wet ? '#a9dcff' : '#ffd9cc',
        e.crit ? 18 : e.wet ? 11 : 14,
      );
    if (e.cover) this.coverPop(b);
    if (isHeavyHit(e) && !this.reduced) this.cameras.main.shake(e.crit ? 140 : 100, e.crit ? 0.004 : 0.0025);
    if (e.kill <= 0) return;
    const left = Math.max(0, b.men - e.kill);
    if (left > 0) this.setMen(b, left, true);
    else {
      // The last figure stays up until the squad's death or rout plays.
      b.men = 0;
      setKitText(b.badgeText, arDigits(0));
    }
  }

  private pieceHit(id: number, heavy: boolean, stone = false) {
    const art = this.pieces.get(id);
    if (!art) return;
    if (art.tower) this.tweens.add({ targets: art.tower, alpha: 0.45, duration: 80, yoyo: true, repeat: 1 });
    else this.tweens.add({ targets: art.gr, alpha: 0.45, duration: 80, yoyo: true, repeat: 1 });
    if (this.reduced) return;
    const fxX = art.kind === 'tower' ? art.x : art.x - this.cellW * 0.45;
    const fxY = art.kind === 'tower' ? art.y - this.cellH * 0.28 : art.y;
    // A catapult stone hits harder than a blade: an explosion puff and the dust cloud.
    if (stone) this.fx('explosion2', fxX, fxY, 0.5);
    this.fx('dust2', fxX, fxY, heavy ? 0.6 : 0.45);
  }

  // ------------------------------------------------------------------ catapult (Combat V2)

  /** The machine: frame with the faction pennant, the arm (cocked), a log pile from the pack beside it. */
  private makeEngine(faction: Faction): Engine {
    ensureCatapultArt(this, faction);
    const frame = this.add.image(0, 0, catapultFrameKey(faction));
    const arm = this.add
      .image(CATAPULT_PIVOT.x - CATAPULT_W / 2, CATAPULT_PIVOT.y - CATAPULT_H / 2, catapultArmKey)
      .setOrigin(CATAPULT_ARM_ORIGIN.x, CATAPULT_ARM_ORIGIN.y)
      .setAngle(CATAPULT_ARM.cocked);
    const parts: Phaser.GameObjects.GameObject[] = [frame, arm];
    if (this.textures.exists('ts:woodpile'))
      parts.unshift(
        this.add
          .image(-CATAPULT_W * 0.3, CATAPULT_H * 0.28, 'ts:woodpile')
          .setScale(0.24)
          .setOrigin(0.5, 0.7),
      );
    const box = this.add.container(0, 0, parts).setVisible(false);
    box.setScale(Math.min(this.cellW * 1.18, 66) / CATAPULT_W);
    return { box, arm, fading: false };
  }

  /** The machine follows its crew, so it walks, steps back and falls with the squad. Called every frame. */
  override update() {
    for (const a of this.actors.values()) {
      const e = a.engine;
      if (!e) continue;
      const seen = a.figs.filter((f) => f.visible);
      e.box.setVisible(!a.gone || e.fading);
      if (a.gone || !seen.length) continue;
      const x = seen.reduce((n, f) => n + f.x, 0) / seen.length;
      const y = seen.reduce((n, f) => n + f.y, 0) / seen.length;
      const k = Math.abs(e.box.scaleX);
      e.box.setPosition(x + a.dir * this.cellW * 0.14, y - this.cellH * 0.04).setDepth(y + 4);
      e.box.setScale(a.dir * k, k);
    }
  }

  private fadeEngine(a: Actor) {
    const e = a.engine;
    if (!e) return;
    e.fading = true;
    this.tweens.add({
      targets: e.box,
      alpha: 0,
      delay: this.reduced ? 0 : 200,
      duration: this.ms(420),
      onComplete: () => (e.fading = false),
    });
  }

  /** Back to a fresh machine (replay, or a reserve squad walking in). */
  private resetEngine(a: Actor) {
    const e = a.engine;
    if (!e) return;
    this.tweens.killTweensOf(e.box);
    this.tweens.killTweensOf(e.arm);
    e.fading = false;
    e.box.setAlpha(1);
    e.arm.setAngle(CATAPULT_ARM.cocked);
  }

  /** The arm swings: forward fast, a short settle, then back to cocked (three drawn states). */
  private fireEngine(a: Actor) {
    const arm = a.engine?.arm;
    if (!arm) return;
    this.tweens.killTweensOf(arm);
    if (this.reduced) {
      arm.setAngle(CATAPULT_ARM.release);
      this.time.delayedCall(220, () => arm.setAngle(CATAPULT_ARM.cocked));
      return;
    }
    this.tweens.chain({
      targets: arm,
      tweens: [
        { angle: CATAPULT_ARM.release, duration: ENGINE_RELEASE, ease: 'Quad.easeIn' },
        { angle: CATAPULT_ARM.settle, duration: 220, ease: 'Sine.easeOut' },
        {
          angle: CATAPULT_ARM.cocked,
          duration: ENGINE_SWING_MS - ENGINE_RELEASE - 220,
          ease: 'Sine.easeInOut',
        },
      ],
    });
  }

  /** The stone: a pack rock on a high arc from the machine to a wall piece or a squad, with a shadow-less puff at the end. */
  private lob(fromId: number, to: { squad?: number; piece?: number | undefined }) {
    const a = this.actors.get(fromId);
    const box = a?.engine?.box;
    if (!a || !box) return;
    const piece = to.piece === undefined ? undefined : this.pieces.get(to.piece);
    const foe = to.squad === undefined ? undefined : this.actors.get(to.squad);
    const sx = box.x + a.dir * this.cellW * 0.3;
    const sy = box.y - this.cellH * 0.45;
    const ex = piece
      ? piece.kind === 'tower'
        ? piece.x
        : piece.x - this.cellW * 0.45
      : foe
        ? this.badgePos(foe).x
        : sx + a.dir * this.cellW * 2;
    const ey =
      (piece?.kind === 'tower' ? piece.y - this.cellH * 0.32 : (piece?.y ?? foe?.y ?? sy)) -
      this.cellH * 0.08;
    const lift = Math.min(75, Math.max(28, Math.abs(ex - sx) * 0.36));
    const key = this.textures.exists('ts:rock:2') ? 'ts:rock:2' : '';
    const art = key
      ? this.add.image(sx, sy, key).setScale(0.28 * this.fxScale)
      : this.add.circle(sx, sy, 5 * this.fxScale, 0x5a4a3c).setStrokeStyle(1.5, WORLD.ink);
    art.setDepth(DEPTH_FX);
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: this.ms(ENGINE_FLIGHT),
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        art.setPosition(sx + (ex - sx) * t, sy + (ey - sy) * t - lift * 4 * t * (1 - t));
        if (!this.reduced && 'setRotation' in art) art.setRotation(t * 9 * a.dir);
      },
      onComplete: () => {
        // A wall piece shows its own explosion when the hit lands (pieceHit); a squad gets a dust puff.
        if (!this.reduced && !piece) this.fx('dust1', art.x, art.y, 0.4);
        art.destroy();
      },
    });
  }

  private heal(healerId: number, id: number, back: number) {
    const b = this.actors.get(id);
    if (!b) return;
    const glow = this.add
      .ellipse(b.x, b.y + this.cellH * 0.12, this.cellW * 1.0, this.cellH * 0.55, 0xbfffb0, 0.45)
      .setDepth(b.y - 1);
    this.tweens.add({ targets: glow, alpha: 0, duration: this.ms(650), onComplete: () => glow.destroy() });
    const healer = this.actors.get(healerId);
    if (healer && !healer.gone) {
      // The healer glows as it heals.
      const hp = this.badgePos(healer);
      const halo = this.add
        .ellipse(hp.x, healer.y, this.cellW * 1.05, this.cellH * 0.75, 0xd9ffb8, 0.6)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(healer.y - this.cellH * 0.3)
        .setScale(0.7);
      this.tweens.add({
        targets: halo,
        alpha: 0,
        scale: 1.15,
        duration: this.ms(700),
        ease: 'Quad.easeOut',
        onComplete: () => halo.destroy(),
      });
      if (!this.reduced)
        for (const f of healer.figs)
          if (f.visible) {
            f.setTint(0xeaffd8).setTintMode(Phaser.TintModes.FILL).setAlpha(0.9);
            this.time.delayedCall(90, () => f.clearTint().setTintMode(Phaser.TintModes.MULTIPLY).setAlpha(1));
          }
    }
    const fxk = healer ? unitTexture(healer.faction, 'monk', 'healFx' as never) : '';
    if (!this.reduced && fxk && this.anims.exists(fxk)) {
      const s = this.add
        .sprite(b.x, b.y - this.cellH * 0.05, fxk)
        .setScale(this.figScale * 0.9)
        .setDepth(DEPTH_FX);
      s.play(fxk).once('animationcomplete', () => s.destroy());
    }
    if (back > 0) {
      this.floatOn(b, `+${arDigits(back)}`, '#c9f7b8');
      this.setMen(b, Math.min(b.size, b.men + back));
    }
  }

  /** The squad breaks: every figure turns and runs off its own back edge. */
  private rout(id: number) {
    const a = this.actors.get(id);
    if (!a) return;
    a.gone = true;
    this.setWet(a, false);
    a.badge.setVisible(false);
    const edge = a.side === 'attacker' ? -40 : this.w + 40;
    a.dir = edge < a.x ? -1 : 1;
    this.floatOn(a, 'هربوا!', '#ffe7a8');
    this.fadeEngine(a);
    a.figs.forEach((f, i) => {
      if (!f.visible) return;
      f.setFlipX(a.dir < 0);
      const x0 = f.x;
      const y0 = f.y;
      const runDur = this.ms(Math.abs(edge - x0) * 4 + 300);
      const cells = Math.max(1, Math.abs(edge - x0) / this.cellW);
      const frames = this.runFrames(a);
      const { steps, frameRate } = gait(frames, cells, runDur);
      this.anim(a, f).startMove(frameRate, footOffset(i, frames));
      this.tweens.addCounter({
        from: 0,
        to: 1,
        delay: this.reduced ? 0 : i * 60,
        duration: runDur,
        // Linear time keeps the feet and the bob in step; the body itself speeds up as it flees.
        ease: 'Linear',
        onUpdate: (tw) => {
          const t = tw.getValue() ?? 0;
          const lift = bobAt(t, steps) * this.bobPx;
          f.setPosition(x0 + (edge - x0) * (0.5 * t + 0.5 * t * t), y0 - lift);
          if (!this.reduced) f.setAngle(a.dir * WALK_LEAN_DEG * Math.min(1, 5 * t));
        },
        onComplete: () => f.setVisible(false).setX(a.x).setAngle(0),
      });
    });
  }

  /** The squad is wiped: its last figures fall where they stand. */
  private die(id: number) {
    const a = this.actors.get(id);
    if (!a) return;
    a.gone = true;
    this.setWet(a, false);
    a.badge.setVisible(false);
    a.figs.forEach((f, i) => this.fall(f, i * 70));
    this.fadeEngine(a);
    if (!this.reduced) this.fx('dust2', a.x, a.y + this.cellH * 0.2, 0.45);
  }

  private fx(
    name: 'dust1' | 'dust2' | 'explosion1' | 'explosion2' | 'splash',
    x: number,
    y: number,
    scale: number,
  ) {
    const key = fxKey(name);
    if (!this.anims.exists(key)) return;
    const s = this.add
      .sprite(x, y, key)
      .setScale(scale * this.fxScale)
      .setDepth(DEPTH_FX);
    s.play(key).once('animationcomplete', () => s.destroy());
  }

  /** A number (or word) floats up from a squad's heads, in one of its 2 slots: two never stack, a third pushes out the oldest. */
  private floatOn(actor: Actor, text: string, color: string, size = 14, pill = false) {
    const t = kitText(this, 0, 0, text, { size, bold: true, color, align: 'center', stroke: '#2b2118' });
    let node: Phaser.GameObjects.GameObject = t;
    if (pill) {
      const pw = Math.ceil(t.width + 14);
      const ph = Math.ceil(t.height + 6);
      const bg = this.add.graphics();
      bg.fillStyle(0x2b2118, 0.86).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 7);
      bg.lineStyle(1.5, WORLD.ink, 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 7);
      node = this.add.container(0, 0, [bg, t]);
      (node as Phaser.GameObjects.Container).setDepth(DEPTH_FX + 2);
    } else {
      t.setDepth(DEPTH_FX + 1);
    }
    const { slot, evicted } = actor.floats.take(node);
    if (evicted) {
      this.tweens.killTweensOf(evicted);
      evicted.destroy();
    }
    const o = floatOffset(slot, this.cellW);
    const x = this.badgePos(actor).x + o.dx;
    const y = (actor.onTower ? actor.y - this.cellH * 0.35 : actor.y) - this.L.figure * 0.8 + o.dy;
    (node as Phaser.GameObjects.Container).setPosition(x, y);
    this.tweens.add({
      targets: node,
      y: this.reduced ? y : y - 18,
      alpha: 0,
      duration: this.ms(900),
      delay: 150,
      onComplete: () => {
        actor.floats.release(node);
        node.destroy();
      },
    });
  }

  /**
   * A key moment (moments.ts): a banner across the arena, the camera leaning in on the squad it is about, and
   * a short hit-stop. Under reduced motion only the banner shows, still.
   */
  private moment(m: KeyMoment, cue: boolean) {
    const ribbon = kitBanner(
      this,
      this.w / 2,
      this.boardY + this.cellH * 2.5,
      Math.min(this.w - 24, 340),
      momentBanner(this.log, m),
      m.kind === 'comeback' ? BANNER[this.faction[m.side]] : 'red',
    );
    ribbon.setDepth(DEPTH_UI - 1).setScale(this.reduced ? 0.72 : 0.2);
    if (cue) play('hitHeavy');
    if (!this.reduced) this.tweens.add({ targets: ribbon, scale: 0.72, duration: 220, ease: 'Back.easeOut' });
    this.tweens.add({
      targets: ribbon,
      alpha: 0,
      delay: 300 + MOMENT_HOLD,
      duration: 220,
      onComplete: () => ribbon.destroy(),
    });
    if (this.reduced || this.opts.hybrid) return;
    const piece = m.piece === undefined ? undefined : this.pieces.get(m.piece);
    const a = m.squad === null ? undefined : this.actors.get(m.squad);
    const fx = piece ? piece.x : a ? a.x : this.w / 2;
    const fy = piece ? piece.y : a ? a.y : this.boardY + (this.log.board.rows * this.cellH) / 2;
    this.punch(fx, fy);
  }

  /** The battlefield camera leans in on (x, y), holds through a hit-stop, then eases back. */
  private punch(x: number, y: number) {
    const cam = this.cameras.main;
    const z = this.zoom;
    this.tweens.killTweensOf(z);
    z.x = Phaser.Math.Clamp(x, 0, this.w);
    z.y = Phaser.Math.Clamp(y, HEADER, this.h - FOOTER);
    const set = () => {
      // Origin (0, 0): the point stays where it is on screen while everything around it grows.
      cam.setZoom(this.dpr * z.k).setScroll(z.x * (1 - 1 / z.k), z.y * (1 - 1 / z.k));
    };
    this.tweens.add({
      targets: z,
      k: PUNCH_ZOOM,
      duration: 140,
      ease: 'Quad.easeOut',
      onUpdate: set,
      onComplete: () => {
        set();
        this.hitStop();
        this.tweens.add({
          targets: z,
          k: 1,
          delay: 260,
          duration: 420,
          ease: 'Sine.easeInOut',
          onUpdate: set,
          onComplete: set,
        });
      },
    });
  }

  /** About 0.3 s of near-frozen time (real time, whatever the speed), then the round goes on. */
  private hitStop() {
    window.clearTimeout(this.stopTimer);
    this.stopTimer = window.setTimeout(() => {
      this.stopTimer = undefined;
      if (this.sys.isActive()) this.applyTime();
    }, HIT_STOP_MS);
    this.applyTime();
  }

  /** Back to the plain view: no lean-in, no hit-stop (skip, replay). */
  private resetCamera() {
    window.clearTimeout(this.stopTimer);
    this.stopTimer = undefined;
    this.tweens.killTweensOf(this.zoom);
    this.zoom.k = 1;
    this.cameras.main.setZoom(this.dpr).setScroll(0, 0);
    this.tempo = 1;
    this.applyTime();
  }

  /** The battle is over: the result card shows at once on skip, after a short beat at the natural end. */
  private finish(now = false) {
    if (this.finished) {
      if (now && this.card.length === 0) this.showResult(true);
      return;
    }
    this.finished = true;
    this.restoreHybridWide();
    this.resetCamera();
    this.playing = false;
    this.tempo = 1;
    this.applyTime();
    this.refreshSeals();
    const winner = this.log.summary.winner;
    if (this.opts.viewer) play(this.opts.viewer === winner ? 'win' : 'lose');
    if (now) this.showResult(true);
    else this.time.delayedCall(500, () => this.showResult(false));
  }

  // ------------------------------------------------------------------ controls

  private toggle() {
    if (this.finished) {
      this.replay();
      return;
    }
    this.playing = !this.playing;
    this.time.paused = !this.playing;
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
    this.speed = this.speed === 1 ? 2 : 1;
    this.applyTime();
    this.refreshSeals();
  }

  private skip() {
    if (this.finished) {
      this.finish(true);
      return;
    }
    this.time.removeAllEvents();
    this.tweens.killAll();
    this.restoreHybridWide();
    this.resetCamera();
    this.time.paused = false;
    this.anims.resumeAll();
    this.round = this.log.rounds.length;
    this.showFrame(this.frames.at(-1));
    this.say(resultTitle(this.log, this.names));
    this.finish(true);
  }

  private replay() {
    this.footerLayer?.setVisible(true);
    this.anims.resumeAll();
    this.time.paused = false;
    this.scene.restart();
    this.finished = false;
    this.playing = true;
    this.round = 0;
  }

  // ------------------------------------------------------------------ header, narration, footer

  private paintHeader() {
    // HUD bar (WoodTable) at half art scale; its top runs off screen so only a HEADER-tall band shows.
    this.add.existing(new Patch(this, 'table', -6, HEADER - 94, this.w + 12, 94, 0.5)).setDepth(DEPTH_UI);
    const barW = Math.min(150, (this.w - 116) / 2);
    const sides: [SimSideId, number][] = [
      ['attacker', 12],
      ['defender', this.w - 12 - barW],
    ];
    for (const [side, x] of sides) {
      const nameY = this.opts.visualV2 ? 14 : 20;
      const nameMax = this.opts.visualV2 ? Math.max(48, barW - 36) : barW;
      const name = kitText(this, side === 'attacker' ? x : x + barW, nameY, this.names[side], {
        size: 14,
        bold: true,
        color: COLORS.cream,
        align: side === 'attacker' ? 'start' : 'end',
        stroke: '#2b2118',
      });
      // Names hang from the outer edge whatever their script.
      name.setOrigin(side === 'attacker' ? 0 : 1, 0.5).setDepth(DEPTH_UI + 1);
      if (name.width > nameMax) name.setScale(nameMax / name.width);
      const base = this.add.graphics().setDepth(DEPTH_UI + 1);
      const barY = this.opts.visualV2 ? 30 : 40;
      base.fillStyle(0x3a2210, 1).fillRoundedRect(x, barY, barW, 12, 6);
      base.lineStyle(1.5, 0x1b1410, 1).strokeRoundedRect(x, barY, barW, 12, 6);
      const fill = this.add.graphics().setDepth(DEPTH_UI + 2);
      this.bars[side] = { fill, w: barW, x, y: barY };
      if (this.frames[0]?.cohesion) {
        // Combat V2: the same wood-and-fill bar, thinner and gold, so strength and cohesion read apart.
        const cy = this.opts.visualV2 ? 46 : 56;
        const cbase = this.add.graphics().setDepth(DEPTH_UI + 1);
        cbase.fillStyle(0x3a2210, 1).fillRoundedRect(x, cy, barW, 6, 3);
        cbase.lineStyle(1.5, 0x1b1410, 1).strokeRoundedRect(x, cy, barW, 6, 3);
        this.cohesionBars[side] = { fill: this.add.graphics().setDepth(DEPTH_UI + 2), w: barW, x, y: cy };
      }
      if (this.opts.visualV2)
        this.troopCounts[side] = kitText(this, side === 'attacker' ? x + barW : x, nameY, '', {
          size: 13,
          bold: true,
          color: COLORS.cream,
          align: side === 'attacker' ? 'end' : 'start',
          stroke: '#2b2118',
        })
          .setOrigin(side === 'attacker' ? 1 : 0, 0.5)
          .setDepth(DEPTH_UI + 2);
    }
    this.roundText = kitText(this, this.w / 2, 32, '', {
      size: 20,
      font: 'display',
      color: COLORS.cream,
      align: 'center',
      stroke: '#2b2118',
    }).setDepth(DEPTH_UI + 1);
    // Slim title ribbon: drawn with 36 px words and shown at 0.38, so they stay above 13 px.
    const title = kitBanner(
      this,
      this.w / 2,
      this.L.titleY,
      (this.w - 90) / 0.38,
      this.opts.title,
      BANNER[this.faction.defender],
      36,
    );
    title.setScale(0.38).setDepth(DEPTH_UI - 2);
    // A paper chip (docs/visual-language.md § Chip) at half art scale.
    const narr = new Patch(this, 'paper', 8, this.L.narrationY, this.w - 16, this.L.narrationH, 0.5);
    this.add.existing(narr).setDepth(DEPTH_UI);
    this.narration = kitText(this, this.w / 2, this.L.narrationY + this.L.narrationH / 2, '', {
      size: 14,
      bold: true,
      align: 'center',
      width: this.w - 48,
    }).setDepth(DEPTH_UI + 1);
  }

  private updateHeader(frame: Frame) {
    for (const side of ['attacker', 'defender'] as const) {
      const bar = this.bars[side];
      if (!bar) continue;
      const count = this.troopCounts[side];
      if (count) setKitText(count, arDigits(frame.men[side]));
      const fillW = Math.max(0, (bar.w - 4) * frame.strength[side]);
      bar.fill.clear();
      if (fillW > 0) {
        bar.fill.fillStyle(this.tint[side], 1);
        // Each bar drains towards the middle of the screen.
        const x = side === 'attacker' ? bar.x + 2 : bar.x + bar.w - 2 - fillW;
        bar.fill.fillRoundedRect(x, bar.y + 1, fillW, 10, Math.min(5, fillW / 2));
      }
    }
    for (const side of ['attacker', 'defender'] as const) {
      const bar = this.cohesionBars[side];
      if (!bar) continue;
      const fillW = Math.max(0, (bar.w - 4) * ((frame.cohesion?.[side] ?? 100) / 100));
      bar.fill.clear();
      if (fillW > 0) {
        bar.fill.fillStyle(frame.cohesion && frame.cohesion[side] <= 30 ? 0xd9a23b : 0xf2c14e, 1);
        const x = side === 'attacker' ? bar.x + 2 : bar.x + bar.w - 2 - fillW;
        bar.fill.fillRoundedRect(x, bar.y + 1, fillW, 4, Math.min(2, fillW / 2));
      }
    }
    if (this.roundText)
      setKitText(this.roundText, frame.round === 0 ? 'استعداد' : `الجولة ${arDigits(frame.round)}`);
  }

  private say(text: string) {
    if (this.narration) setKitText(this.narration, text);
  }

  private paintFooter() {
    const top = this.h - FOOTER;
    const footer = this.add.container(0, 0).setDepth(DEPTH_UI);
    this.footerLayer = footer;
    footer.add(new Patch(this, 'table', -6, top, this.w + 12, Math.max(94, FOOTER + 8), 0.5));
    const sealY = top + FOOTER_SEAL_Y;
    const gap = Math.min(64, (this.w - 32) / 4);
    // Reading order from the right: close, play/pause, speed, skip.
    const n = this.opts.publicPage ? 3 : 4;
    const slots = Array.from({ length: n }, (_, k) => this.w / 2 + gap * ((n - 1) / 2 - k));
    let i = 0;
    if (!this.opts.publicPage)
      footer.add(
        toolSeal(this, slots[i++] ?? 0, sealY, undefined, iconKey(ICON.close), undefined, () =>
          this.opts.onClose(),
        ),
      );
    this.playSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggle(), 'pause');
    this.speedSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggleSpeed(), '1x');
    const skipSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.skip(), 'skip');
    footer.add([this.playSeal, this.speedSeal, skipSeal]);
    this.refreshSeals();

    // Slim buttons: the button art at FOOTER_BUTTON_SCALE (52 px tall, the tap target included).
    const btnY = top + FOOTER_BUTTON_Y;
    const k = FOOTER_BUTTON_SCALE;
    const slim = (x: number, w: number, label: string, onTap: () => void) =>
      new KitButton(this, { x, y: btnY, w: w / k, h: 94, label, color: 'blue', onTap }).setScale(k);
    if (this.opts.publicPage) {
      const bw = Math.min(190, (this.w - 32) / 2);
      footer.add([
        slim(this.w / 2 + bw / 2 + 4, bw, 'افتح اللعبة', () => this.opts.onOpenGame?.()),
        slim(this.w / 2 - bw / 2 - 4, bw, 'ابعتها للجروب', () => this.opts.onShare()),
      ]);
    } else {
      footer.add(slim(this.w / 2, Math.min(240, this.w - 32), 'ابعتها للجروب', () => this.opts.onShare()));
    }
  }

  /** A round button (docs/visual-language.md) with a drawn glyph: play, pause, skip, replay or the speed. */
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
    const P = (px: number, py: number) => new Phaser.Math.Vector2(px, py);
    gr.clear().fillStyle(0xf4ead2, 1).lineStyle(3, 0xf4ead2, 1);
    setKitText(text, glyph === '1x' ? `${arDigits(1)}×` : glyph === '2x' ? `${arDigits(2)}×` : '');
    if (glyph === 'play') gr.fillTriangle(-6, -9, -6, 8, 9, -0.5);
    else if (glyph === 'pause') gr.fillRect(-8, -8, 5, 16).fillRect(3, -8, 5, 16);
    else if (glyph === 'skip') {
      gr.fillTriangle(-10, -8, -10, 7, 0, -0.5).fillTriangle(0, -8, 0, 7, 9, -0.5);
      gr.fillRect(9, -8, 3, 15);
    } else if (glyph === 'replay') {
      gr.beginPath().arc(0, -1, 8, Phaser.Math.DegToRad(-60), Phaser.Math.DegToRad(240), false).strokePath();
      gr.fillPoints([P(3, -11), P(9, -6), P(2, -4)], true);
    }
  }

  private refreshSeals() {
    this.paintSeal(this.playSeal, this.finished ? 'replay' : this.playing ? 'pause' : 'play');
    this.paintSeal(this.speedSeal, this.speed === 1 ? '1x' : '2x');
  }

  // ------------------------------------------------------------------ result card

  private showResult(instant: boolean) {
    if (!this.sys.isActive()) return;
    this.footerLayer?.setVisible(false);
    for (const o of this.card) o.destroy();
    const { log, names } = this;
    const winner = log.summary.winner;
    const pw = Math.min(this.w - 24, 360);
    const x0 = (this.w - pw) / 2;
    const attacker = losses(log, 'attacker');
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
      const l = side === 'attacker' ? attacker : losses(log, side);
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
    // "ليه كسبت؟ / ليه خسرت؟": the why card (insight.ts).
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
    const secondLabel = this.opts.onAgain ? 'جيش تاني' : this.opts.publicPage ? 'افتح اللعبة' : 'ارجع';
    const second = new KitButton(this, {
      x: x0 + 20 + bw / 2,
      y: L.bottomBtnY,
      w: bw / RESULT_BTN_K,
      h: 94,
      label: secondLabel,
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

  /**
   * "ليه كسبت / ليه خسرت": up to three reasons read from the log, a strip of who led each round, and (training
   * only) the same dummy again. Back returns to the result card.
   */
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
    // Lay the bullets out first (their wrapped heights decide the card's height).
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
    // Strength strip: one bar per round, up = the winner ahead, down = behind, in that side's colour.
    y += 8;
    const label = kitText(this, x0 + pw - 24, y + 6, 'مين كان متقدم كل جولة', {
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
      // Round 1 on the right: the strip reads like the text, from the start side.
      const bx = sx + sw - (i + 1) * bar + Math.min(1, bar * 0.15);
      g.fillStyle(this.tint[v >= 0 ? insight.winner : loser], 1);
      if (v >= 0) g.fillRect(bx, mid - hgt, Math.max(1, bar * 0.7), hgt);
      else g.fillRect(bx, mid, Math.max(1, bar * 0.7), hgt);
    });
    const turn = insight.turning;
    if (turn) {
      const tx = sx + sw - (turn.round - 0.5) * bar;
      g.lineStyle(2, 0xf2c14e, 1).strokeCircle(tx, mid, Math.max(5, bar * 0.6));
    }
    parts.push(label, g);
    y += 16 + STRIP_H + 14;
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
    } else {
      parts.push(back(this.w / 2, Math.min(200, pw - 40)));
    }
    this.card = parts;
    this.card.forEach((o, i) => (o as Phaser.GameObjects.Image).setDepth(DEPTH_UI + 10 + i));
    if (!this.reduced && !instant) {
      for (const o of this.card) (o as Phaser.GameObjects.Image).setAlpha(0);
      this.tweens.add({ targets: this.card, alpha: 1, duration: 180 });
    }
  }
}

export type { SquadFrame };
