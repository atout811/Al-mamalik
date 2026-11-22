import { mapDrawRadius, MAP_SCALING, marchLegHours, REGION_DEFENCE } from '@mamalik/shared';
import { useEffect, useRef, type RefObject } from 'react';
import Phaser from 'phaser';
import { formatDuration } from '../format.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { AtlasScene } from '../ui/AtlasScene.ts';
import type { MapMoment } from '../ui/moments.ts';
import { clamp01, pigment as p } from '../ui/sceneArt.ts';
import {
  FACTION_HEX,
  T_FOAM,
  T_SHADOW,
  T_WATER,
  buildingTexture,
  fxKey,
  loadTsAssets,
  registerTsAnimations,
  tilesetTexture,
  unitAnim,
  unitTexture,
  type Faction,
  type TsBuilding,
} from '../ui/tsAssets.ts';
import {
  buildGeometry,
  inset,
  marchFraction,
  type AtlasMap,
  type MapGeometry,
  type March,
  type Point,
} from './mapStyle.ts';
import {
  CELL,
  WORLD,
  buildGrid,
  factionMap,
  cloudsFor,
  decorFor,
  groundTile,
  isShore,
  roadSegments,
} from './worldGround.ts';
import {
  BORDER,
  DECOR,
  FOG_TINT,
  KINGDOM_FILL,
  LABEL,
  ROAD,
  TERRAIN_TINT,
  tierFor,
  type ZoomTier,
} from './mapTheme.ts';
import { SitesLayer } from './sitesLayer.ts';
import { hitsSprite, mapTap, type ArmyHit } from './mapTap.ts';
import { producedResource, type LiveLayer, type RoutePreview } from './mapLive.ts';
import { isRareRegion, type ResourceId } from '@mamalik/shared';
import { RegionPins } from './RegionPins.ts';
import { mapLabel, labelRect, labelScale } from './mapLabel.ts';
import {
  labelShown,
  nearMine,
  rectsTouch,
  type LabelKind,
  type PinKind,
  type PinRect,
  type ReportPin,
} from './regionStatus.ts';

const GREEN = 0x4f8a3c;
const WATER_BG = 0x4a9aa0;
/** Sprites are drawn from the pack's 64 px grid at half size so one tile is a 32-unit cell. */
const S = 0.5;
const depthAt = (y: number) => 100 + y;
const TOP = 2000;

/** Pack sprite that stands for what a region produces. */
const PRODUCES: Record<ResourceId, { key: string; scale: number }> = {
  food: { key: 'ts:meat', scale: 0.62 },
  wood: { key: 'ts:woodpile', scale: 0.62 },
  stone: { key: 'ts:rock:3', scale: 0.62 },
  iron: { key: 'ts:tool:3', scale: 0.62 },
  gold: { key: 'ts:gold', scale: 0.42 },
  horses: { key: 'ts:sheep:idle', scale: 0.4 },
};

/** What the screen gives the map: the live layer and the drag-to-march hooks. */
export interface MapOps {
  live: LiveLayer;
  /** Can an army be picked up in this region? */
  canPick: (regionId: string) => boolean;
  route: (from: string, to: string) => RoutePreview | null;
  onDrag: (drag: { from: string; to: string | null; preview: RoutePreview | null } | null) => void;
  onDrop: (from: string, to: string) => void;
  /** A world resource site was tapped (M5 step 5). */
  onSite: (regionId: string, siteKey: string) => void;
  onArmy: (army: ArmyHit) => void;
  onCollect: (regionId: string) => void;
  onReport: (regionId: string) => void;
}

/** Multiply two 0xRRGGBB tints. */
function multiplyTint(a: number, b: number) {
  const ch = (shift: number) => Math.round((((a >> shift) & 255) * ((b >> shift) & 255)) / 255);
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** A road segment pulled in from both centres so it never runs through a castle. */
function trimmed(a: Point, b: Point, gap: number): [Point, Point] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (len <= gap * 2.2) return [a, b];
  const k = gap / len;
  return [
    [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k],
    [b[0] - (b[0] - a[0]) * k, b[1] - (b[1] - a[1]) * k],
  ];
}

interface Label {
  id: string;
  text: Phaser.GameObjects.Text;
  x: number;
  y: number;
  kind: LabelKind;
  near: boolean;
  priority: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Column {
  march: March;
  segments: { from: Point; to: Point; end: number; length: number }[];
  total: number;
  walkers: Phaser.GameObjects.Sprite[];
  eta: Phaser.GameObjects.Text;
  path: Phaser.GameObjects.Graphics;
  nextLabel: number;
}

const WALKER_OFFSETS: readonly Point[] = [
  [0, 0],
  [-11, 6],
  [11, 7],
];

class MapScene extends AtlasScene {
  private atlas: AtlasMap;
  private readonly world: number;
  private geo: MapGeometry;
  private select!: Phaser.GameObjects.Graphics;
  private labels: Label[] = [];
  private plateBounds: PinRect[] = [];
  private decor: Phaser.GameObjects.GameObject[] = [];
  private kingdomLayer: Phaser.GameObjects.Graphics | null = null;
  private kingdomLabels: { text: Phaser.GameObjects.Text }[] = [];
  private garrisonBadges: {
    centre: Point;
    fortified: boolean;
    label: Phaser.GameObjects.Text;
    shield: Phaser.GameObjects.Graphics;
  }[] = [];
  private guards: { sprite: Phaser.GameObjects.Sprite; regionId: string }[] = [];
  private litRoads!: Phaser.GameObjects.Graphics;
  private tier: ZoomTier = 'region';
  private columns: Column[] = [];
  private objects: Phaser.GameObjects.GameObject[] = [];
  private clouds: { sprite: Phaser.GameObjects.Image; x: number; y: number; phase: number }[] = [];
  private selected: string | null = null;
  private lastZoom = 0;
  private intro = true;
  private factions = new Map<string, Faction>();
  private liveObjects: Phaser.GameObjects.GameObject[] = [];
  private liveText: { text: Phaser.GameObjects.Text; size: number }[] = [];
  private dragLayer!: Phaser.GameObjects.Graphics;
  private dragLabel!: Phaser.GameObjects.Text;
  private dragFrom: string | null = null;
  private dragTo: string | null = null;
  private dragFinger: [number, number] = [0, 0];
  private dragRoute: RoutePreview | null = null;
  private moment: MapMoment | null = null;
  private momentMarker: Phaser.GameObjects.Container | null = null;
  private shownMoment: string | null = null;
  private readonly launchTimes = new Map<string, number>();
  private settlementCarts: {
    cart: Phaser.GameObjects.Graphics;
    claim: AtlasMap['settlements'][number];
    from: Point;
    to: Point;
  }[] = [];
  private ownerBorders = new Map<string, Phaser.GameObjects.Graphics>();
  private borderGrowth: { regionId: string; scale: number } | null = null;
  private pins: { regionId: string; count: number }[] = [];
  private pinObjects: { regionId: string; object: Phaser.GameObjects.Container }[] = [];
  private regionPins: RegionPins | null = null;
  private statusPins = new Map<string, PinKind[]>();
  private reportPins: ReportPin[] = [];
  private spotObjects: Phaser.GameObjects.Graphics[] = [];
  private questTarget: string | null = null;
  private questRing: Phaser.GameObjects.Graphics | null = null;
  private sites: SitesLayer | null = null;
  /** Called once, on the first frame after the ground is baked and the camera is on the capital. */
  onDrawn: (() => void) | null = null;

  constructor(
    host: HTMLDivElement,
    dpr: number,
    atlas: AtlasMap,
    private readNow: () => number,
    private onSelect: (id: string | null) => void,
    private ops: () => MapOps,
  ) {
    const wedges = atlas.season?.mapWedges;
    const world = WORLD * (wedges ? mapDrawRadius(wedges) : 1);
    super(host, dpr, world, world, world * 1.015, world * 1.04);
    this.world = world;
    this.atlas = atlas;
    this.geo = buildGeometry(atlas.regions, this.world);
  }

