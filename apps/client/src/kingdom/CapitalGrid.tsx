import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import {
  BUILDINGS,
  DAMAGE,
  FORTS,
  GRID,
  isBuildingId,
  isPlacedType,
  isUnitId,
  buildingSize,
  PLACED_BUILDINGS,
  roadLine,
  UNITS,
  type Deposit,
  type DepositKind,
  type Mood,
  type Spot,
} from '@mamalik/shared';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import type { MapMoment } from '../ui/moments.ts';
import { COLORS, kitText, prepareKit, setKitText } from '../ui/kit/index.ts';
import { formatDuration } from '../format.ts';
import {
  buildingTexture,
  fxKey,
  ICON,
  iconKey,
  loadTsAssets,
  registerTsAnimations,
  spriteForUnit,
  T_SHADOW,
  unitAnim,
  type Faction,
  type TsUnit,
} from '../ui/tsAssets.ts';
import {
  paintTownFort,
  paintTownGround,
  townDepth as depthOf,
  TOWN_GRASS,
  type FortDraw,
} from './townArt.ts';
import { CAPITAL_BUILDINGS, CAPITAL_PROPS, loadCapitalArt } from './capitalArt.ts';
import { constructionProgress, plotAt, type CapitalPlot } from './layout.ts';
import { drawSite, dashed } from './siteArt.ts';
import { CityHud, type HudActions, type HudState } from './CityHud.ts';
import {
  at,
  CASTLE_DOOR,
  CELL,
  cellAt,
  cellCentre,
  cellOrigin,
  doorOf,
  EDIT_ZOOM,
  lookFor,
  PAD,
  paradeSpot,
  folkCount,
  folkSpeed,
  folkSpot,
  FOLK_GATE,
  PLAZA,
  routeVia,
  soldiersFor,
  WORLD_PX,
  type Job,
  type Look,
  type Point,
} from './townLayout.ts';

export type { FortDraw } from './townArt.ts';
type BuildMoment = Extract<MapMoment, { kind: 'build' }>;

export interface CapitalCell {
  col: number;
  row: number;
}

/** What tapping a plot can do, worked out by the screen from the rules in `shared`. */
export interface PlotPlan {
  verb: 'build' | 'upgrade';
  /** Short cost line, e.g. "20 خشب + 30 أكل". */
  cost: string;
  /** "3 دقايق" style time, empty when unknown. */
  time: string;
  /** Why it cannot be done right now (shown on the ring), or null. */
  note: string | null;
  canAct: boolean;
  /** Train a batch here (military buildings only). */
  train: { label: string; cost: string; note: string | null; canAct: boolean } | null;
  /** The building is damaged or burned (M5 step 8): what a repair costs. */
  repair: {
    cost: string;
    time: string;
    note: string | null;
    canAct: boolean;
    level: number;
    busy: boolean;
  } | null;
}

export interface TownData {
  plots: readonly CapitalPlot[];
  forts: readonly FortDraw[];
  upgradable: ReadonlySet<string>;
  editing: boolean;
  guards: { wall: number; gate: number };
  /** Troops stationed in the capital, by unit id. */
  stationed: Readonly<Record<string, number>>;
  /** Buildings with a training batch running (soldiers drill outside while it runs). */
  drilling: readonly string[];
  plans: Readonly<Record<string, PlotPlan>>;
  busy: boolean;
  /** Garrison panel is open: the ring stays closed. */
  quiet: boolean;
  /** Deposits of this kingdom (forest, stone, iron, fertile land, water), from its seed. */
  deposits: readonly Deposit[];
  /** Built or ordered capital buildings that stand outside the walls (more output, raid risk). */
  outside: ReadonlySet<string>;
  /** Route (cells) from each placed production building to its stockpile. */
  routes: Readonly<Record<string, { from: readonly [number, number]; to: readonly [number, number] }>>;
  /** Output of each built placed building, as a percentage (damage included). */
  percents: Readonly<Record<string, number>>;
  /** Damage level per building type (1 damaged, 2 burned) and whether a repair is running. */
  damage: Readonly<Record<string, { level: number; repairing: boolean }>>;
  /** Road tiles the player drew, and the area the drawn walls enclose (M6 batch B). */
  roads: readonly Spot[];
  enclosed: ReadonlySet<string>;
  /** Build tray or a ghost is open: show where the free plots are. */
  showPlots: boolean;
  /** A building being moved: drawn faint where it stands now. */
  movingType: string | null;
  /** The people: how many walk about and how they feel (M5 step 4). */
  people: PeopleDraw | null;
}

export interface PeopleDraw {
  mood: Mood;
  population: number;
  festival: boolean;
}

/** The ghost being placed or moved, worked out by the screen with the rules in `shared`. */
export interface GhostDraw {
  type: string;
  col: number;
  row: number;
  size: number;
  ok: boolean;
  percent: number | null;
  route: { from: readonly [number, number]; to: readonly [number, number] } | null;
}

/** Everything that changes while the player is placing, drawing or choosing: drawn on top of the town. */
export interface OverlayData {
  ghost: GhostDraw | null;
  /** Cells covered by at least one legal footprint of the ghost's building (green); the rest glow red. */
  legal: ReadonlySet<string> | null;
  tool: 'road' | 'wall' | null;
  /** Tiles the current road or wall stroke adds or erases. */
  draft: { add: ReadonlySet<string>; remove: ReadonlySet<string> } | null;
  hud: HudState;
}

export interface TownActions extends Omit<HudActions, 'art'> {
  /** The ghost wants to stand with its top-left on this cell. */
  onGhostMove: (col: number, row: number) => void;
  /** Cells drawn by one finger stroke with the road or wall tool. */
  onToolStroke: (cells: Spot[]) => void;
  /** A long press on a finished building: start moving it. False when it cannot move. */
  onMoveStart: (type: string) => boolean;
}

type Spec = { unit: TsUnit; idle: string; run: string; work?: string; origin: number; scale: number };
type Stop = { to: Point; run?: string; pause: number };
interface Actor {
  key: string;
  sprite: Phaser.GameObjects.Sprite;
  spec: Spec;
  faction: Faction;
  path: Point[];
  speed: number;
  /** Next stop on a patrol, asked for whenever the path runs out. */
  next?: () => Stop | null;
  wait: number;
  runKey?: string | undefined;
  leaving: boolean;
  leaveTo?: Point;
  cheer?: boolean;
  still: boolean;
}

const TOP = 9000;
/** Building names show from this zoom (or when selected); output tags and deposit names from LABEL_ZOOM. */
const NAME_ZOOM = 0.85;
const LABEL_ZOOM = 1.1;
const SPEED = 62;
const rnd = (seed: number) => {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const unitSpec = (
  faction: Faction,
  unit: TsUnit,
  kind: 'build' | 'axe' | 'pickaxe' | 'wood' | 'gold' | 'meat' | 'plain' | 'drill',
): Spec => {
  const k = (a: string) => unitAnim(faction, unit as 'pawn', a as never);
  switch (kind) {
    case 'build':
      return { unit, idle: k('idleHammer'), run: k('runHammer'), work: k('hammer'), origin: 0.66, scale: 1 };
    case 'axe':
      return { unit, idle: k('idle'), run: k('run'), work: k('axe'), origin: 0.66, scale: 1 };
    case 'pickaxe':
      return { unit, idle: k('idle'), run: k('run'), work: k('pickaxe'), origin: 0.66, scale: 1 };
    case 'wood':
      return { unit, idle: k('idle'), run: k('runWood'), origin: 0.66, scale: 1 };
    case 'gold':
      return { unit, idle: k('idle'), run: k('runGold'), origin: 0.66, scale: 1 };
    case 'meat':
      return { unit, idle: k('idle'), run: k('runMeat'), origin: 0.66, scale: 1 };
    default:
      return { unit, idle: k('idle'), run: k('run'), origin: 0.66, scale: 1 };
  }
};

const soldierSpec = (faction: Faction, unit: TsUnit): Spec => ({
  unit,
  idle: unitAnim(faction, unit as 'warrior', 'idle' as never),
  run: unitAnim(faction, unit as 'warrior', 'run' as never),
  origin: unit === 'lancer' ? 0.58 : 0.7,
  scale: unit === 'lancer' ? 0.62 : 1,
});

/** The face in a speech bubble, drawn with shapes so it needs no font and no art. */
function faceBubble(scene: Phaser.Scene, mood: Mood, seed: number): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(0x1d2733, 0.9).fillRoundedRect(-17, -32, 34, 30, 9).fillTriangle(-5, -3, 5, -3, 0, 7);
  g.fillStyle(0xfff6dc, 1).fillRoundedRect(-15, -30, 30, 26, 8).fillTriangle(-4, -5, 4, -5, 0, 4);
  const cx = 0;
  const cy = -17;
  if (mood === 'thrilled') {
    g.fillStyle(0xe0334c, 1)
      .fillCircle(cx - 4, cy - 2, 5)
      .fillCircle(cx + 4, cy - 2, 5);
    g.fillTriangle(cx - 8.6, cy, cx + 8.6, cy, cx, cy + 9);
    return g;
  }
  const face =
    mood === 'happy' ? 0xf2c14e : mood === 'content' ? 0xe8d48a : mood === 'unhappy' ? 0x8fb4de : 0xd9422f;
  g.fillStyle(face, 1).fillCircle(cx, cy, 9);
  g.fillStyle(0x1d2733, 1)
    .fillCircle(cx - 3.2, cy - 2, 1.4)
    .fillCircle(cx + 3.2, cy - 2, 1.4);
  g.lineStyle(1.8, 0x1d2733, 1);
  g.beginPath();
  if (mood === 'happy') g.arc(cx, cy + 0.5, 4.4, 0.15 * Math.PI, 0.85 * Math.PI);
  else if (mood === 'content') g.moveTo(cx - 3.5, cy + 4).lineTo(cx + 3.5, cy + 4);
  else if (mood === 'unhappy') g.arc(cx, cy + 6.5, 4, 1.15 * Math.PI, 1.85 * Math.PI);
  else {
    g.arc(cx, cy + 7, 4, 1.15 * Math.PI, 1.85 * Math.PI);
    g.moveTo(cx - 6, cy - 6).lineTo(cx - 1.5, cy - 3.4);
    g.moveTo(cx + 6, cy - 6).lineTo(cx + 1.5, cy - 3.4);
  }
  g.strokePath();
  if (mood === 'unhappy' && seed % 2 === 0) g.fillStyle(0x4da3ff, 1).fillCircle(cx + 7, cy + 2, 1.6);
  return g;
}

