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
  PLACED_BUILDINGS,
  UNITS,
  type Deposit,
  type DepositKind,
  type Mood,
} from '@mamalik/shared';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import type { MapMoment } from '../ui/moments.ts';
import { COLORS, kitText, Patch, prepareKit } from '../ui/kit/index.ts';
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
import { constructionProgress, plotAt, type CapitalPlot } from './layout.ts';
import { drawGhostGround, drawSite, dashed } from './siteArt.ts';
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
  /** A production building being placed: ghost, expected output and route. */
  placing: PlacingDraw | null;
  /** The people: how many walk about and how they feel (M5 step 4). */
  people: PeopleDraw | null;
}

export interface PeopleDraw {
  mood: Mood;
  population: number;
  festival: boolean;
}

/** The placement preview the screen worked out with the rules in `shared`. */
export interface PlacingDraw {
  type: string;
  col: number;
  row: number;
  size: number;
  ok: boolean;
  percent: number;
  /** Why the output is what it is, one short Arabic line each. */
  lines: readonly string[];
  /** Why it cannot be placed here, or null. */
  error: string | null;
  route: { from: readonly [number, number]; to: readonly [number, number] } | null;
  /** Cost and time line. */
  cost: string;
  canAct: boolean;
}

export interface TownActions {
  onBuild: (type: string) => void;
  onRepair: (type: string) => void;
  onPlaceConfirm: () => void;
  onPlaceCancel: () => void;
  onTrain: (type: string) => void;
  onGarrison: () => void;
  onDesign: () => void;
  /** Tap the keep or the square: taxes, rations, festival. */
  onPeople: () => void;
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
  private ringLayer: Phaser.GameObjects.Container | null = null;
  private ringAt: Point = [0, 0];
  private ringZoom = 0;
  private ringButtons: {
    x: number;
    y: number;
    r: number;
    run: () => void;
    down: Phaser.GameObjects.Image;
    up: Phaser.GameObjects.Image;
  }[] = [];
  private ringBox: { x: number; y: number; w: number; h: number } | null = null;
  private actors = new Map<string, Actor>();
  private hits: { plot: CapitalPlot; rect: Phaser.Geom.Rectangle }[] = [];
  private labels: { text: Phaser.GameObjects.Text; plot: CapitalPlot }[] = [];
  private siteLabels: Phaser.GameObjects.Text[] = [];
  /** Output / outside-the-walls tags: shown for the selected building, or when zoomed in. */
  private tagLabels: { text: Phaser.GameObjects.Text; plot: CapitalPlot }[] = [];
  private bubbles = new Map<string, Phaser.GameObjects.Container>();
  private bubbleMood: Mood | null = null;
  private nextConfetti = 0;
  private placingKey = '';
  private progress: { bar: Phaser.GameObjects.Rectangle; start: number; end: number }[] = [];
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
      if (kind < 0.55) put(`ts:tree:${1 + (i % 4)}`, x, y + 60, 0.7, 0.85);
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
        .sprite(x, y, key)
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
    for (const [type, def] of Object.entries(PLACED_BUILDINGS)) if (!worked.has(type)) open.add(def.deposit);
    const site = drawSite(
      this,
      { deposits: this.town.deposits, covered, open, editing, reduced: this.reduced },
      iconKey(ICON.hammer),
    );
    for (const o of site.objs) keep(o);
    this.bobbers.push(...site.bobbers);
    this.siteLabels = site.labels;
    for (const l of site.labels) l.setScale(Math.min(2, 0.9 / this.zoom)).setVisible(this.labelsOpen());
    this.drawGhost(keep);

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
      const dim = editing ? 0.45 : 1;
      let look: Look | null = lookFor(plot.type, level, plot.size);
      const ghost = !look && order?.status === 'in_progress';
      if (ghost) look = lookFor(plot.type, 1, plot.size);
      const rect = new Phaser.Geom.Rectangle(slot.x, slot.y, slot.width, slot.height);