  preload() {
    // Only the colours this season shows (mine, the other owners, black for bandits): fewer files, faster first paint.
    const factions = [...new Set<Faction>([...factionMap(this.atlas).values(), 'blue', 'black'])];
    loadTsAssets(this, {
      groups: ['buildings', 'units', 'terrain', 'fx'],
      factions,
      units: ['warrior', 'pawn'],
      tilesets: [1],
    });
  }

  protected paint() {
    registerTsAnimations(this);
    this.cameras.main.setBackgroundColor(WATER_BG);
    this.add
      .tileSprite(this.world / 2, this.world / 2, this.world * 2, this.world * 2, T_WATER)
      .setTileScale(S, S)
      .setDepth(0);
    this.litRoads = this.add.graphics().setDepth(5);
    this.select = this.add.graphics().setDepth(TOP);
    this.dragLayer = this.add.graphics().setDepth(TOP + 100);
    this.dragLabel = mapLabel(this, 0, 0, '')
      .setDepth(TOP + 200)
      .setVisible(false);
    this.draw();
    this.drawPins();
    this.drawStatus();
    this.drawQuestRing();
  }

  refresh(atlas: AtlasMap) {
    if (atlas === this.atlas) {
      if (this.ready) this.drawLive();
      return;
    }
    this.atlas = atlas;
    this.geo = buildGeometry(atlas.regions, this.world);
    if (this.ready) {
      this.draw();
      this.drawPins();
      this.drawStatus();
    }
  }

  setSelected(id: string | null) {
    this.selected = id;
    if (!this.ready) return;
    this.drawSelection();
    this.updateLabels();
  }

  flyTo(id: string) {
    const centre = this.geo.centres[this.atlas.regions.findIndex((region) => region.id === id)];
    if (this.ready && centre) this.focus(centre[0], centre[1] + 18, this.closeZoom());
  }

  /** Slide the map (zoom kept) so the region sits in the top part, clear of the bottom sheet that opens for it. */
  lift(id: string) {
    const centre = this.geo.centres[this.regionIndex(id)];
    if (!this.ready || !centre) return;
    const zoom = this.zoom;
    this.focus(centre[0], centre[1] + (this.view.height * 0.24) / zoom, zoom);
  }

  setMoment(moment: MapMoment | null) {
    this.moment = moment;
  }

  /** Status badges and report banners (design review D2, C6); drawn by their own layer. */
  setStatus(status: Map<string, PinKind[]>, reports: ReportPin[]) {
    this.statusPins = status;
    this.reportPins = reports;
    if (this.ready) this.drawStatus();
  }

  private drawStatus() {
    this.regionPins ??= new RegionPins(
      this,
      (id) => this.geo.centres[this.regionIndex(id)],
      () => this.reduced,
    );
    this.regionPins.set(this.statusPins, this.reportPins);
    // Plates and pins find their places together.
    if (this.labels.length > 0) this.updateLabels();
  }

  /** Crates over regions with finished work to collect (design review B3). */
  setPins(pins: { regionId: string; count: number }[]) {
    this.pins = pins;
    if (this.ready) {
      this.drawPins();
      this.updateLabels();
    }
  }

  private drawPins() {
    for (const { object } of this.pinObjects) {
      this.tweens.killTweensOf(object);
      object.destroy();
    }
    this.pinObjects = [];
    for (const pin of this.pins) {
      const centre = this.geo.centres[this.regionIndex(pin.regionId)];
      if (!centre) continue;
      const [x, y] = centre;
      const g = this.add.graphics();
      g.fillStyle(p.ink, 0.3).fillEllipse(0, 20, 30, 9);
      g.fillStyle(p.gold, 1).fillCircle(0, 0, 17);
      g.lineStyle(3, p.umber, 1).strokeCircle(0, 0, 17);
      g.fillStyle(p.sun, 1).fillCircle(-5, -6, 4);
      const mark = mapLabel(this, 0, 1, pin.count > 1 ? String(pin.count) : '✓')
        .setPadding(1, 0)
        .setBackgroundColor('transparent');
      const pinObject = this.add.container(x, y - 34, [g, mark]).setDepth(TOP + 12);
      this.pinObjects.push({ regionId: pin.regionId, object: pinObject });
      if (!this.reduced)
        this.tweens.add({
          targets: pinObject,
          alpha: { from: 1, to: 0.8 },
          duration: 640,
          yoyo: true,
          repeat: -1,
          ease: 'Sine.easeInOut',
        });
    }
  }

  /** Numbers that float up out of a region when its crate is collected. */
  flyOut(regionId: string, lines: string[]) {
    const centre = this.geo.centres[this.regionIndex(regionId)];
    if (!this.ready || !centre) return;
    const [x, y] = centre;
    this.sparks(x, y - 10, TOP + 14, p.sun);
    lines.forEach((line, i) => {
      const t = mapLabel(this, x, y - (30 + i * 30) / this.zoom, line)
        .setScale(labelScale(17, this.zoom))
        .setOrigin(0.5)
        .setDepth(TOP + 15)
        .setAlpha(0);
      this.tweens.add({
        targets: t,
        alpha: { from: 0, to: 1 },
        duration: 180,
        delay: i * 200,
        onComplete: () => {
          this.tweens.add({
            targets: t,
            y: this.reduced ? t.y : t.y - 56,
            alpha: 0,
            duration: 1300,
            ease: 'Cubic.easeOut',
            onComplete: () => t.destroy(),
          });
        },
      });
    });
  }

  /** A pulsing gold ring on a region: where a "today's move" or a quest step points (design review B4). */
  spotlight(regionId: string) {
    const centre = this.geo.centres[this.regionIndex(regionId)];
    if (!this.ready || !centre) return;
    for (const g of this.spotObjects) {
      this.tweens.killTweensOf(g);
      g.destroy();
    }
    this.spotObjects = [];
    const ring = this.spotlightRing(centre);
    this.spotObjects.push(ring);
    this.tweens.add({
      targets: ring,
      alpha: { from: 1, to: 0.25 },
      duration: this.reduced ? 1400 : 480,
      yoyo: true,
      repeat: this.reduced ? 0 : 5,
      onComplete: () => {
        ring.destroy();
        this.spotObjects = this.spotObjects.filter((g) => g !== ring);
      },
    });
  }

  setQuestTarget(id: string | null) {
    if (id === this.questTarget) return;
    this.questTarget = id;
    if (this.ready) this.drawQuestRing();
  }

  private spotlightRing([x, y]: readonly [number, number]) {
    const ring = this.add.graphics().setDepth(TOP + 11);
    ring.lineStyle(7, p.umber, 0.8).strokeEllipse(x, y + 26, 96, 50);
    ring.lineStyle(4, p.sun, 1).strokeEllipse(x, y + 26, 96, 50);
    return ring;
  }

  private drawQuestRing() {
    if (this.questRing) {
      this.tweens.killTweensOf(this.questRing);
      this.questRing.destroy();
      this.questRing = null;
    }
    const centre = this.questTarget && this.geo.centres[this.regionIndex(this.questTarget)];
    if (!centre) return;
    this.questRing = this.spotlightRing(centre);
    if (!this.reduced)
      this.tweens.add({
        targets: this.questRing,
        alpha: { from: 1, to: 0.55 },
        duration: 640,
        yoyo: true,
        repeat: -1,
      });
  }

  protected override motionChanged() {
    if (!this.reduced || !this.momentMarker) return;
    this.tweens.killTweensOf(this.momentMarker);
    this.momentMarker.setY(0).setAlpha(1);
  }