class TownScene extends AtlasScene {
  private objs: Phaser.GameObjects.GameObject[] = [];
  private grid!: Phaser.GameObjects.Graphics;
  private highlight!: Phaser.GameObjects.Graphics;
  private actors = new Map<string, Actor>();
  private hits: { plot: CapitalPlot; rect: Phaser.Geom.Rectangle }[] = [];
  private labels: { text: Phaser.GameObjects.Text; plot: CapitalPlot }[] = [];
  private siteLabels: { text: Phaser.GameObjects.Text; x: number; y: number }[] = [];
  private ghostBounds: Phaser.Geom.Rectangle | null = null;
  private ghostBadge: { box: Phaser.GameObjects.Container; x: number; y: number; width: number } | null =
    null;
  /** Output / outside-the-walls tags: shown for the selected building, or when zoomed in. */
  private tagLabels: { text: Phaser.GameObjects.Text; plot: CapitalPlot }[] = [];
  private bubbles = new Map<string, Phaser.GameObjects.Container>();
  private bubbleMood: Mood | null = null;
  private nextConfetti = 0;
  private overlay: OverlayData | null = null;
  private hud!: CityHud;
  private ghostObjs: Phaser.GameObjects.GameObject[] = [];
  private claim: 'hud' | 'ghost' | 'tool' | null = null;
  private grab: [number, number] = [0, 0];
  private stroke: Spot | null = null;
  private lastGhostCell = '';
  private progress: {
    ring: Phaser.GameObjects.Graphics;
    text: Phaser.GameObjects.Text;
    cx: number;
    cy: number;
    start: number;
    end: number;
    shown: string;
  }[] = [];
  private bobbers: Phaser.GameObjects.Image[] = [];
  private smoke: { x: number; y: number; next: number; dark?: boolean }[] = [];
  private builds: { x: number; y: number; next: number }[] = [];
  private levels = new Map<string, number>();
  private first = true;
  private selected: CapitalCell | null = null;
  private now = 0;
  private timeAt = 0;
  private lastTime = 0;
  /** Called once when the first frame of the town is on screen. */
  onDrawn: (() => void) | null = null;
  private moment: BuildMoment | null = null;
  private shownMoment: string | null = null;
  private buildMark: Phaser.GameObjects.Graphics | null = null;

  setMoment(moment: BuildMoment | null) {
    this.moment = moment;
  }

  protected override motionChanged() {
    if (!this.reduced || !this.buildMark) return;
    this.tweens.killTweensOf(this.buildMark);
    this.buildMark.setAlpha(1);
  }

  private showBuildMoment() {
    const moment = this.moment;
    if ((moment?.id ?? null) === this.shownMoment) return;
    this.shownMoment = moment?.id ?? null;
    if (this.buildMark) {
      this.tweens.killTweensOf(this.buildMark);
      this.buildMark.destroy();
      this.buildMark = null;
    }
    const plot = this.town.plots.find((candidate) => candidate.type === moment?.building);
    if (!plot) return;
    const [x, y] = at(plot.col + plot.size / 2, plot.row + plot.size / 2);
    if (!this.town.editing && !this.town.quiet) this.focusPlot(plot);
    const gold = 0xf2c14e;
    const mark = this.add.graphics().setDepth(TOP - 1);
    mark.fillStyle(gold, 0.18).fillEllipse(x, y + 26, 110, 45);
    mark.lineStyle(4, gold).strokeEllipse(x, y + 26, 110, 45);
    this.buildMark = mark;
    this.sparks(x, y + 10, TOP, gold);
    if (!this.reduced) {
      mark.setAlpha(0);
      this.tweens.add({ targets: mark, alpha: 1, duration: 360, ease: 'Cubic.easeOut' });
    }
  }

  constructor(
    host: HTMLDivElement,
    dpr: number,
    private town: TownData,
    private actions: () => TownActions,
    private faction: Faction,
    private onTapCell: (col: number, row: number) => void,
    private onClear: () => void,
  ) {
    super(host, dpr, WORLD_PX, WORLD_PX, WORLD_PX * 0.92, WORLD_PX * 0.92, 1, { opening: 0.5, max: 1.6 });
    this.overscan = 460;
  }

  preload() {
    loadCapitalArt(this);
    loadTsAssets(this, {
      groups: ['ui', 'buildings', 'units', 'terrain', 'fx'],
      factions: [this.faction],
      units: ['pawn', 'warrior', 'archer', 'lancer'],
      tilesets: [1],
    });
  }

  // ------------------------------------------------------------------ ground

  protected paint() {
    registerTsAnimations(this);
    prepareKit(this);
    for (const key of [CAPITAL_BUILDINGS, CAPITAL_PROPS])
      if (this.textures.exists(key)) this.textures.get(key).setFilter(Phaser.Textures.FilterMode.LINEAR);
    this.cameras.main.setBackgroundColor(TOWN_GRASS);
    paintTownGround(this, PAD, true);
    this.grid = this.add.graphics().setDepth(3).setVisible(false);
    for (let i = 0; i <= GRID; i++) {
      const [x, y] = at(i, 0);
      const [x2, y2] = at(i, GRID);
      const [sx, sy] = at(0, i);
      const [tx, ty] = at(GRID, i);
      this.grid.lineStyle(1, 0xffffff, 0.3).lineBetween(x, y, x2, y2).lineBetween(sx, sy, tx, ty);
    }
    this.highlight = this.add.graphics().setDepth(TOP - 10);
    this.hud = new CityHud(this, TOP + 500, () => ({ ...this.actions(), art: (id) => this.artFor(id) }));
    this.scatterDecor();
    this.drawTown();
    this.time.delayedCall(350, () => this.onDrawn?.());
  }

  /** Trees and bushes in the margin, stones here and there: the clearing the town stands in. */
  private scatterDecor() {
    const put = (key: string, x: number, y: number, scale: number, oy: number) => {
      const s = this.add.sprite(x, y, key).setOrigin(0.5, oy).setScale(scale).setDepth(depthOf(y));
      if (this.anims.exists(key)) {
        s.play(key);
        if (!this.reduced) s.anims.setProgress(rnd(x + y));
      }
    };
    let n = 0;
    for (let i = 0; i < 90; i++) {
      n++;
      const side = i % 4;
      const along = rnd(n * 3.1) * WORLD_PX;
      const depth = rnd(n * 7.7) * PAD * CELL * 0.8 + 18;
      const [x, y] =
        side === 0
          ? [along, depth]
          : side === 1
            ? [along, WORLD_PX - depth * 0.7]
            : side === 2
              ? [depth, along]
              : [WORLD_PX - depth, along];
      const kind = rnd(n * 5.3);
      if (
        kind < 0.36 &&
        this.textures.exists(CAPITAL_PROPS) &&
        this.textures.get(CAPITAL_PROPS).has('palms')
      ) {
        this.add
          .image(x, y + 55, CAPITAL_PROPS, 'palms')
          .setOrigin(0.5, 0.98)
          .setScale(0.42 + rnd(i * 12 + 1) * 0.27)
          .setFlipX(i % 2 === 0)
          .setDepth(depthOf(y + 55));
      } else if (kind < 0.55) put(`ts:tree:${1 + (i % 4)}`, x, y + 60, 0.7, 0.85);
      else if (kind < 0.8) put(`ts:bush:${1 + (i % 4)}`, x, y, 0.6, 0.8);
      else put(`ts:rock:${1 + (i % 4)}`, x, y, 0.8, 0.8);
    }
  }

  // ------------------------------------------------------------------ actors

  private makeActor(
    key: string,
    spec: Spec,
    pos: Point,
    extra: Partial<Pick<Actor, 'speed' | 'next' | 'cheer'>> = {},
  ): Actor {
    const sprite = this.add
      .sprite(pos[0], pos[1], spec.idle)
      .setOrigin(0.5, spec.origin)
      .setScale(spec.scale)
      .setDepth(depthOf(pos[1]));
    if (this.anims.exists(spec.idle)) sprite.play(spec.idle);
    const a: Actor = {
      key,
      sprite,
      spec,
      faction: this.faction,
      path: [],
      speed: extra.speed ?? SPEED,
      wait: 0,
      leaving: false,
      still: false,
      ...(extra.next ? { next: extra.next } : {}),
    };
    this.actors.set(key, a);
    return a;
  }

  private play(a: Actor, key: string | undefined, once = false) {
    if (!key || !this.anims.exists(key) || a.runKey === key) return;
    a.runKey = key;
    a.sprite.play(key);
    if (once) a.sprite.anims.setProgress(0);
  }

  private walk(a: Actor, route: readonly Point[], run?: string) {
    a.path = route.map(([c, r]) => at(c, r));
    if (run) a.spec = { ...a.spec, run };
    a.runKey = undefined;
  }