      if (!look) {
        this.emptyPlot(plot, slot, dim, keep);
        this.hits.push({ plot, rect });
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
              oy: 0.9,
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
        const y = slot.bottom + 30;
        keep(this.add.rectangle(slot.centerX, y, 62, 8, 0x1d2733).setDepth(TOP - 29));
        const bar = this.add
          .rectangle(slot.centerX - 28, y, 56, 4, 0xf2c14e)
          .setOrigin(0, 0.5)
          .setDepth(TOP - 28);
        this.progress.push({ bar, start: order.startedAt, end: order.completesAt });
        keep(bar);
      }
    }
    this.retire('build:', building);

    this.drawForts(forts, editing, keep, pawns);
    this.levels = nextLevels;
    this.reconcileSoldiers();
    this.reconcileFolk();
    this.hideActors(editing);
    this.zoomed();
    this.drawHighlight();
    this.rebuildRing();
    this.first = false;
  }

  /** The ghost of a building being placed: footprint, building art at half strength and the route line. */
  private drawGhost(keep: (o: Phaser.GameObjects.GameObject) => Phaser.GameObjects.GameObject) {
    const p = this.town.placing;
    if (!p) return;
    keep(drawGhostGround(this, p));
    const [sx, sy] = at(p.col, p.row);
    const look = lookFor(p.type, 1, p.size);
    for (const piece of look?.pieces ?? []) {
      const x = sx + piece.x * CELL;
      const y = sy + piece.y * CELL;
      const key = piece.building
        ? buildingTexture(this.faction, piece.building)
        : (piece.texture ?? 'ts:rock:1');
      const sprite = this.add
        .sprite(x, y, key)
        .setOrigin(0.5, piece.building ? 1 : 0.9)
        .setScale(piece.scale)
        .setAlpha(p.ok ? 0.7 : 0.45)
        .setDepth(TOP - 60);
      if (!p.ok) sprite.setTint(0xe08a80);
      keep(sprite);
    }
    const pct = kitText(this, sx + (p.size * CELL) / 2, sy - 10, `${p.percent.toLocaleString('en-US')}%`, {
      size: 26,
      bold: true,
      color: p.ok ? '#f2ffd0' : '#ffd6d0',
      stroke: '#1d2733',
      align: 'center',
    }).setDepth(TOP - 25);
    pct.setScale(Math.min(2, 0.9 / this.zoom));
    this.siteLabels.push(pct);
    keep(pct);
    const key = `${p.type}:${p.col},${p.row}`;
    if (key !== this.placingKey) {
      this.placingKey = key;
      if (!this.reduced)
        this.focus(sx + (p.size * CELL) / 2, sy + (p.size * CELL) / 2 + 70, Math.max(this.zoom, 0.7));
    }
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
    this.rebuildRing();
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

  private clearRing() {
    this.ringLayer?.destroy();
    this.ringLayer = null;
    this.ringButtons = [];
    this.ringBox = null;
  }

  /**
   * The ring: round kit buttons arc over the selected plot and a paper card hangs under it. It is drawn at
   * a fixed size on screen (scaled by 1 / zoom) and hit-tested by hand because the scene has no Phaser input.
   */
  private rebuildRing() {
    this.clearRing();
    if (this.town.placing) {
      this.placingRing(this.town.placing);
      return;
    }
    this.placingKey = '';
    const sel = this.selected;
    const { editing, quiet, plans } = this.town;
    const plot = sel && !editing && !quiet ? plotAt(this.town.plots, sel.col, sel.row) : undefined;
    if (!plot || !isBuildingId(plot.type)) return;
    const plan = plans[plot.type];
    const [cx, cy] = at(plot.col + plot.size / 2, plot.row + plot.size / 2);
    this.ringAt = [cx, cy];
    this.ringZoom = this.zoom;
    const half = Math.min(120, (plot.size * CELL * this.zoom) / 2);
    const layer = this.add
      .container(cx, cy)
      .setDepth(TOP)
      .setScale(1 / this.zoom);
    this.ringLayer = layer;

    // card under the plot
    const w = 232;
    const h = 78;
    const top = half + 16;
    layer.add(new Patch(this, 'paper', -w / 2, top, w, h, 0.5));
    const level = plot.level;
    const title = BUILDINGS[plot.type].nameAr + (level ? ` · ${level.toLocaleString('en-US')}` : '');
    layer.add(kitText(this, 0, top + 20, title, { size: 18, bold: true, align: 'center', width: w - 30 }));
    const repair = plan?.repair ?? null;
    const line = repair
      ? repair.busy
        ? 'بيتصلّح دلوقتي…'
        : `صلّح · ${repair.cost}`
      : plot.order?.status === 'in_progress'
        ? 'بيتبني دلوقتي…'
        : plot.order?.status === 'queued'
          ? 'في طابور البناء'
          : (plan?.note ?? plan?.cost ?? '');
    layer.add(
      kitText(this, 0, top + 44, line, {
        size: 14,
        color: (repair?.note ?? (!repair && plan?.note)) ? COLORS.bad : COLORS.inkSoft,
        align: 'center',
        width: w - 30,
      }),
    );
    if (repair && !repair.busy) {
      layer.add(
        kitText(this, 0, top + 62, repair.note ?? `⏱ ${repair.time} · ${DAMAGE.nameAr[repair.level] ?? ''}`, {
          size: 13,
          color: COLORS.inkSoft,
          align: 'center',
        }),
      );
    } else if (plan && !repair && !plot.order && plan.time && !plan.note) {
      layer.add(
        kitText(this, 0, top + 62, `⏱ ${plan.time}`, { size: 13, color: COLORS.inkSoft, align: 'center' }),
      );
    }
    this.ringBox = { x: -w / 2, y: top, w, h };

    // buttons in an arc over the plot
    const a = this.actions();
    const items: { icon: string; color: 'blue' | 'red'; run: () => void; on: boolean }[] = [];
    if (repair) {
      items.push({
        icon: iconKey(ICON.hammer),
        color: 'blue',
        on: repair.canAct && !repair.busy && !this.town.busy,
        run: () => a.onRepair(plot.type),
      });
    } else if (plan && !plot.order) {
      items.push({
        icon: iconKey(ICON.hammer),
        color: 'blue',
        on: plan.canAct && !this.town.busy,
        run: () => a.onBuild(plot.type),
      });
    }
    if (plan?.train) {
      const train = plan.train;
      items.push({
        icon: iconKey(ICON.sword),
        color: 'blue',
        on: train.canAct && !this.town.busy,
        run: () => a.onTrain(plot.type),
      });
      layer.add(
        kitText(this, 0, top + 62, train.note ?? `تدريب ${train.label} — ${train.cost}`, {
          size: 12,
          color: train.note ? COLORS.bad : COLORS.inkSoft,
          align: 'center',
          width: w - 24,
        }),
      );
    }
    if (plot.type === 'castle') {
      items.push({ icon: iconKey(ICON.gold), color: 'blue', on: true, run: a.onPeople });
      items.push({ icon: iconKey(ICON.shield), color: 'blue', on: true, run: a.onGarrison });
      items.push({ icon: iconKey(ICON.sword), color: 'red', on: true, run: a.onDesign });
    }
    items.push({ icon: iconKey(ICON.close), color: 'red', on: true, run: () => this.onClear() });
    const gap = 70;
    const baseY = -half - 40;
    items.forEach((it, i) => {
      const x = (i - (items.length - 1) / 2) * gap;
      const y = baseY + Math.abs(i - (items.length - 1) / 2) * 9;
      const up = this.add.image(x, y, `ts:ui:round${it.color === 'red' ? 'Red' : 'Blue'}`).setScale(0.5);
      const down = this.add
        .image(x, y, `ts:ui:round${it.color === 'red' ? 'Red' : 'Blue'}Pressed`)
        .setScale(0.5)
        .setVisible(false);
      const pic = this.add.image(x, y - 2, it.icon).setScale(0.5);
      if (!it.on) {
        up.setAlpha(0.5);
        pic.setAlpha(0.5);
      }
      layer.add([up, down, pic]);
      this.ringButtons.push({ x, y, r: 34, run: it.on ? it.run : () => undefined, up, down });
    });
  }

  /** The ring while placing: a card with the expected output and why, and confirm / cancel buttons. */
  private placingRing(p: PlacingDraw) {
    const [cx, cy] = at(p.col + p.size / 2, p.row + p.size / 2);
    this.ringAt = [cx, cy];
    this.ringZoom = this.zoom;
    const half = Math.min(120, (p.size * CELL * this.zoom) / 2);
    const layer = this.add
      .container(cx, cy)
      .setDepth(TOP)
      .setScale(1 / this.zoom);
    this.ringLayer = layer;
    const w = 264;
    const lines = p.error ? [p.error] : [...p.lines];
    const h = 64 + lines.length * 20;
    const top = half + 16;
    layer.add(new Patch(this, 'paper', -w / 2, top, w, h, 0.5));
    const title =
      BUILDINGS[p.type as 'castle'].nameAr + (p.ok ? ` · إنتاج ${p.percent.toLocaleString('en-US')}%` : '');
    layer.add(kitText(this, 0, top + 20, title, { size: 18, bold: true, align: 'center', width: w - 30 }));
    lines.forEach((line, i) =>
      layer.add(
        kitText(this, 0, top + 44 + i * 20, line, {
          size: 13,
          color: p.error ? COLORS.bad : COLORS.inkSoft,
          align: 'center',
          width: w - 24,
        }),
      ),
    );
    layer.add(
      kitText(this, 0, top + 46 + lines.length * 20, p.cost, {
        size: 13,
        color: COLORS.inkSoft,
        align: 'center',
        width: w - 24,
      }),
    );
    this.ringBox = { x: -w / 2, y: top, w, h };
    const a = this.actions();
    const items = [
      {
        icon: iconKey(ICON.hammer),
        color: 'blue' as const,
        on: p.ok && p.canAct && !this.town.busy,
        run: a.onPlaceConfirm,
      },
      { icon: iconKey(ICON.close), color: 'red' as const, on: true, run: a.onPlaceCancel },
    ];
    const gap = 76;
    const baseY = -half - 40;
    items.forEach((it, i) => {
      const x = (i - (items.length - 1) / 2) * gap;
      const color = it.color === 'red' ? 'Red' : 'Blue';
      const up = this.add.image(x, baseY, `ts:ui:round${color}`).setScale(0.5);
      const down = this.add.image(x, baseY, `ts:ui:round${color}Pressed`).setScale(0.5).setVisible(false);
      const pic = this.add.image(x, baseY - 2, it.icon).setScale(0.5);
      if (!it.on) {
        up.setAlpha(0.5);
        pic.setAlpha(0.5);
      }
      layer.add([up, down, pic]);
      this.ringButtons.push({ x, y: baseY, r: 34, run: it.on ? it.run : () => undefined, up, down });
    });
  }

  private tapRing(wx: number, wy: number): boolean {
    if (!this.ringLayer) return false;
    const dx = (wx - this.ringAt[0]) * this.zoom;
    const dy = (wy - this.ringAt[1]) * this.zoom;
    for (const b of this.ringButtons) {
      if (Math.hypot(dx - b.x, dy - b.y) > b.r) continue;
      b.up.setVisible(false);
      b.down.setVisible(true);
      this.time.delayedCall(110, () => {
        b.up.setVisible(true);
        b.down.setVisible(false);
        b.run();
      });
      return true;
    }
    const box = this.ringBox;
    return !!box && dx >= box.x && dx <= box.x + box.w && dy >= box.y && dy <= box.y + box.h;
  }

  // ------------------------------------------------------------------ input

  protected tap(x: number, y: number) {
    if (this.tapRing(x, y)) return;
    const cell = cellAt(x, y);
    if (this.town.placing) {
      if (cell) this.onTapCell(cell.col, cell.row);
      return;
    }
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
    const px = x / CELL - PAD;
    const py = y / CELL - PAD;
    if (px >= PLAZA.left && px <= PLAZA.right && py >= PLAZA.top && py <= PLAZA.bottom + 0.4) {
      this.actions().onPeople();
      return;
    }
    if (cell) this.onTapCell(cell.col, cell.row);
    else this.onClear();
  }

  // ---- labels: few by default, more when zoomed in or tapped (so nothing collides at 390 px)
  private isSelected(plot: CapitalPlot): boolean {
    const sel = this.selected && plotAt(this.town.plots, this.selected.col, this.selected.row);
    return sel === plot || (!!sel && sel.type === plot.type);
  }
  private labelsOpen(): boolean {
    return !!this.town.placing || this.zoom >= LABEL_ZOOM;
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
    for (const t of this.siteLabels) t.setScale(Math.min(2, 0.9 / this.zoom)).setVisible(this.labelsOpen());
    for (const b of this.bubbles.values()) b.setScale(Math.min(2, 0.9 / this.zoom));
    if (this.ringLayer) {
      this.ringLayer.setScale(1 / this.zoom);
      if (Math.abs(this.zoom / this.ringZoom - 1) > 0.18) this.rebuildRing();
    }
  }

  protected override animate(time: number) {
    if (this.ready) this.showBuildMoment();
    const dt = Math.min(50, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    const now = this.now + Math.max(0, performance.now() - this.timeAt);
    for (const { bar, start, end } of this.progress) bar.setScale(constructionProgress(start, end, now), 1);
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
}

export function CapitalGrid({
  data,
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
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;
  useEffect(() => {
    handle.current = {
      zoomBy: (f) => {
        if (scene.current?.ready) scene.current.zoomBy(f);
      },
      focusPlot: (plot) => scene.current?.focusPlot(plot),
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  useEffect(() => {
    scene.current?.refresh(data);
  }, [data]);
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
        instance.setSelected(selected);
        instance.setTime(now);
        instance.setMoment(moment);
        return instance;
      }}
    />
  );
}