  private showMoment(time: number) {
    const moment = this.moment;
    if ((moment?.id ?? null) === this.shownMoment) return;
    const growth = moment?.kind === 'settle' || (moment?.kind === 'battle' && moment.banditCapture);
    if (growth && !this.ownerBorders.has(moment.regionId)) return; // The map refresh can follow the kingdom reply.
    this.shownMoment = moment?.id ?? null;
    if (this.momentMarker) {
      this.tweens.killTweensOf(this.momentMarker);
      this.momentMarker.destroy();
      this.momentMarker = null;
    }
    if (!moment) return;
    const centre = this.geo.centres[this.regionIndex(moment.regionId)];
    if (!centre) return;
    const [x, y] = centre;
    this.focus(x, y + 18, this.closeZoom());
    const loss = moment.kind === 'battle' && !moment.won;
    const kingdomColour = FACTION_HEX[this.factions.get(this.atlas.myKingdomId) ?? 'blue'];
    const color = growth ? kingdomColour : loss ? 0xe57a69 : moment.kind === 'march' ? 0x81cafa : p.sun;
    const ink = this.add.graphics();
    ink.fillStyle(color, 0.15).fillEllipse(x, y + 29, 83, 43);
    ink.lineStyle(3, color, 0.95).strokeEllipse(x, y + 29, 83, 43);
    const marker = this.add.container(0, 0, [ink]).setDepth(TOP + 9);
    this.momentMarker = marker;
    if (growth && !this.reduced) this.growBorder(moment.regionId);
    if (growth || (moment.kind === 'battle' && moment.tookRegion)) {
      const flag = this.add.graphics();
      const fx = x + 33;
      const fy = y - 35;
      this.paintFlag(flag, fx, fy, kingdomColour, 1);
      marker.add(flag);
      if (growth && !this.reduced) {
        flag.setY(-60).setAlpha(0);
        this.tweens.add({ targets: flag, y: 0, alpha: 1, delay: 160, duration: 500, ease: 'Back.easeOut' });
      }
    }
    if (moment.kind === 'march') {
      this.launchTimes.set(moment.armyId, time);
      const next = this.geo.centres[this.regionIndex(moment.nextRegionId)];
      if (next) {
        const dir = new Phaser.Math.Vector2(next[0] - x, next[1] - y).normalize();
        const fromX = x + dir.x * 28;
        const fromY = y + dir.y * 28;
        const endX = x + dir.x * 65;
        const endY = y + dir.y * 65;
        ink
          .lineStyle(5, color)
          .lineBetween(fromX, fromY, endX, endY)
          .lineBetween(endX, endY, endX - dir.x * 16 - dir.y * 9, endY - dir.y * 16 + dir.x * 9)
          .lineBetween(endX, endY, endX - dir.x * 16 + dir.y * 9, endY - dir.y * 16 - dir.x * 9);
      }
    }
    this.sparks(x, y + 12, TOP + 10, color, moment.kind === 'battle');
    if (!this.reduced) {
      marker.setY(moment.kind === 'battle' && moment.tookRegion ? 45 : 12).setAlpha(0);
      this.tweens.add({ targets: marker, y: 0, alpha: 1, duration: 540, ease: 'Cubic.easeOut' });
    }
  }

  private growBorder(regionId: string) {
    const growth = { regionId, scale: 0.18 };
    this.borderGrowth = growth;
    this.ownerBorders.get(regionId)?.setScale(growth.scale);
    this.tweens.add({
      targets: growth,
      scale: 1,
      duration: 800,
      ease: 'Cubic.easeOut',
      onUpdate: () => this.ownerBorders.get(regionId)?.setScale(growth.scale),
      onComplete: () => {
        this.ownerBorders.get(regionId)?.setScale(1);
        if (this.borderGrowth === growth) this.borderGrowth = null;
      },
    });
  }

  private paintFlag(g: Phaser.GameObjects.Graphics, x: number, y: number, colour: number, scale: number) {
    g.fillStyle(p.ink).fillRect(x - 2 * scale, y, 5 * scale, 62 * scale);
    g.fillStyle(p.sun)
      .fillCircle(x, y, 4 * scale)
      .fillRect(x - scale, y, 2 * scale, 60 * scale);
    g.fillTriangle(x, y + scale, x + 43 * scale, y + 17 * scale, x, y + 34 * scale);
    g.fillStyle(colour).fillTriangle(
      x + 3 * scale,
      y + 5 * scale,
      x + 34 * scale,
      y + 17 * scale,
      x + 3 * scale,
      y + 29 * scale,
    );
  }

  protected tap(x: number, y: number) {
    const ops = this.ops();
    const index = this.geo.regionAt(x, y);
    const regionId = index === null ? null : (this.atlas.regions[index]?.id ?? null);
    const target = mapTap(
      tierFor(this.zoom),
      this.armyAt(x, y),
      regionId,
      () => this.sites?.hit(x, y) ?? null,
    );
    if (target.kind === 'army') return ops.onArmy(target.army);
    const ready = this.pinObjects.find(
      ({ object }) => Math.hypot(x - object.x, y - object.y) <= 17 * object.scaleX,
    );
    if (ready) return ops.onCollect(ready.regionId);
    if (target.kind === 'site') return ops.onSite(target.site.regionId, target.site.key);
    const report = this.regionPins?.reportAt(x, y);
    if (report) return ops.onReport(report);
    this.onSelect(target.regionId);
  }

  private armyAt(x: number, y: number): ArmyHit | null {
    if (
      this.columns.some(
        ({ march, walkers }) =>
          march.ownerKingdomId === this.atlas.myKingdomId &&
          walkers.some((sprite) => hitsSprite(sprite, x, y)),
      )
    )
      return { marching: true };
    const guard = this.guards.find(
      ({ sprite, regionId }) => this.ops().canPick(regionId) && hitsSprite(sprite, x, y),
    );
    return guard ? { regionId: guard.regionId } : null;
  }

  /** A pack sprite placed on the map and registered for clean-up on the next redraw. */
  private put(
    list: Phaser.GameObjects.GameObject[],
    key: string,
    x: number,
    y: number,
    o: {
      scale?: number;
      oy?: number;
      flip?: boolean;
      play?: string | Phaser.Types.Animations.PlayAnimationConfig;
      alpha?: number;
      tint?: number;
      depth?: number;
      frame?: number;
    } = {},
  ) {
    const sprite = this.add
      .sprite(x, y, key, o.frame ?? 0)
      .setOrigin(0.5, o.oy ?? 0.88)
      .setScale((o.scale ?? 1) * S)
      .setFlipX(o.flip ?? false)
      .setDepth(o.depth ?? depthAt(y))
      .setAlpha(o.alpha ?? 1);
    if (o.tint !== undefined) sprite.setTint(o.tint);
    const animKey = typeof o.play === 'string' ? o.play : o.play?.key;
    if (o.play && typeof animKey === 'string' && this.anims.exists(animKey)) {
      sprite.play(o.play);
      if (!this.reduced && typeof o.play === 'string') sprite.anims.setProgress(Math.random());
    }
    list.push(sprite);
    return sprite;
  }

  private building(
    list: Phaser.GameObjects.GameObject[],
    faction: Faction,
    name: TsBuilding,
    x: number,
    y: number,
    scale: number,
    look: { alpha: number; tint?: number },
  ) {
    const opts = { alpha: look.alpha, ...(look.tint === undefined ? {} : { tint: look.tint }) };
    this.put(list, T_SHADOW, x, y + 2, {
      scale: scale * 1.1,
      oy: 0.55,
      alpha: 0.55 * look.alpha,
      depth: depthAt(y) - 1,
    });
    return this.put(list, buildingTexture(faction, name), x, y, { scale, ...opts });
  }