  private updateActors(dt: number) {
    for (const [key, a] of this.actors) {
      const s = a.sprite;
      if (a.path.length) {
        const [tx, ty] = a.path[0] as Point;
        const dx = tx - s.x;
        const dy = ty - s.y;
        const dist = Math.hypot(dx, dy);
        const step = (a.speed * dt) / 1000;
        this.play(a, a.spec.run);
        if (dist <= step) {
          s.setPosition(tx, ty);
          a.path.shift();
        } else {
          s.setPosition(s.x + (dx / dist) * step, s.y + (dy / dist) * step);
          if (Math.abs(dx) > 1) s.setFlipX(dx < 0);
        }
        s.setDepth(depthOf(s.y));
        continue;
      }
      if (a.leaving) {
        s.destroy();
        this.actors.delete(key);
        continue;
      }
      const stop = a.next && a.wait <= 0 ? a.next() : null;
      if (stop) {
        a.path = [at(stop.to[0], stop.to[1])];
        a.wait = stop.pause;
        if (stop.run) a.spec = { ...a.spec, run: stop.run };
        a.runKey = undefined;
        continue;
      }
      a.wait -= dt;
      this.play(a, a.spec.work && !a.next ? a.spec.work : a.spec.idle);
    }
  }

  private hideActors(hidden: boolean) {
    for (const a of this.actors.values()) a.sprite.setVisible(!hidden);
  }

  /** Make `key` exist with this spec; new actors walk in along `from` when given (and the town is not just opening). */
  private ensure(
    key: string,
    spec: Spec,
    home: Point,
    o: { from?: readonly Point[]; next?: () => Stop | null; speed?: number } = {},
  ): Actor {
    const existing = this.actors.get(key);
    if (existing) {
      existing.leaving = false;
      return existing;
    }
    const start = o.from && !this.first && !this.reduced ? (o.from[0] as Point) : home;
    const a = this.makeActor(key, spec, at(start[0], start[1]), {
      ...(o.next ? { next: o.next } : {}),
      ...(o.speed ? { speed: o.speed } : {}),
    });
    if (o.from && !this.first && !this.reduced) this.walk(a, [...o.from.slice(1), home]);
    else a.sprite.setPosition(...at(home[0], home[1]));
    return a;
  }

  private retire(prefix: string, keep: ReadonlySet<string>) {
    for (const [key, a] of this.actors) {
      if (!key.startsWith(prefix) || keep.has(key)) continue;
      if (a.leaving) continue;
      if (prefix === 'build:' && key === 'build:fort') continue;
      if (prefix === 'build:' && !this.reduced) {
        a.leaving = true;
        this.walk(a, routeVia(this.cellOf(a.sprite), CASTLE_DOOR));
      } else {
        a.sprite.destroy();
        this.actors.delete(key);
      }
    }
  }

  private cellOf(s: Phaser.GameObjects.Sprite): Point {
    return [s.x / CELL - PAD, s.y / CELL - PAD];
  }

  // ------------------------------------------------------------------ the town

  private drawTown() {
    for (const o of this.objs) o.destroy();
    this.objs = [];
    this.hits = [];
    this.labels = [];
    this.siteLabels = [];
    this.tagLabels = [];
    this.progress = [];
    this.bobbers = [];
    this.smoke = [];
    this.builds = [];
    const keep = (o: Phaser.GameObjects.GameObject) => (this.objs.push(o), o);
    const { plots, forts, editing, upgradable } = this.town;
    const nextLevels = new Map<string, number>();
    const building = new Set<string>();
    const pawns = new Set<string>();
    this.grid.setVisible(editing);

    const place = (
      key: string,
      x: number,
      y: number,
      scale: number,
      o: {
        frame?: string;
        oy?: number;
        alpha?: number;
        tint?: number;
        flip?: boolean;
        depth?: number;
        play?: boolean;
        pop?: boolean;
      } = {},
    ) => {
      const s = this.add
        .sprite(x, y, key, o.frame)
        .setOrigin(0.5, o.oy ?? 0.9)
        .setScale(scale)
        .setAlpha(o.alpha ?? 1)
        .setFlipX(o.flip ?? false)
        .setDepth(o.depth ?? depthOf(y));
      if (o.tint !== undefined) s.setTint(o.tint);
      if (o.play && this.anims.exists(key)) {
        s.play(key);
        if (!this.reduced) s.anims.setProgress(rnd(x * 0.37 + y));
      }
      if (o.pop && !this.reduced) {
        s.setScale(scale * 0.55);
        this.tweens.add({ targets: s, scaleX: scale, scaleY: scale, duration: 520, ease: 'Back.easeOut' });
      }
      keep(s);
      return s;
    };

    // deposits, the walled compound and the exposed ring (M5 step 3)
    const covered = new Set<string>();
    const worked = new Set<string>();
    for (const plot of plots) {
      if (!isPlacedType(plot.type)) continue;
      worked.add(plot.type);
      for (let r = 0; r < plot.size; r++)
        for (let c = 0; c < plot.size; c++) covered.add(`${plot.col + c},${plot.row + r}`);
    }
    const open = new Set<DepositKind>();
    if (this.town.showPlots)
      for (const [type, def] of Object.entries(PLACED_BUILDINGS))
        if (!worked.has(type)) open.add(def.deposit);
    this.drawGround(keep);
    const site = drawSite(
      this,
      { deposits: this.town.deposits, covered, open, editing, reduced: this.reduced },
      iconKey(ICON.hammer),
    );
    for (const o of site.objs) keep(o);
    this.bobbers.push(...site.bobbers);
    this.siteLabels = site.labels.map((text) => ({ text, x: text.x, y: text.y }));
    this.placeSiteLabels();

    for (const plot of plots) {
      if (!isBuildingId(plot.type)) continue;
      const [sx, sy] = at(plot.col, plot.row);
      const slot = new Phaser.Geom.Rectangle(sx, sy, plot.size * CELL, plot.size * CELL);
      const hurt = this.town.damage[plot.type];
      const char = hurt && hurt.level > 0 ? (hurt.level >= 2 ? 0x45403c : 0x9a8e82) : undefined;
      const order = plot.order;
      const level = plot.level;
      const prev = this.levels.get(plot.type) ?? level;
      nextLevels.set(plot.type, level);
      const grew = !this.first && level > prev;
      const dim = editing || plot.type === this.town.movingType ? 0.4 : 1;
      let look: Look | null = this.capitalLook(plot.type, level, plot.size);
      const ghost = !look && order?.status === 'in_progress';
      if (ghost) look = this.capitalLook(plot.type, 1, plot.size);
      const rect = new Phaser.Geom.Rectangle(slot.x, slot.y, slot.width, slot.height);

      if (!look) {
        // A plot nobody built on yet: only shown while the tray is open, and never tappable.
        const taken = plots.some(
          (o) =>
            o !== plot &&
            (o.level > 0 || o.order) &&
            o.col < plot.col + plot.size &&
            plot.col < o.col + o.size &&
            o.row < plot.row + plot.size &&
            plot.row < o.row + o.size,
        );
        if (this.town.showPlots && !order && !taken) this.emptyPlot(plot, slot, dim, keep);
      } else {
        for (const p of look.pieces) {
          const x = sx + p.x * CELL;
          const y = sy + p.y * CELL;
          const alpha = (ghost ? 0.62 : 1) * dim;
          let sprite: Phaser.GameObjects.Sprite;
          if (p.fire) {
            sprite = place(fxKey('fire2'), x, y, 0.7, { oy: 0.8, play: true, alpha: dim });
          } else if (p.building) {
            place(T_SHADOW, x, y + 4, p.scale * 1.05, { oy: 0.55, alpha: 0.5 * dim, depth: depthOf(y) - 1 });
            sprite = place(buildingTexture(this.faction, p.building), x, y, p.scale, {
              oy: 1,
              alpha,
              ...(p.tint !== undefined ? { tint: p.tint } : {}),
              ...(char !== undefined ? { tint: char } : {}),
              ...(ghost ? { tint: 0xa8c4e6 } : {}),
              pop: grew,
            });
          } else {
            sprite = place(p.texture ?? 'ts:rock:1', x, y, p.scale, {
              ...(p.frame ? { frame: p.frame } : {}),
              oy: p.frame ? 0.98 : 0.9,
              alpha,
              play: p.animated ?? false,
              ...(p.flip ? { flip: true } : {}),
              ...(char !== undefined ? { tint: char } : {}),
              ...(ghost ? { tint: 0xa8c4e6 } : {}),
              pop: grew,
            });
          }
          const b = sprite.getBounds();
          Phaser.Geom.Rectangle.Union(rect, b, rect);
        }
        this.hits.push({ plot, rect });
        if (!editing) this.alive(plot, look, sx, sy);
        if (hurt && hurt.level > 0 && !editing) {
          // Smoke from the ruin; a burned building also has flames and the repair crew's hammer shows on the card.
          this.smoke.push({
            x: slot.centerX,
            y: slot.y + slot.height * 0.45,
            next: rnd(sx) * 900,
            dark: true,
          });
          if (hurt.level >= 2)
            keep(
              place(fxKey('fire2'), slot.centerX + 6, slot.y + slot.height * 0.7, 0.8, {
                oy: 0.8,
                play: true,
                alpha: dim,
              }),
            );
        }
      }

      if (grew) this.burst(slot.centerX, slot.bottom - 20);

      // builders: a pawn walks out and hammers for as long as the timer runs
      if (order?.status === 'in_progress' && !editing) {
        const key = `build:${plot.type}`;
        building.add(key);
        const door = doorOf(plot.type, plot) ?? CASTLE_DOOR;
        const spot: Point = [door[0] + (plot.size > 2 ? 0.6 : 0.4), door[1] + 0.35];
        const a = this.ensure(key, unitSpec(this.faction, 'pawn', 'build'), spot, {
          from: routeVia(CASTLE_DOOR, spot),
          speed: 78,
        });
        a.spec = unitSpec(this.faction, 'pawn', 'build');
        pawns.add(key);
        this.builds.push({ x: slot.centerX, y: slot.bottom - 30, next: 0 });
        // a second pawn on large plots
        if (plot.size >= 3) {
          const key2 = `build:${plot.type}:2`;
          building.add(key2);
          const spot2: Point = [door[0] - 0.9, door[1] + 0.25];
          this.ensure(key2, unitSpec(this.faction, 'pawn', 'build'), spot2, {
            from: routeVia(CASTLE_DOOR, spot2),
            speed: 70,
          });
        }
      }

      // upgrade hint: a hammer bobs over a building that can be improved right now
      if (!editing && !order && upgradable.has(plot.type) && level > 0) {
        const h = this.add
          .image(slot.centerX, slot.y - 6, iconKey(ICON.hammer))
          .setScale(0.4)
          .setDepth(TOP - 20);
        this.bobbers.push(h);
        keep(h);
      }

      if (editing) continue;
      if (look || order) {
        const name = BUILDINGS[plot.type].nameAr + (level ? ` · ${level.toLocaleString('en-US')}` : '');
        const label = kitText(this, slot.centerX, slot.bottom + 12, name, {
          size: 17,
          bold: true,
          color: COLORS.cream,
          stroke: '#1d2733',
          align: 'center',
        }).setDepth(TOP - 30);
        this.labels.push({ text: label, plot });
        label.setScale(Math.min(2, 0.9 / this.zoom)).setVisible(this.nameShown(plot));
        keep(label);
        if (this.town.outside.has(plot.type) && level > 0) this.outsideMark(slot.right - 8, slot.y + 6, keep);
        const pct = this.town.percents[plot.type];
        const out = this.town.outside.has(plot.type);
        if ((level > 0 && pct !== undefined) || out || (hurt && hurt.level > 0)) {
          const tag = kitText(
            this,
            slot.centerX,
            slot.bottom + 34,
            [
              hurt && hurt.level > 0 ? (hurt.repairing ? 'بيتصلّح' : DAMAGE.nameAr[hurt.level]) : '',
              pct !== undefined && level > 0 ? `إنتاج ${pct.toLocaleString('en-US')}%` : '',
              out ? 'برّه السور' : '',
            ]
              .filter(Boolean)
              .join(' · '),
            {
              size: 14,
              bold: true,
              color: out || hurt?.level ? '#ffd6d0' : '#e8f4c8',
              stroke: out || hurt?.level ? '#5a1410' : '#1d2733',
              align: 'center',
            },
          ).setDepth(TOP - 31);
          this.tagLabels.push({ text: tag, plot });
          tag.setScale(Math.min(2, 0.9 / this.zoom)).setVisible(this.tagShown(plot));
          keep(tag);
        }
      }
      if (order?.status === 'in_progress' && order.startedAt != null && order.completesAt != null) {
        const cx = slot.centerX;
        const cy = slot.y - 14;
        const ring = this.add.graphics().setDepth(TOP - 28);
        const text = kitText(this, cx, cy + 40, '', {
          size: 15,
          bold: true,
          color: '#fff6dc',
          stroke: '#1d2733',
          align: 'center',
        }).setDepth(TOP - 27);
        keep(ring);
        keep(text);
        this.progress.push({ ring, text, cx, cy, start: order.startedAt, end: order.completesAt, shown: '' });
      }
    }
    this.retire('build:', building);

    this.drawForts(forts, editing, keep, pawns);
    this.drawOverlay();
    this.levels = nextLevels;
    this.reconcileSoldiers();
    this.reconcileFolk();
    this.hideActors(editing);
    this.zoomed();
    this.drawHighlight();
    this.first = false;
  }

  /** A free plot: a patch of earth with a dashed rim and (when it can be built) a hammer waiting for a tap. */
  private emptyPlot(
    plot: CapitalPlot,
    slot: Phaser.Geom.Rectangle,
    dim: number,
    keep: (o: Phaser.GameObjects.GameObject) => Phaser.GameObjects.GameObject,
  ) {
    const g = this.add.graphics().setDepth(2).setAlpha(dim);
    const pad = 5;
    g.fillStyle(0xb9935a, 0.35).fillRoundedRect(
      slot.x + pad,
      slot.y + pad,
      slot.width - pad * 2,
      slot.height - pad * 2,
      10,
    );
    const ok = this.town.plans[plot.type]?.canAct || (this.town.plans[plot.type]?.note ?? null) === null;
    g.lineStyle(3, 0xf4ead2, ok ? 0.85 : 0.35);
    const dash = 14;
    const rim = (x1: number, y1: number, x2: number, y2: number) => {
      const len = Math.hypot(x2 - x1, y2 - y1);
      for (let d = 0; d < len; d += dash * 2) {
        const e = Math.min(len, d + dash);
        g.lineBetween(
          x1 + ((x2 - x1) * d) / len,
          y1 + ((y2 - y1) * d) / len,
          x1 + ((x2 - x1) * e) / len,
          y1 + ((y2 - y1) * e) / len,
        );
      }
    };
    const [l, t, r, b] = [slot.x + pad, slot.y + pad, slot.right - pad, slot.bottom - pad];
    rim(l, t, r, t);
    rim(r, t, r, b);
    rim(r, b, l, b);
    rim(l, b, l, t);
    keep(g);
    const icon = this.add
      .image(slot.centerX, slot.centerY - 4, iconKey(ICON.hammer))
      .setScale(plot.size >= 3 ? 0.55 : 0.42)
      .setAlpha(ok ? 0.95 : 0.4)
      .setDepth(TOP - 40);
    keep(icon);
    if (ok && !this.reduced) this.bobbers.push(icon);
    if (!this.town.editing) {
      const label = kitText(this, slot.centerX, slot.bottom - 14, BUILDINGS[plot.type as 'castle'].nameAr, {
        size: 15,
        bold: true,
        color: COLORS.cream,
        stroke: '#1d2733',
        align: 'center',
      }).setDepth(TOP - 30);
      this.labels.push({ text: label, plot });
      keep(label);
    }
  }

  /** Workers, sheep, smoke and the forge fire that make a finished building feel lived in. */
  private alive(plot: CapitalPlot, look: Look, sx: number, sy: number) {
    const home = (x: number, y: number): Point => [sx / CELL - PAD + x, sy / CELL - PAD + y];
    const f = this.faction;
    if (look.smoke)
      this.smoke.push({
        x: sx + look.smoke[0] * CELL,
        y: sy + look.smoke[1] * CELL,
        next: rnd(sx + sy) * 2500,
      });
    if (look.worker) {
      const { job, x, y } = look.worker;
      const key = `work:${plot.type}`;
      const spot = home(x, y);
      const kind: Record<Job, 'axe' | 'pickaxe' | 'wood' | 'gold' | 'meat' | 'plain'> = {
        axe: 'axe',
        pickaxe: 'pickaxe',
        wood: 'wood',
        gold: 'gold',
        meat: 'meat',
        stroll: 'plain',
      };
      const spec = unitSpec(f, 'pawn', kind[job]);
      const placed = isPlacedType(plot.type) ? PLACED_BUILDINGS[plot.type] : undefined;
      const stock = placed ? doorOf(placed.stockpile) : null;
      const mine = doorOf(plot.type, plot);
      if (job === 'axe' || job === 'pickaxe') {
        const a = this.ensure(key, spec, spot, { from: routeVia(CASTLE_DOOR, spot) });
        a.spec = spec;
        if (stock && mine) {
          // a carrier hauls what the building makes to the stockpile: the longer the route, the slower the output
          const carry = unitSpec(f, 'pawn', plot.type === 'woodcutter' ? 'wood' : 'gold');
          let loaded = true;
          const c = this.ensure(`haul:${plot.type}`, carry, [mine[0] + 0.5, mine[1]], {
            next: () => {
              loaded = !loaded;
              return loaded
                ? { to: [mine[0] + 0.5, mine[1]], run: carry.run, pause: 700 }
                : { to: [stock[0] - 0.4, stock[1]], run: carry.run, pause: 900 };
            },
          });
          c.spec = carry;
        }
      } else if (job === 'stroll') {
        const a = this.ensure(key, spec, spot, {
          next: () => ({
            to: [spot[0] + (Math.random() - 0.5) * 2.2, spot[1] + (Math.random() - 0.3) * 0.9],
            pause: 2500 + Math.random() * 4000,
          }),
        });
        a.spec = spec;
      } else {
        // carries goods to the castle door and walks back empty-handed
        let loaded = true;
        const carry = spec.run;
        const a = this.ensure(key, spec, spot, {
          next: () => {
            loaded = !loaded;
            return loaded
              ? { to: spot, run: carry, pause: 500 }
              : {
                  to: stock
                    ? [stock[0] - 0.4, stock[1]]
                    : [CASTLE_DOOR[0] + (plot.col < 10 ? -0.6 : 0.6), CASTLE_DOOR[1] + 0.1],
                  run: carry,
                  pause: 900,
                };
          },
        });
        a.spec = spec;
      }
    }
    if (look.sheep) {
      for (let i = 0; i < look.sheep; i++) {
        const key = `sheep:${plot.type}:${i}`;
        const spot = home(0.8 + i * 0.8, plot.size - 0.4 - (i % 2) * 0.4);
        const spec: Spec = {
          unit: 'pawn',
          idle: 'ts:sheep:graze',
          run: 'ts:sheep:move',
          origin: 0.7,
          scale: 0.55,
        };
        const lo = [sx / CELL - PAD + 0.4, sy / CELL - PAD + plot.size - 1.1] as const;
        this.ensure(key, spec, spot, {
          speed: 22,
          next: () => ({
            to: [lo[0] + Math.random() * (plot.size - 0.9), lo[1] + Math.random() * 0.9],
            pause: 3000 + Math.random() * 5000,
          }),
        });
      }
    }
  }

  private burst(x: number, y: number) {
    if (this.reduced) return;
    for (let i = 0; i < 4; i++) {
      this.time.delayedCall(i * 90, () => {
        const s = this.add
          .sprite(x + (i - 1.5) * 34, y + (i % 2) * 10, fxKey('dust1'))
          .setScale(1.3)
          .setDepth(TOP - 50);
        s.play(fxKey('dust1'));
        s.once('animationcomplete', () => s.destroy());
      });
    }
  }