  private draw() {
    for (const o of this.objects) o.destroy();
    this.objects = [];
    this.labels = [];
    this.decor = [];
    this.kingdomLabels = [];
    this.kingdomLayer = null;
    this.columns = [];
    this.clouds = [];
    this.factions = factionMap(this.atlas);
    const grid = buildGrid(this.atlas, this.geo, this.world);
    const roads = roadSegments(this.atlas, this.geo);
    const list = this.objects;

    // --- ground: baked once at the pack's native 64 px per tile, shown at half size.
    if (this.textures.exists('atlas-ground')) this.textures.remove('atlas-ground');
    const side = grid.cols * 64;
    const dt = this.textures.addDynamicTexture('atlas-ground', side, side);
    const fogTint = (x: number, y: number) => {
      const i = this.geo.regionAt(x, y);
      const region = i === null ? undefined : this.atlas.regions[i];
      const kind = region?.fog.kind ?? 'visible';
      const terrain = region?.detail?.terrain;
      const base = terrain ? TERRAIN_TINT[terrain] : 0xffffff;
      return kind === 'visible' ? base : multiplyTint(base, FOG_TINT[kind]);
    };
    if (dt) {
      for (let r = 0; r < grid.rows; r++) {
        for (let c = 0; c < grid.cols; c++) {
          const tile = groundTile(grid, c, r);
          if (!tile) continue;
          dt.stamp(tilesetTexture(1), tile[1] * 9 + tile[0], c * 64, r * 64, {
            originX: 0,
            originY: 0,
            tint: fogTint(c * CELL + CELL / 2, r * CELL + CELL / 2),
          });
        }
      }
      dt.render();
      list.push(this.add.image(0, 0, 'atlas-ground').setOrigin(0).setScale(S).setDepth(2));
    }
    // Foam breathes along every shore.
    for (let r = 0; r < grid.rows; r++) {
      for (let c = 0; c < grid.cols; c++) {
        if (!isShore(grid, c, r)) continue;
        this.put(list, T_FOAM, c * CELL + CELL / 2, r * CELL + CELL / 2, {
          oy: 0.5,
          depth: 1,
          play: T_FOAM,
        });
      }
    }

    // --- roads (faint, under the borders), then borders and ownership tint
    const road = this.add.graphics().setDepth(2.5);
    list.push(road);
    for (const [a, b] of roads) {
      const [from, to] = trimmed(a, b, ROAD.gap);
      road
        .lineStyle(ROAD.faint.width, ROAD.faint.colour, ROAD.faint.alpha)
        .lineBetween(from[0], from[1], to[0], to[1]);
    }
    const borders = this.add.graphics().setDepth(3);
    list.push(borders);
    this.ownerBorders.clear();
    const kingdom = this.add
      .graphics()
      .setDepth(3.1)
      .setVisible(this.tier === 'kingdom');
    this.kingdomLayer = kingdom;
    list.push(kingdom);
    const kingdoms = new Map<string, { x: number; y: number; n: number; name: string }>();
    this.atlas.regions.forEach((region, i) => {
      const cell = this.geo.cells[i];
      const centre = this.geo.centres[i];
      if (!cell || cell.length < 3 || !centre) return;
      const unseen = region.fog.kind === 'unseen';
      const pts = cell.map(([x, y]) => new Phaser.Math.Vector2(x, y));
      borders
        .lineStyle(BORDER.seam.width, BORDER.seam.colour, unseen ? 0 : BORDER.seam.alpha)
        .strokePoints(pts, true, true);
      if (unseen) return;
      const faded = region.fog.kind === 'last-seen' ? 0.55 : 1;
      const rimOf = (k: number) => inset(cell, centre, k).map(([x, y]) => new Phaser.Math.Vector2(x, y));
      const owner = region.detail?.ownerKingdomId;
      if (!owner) {
        const bandits = (region.detail?.banditTroops ?? 0) > 0;
        const style = bandits ? BORDER.bandit : BORDER.neutral;
        if (bandits)
          borders
            .fillStyle(BORDER.bandit.fill, BORDER.bandit.fillAlpha * faded)
            .fillPoints(rimOf(BORDER.rim), true, true);
        borders
          .lineStyle(style.width, style.colour, style.alpha * faded)
          .strokePoints(rimOf(BORDER.rim), true, true);
        return;
      }
      const colour = FACTION_HEX[this.factions.get(owner) ?? 'blue'];
      const border = this.add.graphics({ x: centre[0], y: centre[1] }).setDepth(3);
      if (this.borderGrowth?.regionId === region.id) border.setScale(this.borderGrowth.scale);
      list.push(border);
      this.ownerBorders.set(region.id, border);
      const localRim = (k: number) => rimOf(k).map((v) => v.subtract(new Phaser.Math.Vector2(...centre)));
      border.fillStyle(colour, BORDER.fill * faded).fillPoints(localRim(BORDER.rim), true, true);
      for (const band of BORDER.bands)
        border
          .lineStyle(band.width, colour, band.alpha * faded)
          .strokePoints(localRim(band.inset), true, true);
      border
        .lineStyle(BORDER.width + 3, BORDER.shadow, BORDER.shadowAlpha * faded)
        .strokePoints(localRim(BORDER.rim), true, true);
      border.lineStyle(BORDER.width, colour, faded).strokePoints(localRim(BORDER.rim), true, true);
      if (owner === this.atlas.myKingdomId)
        border.lineStyle(2, BORDER.mineHighlight, faded).strokePoints(localRim(0.915), true, true);
      kingdom.fillStyle(colour, KINGDOM_FILL.alpha * faded).fillPoints(pts, true, true);
      const sum = kingdoms.get(owner) ?? { x: 0, y: 0, n: 0, name: region.detail?.ownerName ?? '' };
      sum.x += centre[0];
      sum.y += centre[1];
      sum.n += 1;
      kingdoms.set(owner, sum);
    });
    for (const sum of kingdoms.values()) {
      if (!sum.name) continue;
      const text = mapLabel(this, sum.x / sum.n, sum.y / sum.n, sum.name)
        .setDepth(TOP + 4)
        .setVisible(this.tier === 'kingdom');
      this.kingdomLabels.push({ text });
      list.push(text);
    }

    // --- what stands in each region
    const index = new Map<string, number>();
    this.atlas.regions.forEach((r, i) => index.set(r.id, i));
    const near = nearMine(
      this.atlas.regions.map((r) => ({ id: r.id, ownerKingdomId: r.detail?.ownerKingdomId ?? null })),
      this.atlas.edges,
      this.atlas.myKingdomId,
    );
    this.atlas.regions.forEach((r, i) => {
      const centre = this.geo.centres[i];
      const cell = this.geo.cells[i];
      if (!centre || !cell) return;
      const [x, y] = centre;
      const d = r.detail;
      if (!d) {
        for (const c of cloudsFor(r.id, cell, centre)) {
          const sprite = this.add
            .image(c.x, c.y, c.key)
            .setScale(0.3)
            .setAlpha(0.93)
            .setDepth(TOP - 10 + c.y / 1000);
          this.clouds.push({ sprite, x: c.x, y: c.y, phase: c.x * 0.013 });
          list.push(sprite);
        }
        return;
      }
      const old = r.fog.kind === 'last-seen';
      const look = { alpha: old ? 0.8 : 1, ...(old ? { tint: 0xc4cbd2 } : {}) };
      const decorList: Phaser.GameObjects.GameObject[] = [];
      for (const dc of decorFor(r.id, d.terrain, cell, centre, grid, roads)) {
        const frameless = dc.kind === 'rock' || dc.kind === 'goldstone' || dc.kind === 'stump';
        this.put(decorList, dc.key, dc.x, dc.y, {
          scale:
            dc.kind === 'tree'
              ? DECOR.scale.tree
              : dc.kind === 'goldstone'
                ? 0.5
                : dc.kind === 'rock'
                  ? 1
                  : DECOR.scale.bush,
          ...look,
          ...(frameless ? {} : { play: dc.key }),
          oy: dc.kind === 'tree' || dc.kind === 'stump' ? 0.85 : 0.7,
        });
      }
      for (const o of decorList) (o as Phaser.GameObjects.Sprite).setVisible(this.tier === 'detail');
      list.push(...decorList);
      this.decor.push(...decorList);
      const owned = d.ownerKingdomId !== null;
      const faction = owned ? (this.factions.get(d.ownerKingdomId ?? '') ?? 'blue') : 'black';
      const isCitadel = d.terrain === 'great_citadel';
      const level = r.fog.kind === 'visible' ? (d.fortLevel ?? 0) : 0;
      if (owned && !d.isCapital && level > 0) {
        const { moatLevel, stoneLevel } = REGION_DEFENCE.fort;
        const ring = this.add
          .graphics()
          .setDepth(depthAt(y + 1))
          .setName(`region-fort:${r.id}`);
        const scale = isCitadel ? 1.65 : 1;
        if (level >= moatLevel) ring.lineStyle(7, 0x326f83).strokeEllipse(x, y + 12, 78 * scale, 49 * scale);
        ring.lineStyle(8, 0x382c20).strokeEllipse(x, y + 12, 62 * scale, 36 * scale);
        ring
          .lineStyle(5, level >= stoneLevel ? 0xd4c9ac : 0xd0a16a)
          .strokeEllipse(x, y + 12, 62 * scale, 36 * scale);
        list.push(ring);
      }
      if (d.isCapital || isCitadel) {
        const citadelScale =
          (this.atlas.season?.startPlayers ?? 0) > MAP_SCALING.citadelSpriteScaleThreshold
            ? MAP_SCALING.citadelSpriteScaleOver12
            : 1;
        this.building(list, faction, 'castle', x, y + 18, isCitadel ? 0.72 * citadelScale : 0.55, look);
      } else if (owned) {
        this.building(list, faction, 'tower', x, y + 16, 0.55, look);
        this.building(list, faction, 'house1', x - 30, y + 22, 0.42, look);
      } else if (d.banditTroops > 0) {
        // Bandit camp: a black hut, a fire and two guards.
        this.building(list, 'black', 'house2', x + 8, y + 12, 0.45, look);
        this.put(list, fxKey('fire2'), x - 14, y + 18, {
          scale: 0.7,
          oy: 0.8,
          play: fxKey('fire2'),
          ...look,
        });
        for (const [k, [dx, dy]] of (
          [
            [-30, 26],
            [20, 30],
          ] as const
        ).entries()) {
          this.put(list, unitTexture('black', 'warrior', 'idle'), x + dx, y + dy, {
            scale: 0.55,
            flip: k === 1,
            play: unitAnim('black', 'warrior', 'idle'),
            oy: 0.7,
            ...look,
          });
        }
      }
      const resource = d.isCapital
        ? null
        : producedResource({ terrain: d.terrain, hasIron: this.hasIron.get(r.id) ?? false });
      if (resource && !(d.sites && d.sites.length > 0)) {
        const icon = PRODUCES[resource];
        this.put(list, icon.key, x + 30, y + 14, {
          scale: icon.scale,
          oy: 0.6,
          ...look,
          ...(resource === 'horses' ? { play: 'ts:sheep:idle' } : {}),
        });
      }
      if (
        r.fog.kind === 'visible' &&
        (isCitadel || isRareRegion({ terrain: d.terrain, hasIron: this.hasIron.get(r.id) ?? false })) &&
        !d.isCapital
      ) {
        this.put(list, 'ts:goldglow', x + 30, y + 8, {
          scale: 1,
          oy: 0.5,
          alpha: 0.95,
          play: 'ts:goldglow',
          depth: depthAt(y + 14) - 1,
        });
      }
      const important = d.isCapital || isCitadel;
      const labelY = y + (important ? 34 : 38);
      const kind: LabelKind = !d.ownerKingdomId
        ? 'neutral'
        : d.ownerKingdomId === this.atlas.myKingdomId
          ? 'mine'
          : 'enemy';
      const label = mapLabel(this, x, labelY, d.name).setDepth(TOP + 5);
      this.labels.push({
        id: r.id,
        text: label,
        x,
        y: labelY,
        kind,
        near: near.has(r.id),
        priority: isCitadel ? 4 : d.isCapital ? 3 : d.ownerKingdomId ? 2 : 1,
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
      });
      list.push(label);
    });
    this.labels.sort((a, b) => b.priority - a.priority);

    // --- marching columns: real soldiers walking the road
    for (const march of this.atlas.marches.slice(0, 12)) {
      const segments: Column['segments'] = [];
      const path = this.add.graphics().setDepth(6);
      list.push(path);
      const faction = this.factions.get(march.ownerKingdomId) ?? 'blue';
      let total = 0;
      for (let i = 1; i < march.path.length; i++) {
        const start = this.geo.centres[index.get(march.path[i - 1] ?? '') ?? -1];
        const to = this.geo.centres[index.get(march.path[i] ?? '') ?? -1];
        if (!start || !to) continue;
        const startFraction = i === 1 ? (march.startFraction ?? 0) : 0;
        const from: typeof start = [
          start[0] + (to[0] - start[0]) * startFraction,
          start[1] + (to[1] - start[1]) * startFraction,
        ];
        const terrain = this.atlas.regions[index.get(march.path[i] ?? '') ?? -1]?.detail?.terrain;
        const edge = this.atlas.edges.find(
          (e) =>
            (e.a === march.path[i - 1] && e.b === march.path[i]) ||
            (e.b === march.path[i - 1] && e.a === march.path[i]),
        );
        const length = (1 - startFraction) * marchLegHours(terrain ?? 'plains', edge?.crossesRiver ?? false);
        if (length <= 0) continue;
        total += length;
        segments.push({ from, to, length, end: total });
        path.lineStyle(5, 0x2a1d14, 0.55).lineBetween(from[0], from[1], to[0], to[1]);
        path.lineStyle(2.6, FACTION_HEX[faction], 1).lineBetween(from[0], from[1], to[0], to[1]);
      }
      if (!segments.length) continue;
      const count = !march.troops ? 3 : march.troops < 15 ? 1 : march.troops < 50 ? 2 : 3;
      const walkers = WALKER_OFFSETS.slice(0, count).map(() => {
        const s = this.add
          .sprite(0, 0, unitTexture(faction, 'warrior', 'run'))
          .setOrigin(0.5, 0.7)
          .setScale(S);
        s.play(unitAnim(faction, 'warrior', 'run'));
        list.push(s);
        return s;
      });
      const eta = mapLabel(this, 0, 0, '').setDepth(TOP + 7);
      this.columns.push({ march, segments, total, walkers, eta, path, nextLabel: 0 });
      list.push(eta);
    }
    this.drawSelection();
    this.drawLive();
    this.updateLabels();
    this.animate(0);
  }