  // ------------------------------------------------------------------ forts

  private drawForts(
    forts: readonly FortDraw[],
    editing: boolean,
    keep: (o: Phaser.GameObjects.GameObject) => Phaser.GameObjects.GameObject,
    pawns: Set<string>,
  ) {
    const edge = this.add.graphics().setDepth(TOP - 60);
    keep(edge);
    const stand: { fort: FortDraw; x: number; y: number }[] = [];
    let firstPending: FortDraw | null = null;
    for (const fort of forts) {
      const [ox, oy] = cellOrigin(fort.col, fort.row);
      const [cx] = cellCentre(fort.col, fort.row);
      const base = oy + CELL;
      const ghost = fort.state === 'new';
      const pending = fort.state === 'pending';
      if (pending) firstPending ??= fort;
      const dead = fort.hp === 0 && fort.state === 'built';
      const hurt = fort.hp !== undefined && fort.hp > 0 && fort.hp < FORTS[fort.kind].hp;
      const alpha = ghost ? 0.62 : pending ? 0.7 : 1;
      const tint = dead ? 0x777777 : hurt ? 0xd8b0a0 : undefined;
      const parts = paintTownFort(this, ox, oy, {
        ...fort,
        faction: this.faction,
        alpha,
        broken: dead,
        ...(tint !== undefined ? { tint } : {}),
      });
      parts.forEach(keep);
      if (ghost) edge.lineStyle(3, 0xf2c14e, 0.95).strokeRect(ox + 3, oy + 3, CELL - 6, CELL - 6);
      else if (pending) edge.lineStyle(2, 0xf4ead2, 0.8).strokeRect(ox + 4, oy + 4, CELL - 8, CELL - 8);
      if (
        fort.state === 'built' &&
        !dead &&
        (fort.kind === 'tower' ||
          fort.kind === 'wall_stone' ||
          fort.kind === 'wall_wood' ||
          fort.kind === 'gate')
      ) {
        stand.push({ fort, x: cx, y: fort.kind === 'tower' ? base - 52 : base - 16 });
      }
    }
    // a pawn hammers at the first piece of a running fortification order
    if (firstPending && !editing) {
      const key = 'build:fort';
      const [cx, cy] = cellCentre(firstPending.col, firstPending.row);
      const spot: Point = [cx / CELL - PAD, cy / CELL - PAD + 0.9];
      this.ensure(key, unitSpec(this.faction, 'pawn', 'build'), spot, {
        from: routeVia(CASTLE_DOOR, spot),
        speed: 80,
      });
      pawns.add(key);
      this.builds.push({ x: cx, y: cy + 10, next: 0 });
    }
    this.guardPosts(stand, editing);
    this.retire('build:fort', new Set(firstPending && !editing ? ['build:fort'] : []));
  }

  private guardPosts(stand: { fort: FortDraw; x: number; y: number }[], editing: boolean) {
    const want = new Set<string>();
    if (!editing) {
      const towers = stand.filter((s) => s.fort.kind === 'tower');
      const gates = stand.filter((s) => s.fort.kind === 'gate');
      const walls = stand.filter((s) => s.fort.kind === 'wall_stone' || s.fort.kind === 'wall_wood');
      const groups: [string, { x: number; y: number }[], number][] = [
        ['gate', gates.length ? gates : towers, Math.min(4, this.town.guards.gate)],
        ['wall', [...towers, ...walls], Math.min(10, this.town.guards.wall)],
      ];
      for (const [name, posts, count] of groups) {
        for (let i = 0; i < Math.min(count, posts.length); i++) {
          const p = posts[Math.floor((i * posts.length) / Math.min(count, posts.length))];
          if (!p) continue;
          const key = `guard:${name}:${i}`;
          want.add(key);
          const isTower = towers.some((t) => t === p);
          const spec = soldierSpec(this.faction, isTower ? 'archer' : 'warrior');
          const home: Point = [p.x / CELL - PAD, p.y / CELL - PAD];
          const a = this.ensure(key, { ...spec, scale: 0.85 }, home, {
            from: routeVia(paradeSpot(i, 6), home),
          });
          if (!a.path.length) a.sprite.setPosition(p.x, p.y).setDepth(depthOf(p.y) + 1);
        }
      }
    }
    this.retire('guard:', want);
  }

  /** Troops in the capital stand on the plaza; a new batch walks out of its training building. */
  /** The townsfolk: more of them, quicker and cheerful when the people are happy; fewer, slow and grey when not. */
  private reconcileFolk() {
    const people = this.town.people;
    const want = new Set<string>();
    if (people && !this.town.editing) {
      const mood = people.mood;
      const count = folkCount(people.population, mood);
      const sad = mood === 'unhappy' || mood === 'angry';
      for (let i = 0; i < count; i++) {
        const key = `folk:${i}`;
        want.add(key);
        const home = folkSpot(i, rnd(i + 3));
        const kind = i % 3 === 0 ? 'meat' : i % 3 === 1 ? 'gold' : 'plain';
        const spec = unitSpec(this.faction, 'pawn', sad ? 'plain' : kind);
        const a = this.ensure(key, spec, home, {
          from: [FOLK_GATE, [CASTLE_DOOR[0], PLAZA.bottom + 0.3], home],
          speed: folkSpeed(mood),
          next: () => {
            const to = folkSpot(i + Math.floor(Math.random() * 40), Math.random());
            return { to, pause: (sad ? 3500 : 900) + Math.random() * (sad ? 5000 : 2600) };
          },
        });
        a.spec = spec;
        a.speed = folkSpeed(mood);
        a.sprite.setTint(sad ? 0xb4bdd0 : 0xffffff);
      }
    }
    // people who are no longer wanted walk out of the gate with a bundle and disappear
    for (const [key, a] of this.actors) {
      if (!key.startsWith('folk:') || want.has(key) || a.leaving) continue;
      if (this.reduced || this.town.editing) {
        a.sprite.destroy();
        this.actors.delete(key);
      } else {
        a.leaving = true;
        delete a.next;
        a.sprite.setTint(0xe0c9a0);
        const leaveSpec = unitSpec(this.faction, 'pawn', 'meat');
        a.spec = leaveSpec;
        a.speed = 52;
        this.walk(
          a,
          routeVia(this.cellOf(a.sprite), FOLK_GATE, [CASTLE_DOOR[0], PLAZA.bottom + 0.3]),
          leaveSpec.run,
        );
      }
    }
    this.reconcileBubbles(want);
    this.festivalBunting();
  }

  /** A speech bubble with a face over some of the villagers: heart, smile, frown, anger. */
  private reconcileBubbles(want: ReadonlySet<string>) {
    const mood = this.town.people?.mood ?? null;
    if (this.bubbleMood !== mood) {
      for (const b of this.bubbles.values()) b.destroy();
      this.bubbles.clear();
      this.bubbleMood = mood;
    }
    for (const [key, b] of this.bubbles) {
      if (!want.has(key)) {
        b.destroy();
        this.bubbles.delete(key);
      }
    }
    if (!mood) return;
    const every = mood === 'thrilled' || mood === 'angry' ? 2 : 3;
    for (const key of want) {
      const i = Number(key.slice(5));
      if (i % every !== 0 || this.bubbles.has(key) || !this.actors.has(key)) continue;
      const bubble = this.add.container(0, 0).setDepth(TOP - 40);
      bubble.add(faceBubble(this, mood, i));
      bubble.setScale(Math.min(2, 0.9 / this.zoom));
      this.bubbles.set(key, bubble);
    }
  }

  /** Flags strung across the square while a festival lasts. */
  private festivalBunting() {
    if (!this.town.people?.festival || this.town.editing) return;
    const g = this.add.graphics().setDepth(depthOf(at(0, PLAZA.top - 0.1)[1]) - 2);
    const [x1, y1] = at(PLAZA.left, PLAZA.top - 0.05);
    const [x2] = at(PLAZA.right, 0);
    const colors = [0xd81b1b, 0xf2c14e, 0x2e86de, 0x3fae49];
    g.lineStyle(3, 0x4a3a28, 1).beginPath().moveTo(x1, y1);
    const n = 14;
    for (let i = 1; i <= n; i++) g.lineTo(x1 + ((x2 - x1) * i) / n, y1 + Math.sin((i / n) * Math.PI) * 14);
    g.strokePath();
    for (let i = 0; i < n; i++) {
      const x = x1 + ((x2 - x1) * (i + 0.5)) / n;
      const y = y1 + Math.sin(((i + 0.5) / n) * Math.PI) * 14;
      g.fillStyle(colors[i % colors.length] ?? 0xd81b1b, 1).fillTriangle(x - 7, y, x + 7, y, x, y + 16);
    }
    this.objs.push(g);
  }

  private reconcileSoldiers() {
    const want = new Set<string>();
    const types = Object.entries(this.town.stationed).filter(([id, n]) => isUnitId(id) && n > 0);
    let slot = 0;
    for (const [id, n] of types) {
      if (!isUnitId(id)) continue;
      const sprite = spriteForUnit(id);
      if (sprite === 'pawn') continue;
      const count = soldiersFor(n);
      for (let i = 0; i < count; i++) {
        const key = `army:${id}:${i}`;
        want.add(key);
        const spot = paradeSpot(slot++, 8);
        const door = doorOf(UNITS[id].trainedAt) ?? CASTLE_DOOR;
        this.ensure(key, soldierSpec(this.faction, sprite), spot, {
          from: [door, [door[0], PLAZA.top + 0.2], spot],
          speed: 70,
        });
      }
    }
    this.retire('army:', want);
    // soldiers drill outside a barracks while a batch trains
    const drills = new Set<string>();
    for (const type of this.town.drilling) {
      const door = doorOf(type);
      if (!door) continue;
      for (let i = 0; i < 2; i++) {
        const key = `drill:${type}:${i}`;
        drills.add(key);
        if (this.actors.has(key)) continue;
        const a = this.makeActor(
          key,
          {
            ...soldierSpec(this.faction, 'warrior'),
            run: '',
            idle: unitAnim(this.faction, 'warrior', 'attack'),
          },
          at(door[0] - 0.6 + i * 1.3, door[1] + 0.55),
        );
        a.sprite
          .setFlipX(i === 1)
          .play({ key: unitAnim(this.faction, 'warrior', 'attack'), repeat: -1, repeatDelay: 500 + i * 300 });
        a.runKey = a.spec.idle;
        a.cheer = true;
      }
    }
    this.retire('drill:', drills);
  }

  // ------------------------------------------------------------------ selection and the build ring

  setSelected(selected: CapitalCell | null) {
    this.selected = selected;
    if (!this.ready) return;
    this.drawHighlight();
    this.zoomed();
    const plot = selected && plotAt(this.town.plots, selected.col, selected.row);
    if (plot && !this.town.editing) {
      const [x, y] = at(plot.col + plot.size / 2, plot.row + plot.size / 2);
      this.focus(x, y + 70 / Math.max(this.zoom, 0.62), Math.max(this.zoom, 0.62));
    }
  }

  private drawHighlight() {
    const g = this.highlight;
    g.clear();
    if (!this.selected) return;
    const plot = this.town.editing
      ? undefined
      : plotAt(this.town.plots, this.selected.col, this.selected.row);
    // Bare ground has nothing to say, so it gets no marker. Only a building or a wall piece does.
    const isFort = this.town.forts.some((f) => f.col === this.selected?.col && f.row === this.selected?.row);
    if (!plot && !isFort && !this.town.editing) return;
    if (plot && plot.level < 1 && !plot.order) return;
    const [col, row, size] = plot
      ? [plot.col, plot.row, plot.size]
      : [this.selected.col, this.selected.row, 1];
    const [x, y] = at(col, row);
    g.fillStyle(0xf2c14e, 0.18).fillRoundedRect(x + 2, y + 2, size * CELL - 4, size * CELL - 4, 8);
    g.lineStyle(4, 0x1d2733, 0.7).strokeRoundedRect(x + 2, y + 2, size * CELL - 4, size * CELL - 4, 8);
    g.lineStyle(2, 0xf2c14e, 1).strokeRoundedRect(x + 2, y + 2, size * CELL - 4, size * CELL - 4, 8);
    const route = plot && this.town.routes[plot.type];
    if (route) {
      const [ax, ay] = at(route.from[0], route.from[1]);
      const [bx, by] = at(route.to[0], route.to[1]);
      g.lineStyle(6, 0x1d2733, 0.55);
      dashed(g, ax, ay, bx, by, 16);
      g.lineStyle(3, 0xf2c14e, 1);
      dashed(g, ax, ay, bx, by, 16);
      g.fillStyle(0xf2c14e, 1).fillCircle(bx, by, 7);
    }
  }

  // ------------------------------------------------------------------ input

  /** The cell under a finger, with the ghost lifted so the finger does not hide it. */
  private ghostCellFor(wx: number, wy: number): { col: number; row: number } | null {
    const g = this.overlay?.ghost;
    if (!g) return null;
    const fx = wx / CELL - PAD;
    const fy = wy / CELL - PAD;
    const col = Math.round(fx + this.grab[0] - g.size / 2);
    const row = Math.round(fy + this.grab[1] - g.size / 2);
    return { col, row };
  }

  protected override claimBegin(sx: number, sy: number, wx: number, wy: number): boolean {
    if (this.hud.active && this.hud.begin(sx, sy)) {
      this.claim = 'hud';
      return true;
    }
    const o = this.overlay;
    if (!o) return false;
    const fx = wx / CELL - PAD;
    const fy = wy / CELL - PAD;
    if (o.tool) {
      const cell = cellAt(wx, wy);
      if (!cell) return false;
      this.claim = 'tool';
      this.stroke = cell;
      this.actions().onToolStroke([cell]);
      return true;
    }
    const g = o.ghost;
    if (g && fx >= g.col - 1 && fx <= g.col + g.size + 1 && fy >= g.row - 1 && fy <= g.row + g.size + 1) {
      // grabbing the ghost keeps the offset between the finger and its middle
      this.grab = [g.col + g.size / 2 - fx, g.row + g.size / 2 - fy];
      this.claim = 'ghost';
      return true;
    }
    return false;
  }

  protected override claimMove(sx: number, sy: number, wx: number, wy: number) {
    if (this.claim === 'hud') this.hud.move(sx, sy);
    else if (this.claim === 'ghost') this.dragGhost(wx, wy);
    else if (this.claim === 'tool') {
      const cell = cellAt(wx, wy);
      const from = this.stroke;
      if (!cell || !from || (cell.col === from.col && cell.row === from.row)) return;
      this.stroke = cell;
      this.actions().onToolStroke(roadLine(from, cell));
    }
  }

  protected override claimEnd(sx: number, sy: number, _wx: number, _wy: number, cancelled: boolean) {
    if (this.claim === 'hud') this.hud.end(sx, sy, cancelled);
    this.claim = null;
    this.stroke = null;
  }

  private dragGhost(wx: number, wy: number) {
    const cell = this.ghostCellFor(wx, wy);
    if (!cell) return;
    const key = `${cell.col},${cell.row}`;
    if (key === this.lastGhostCell) return;
    this.lastGhostCell = key;
    this.actions().onGhostMove(cell.col, cell.row);
  }

  /** Long press on a finished building: it comes loose and follows the finger. */
  protected override holdBegin(wx: number, wy: number): boolean {
    if (this.town.editing || this.overlay?.ghost || this.overlay?.tool || this.town.showPlots) return false;
    const hit = [...this.hits].reverse().find((h) => h.rect.contains(wx, wy));
    if (!hit || hit.plot.level < 1 || hit.plot.order) return false;
    if (!this.actions().onMoveStart(hit.plot.type)) return false;
    const fx = wx / CELL - PAD;
    const fy = wy / CELL - PAD;
    this.grab = [hit.plot.col + hit.plot.size / 2 - fx, hit.plot.row + hit.plot.size / 2 - fy];
    this.claim = 'ghost';
    this.lastGhostCell = '';
    return true;
  }
  protected override holdMove(wx: number, wy: number) {
    if (this.overlay?.ghost) this.dragGhost(wx, wy);
  }
  protected override holdEnd() {
    this.claim = null;
  }

  protected tap(x: number, y: number) {
    const cell = cellAt(x, y);
    const o = this.overlay;
    if (o?.tool) return;
    if (o?.ghost) {
      if (!cell) return;
      const lift = Math.floor((o.ghost.size - 1) / 2);
      this.actions().onGhostMove(cell.col - lift, cell.row - lift);
      return;
    }
    if (this.hud.active && this.overlay?.hud.trayOpen) return;
    if (this.town.editing) {
      if (!cell) return;
      if (this.zoom < EDIT_ZOOM - 0.000001) {
        this.focus(...cellCentre(cell.col, cell.row), EDIT_ZOOM);
        return;
      }
      this.onTapCell(cell.col, cell.row);
      return;
    }
    const fort = cell && this.town.forts.find((f) => f.col === cell.col && f.row === cell.row);
    if (fort && cell) {
      this.onTapCell(cell.col, cell.row);
      return;
    }
    // the tallest sprite in front wins, so a tap on a tower's roof picks that building
    const hit = [...this.hits].reverse().find((h) => h.rect.contains(x, y));
    if (hit) {
      this.onTapCell(hit.plot.col, hit.plot.row);
      return;
    }
    // Empty ground means nothing: it only closes whatever card is open.
    this.onClear();
  }

  // ---- labels: few by default, more when zoomed in or tapped (so nothing collides at 390 px)
  private isSelected(plot: CapitalPlot): boolean {
    const sel = this.selected && plotAt(this.town.plots, this.selected.col, this.selected.row);
    return sel === plot || (!!sel && sel.type === plot.type);
  }
  private labelsOpen(): boolean {
    return !!this.overlay?.ghost || this.zoom >= LABEL_ZOOM;
  }

  private placeSiteLabels() {
    const z = this.zoom;
    const left = this.x - this.view.width / (2 * z) + 8 / z;
    const right = this.x + this.view.width / (2 * z) - 8 / z;
    const top = this.y - this.view.height / (2 * z) + 8 / z;
    // During placement the controls cover the bottom of the map. Leave the remaining labels in the world.
    const bottom = this.y + (this.view.height / 2 - (this.ghostBounds ? 255 : 8)) / z;
    const scale = Math.min(2, 0.9 / z);
    const overlaps = Phaser.Geom.Intersects.RectangleToRectangle;
    const occupied: Phaser.Geom.Rectangle[] = this.ghostBounds ? [this.ghostBounds] : [];
    const badge = this.ghostBadge;
    if (badge) {
      const half = (badge.width * scale) / 2;
      badge.box.setScale(scale).setPosition(Phaser.Math.Clamp(badge.x, left + half, right - half), badge.y);
      occupied.push(
        new Phaser.Geom.Rectangle(badge.box.x - half, badge.y - 16 * scale, half * 2, 32 * scale),
      );
    }
    for (const { text, x, y } of this.siteLabels) {
      text.setScale(scale).setPosition(x, y);
      const bounds = text.getBounds();
      const onscreen =
        bounds.right > left && bounds.left < right && bounds.bottom > top && bounds.top < bottom;
      const dx = Phaser.Math.Clamp(bounds.x, left, Math.max(left, right - bounds.width)) - bounds.x;
      const dy = Phaser.Math.Clamp(bounds.y, top, Math.max(top, bottom - bounds.height)) - bounds.y;
      text.setPosition(x + dx, y + dy);
      bounds.setTo(bounds.x + dx - 2 / z, bounds.y + dy - 2 / z, bounds.width + 4 / z, bounds.height + 4 / z);
      const show = this.labelsOpen() && onscreen && !occupied.some((r) => overlaps(r, bounds));
      text.setVisible(show);
      if (show) occupied.push(bounds);
    }
  }
  private nameShown(plot: CapitalPlot): boolean {
    return !this.isSelected(plot) && this.zoom >= NAME_ZOOM;
  }
  private tagShown(plot: CapitalPlot): boolean {
    return this.isSelected(plot) || this.zoom >= LABEL_ZOOM;
  }