  protected override zoomed() {
    this.sites?.setZoom(this.zoom, tierFor(this.zoom));
    if (Math.abs(this.lastZoom - this.zoom) > 0.012) this.updateLabels();
  }

  private updateLabels() {
    this.lastZoom = this.zoom;
    const tier = tierFor(this.zoom);
    this.tier = tier;
    for (const o of this.decor) (o as Phaser.GameObjects.Sprite).setVisible(tier === 'detail');
    this.kingdomLayer?.setVisible(tier === 'kingdom');
    for (const { text } of this.kingdomLabels) text.setVisible(false);
    for (const { text, size } of this.liveText) text.setScale(labelScale(size, this.zoom)).setVisible(false);
    this.sites?.setZoom(this.zoom, tier);
    const occupied: PinRect[] = this.pinObjects.map(({ object: pin }) => {
      pin.setScale(labelScale(14, this.zoom));
      const radius = 20 * pin.scaleX;
      return { left: pin.x - radius, right: pin.x + radius, top: pin.y - radius, bottom: pin.y + radius };
    });
    const place = (text: Phaser.GameObjects.Text) => {
      const box = labelRect(text);
      const visible = !occupied.some((other) => rectsTouch(box, other));
      text.setVisible(visible);
      if (visible) occupied.push(box);
      return visible;
    };
    // Reserve a slot for the troop shield before the name plates look for a free anchor.
    for (const {
      centre: [x, y],
      fortified,
      label,
      shield,
    } of this.garrisonBadges) {
      label.setScale(labelScale(15, this.zoom)).setVisible(false);
      if (tier !== 'kingdom' || fortified) {
        const dx = Math.max(34, 19 / this.zoom);
        for (const [ox, oy] of [
          [dx, 10],
          [-dx, 10],
          [dx, 28],
          [-dx, 28],
        ] as const) {
          label.setPosition(x + ox, y + oy);
          if (place(label)) break;
        }
      }
      shield.setPosition(label.x, label.y).setScale(label.scaleX).setVisible(label.visible);
    }
    const labels = [...this.labels].sort(
      (a, b) =>
        Number(b.priority >= 3) - Number(a.priority >= 3) ||
        Number(b.id === this.selected) - Number(a.id === this.selected) ||
        Number(b.kind === 'mine') - Number(a.kind === 'mine') ||
        b.priority - a.priority,
    );
    for (const label of labels) {
      const selected = label.id === this.selected;
      const size =
        label.kind === 'mine'
          ? LABEL.sizes.mine
          : selected || label.priority >= 3
            ? LABEL.sizes.important
            : LABEL.sizes.normal;
      label.text.setScale(labelScale(size, this.zoom)).setVisible(false);
      const visibility = { kind: label.kind, selected, tier, near: label.near };
      if (!labelShown(visibility)) continue;
      const region = this.regionIndex(label.id);
      for (const offset of [0, -24, -48, 24, 48]) {
        label.text.setY(label.y + offset / this.zoom);
        if (!labelShown({ ...visibility, ownsAnchor: this.geo.regionAt(label.x, label.text.y) === region }))
          continue;
        if (place(label.text)) break;
      }
      Object.assign(label, labelRect(label.text));
    }
    // Fit pins around the names, then place the other map annotations.
    if (this.regionPins) {
      this.regionPins.plateOf = (id) => {
        const l = this.labels.find((x) => x.id === id);
        return l && l.text.visible
          ? { left: l.left, right: l.right, top: l.top, bottom: l.bottom }
          : undefined;
      };
      occupied.push(...this.regionPins.setZoom(this.zoom, occupied));
    }
    if (tier === 'kingdom') {
      for (const { text } of this.kingdomLabels) {
        text.setScale(labelScale(KINGDOM_FILL.labelSize, this.zoom));
        place(text);
      }
    }
    for (const { text } of this.liveText) place(text);
    this.plateBounds = occupied;
  }