  /** A small red shield with a dot: this building stands outside the walls. */
  private outsideMark(
    x: number,
    y: number,
    keep: (o: Phaser.GameObjects.GameObject) => Phaser.GameObjects.GameObject,
  ) {
    const g = this.add.graphics().setDepth(TOP - 25);
    g.fillStyle(0x1d2733, 0.85).fillCircle(x, y, 13);
    g.fillStyle(0xd81b1b, 1).fillCircle(x, y, 10);
    g.fillStyle(0xffffff, 1)
      .fillRect(x - 1.5, y - 6, 3, 7)
      .fillCircle(x, y + 5, 1.8);
    keep(g);
  }

  refresh(data: TownData) {
    this.town = data;
    if (this.ready) this.drawTown();
  }

  /** The ghost, the glow, the tool strokes and the HUD: redrawn alone, so dragging stays smooth. */
  setOverlay(o: OverlayData) {
    this.overlay = o;
    if (!this.ready) return;
    this.drawOverlay();
  }

  /** The sandstone atlas frame for a building id, when the capital art is loaded. */
  private buildingArt(id: string) {
    for (const key of [CAPITAL_BUILDINGS, CAPITAL_PROPS]) {
      if (this.textures.exists(key) && this.textures.get(key).has(id)) {
        return { key, frame: id, image: this.textures.getFrame(key, id) };
      }
    }
    return null;
  }

  /** Same sprite in the yard, the build tray and the placement ghost. */
  private capitalLook(id: string, level: number, size: number): Look | null {
    const look = lookFor(id, level, size);
    const art = look && this.buildingArt(id);
    if (!look || !art) return look;
    const footprint = size * CELL;
    const growth = Math.min(1, 0.88 + (level - 1) * 0.032);
    const scale = growth * Math.min(footprint / art.image.width, (footprint * 1.12) / art.image.height);
    return {
      ...look,
      pieces: [{ texture: art.key, frame: art.frame, x: size / 2, y: size - 0.14, scale }],
    };
  }

  /** Trim the first visible sprite frame to its painted pixels, so every card has the same icon size. */
  private artFor(id: string): { key: string; scale: number } | null {
    const capital = this.buildingArt(id);
    const size = buildingSize(id);
    if (!size) return null;
    const piece = lookFor(id, 1, size)?.pieces[0];
    if (!piece && !capital) return null;
    const key = capital
      ? capital.key
      : piece?.building
        ? buildingTexture(this.faction, piece.building)
        : piece?.texture;
    if (!key || !this.textures.exists(key)) return null;
    const icon = capital ? `tray:${key}:${capital.frame}` : `tray:${key}`;
    if (!this.textures.exists(icon)) {
      const frame = capital ? capital.image : this.textures.getFrame(key, piece?.animated ? 0 : undefined);
      const { cutX, cutY, cutWidth, cutHeight } = frame;
      const source = this.textures.get(key).getSourceImage() as HTMLImageElement;
      const canvas = document.createElement('canvas');
      canvas.width = cutWidth;
      canvas.height = cutHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(source, cutX, cutY, cutWidth, cutHeight, 0, 0, cutWidth, cutHeight);
      const { data } = ctx.getImageData(0, 0, cutWidth, cutHeight);
      let [left, top, right, bottom] = [cutWidth, cutHeight, -1, -1];
      for (let y = 0; y < cutHeight; y++) {
        for (let x = 0; x < cutWidth; x++) {
          if ((data[(y * cutWidth + x) * 4 + 3] ?? 0) === 0) continue;
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
        }
      }
      const width = right - left + 1;
      const height = bottom - top + 1;
      if (width <= 0 || height <= 0) return null;
      const image = this.textures.createCanvas(icon, width, height);
      if (!image) return null;
      image.getContext().drawImage(canvas, left, top, width, height, 0, 0, width, height);
      image.refresh();
      // The sandstone art is smooth painting; Tiny Swords stays crisp under pixelArt.
      if (capital) image.setFilter(Phaser.Textures.FilterMode.LINEAR);
    }
    const { width, height } = this.textures.getFrame(icon);
    return { key: icon, scale: 46 / Math.max(width, height) };
  }

  /** Where the ghost stands on screen, for the coach hand. */
  private ghostScreen(): [number, number] | null {
    const g = this.overlay?.ghost;
    if (!g) return null;
    const [wx, wy] = at(g.col + g.size / 2, g.row);
    return [
      (wx - this.x) * this.zoom + this.view.width / 2,
      (wy - this.y) * this.zoom + this.view.height / 2,
    ];
  }

  toast(text: string, tone: 'good' | 'bad' | 'info' = 'good') {
    if (this.ready) this.hud.toast(text, tone);
  }

  /** Stop drawing while another screen is in front (the scene stays in memory). */
  setActive(on: boolean) {
    if (!this.game?.loop) return;
    if (on) this.game.loop.wake();
    else this.game.loop.sleep();
  }

  private drawOverlay() {
    for (const o of this.ghostObjs) o.destroy();
    this.ghostObjs = [];
    this.ghostBounds = null;
    this.ghostBadge = null;
    const o = this.overlay;
    if (!o) return;
    const keep = <T extends Phaser.GameObjects.GameObject>(obj: T): T => (this.ghostObjs.push(obj), obj);
    const gl = keep(this.add.graphics().setDepth(TOP - 80));
    if (o.ghost && o.legal) {
      for (let row = 0; row < GRID; row++) {
        for (let col = 0; col < GRID; col++) {
          const [x, y] = at(col, row);
          const go = o.legal.has(`${col},${row}`);
          gl.fillStyle(go ? 0x6fcf5a : 0xe05a4a, go ? 0.3 : 0.22).fillRect(x + 1, y + 1, CELL - 2, CELL - 2);
        }
      }
    }
    if (o.tool) {
      const g = this.grid;
      g.setVisible(true);
      for (const k of o.draft?.add ?? []) {
        const [c, r] = k.split(',').map(Number) as [number, number];
        const [x, y] = at(c, r);
        gl.fillStyle(o.tool === 'road' ? 0xd9b779 : 0xb8b0a4, 0.9).fillRect(x + 4, y + 4, CELL - 8, CELL - 8);
        gl.lineStyle(3, 0x1d2733, 0.8).strokeRect(x + 4, y + 4, CELL - 8, CELL - 8);
      }
      for (const k of o.draft?.remove ?? []) {
        const [c, r] = k.split(',').map(Number) as [number, number];
        const [x, y] = at(c, r);
        gl.fillStyle(0xe05a4a, 0.55).fillRect(x + 2, y + 2, CELL - 4, CELL - 4);
      }
    } else if (!this.town.editing) {
      this.grid.setVisible(!!o.ghost);
    }
    const p = o.ghost;
    if (p) {
      const [sx, sy] = at(p.col, p.row);
      const side = p.size * CELL;
      const bounds = new Phaser.Geom.Rectangle(sx, sy, side, side);
      this.ghostBounds = bounds;
      const color = p.ok ? 0x6fcf5a : 0xe05a4a;
      const box = keep(this.add.graphics().setDepth(TOP - 70));
      box.fillStyle(color, 0.38).fillRoundedRect(sx + 2, sy + 2, side - 4, side - 4, 8);
      box.lineStyle(4, 0x1d2733, 0.7).strokeRoundedRect(sx + 2, sy + 2, side - 4, side - 4, 8);
      box.lineStyle(3, color, 1).strokeRoundedRect(sx + 2, sy + 2, side - 4, side - 4, 8);
      if (p.route && p.ok) {
        const [ax, ay] = at(p.route.from[0], p.route.from[1]);
        const [bx, by] = at(p.route.to[0], p.route.to[1]);
        box.lineStyle(6, 0x1d2733, 0.55);
        dashed(box, ax, ay, bx, by, 16);
        box.lineStyle(3, 0xf2c14e, 1);
        dashed(box, ax, ay, bx, by, 16);
        box.fillStyle(0xf2c14e, 1).fillCircle(bx, by, 7);
      }
      const look = this.capitalLook(p.type, 1, p.size);
      for (const piece of look?.pieces ?? []) {
        const key = piece.building
          ? buildingTexture(this.faction, piece.building)
          : (piece.texture ?? 'ts:rock:1');
        const sprite = this.add
          .sprite(sx + piece.x * CELL, sy + piece.y * CELL, key, piece.frame)
          .setOrigin(0.5, piece.building || piece.frame ? 0.98 : 0.9)
          .setScale(piece.scale)
          .setAlpha(p.ok ? 0.72 : 0.45)
          .setDepth(TOP - 60);
        if (!p.ok) sprite.setTint(0xe08a80);
        Phaser.Geom.Rectangle.Union(bounds, sprite.getBounds(), bounds);
        keep(sprite);
      }
      if (p.percent !== null && p.ok) {
        const pct = kitText(this, 0, 0, `${p.percent.toLocaleString('en-US')}%`, {
          size: 26,
          bold: true,
          color: '#f2ffd0',
          align: 'center',
        });
        const width = pct.width + 24;
        const plate = this.add
          .graphics()
          .fillStyle(0x1d2733)
          .fillRoundedRect(-width / 2, -16, width, 32, 12);
        const badge = keep(
          this.add
            .container(0, 0, [plate, pct])
            .setName('ghost-percent')
            .setDepth(TOP - 24),
        );
        this.ghostBadge = { box: badge, x: sx + side / 2, y: bounds.top - 25, width };
      }
      this.lastGhostCell = `${p.col},${p.row}`;
      const key = `${p.type}:first`;
      if (!this.ghostFocused.has(key)) {
        this.ghostFocused.add(key);
        // The camera only moves when the ghost starts out of sight or under the panel. A building picked up
        // with a long press is already under the finger, so the view must stay where it is.
        const screen = this.ghostScreen();
        const seen =
          !!screen &&
          screen[0] > 40 &&
          screen[0] < this.view.width - 40 &&
          screen[1] > 120 &&
          screen[1] < this.view.height - 360;
        if (!seen && !this.reduced) this.focus(sx + side / 2, sy + side / 2 + 90, Math.max(this.zoom, 0.7));
      }
    } else {
      this.ghostFocused.clear();
    }
    this.hud.setSize(this.view.width, this.view.height);
    this.hud.render({ ...o.hud, ghostAt: this.ghostScreen() });
    this.placeSiteLabels();
    this.placeHud();
  }
  private ghostFocused = new Set<string>();