  private regionIndex(id: string) {
    return this.atlas.regions.findIndex((region) => region.id === id);
  }

  private hasIron = new Map<string, boolean>();
  setIron(map: Map<string, boolean>) {
    this.hasIron = map;
  }

  /** The layer that changes with game state: garrisons, sieges, fights, supply lines, incoming warnings. */
  private drawLive() {
    for (const o of this.liveObjects) o.destroy();
    this.liveObjects = [];
    this.liveText = [];
    const { live } = this.ops();
    const mine = this.atlas.myKingdomId;
    const list = this.liveObjects;
    this.drawSettlements(list);
    const text = (x: number, y: number, value: string, size: number, depth: number) => {
      const t = mapLabel(this, x, y, value).setDepth(depth);
      list.push(t);
      this.liveText.push({ text: t, size });
      return t;
    };

    // Supply lines: green while a region is joined to the capital through my land, red when cut.
    const lines = this.add.graphics().setDepth(2.6);
    list.push(lines);
    this.garrisonBadges = [];
    this.guards = [];
    for (const { a, b } of this.atlas.edges) {
      const ia = this.regionIndex(a);
      const ib = this.regionIndex(b);
      const ra = this.atlas.regions[ia]?.detail;
      const rb = this.atlas.regions[ib]?.detail;
      const ca = this.geo.centres[ia];
      const cb = this.geo.centres[ib];
      if (!ra || !rb || !ca || !cb) continue;
      if (ra.ownerKingdomId !== mine || rb.ownerKingdomId !== mine) continue;
      const ok = live.supplied.has(a) && live.supplied.has(b);
      const style = ok ? ROAD.supplyOk : ROAD.supplyCut;
      const [from, to] = trimmed(ca, cb, ROAD.gap);
      lines.lineStyle(style.width, style.colour, style.alpha).lineBetween(from[0], from[1], to[0], to[1]);
    }

    this.atlas.regions.forEach((region, i) => {
      const centre = this.geo.centres[i];
      const d = region.detail;
      if (!centre || !d || region.fog.kind === 'unseen') return;
      const [x, y] = centre;
      if (live.bountyRegions?.has(region.id)) text(x - 30, y - 40, '🎯', 20, TOP + 8);
      if (d.ownerKingdomId === mine) {
        const troops = live.garrison.get(region.id) ?? 0;
        const guards = Math.min(3, Math.ceil(troops / 30));
        const faction = this.factions.get(mine) ?? 'blue';
        for (let k = 0; k < guards; k++) {
          const sprite = this.put(
            list,
            unitTexture(faction, 'warrior', 'idle'),
            x - 16 + k * 16,
            y + 40 + (k % 2) * 5,
            {
              scale: 0.5,
              oy: 0.7,
              play: unitAnim(faction, 'warrior', 'idle'),
            },
          );
          this.guards.push({ sprite, regionId: region.id });
        }
        if (troops > 0) {
          const label = mapLabel(this, x, y, String(troops))
            .setBackgroundColor('transparent')
            .setDepth(TOP + 6);
          const w = Math.max(25, label.width);
          const outline = [
            new Phaser.Math.Vector2(-w / 2, -12),
            new Phaser.Math.Vector2(w / 2, -12),
            new Phaser.Math.Vector2(w / 2, 4),
            new Phaser.Math.Vector2(0, 15),
            new Phaser.Math.Vector2(-w / 2, 4),
          ];
          const shield = this.add
            .graphics()
            .setDepth(TOP + 5)
            .setName(`region-garrison:${region.id}`);
          shield
            .fillStyle(0x24405c)
            .fillPoints(outline, true)
            .lineStyle(2, 0xf0c36d)
            .strokePoints(outline, true);
          list.push(shield, label);
          this.garrisonBadges.push({ centre, fortified: !!d.fortLevel, label, shield });
        }
      }
      const defender = d.ownerKingdomId ? (this.factions.get(d.ownerKingdomId) ?? 'blue') : 'black';
      if (live.sieged.has(region.id) || region.conflict === 'siege') {
        // The pack has no tents: besiegers camp around the walls and the keep burns.
        const attacker: Faction = defender === 'red' ? 'blue' : 'red';
        for (let k = 0; k < 4; k++) {
          const a = (k / 4) * Math.PI * 2 + 0.6;
          const tx = x + Math.cos(a) * 54;
          const ty = y + 12 + Math.sin(a) * 34;
          this.put(list, fxKey('fire1'), tx + 9, ty + 4, { scale: 0.55, oy: 0.8, play: fxKey('fire1') });
          this.put(list, unitTexture(attacker, 'warrior', 'idle'), tx - 6, ty, {
            scale: 0.5,
            oy: 0.7,
            flip: Math.cos(a) > 0,
            play: unitAnim(attacker, 'warrior', 'idle'),
          });
        }
        this.put(list, fxKey('fire3'), x + 6, y - 10, {
          scale: 0.8,
          oy: 0.8,
          play: fxKey('fire3'),
          depth: depthAt(y + 30),
        });
      }
      const fight = live.battles.get(d.name);
      if (region.conflict === 'contested' || fight) {
        const tint = fight === 'won' ? 0xcfe8b0 : fight === 'lost' ? 0xf0b0a8 : 0xffffff;
        const home: Faction = d.ownerKingdomId ? defender : 'blue';
        this.put(list, unitTexture(home, 'warrior', 'attack'), x - 20, y + 30, {
          scale: 0.55,
          oy: 0.7,
          play: { key: unitAnim(home, 'warrior', 'attack'), repeat: -1, repeatDelay: 250 },
        });
        this.put(list, unitTexture('black', 'warrior', 'attack'), x + 20, y + 30, {
          scale: 0.55,
          oy: 0.7,
          flip: true,
          play: { key: unitAnim('black', 'warrior', 'attack2'), repeat: -1, repeatDelay: 450 },
        });
        this.put(list, fxKey('dust2'), x, y + 28, {
          scale: 0.9,
          oy: 0.6,
          tint,
          play: { key: fxKey('dust2'), repeat: -1, repeatDelay: 500 },
          depth: depthAt(y + 40),
        });
      }
      for (const inc of live.incoming) {
        if (inc.targetRegionId === region.id) text(x + 30, y - 40, '⚠', 20, TOP + 8);
      }
    });
    this.drawSites();
    this.updateLabels();
  }

  private drawSettlements(objects: Phaser.GameObjects.GameObject[]) {
    this.settlementCarts = [];
    const flags = new Map<string, number>();
    for (const claim of this.atlas.settlements) {
      const index = this.regionIndex(claim.regionId);
      const to = this.geo.centres[index];
      const cell = this.geo.cells[index];
      if (!to || !cell || this.atlas.regions[index]?.detail?.ownerKingdomId) continue;
      const colour = FACTION_HEX[this.factions.get(claim.kingdomId) ?? 'blue'];
      const count = flags.get(claim.regionId) ?? 0;
      flags.set(claim.regionId, count + 1);
      const flag = this.add.graphics().setDepth(TOP + 7);
      this.paintFlag(flag, to[0] - 12 + count * 21, to[1] - 41, colour, 0.66);
      const rim = inset(cell, to, Math.max(0.65, BORDER.rim - count * 0.055));
      for (const [i, a] of rim.entries()) {
        const b = rim[(i + 1) % rim.length];
        if (!b) continue;
        const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 3; d < length; d += 12) {
          const x = a[0] + ((b[0] - a[0]) * d) / length;
          const y = a[1] + ((b[1] - a[1]) * d) / length;
          flag.fillStyle(p.ink, 0.86).fillCircle(x, y, 3.8);
          flag.fillStyle(colour).fillCircle(x, y, 2.75);
        }
      }
      objects.push(flag);
      const from = this.geo.centres[this.regionIndex(claim.originRegionId)];
      if (claim.status !== 'walking' || !from || !this.atlas.visible.has(claim.originRegionId)) continue;
      const cart = this.add
        .graphics()
        .setDepth(TOP + 8)
        .setVisible(false);
      cart.fillStyle(p.ink, 0.4).fillEllipse(0, 8, 36, 10);
      cart.fillStyle(p.umber).fillRoundedRect(-15, -9, 29, 14, 3).fillRect(11, -2, 11, 3);
      cart.fillStyle(0xd9a86a).fillRect(-12, -8, 23, 7);
      cart.fillStyle(colour).fillRoundedRect(-12, -17, 23, 10, 4);
      for (const x of [-10, 9]) {
        cart.fillStyle(p.ink).fillCircle(x, 6, 6);
        cart.fillStyle(p.gold).fillCircle(x, 6, 3);
      }
      objects.push(cart);
      this.settlementCarts.push({ cart, claim, from, to });
    }
  }

  /** World resource sites (M5 step 5): one layer, rebuilt with the live layer. */
  private drawSites() {
    this.sites ??= new SitesLayer(this, () => this.reduced);
    const mine = this.atlas.myKingdomId;
    const regions = this.atlas.regions.flatMap((region, i) => {
      const d = region.detail;
      const centre = this.geo.centres[i];
      const cell = this.geo.cells[i];
      if (!d?.sites?.length || !centre || region.fog.kind !== 'visible') return [];
      const spread = cell?.length
        ? cell.reduce((sum, [x, y]) => sum + Math.hypot(x - centre[0], y - centre[1]), 0) / cell.length
        : 70;
      return [
        {
          id: region.id,
          x: centre[0],
          y: centre[1],
          r: Math.max(34, Math.min(80, spread * 0.8)),
          sites: d.sites,
          ownerId: d.ownerKingdomId,
          mine: d.ownerKingdomId === mine,
          faction: d.ownerKingdomId ? (this.factions.get(d.ownerKingdomId) ?? 'blue') : ('black' as Faction),
        },
      ];
    });
    this.sites.rebuild(regions, this.readNow());
    this.sites.setZoom(this.zoom, this.tier);
  }

  protected override holdBegin(x: number, y: number) {
    if (this.regionPins?.reportAt(x, y)) return false;
    const i = this.geo.regionAt(x, y);
    const id = i === null ? null : (this.atlas.regions[i]?.id ?? null);
    if (!id || !this.ops().canPick(id)) return false;
    this.dragFrom = id;
    this.dragTo = null;
    this.dragRoute = null;
    this.dragFinger = [x, y];
    this.ops().onDrag({ from: id, to: null, preview: null });
    this.drawDrag();
    return true;
  }

  protected override holdMove(x: number, y: number) {
    if (!this.dragFrom) return;
    this.dragFinger = [x, y];
    const i = this.geo.regionAt(x, y);
    const id = i === null ? null : (this.atlas.regions[i]?.id ?? null);
    const to = id && id !== this.dragFrom ? id : null;
    if (to !== this.dragTo) {
      this.dragTo = to;
      this.dragRoute = to ? this.ops().route(this.dragFrom, to) : null;
      this.ops().onDrag({ from: this.dragFrom, to, preview: this.dragRoute });
    }
    this.drawDrag();
  }

  protected override holdEnd(_x: number, _y: number, cancelled: boolean) {
    const from = this.dragFrom;
    const to = this.dragTo;
    const route = this.dragRoute;
    this.dragFrom = this.dragTo = null;
    this.dragRoute = null;
    this.dragLayer.clear();
    this.dragLabel.setVisible(false);
    if (!from || cancelled || !to || !route) this.ops().onDrag(null);
    else this.ops().onDrop(from, to);
  }