  private placeHud() {
    if (!this.hud) return;
    const { width, height } = this.view;
    this.hud.place(this.x - width / (2 * this.zoom), this.y - height / (2 * this.zoom), 1 / this.zoom);
  }

  /** Roads and the area the drawn walls enclose: ground-level paint under the buildings. */
  private drawGround(keep: (o: Phaser.GameObjects.GameObject) => Phaser.GameObjects.GameObject) {
    const g = keep(this.add.graphics().setDepth(2.5)) as Phaser.GameObjects.Graphics;
    for (const k of this.town.enclosed) {
      const [c, r] = k.split(',').map(Number) as [number, number];
      const [x, y] = at(c, r);
      g.fillStyle(0xb7d99a, 0.12).fillRect(x, y, CELL, CELL);
    }
    for (const t of this.town.roads) {
      const [x, y] = at(t.col, t.row);
      g.fillStyle(0xcaa66a, 1).fillRect(x + 6, y + 6, CELL - 12, CELL - 12);
      g.fillStyle(0xdcc08a, 1).fillRect(x + 10, y + 10, CELL - 20, CELL - 20);
      g.lineStyle(2, 0x8a6d3b, 0.7).strokeRect(x + 6, y + 6, CELL - 12, CELL - 12);
    }
  }

  setTime(now: number) {
    this.now = now;
    this.timeAt = performance.now();
  }

  focusPlot(plot: CapitalPlot) {
    if (!this.ready) return;
    const [x, y] = at(plot.col + plot.size / 2, plot.row + plot.size / 2);
    this.focus(x, y + 70 / this.closeZoom(), this.closeZoom());
  }

  /** "Fix it": pulse a ring on the weak spot and zoom the camera onto it. Null clears it. */
  pendingFocus: CapitalCell | null = null;
  private pulse: Phaser.GameObjects.Graphics | null = null;
  setFocus(cell: CapitalCell | null) {
    this.pulse?.destroy();
    this.pulse = null;
    if (!cell || !this.ready) return;
    const [x, y] = cellCentre(cell.col, cell.row);
    const g = this.add.graphics().setDepth(TOP);
    g.lineStyle(4, 0xd81b1b, 1).strokeCircle(x, y, 34);
    g.lineStyle(2, 0xfff6dc, 1).strokeCircle(x, y, 44);
    this.tweens.add({ targets: g, alpha: 0.25, duration: 650, yoyo: true, repeat: -1 });
    this.pulse = g;
    this.focus(x, y, EDIT_ZOOM);
  }

  protected override zoomed() {
    const selected = this.selected && plotAt(this.town.plots, this.selected.col, this.selected.row);
    void selected;
    for (const { text, plot } of this.labels) {
      text.setScale(Math.min(2, 0.9 / this.zoom));
      text.setVisible(this.nameShown(plot));
    }
    for (const { text, plot } of this.tagLabels) {
      text.setScale(Math.min(2, 0.9 / this.zoom));
      text.setVisible(this.tagShown(plot));
    }
    this.placeSiteLabels();
    for (const b of this.bubbles.values()) b.setScale(Math.min(2, 0.9 / this.zoom));
    this.placeHud();
  }

  protected override animate(time: number) {
    if (this.ready) this.showBuildMoment();
    const dt = Math.min(50, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    const now = this.now + Math.max(0, performance.now() - this.timeAt);
    for (const p of this.progress) {
      const done = constructionProgress(p.start, p.end, now);
      p.ring.clear();
      p.ring.fillStyle(0x1d2733, 0.8).fillCircle(p.cx, p.cy, 24);
      p.ring.lineStyle(7, 0x4a3b2a, 1).strokeCircle(p.cx, p.cy, 17);
      p.ring.lineStyle(7, 0xf2c14e, 1);
      p.ring.beginPath();
      p.ring.arc(p.cx, p.cy, 17, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(0.02, done));
      p.ring.strokePath();
      const left = formatDuration(Math.max(0, p.end - now));
      if (left !== p.shown) {
        p.shown = left;
        setKitText(p.text, left);
      }
      p.text.setScale(Math.min(2, 0.9 / this.zoom));
    }
    for (const [key, b] of this.bubbles) {
      const a = this.actors.get(key);
      if (!a) continue;
      b.setPosition(a.sprite.x + 4, a.sprite.y - 66);
      b.setVisible(a.sprite.visible);
    }
    if (this.reduced) return;
    if (this.town.people?.festival && !this.town.editing && time > this.nextConfetti) {
      this.nextConfetti = time + 700;
      const [fx, fy] = folkSpot(Math.floor(Math.random() * 20), Math.random());
      const [x, y] = at(fx, fy);
      const palette = [0xd81b1b, 0xf2c14e, 0x2e86de, 0x3fae49];
      if (this.inView(x, y, 60))
        this.sparks(x, y - 30, TOP - 60, palette[Math.floor(Math.random() * 4)] ?? 0xf2c14e);
    }
    this.updateActors(dt);
    const t = time / 1000;
    this.bobbers.forEach((b, i) => b.setY(b.y + Math.sin(t * 3 + i) * 0.18));
    for (const s of this.smoke) {
      if (time < s.next) continue;
      s.next = time + 2600 + Math.random() * 2200;
      if (!this.inView(s.x, s.y, 80)) continue;
      const puff = this.add
        .sprite(s.x, s.y, fxKey('dust2'))
        .setScale(0.5)
        .setAlpha(0.8)
        .setDepth(TOP - 70)
        .setTint(0xdadada);
      if (s.dark) puff.setTint(0x2c2a28).setScale(0.7);
      puff.play(fxKey('dust2'));
      this.tweens.add({
        targets: puff,
        y: s.y - 34,
        x: s.x + 8,
        alpha: 0,
        duration: 1100,
        onComplete: () => puff.destroy(),
      });
    }
    for (const b of this.builds) {
      if (time < b.next) continue;
      b.next = time + 1500 + Math.random() * 900;
      if (!this.inView(b.x, b.y, 80)) continue;
      const puff = this.add
        .sprite(b.x + (Math.random() - 0.5) * 70, b.y - Math.random() * 28, fxKey('dust1'))
        .setScale(0.8)
        .setDepth(TOP - 70);
      puff.play(fxKey('dust1'));
      puff.once('animationcomplete', () => puff.destroy());
    }
  }
}

export interface CapitalGridHandle {
  zoomBy: (factor: number) => void;
  focusPlot: (plot: CapitalPlot) => void;
  toast: (text: string, tone?: 'good' | 'bad' | 'info') => void;
  setActive: (on: boolean) => void;
}

export function CapitalGrid({
  data,
  overlay,
  actions,
  selected,
  now,
  onTap,
  onClear,
  onDrawn,
  focus,
  handle,
  moment,
}: {
  focus?: CapitalCell | null;
  data: TownData;
  overlay: OverlayData;
  actions: TownActions;
  selected: CapitalCell | null;
  now: number;
  onTap: (col: number, row: number) => void;
  onClear: () => void;
  onDrawn?: () => void;
  handle: RefObject<CapitalGridHandle | null>;
  moment: BuildMoment | null;
}) {
  const scene = useRef<TownScene>(null);
  const tap = useRef(onTap);
  tap.current = onTap;
  const clear = useRef(onClear);
  clear.current = onClear;
  const act = useRef(actions);
  act.current = actions;
  const overlayNow = useRef(overlay);
  overlayNow.current = overlay;
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;
  useEffect(() => {
    handle.current = {
      zoomBy: (f) => {
        if (scene.current?.ready) scene.current.zoomBy(f);
      },
      focusPlot: (plot) => scene.current?.focusPlot(plot),
      toast: (text, tone) => scene.current?.toast(text, tone),
      setActive: (on) => scene.current?.setActive(on),
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  useEffect(() => {
    scene.current?.refresh(data);
  }, [data]);
  useEffect(() => {
    scene.current?.setOverlay(overlay);
  }, [overlay]);
  useEffect(() => {
    scene.current?.setSelected(selected);
  }, [selected]);
  useEffect(() => {
    scene.current?.setTime(now);
  }, [now]);
  useEffect(() => {
    scene.current?.setMoment(moment);
  }, [moment]);
  const focusKey = focus ? `${focus.col},${focus.row}` : '';
  useEffect(() => {
    if (scene.current) scene.current.pendingFocus = focus ?? null;
    scene.current?.setFocus(focus ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey]);
  return (
    <AtlasCanvas
      pixelArt
      sceneRef={scene}
      label="لوحة العاصمة والتحصينات"
      makeScene={(host, dpr) => {
        const instance = new TownScene(
          host,
          dpr,
          data,
          () => act.current,
          'blue',
          (c, r) => tap.current(c, r),
          () => clear.current(),
        );
        instance.onDrawn = () => drawn.current?.();
        instance.setOverlay(overlayNow.current);
        instance.setSelected(selected);
        instance.setTime(now);
        instance.setMoment(moment);
        return instance;
      }}
    />
  );
}