  /** Lights the road while dragging: the whole route glows, with the travel time at the target. */
  private drawDrag() {
    const g = this.dragLayer.clear();
    if (!this.dragFrom) return;
    const start = this.geo.centres[this.regionIndex(this.dragFrom)];
    if (!start) return;
    const ring = (id: string, colour: number) => {
      const poly = this.geo.cells[this.regionIndex(id)];
      const c = this.geo.centres[this.regionIndex(id)];
      if (!poly || !c) return;
      const rim = inset(poly, c, 0.94).map(([x, y]) => new Phaser.Math.Vector2(x, y));
      g.fillStyle(colour, 0.18).fillPoints(rim, true, true);
      g.lineStyle(4, colour, 1).strokePoints(rim, true, true);
    };
    ring(this.dragFrom, p.sun);
    const route = this.dragRoute;
    if (!route) {
      g.lineStyle(3, p.sun, 0.9).lineBetween(start[0], start[1], this.dragFinger[0], this.dragFinger[1]);
      this.dragLabel.setVisible(false);
      return;
    }
    const pts = route.path.map((id) => this.geo.centres[this.regionIndex(id)]).filter((c): c is Point => !!c);
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1] as Point;
      const b = pts[k] as Point;
      g.lineStyle(11, p.ink, 0.75).lineBetween(a[0], a[1], b[0], b[1]);
      g.lineStyle(6, p.sun, 1).lineBetween(a[0], a[1], b[0], b[1]);
    }
    const last = route.stops[route.stops.length - 1];
    if (last) ring(last.id, last.hostile ? p.rust : GREEN);
    const end = pts[pts.length - 1];
    if (end) {
      this.dragLabel
        .setText(formatDuration(route.travelMs))
        .setPosition(end[0], end[1] - 26 / this.zoom)
        .setScale(labelScale(14, this.zoom))
        .setVisible(true);
    }
  }

  /** Roads light up only between the selected region and its visible neighbours. */
  private lightRoads() {
    if (!this.selected) return;
    const from = this.geo.centres[this.regionIndex(this.selected)];
    if (!from) return;
    for (const { a, b } of this.atlas.edges) {
      if (a !== this.selected && b !== this.selected) continue;
      const other = a === this.selected ? b : a;
      const to = this.geo.centres[this.regionIndex(other)];
      if (!to || this.atlas.regions[this.regionIndex(other)]?.fog.kind !== 'visible') continue;
      const [s, e] = trimmed(from, to, ROAD.gap);
      this.litRoads
        .lineStyle(ROAD.lit.width + 3, ROAD.lit.shadow, ROAD.lit.shadowAlpha)
        .lineBetween(s[0], s[1], e[0], e[1]);
      this.litRoads
        .lineStyle(ROAD.lit.width, ROAD.lit.colour, ROAD.lit.alpha)
        .lineBetween(s[0], s[1], e[0], e[1]);
    }
  }

  private drawSelection() {
    this.select.clear();
    this.litRoads.clear();
    this.lightRoads();
    const i = this.atlas.regions.findIndex((region) => region.id === this.selected);
    const poly = this.geo.cells[i];
    const centre = this.geo.centres[i];
    if (!poly || !centre) return;
    const rim = inset(poly, centre, 0.96).map(([x, y]) => new Phaser.Math.Vector2(x, y));
    this.select.fillStyle(p.sun, 0.12).fillPoints(rim, true, true);
    this.select.lineStyle(7, p.umber, 0.8).strokePoints(rim, true, true);
    this.select.lineStyle(3.5, p.sun, 1).strokePoints(rim, true, true);
  }
  private openOnCapital() {
    const i = this.atlas.regions.findIndex(
      (r) => r.detail?.isCapital && r.detail.ownerKingdomId === this.atlas.myKingdomId,
    );
    const c = this.geo.centres[i];
    if (!c) return;
    const wedges = this.atlas.season?.mapWedges;
    if (!wedges) {
      this.focus(c[0], c[1] + 18, this.closeZoom());
      return;
    }
    const mid = this.world / 2;
    const bearing = ([x, y]: Point) => Math.atan2(y - mid, x - mid);
    const home = bearing(c);
    const neighbours = this.geo.centres.filter((point) => {
      const delta = bearing(point) - home;
      return Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta))) <= (3 * Math.PI) / wedges;
    });
    const xs = neighbours.map(([x]) => x);
    const ys = neighbours.map(([, y]) => y);
    const left = Math.min(...xs),
      right = Math.max(...xs);
    const top = Math.min(...ys),
      bottom = Math.max(...ys);
    const zoom = Math.min(this.view.width / (right - left + 84), this.view.height / (bottom - top + 112));
    this.focus((left + right) / 2, (top + bottom) / 2, zoom);
  }

  protected override animate(time: number) {
    if (this.intro && this.ready) {
      this.intro = false;
      this.openOnCapital();
      // Let the baked ground reach the GPU and a few frames draw before the loading screen lifts.
      this.time.delayedCall(700, () => this.onDrawn?.());
    }
    if (this.ready) this.showMoment(time);
    const beat = this.reduced ? 0 : time;
    for (const cloud of this.clouds)
      cloud.sprite.setPosition(cloud.x + Math.sin(beat / 2600 + cloud.phase) * 7, cloud.y);
    const now = this.readNow();
    for (const { cart, claim, from, to } of this.settlementCarts) {
      const walking = now >= claim.departsAt && now < claim.arrivesAt;
      const share = marchFraction({ ...claim, ignoreTruce: true }, now);
      cart
        .setVisible(walking)
        .setPosition(
          Phaser.Math.Linear(from[0], to[0], share),
          Phaser.Math.Linear(from[1], to[1], share) + (this.reduced ? 0 : Math.sin(time / 90) * 1.2),
        )
        .setScale(to[0] < from[0] ? -1 : 1, 1);
    }
    const occupied = [...this.plateBounds];
    for (const col of this.columns) {
      const { march } = col;
      const on = now >= march.departsAt && now < march.arrivesAt;
      for (const w of col.walkers) w.setVisible(on);
      col.eta.setVisible(on);
      col.path.setVisible(on);
      if (!on) continue;
      const instant = this.reduced ? Math.floor(now / 3000) * 3000 : now;
      const firstLength = col.segments[0]?.length ?? 0;
      // Give the departing column a short visible step along its confirmed route.
      const travelled = marchFraction(march, instant) * col.total;
      const launchedAt = this.launchTimes.get(march.id);
      const launch =
        !this.reduced && launchedAt !== undefined && firstLength > travelled
          ? clamp01((time - launchedAt) / 540) *
            Math.min(27, firstLength * 0.3) *
            (1 - travelled / firstLength)
          : 0;
      if (travelled >= firstLength) this.launchTimes.delete(march.id);
      const distance = travelled + launch;
      let segment = col.segments[0];
      for (const s of col.segments) {
        segment = s;
        if (distance <= s.end) break;
      }
      if (!segment) continue;
      const t = clamp01(1 - (segment.end - distance) / segment.length);
      const x = segment.from[0] + (segment.to[0] - segment.from[0]) * t;
      const y = segment.from[1] + (segment.to[1] - segment.from[1]) * t;
      const west = segment.to[0] < segment.from[0];
      // Soldiers stay readable when the map is zoomed far out.
      const fit = Math.max(1, Math.min(1.9, 0.7 / this.zoom));
      col.walkers.forEach((w, k) => {
        const [ox, oy] = WALKER_OFFSETS[k] ?? [0, 0];
        w.setPosition(x + ox * fit, y + oy * fit)
          .setScale(S * fit)
          .setFlipX(west)
          .setDepth(depthAt(y + oy) + 30);
        if (this.reduced && w.anims.isPlaying) w.anims.pause();
        else if (!this.reduced && w.anims.isPaused) w.anims.resume();
      });
      col.eta.setPosition(x, y + 30 * fit).setScale(labelScale(14, this.zoom));
      if (now >= col.nextLabel) {
        col.eta.setText(
          `${march.troops ? march.troops + ' · ' : ''}${formatDuration(march.arrivesAt - now)}`,
        );
        col.nextLabel = now + 1000;
      }
      col.eta.setVisible(false);
      for (const dy of [0, 22, -22, 44]) {
        col.eta.setY(y + 30 * fit + dy / this.zoom);
        const box = labelRect(col.eta);
        if (occupied.some((b) => rectsTouch(box, b))) continue;
        col.eta.setVisible(true);
        occupied.push(box);
        break;
      }
    }
    this.sites?.animate(time, occupied);
  }
}

export interface WorldMapHandle {
  zoomBy: (factor: number) => void;
  flyTo: (regionId: string) => void;
  lift: (regionId: string) => void;
  flyOut: (regionId: string, lines: string[]) => void;
  spotlight: (regionId: string) => void;
}

export function WorldMap({
  atlas,
  selectedId,
  questTarget,
  onSelect,
  readNow,
  handle,
  ops,
  iron,
  onDrawn,
  moment,
  pins,
  status,
  reports,
}: {
  pins: { regionId: string; count: number }[];
  status: Map<string, PinKind[]>;
  reports: ReportPin[];
  onDrawn?: () => void;
  moment: MapMoment | null;
  ops: MapOps;
  iron: Map<string, boolean>;
  atlas: AtlasMap;
  selectedId: string | null;
  questTarget: string | null;
  readNow: () => number;
  onSelect: (id: string | null) => void;
  handle: RefObject<WorldMapHandle | null>;
}) {
  const scene = useRef<MapScene>(null);
  const select = useRef(onSelect);
  select.current = onSelect;
  const drawn = useRef(onDrawn);
  drawn.current = onDrawn;
  const opsRef = useRef(ops);
  opsRef.current = ops;
  const clock = useRef(readNow);
  clock.current = readNow;
  useEffect(() => {
    handle.current = {
      zoomBy: (f) => {
        if (scene.current?.ready) scene.current.zoomBy(f);
      },
      flyTo: (id) => scene.current?.flyTo(id),
      lift: (id) => scene.current?.lift(id),
      flyOut: (id, lines) => scene.current?.flyOut(id, lines),
      spotlight: (id) => scene.current?.spotlight(id),
    };
    return () => {
      handle.current = null;
    };
  }, [handle]);
  useEffect(() => {
    scene.current?.setIron(iron);
    scene.current?.refresh(atlas);
  }, [atlas, iron, ops.live]);
  useEffect(() => {
    scene.current?.setSelected(selectedId);
  }, [selectedId]);
  useEffect(() => {
    scene.current?.setQuestTarget(questTarget);
  }, [questTarget]);
  useEffect(() => {
    scene.current?.setMoment(moment);
  }, [moment]);
  useEffect(() => {
    scene.current?.setPins(pins);
  }, [pins]);
  useEffect(() => {
    scene.current?.setStatus(status, reports);
  }, [status, reports]);
  return (
    <AtlasCanvas
      sceneRef={scene}
      label="أطلس الأقاليم والممالك"
      pixelArt
      maxDpr={3}
      makeScene={(host, dpr) => {
        const instance = new MapScene(
          host,
          dpr,
          atlas,
          () => clock.current(),
          (id) => select.current(id),
          () => opsRef.current,
        );
        instance.setIron(iron);
        instance.setSelected(selectedId);
        instance.setQuestTarget(questTarget);
        instance.setMoment(moment);
        instance.setPins(pins);
        instance.setStatus(status, reports);
        instance.onDrawn = () => drawn.current?.();
        return instance;
      }}
    />
  );
}
