/**
 * The season's world map (step 3), the home screen of a running season. One round island in the Tiny Swords
 * diorama style (docs/visual-language.md): territories with owner-colour borders, roads, site sprites with ★,
 * castles at capitals, clouds over land nobody has seen.
 *
 * Two zooms: close (nameplates "region · owner", sites and stars) and far (a flag and a name chip at every
 * capital). Labels live on a second, unzoomed camera so they keep one readable size at any zoom; far-zoom
 * chips are placed so they never overlap. Tapping a region at the close zoom opens its card; at the far zoom
 * it flies in first, because far-zoom territories are smaller than a finger.
 */
import Phaser from 'phaser';
import {
  createRng,
  type BuildQueueEntryView,
  type MapWarningView,
  type SeasonMapView,
  type MapViewRegion,
} from '@mamalik/shared';
import { gameNow } from './gameClock.ts';
import { MapArmies } from './mapArmies.ts';
import {
  liveProgress,
  pointAlong,
  roadCurve,
  segmentKey,
  visibleWarningLeg,
  WARNING_SHEET_MAX_HEIGHT,
  type ArmyGroup,
} from './marchView.ts';
import { arDigits } from '../digits.ts';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { kitText, playerColor, WORLD } from '../ui/kit/index.ts';
import { buildingTexture, loadTsAssets, registerTsAnimations, T_WATER } from '../ui/tsAssets.ts';
import { flagKey } from '../screens/roomArt.ts';
import {
  buildSeasonGeometry,
  innerRadius,
  inset,
  placeLabels,
  type Pt,
  type SeasonGeometry,
} from './mapGeometry.ts';
import {
  COLOR_FACTION,
  ensureSiteTextures,
  SITE_ICON,
  SITE_TEXTURES,
  STAR_EMPTY_KEY,
  STAR_KEY,
} from './siteArt.ts';

/** Screen px per world unit at which the close zoom (sites, nameplates) takes over from the far zoom. */
export const CLOSE_ZOOM = 0.85;
/** Pawn hammering (pack sheet, 3 frames): the map's "under construction" state. */
const PAWN_HAMMER = 'season:pawn-hammer';
const OPENING_ZOOM = 1.15;
const MAX_ZOOM = 2.4;
/** Labels sit below this many px of top chrome (the season chip) and above this much bottom room. */
const TOP_INSET = 136;
const BOTTOM_INSET = 12;
const WARNING_COLOR = 0x8a2a20;

const TERRAIN_TINT: Record<string, { color: number; alpha: number }> = {
  plains: { color: 0xc8dc8a, alpha: 0.18 },
  forest: { color: 0x3f7a3a, alpha: 0.22 },
  mountain: { color: 0x8e9a86, alpha: 0.3 },
  river: { color: 0x6cc0a8, alpha: 0.18 },
};

const ROAD = { width: 5, colour: 0xd9c08a, edge: 0x8a5a3a, gap: 30 };
const SITE_BOX = 28;
const STAR = 11;
/** Centre-to-centre distance between neighbouring site markers, so each ★ group reads as its own. */
const SITE_STEP = 52;
/** Building scale: small enough that the sites around it stay clear. */
const BUILDING_SCALE = 0.22;

/** Ribbon quads (no overlap, so soft alpha stays even): dark earth edge, then a lighter centre; both taper at the ends. */
function paintRoad(g: Phaser.GameObjects.Graphics, pts: readonly Pt[], faint: boolean) {
  const n = pts.length - 1;
  const fade = (i: number) => Math.min(1, Math.min(i, n - i) / 4);
  const side = (c: Pt, d: Pt, w: number, f: number): Pt => {
    const l = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
    const k = (w / 2) * (0.25 + 0.75 * f);
    return [(-(d[1] - c[1]) / l) * k, ((d[0] - c[0]) / l) * k];
  };
  const ribbon = (w: number, colour: number, alpha: number) => {
    for (let i = 0; i < n; i++) {
      const p = pts[i] as Pt;
      const q = pts[i + 1] as Pt;
      const o1 = side(pts[Math.max(0, i - 1)] as Pt, q, w, fade(i));
      const o3 = side(p, pts[Math.min(n, i + 2)] as Pt, w, fade(i + 1));
      const mid = (fade(i) + fade(i + 1)) / 2;
      g.fillStyle(colour, alpha * (faint ? 0.3 : 1) * (0.15 + 0.85 * mid));
      g.fillPoints(
        [
          new Phaser.Math.Vector2(p[0] + o1[0], p[1] + o1[1]),
          new Phaser.Math.Vector2(q[0] + o3[0], q[1] + o3[1]),
          new Phaser.Math.Vector2(q[0] - o3[0], q[1] - o3[1]),
          new Phaser.Math.Vector2(p[0] - o1[0], p[1] - o1[1]),
        ],
        true,
      );
    }
  };
  ribbon(ROAD.width + 3, ROAD.edge, 0.6);
  ribbon(ROAD.width - 1, ROAD.colour, 0.95);
}

type Label = {
  region: number;
  obj: Phaser.GameObjects.Container;
  /** Anchor offset from the region centre (world units) before projecting. */
  dy: number;
};
type FarChip = {
  kingdom: string;
  region: number;
  flag: Phaser.GameObjects.Image;
  ring: Phaser.GameObjects.Graphics | null;
  full: Phaser.GameObjects.Container;
  compact: Phaser.GameObjects.Container;
  w: number;
  compactW: number;
};

export class SeasonMapScene extends AtlasScene {
  private geo: SeasonGeometry;
  private world!: Phaser.GameObjects.Layer;
  private hud!: Phaser.GameObjects.Layer;
  private ui!: Phaser.Cameras.Scene2D.Camera;
  private closeObjects: Phaser.GameObjects.GameObject[] = [];
  private nameplates: Label[] = [];
  private farChips: FarChip[] = [];
  private clouds: { img: Phaser.GameObjects.Image; x: number; phase: number }[] = [];
  private selection!: Phaser.GameObjects.Graphics;
  private tier: 'close' | 'far' | null = null;
  private lastLayout = '';
  private selected: number | null = null;
  private readonly ownerOf = new Map<string, { name: string; color: number }>();
  /** Where each drawn site marker stands (`regionId:position`), for the building pawns. */
  private readonly sitePos = new Map<string, Pt>();
  /** Own sites' sprites (`regionId:position`): faded while nothing is built, with a level badge once built. */
  private readonly siteImg = new Map<string, Phaser.GameObjects.Image>();
  private levels = new Map<string, number>();
  private queue: readonly BuildQueueEntryView[] = [];
  private builders: Phaser.GameObjects.GameObject[] = [];
  private roadsOwn: Phaser.GameObjects.Graphics | null = null;
  private roadsAll: Phaser.GameObjects.Graphics | null = null;
  private roadsFar: Phaser.GameObjects.Graphics | null = null;
  private allRoads = false;
  /** Each drawn road's points, from the first id of its key to the second. */
  private readonly roadPts = new Map<string, { from: string; pts: Pt[] }>();
  private armies: MapArmies | null = null;
  private fetchedAt = gameNow();
  private territory: Phaser.GameObjects.Graphics[] = [];
  private houses: Phaser.GameObjects.Image[] = [];
  private marks: Phaser.GameObjects.GameObject[] = [];
  private smokes: { puffs: Phaser.GameObjects.Arc[]; x: number; y: number; phase: number }[] = [];
  private targetGfx: Phaser.GameObjects.Graphics | null = null;
  private targets: Set<string> | null = null;
  private warningGfx?: Phaser.GameObjects.Graphics;
  private warningId: string | null = null;
  private warningBaseOverscan: number | null = null;
  private ownerSig = '';
  private politicsSig = '';
  /** A tap on an army marker (merged armies come as one group). */
  onArmy: ((g: ArmyGroup) => void) | null = null;

  constructor(
    host: HTMLDivElement,
    private readonly pixelRatio: number,
    private view_: SeasonMapView,
    private readonly onSelect: (regionId: string | null) => void,
  ) {
    const geo = buildSeasonGeometry(view_.regions);
    super(host, pixelRatio, geo.size, geo.size, geo.size * 0.96, geo.size * 0.98, 1, {
      opening: OPENING_ZOOM,
      max: MAX_ZOOM,
    });
    this.geo = geo;
    this.takeEconomy(view_);
    for (const k of view_.kingdoms) this.ownerOf.set(k.id, { name: k.name, color: k.color });
    // Open on my capital at the close zoom.
    const mine = view_.kingdoms.find((k) => k.id === view_.myKingdomId);
    const capital = view_.regions.findIndex((r) => r.id === mine?.capitalRegionId);
    const at = this.geo.centres[capital];
    if (at) {
      this.x = at[0];
      this.y = at[1];
    }
  }

  preload() {
    const factions = [...new Set(this.view_.kingdoms.map((k) => COLOR_FACTION[k.color % 12] ?? 'blue'))];
    loadTsAssets(this, {
      groups: ['buildings', 'terrain', 'units'],
      factions: factions.length ? factions : ['blue'],
      units: ['warrior'],
      anims: ['run'],
      terrainKeys: [
        T_WATER,
        ...SITE_TEXTURES,
        'ts:tree:1',
        'ts:tree:2',
        'ts:tree:4',
        'ts:rock:1',
        'ts:rock:3',
        'ts:rock:4',
        'ts:bush:1',
        'ts:bush:2',
        'ts:cloud:1',
        'ts:cloud:2',
        'ts:cloud:3',
        'ts:cloud:5',
      ],
    });
    const mine = this.view_.kingdoms.find((k) => k.id === this.view_.myKingdomId);
    const faction = COLOR_FACTION[(mine?.color ?? 0) % 12] ?? 'blue';
    this.load.spritesheet(
      PAWN_HAMMER,
      // Relative: loadTsAssets set the loader path to /assets/ts/ (an absolute path here was doubled and 404ed).
      encodeURI(
        `Units/${faction.charAt(0).toUpperCase()}${faction.slice(1)} Units/Pawn/Pawn_Interact Hammer.png`,
      ),
      {
        frameWidth: 192,
        frameHeight: 192,
      },
    );
  }

  // ---------------------------------------------------------------- public

  /** Fit the whole island (the far zoom), or come back to the close zoom on the current centre. */
  toggleFar() {
    if (this.tier === 'far') this.focus(this.x, this.y, Math.max(OPENING_ZOOM, CLOSE_ZOOM * 1.4));
    else this.zoomBy(0);
  }

  /**
   * Your build queue and site levels: a wooden scaffold stands on every site or slot with an order (a pawn
   * hammers while it runs), and a built site shows its level.
   */
  setEconomy(map: SeasonMapView) {
    this.takeEconomy(map);
    if (this.world) this.drawBuilders();
  }

  private takeEconomy(map: SeasonMapView) {
    this.queue = map.economy?.queue ?? [];
    this.levels = new Map();
    for (const r of map.regions)
      if (r.ownerId && r.ownerId === map.myKingdomId)
        (r.sites ?? []).forEach((s, k) => this.levels.set(`${r.id}:${k}`, s.level ?? 0));
  }

  /** A build just finished: a short gold ring and stars over the site (the toast says what). */
  flashDone(regionId: string, target: 'site' | 'slot', position: number) {
    if (!this.world) return;
    const at = this.builderAt(regionId, target, position);
    if (!at) return;
    const ring = this.add.graphics().setDepth(5000);
    ring.lineStyle(3, 0xffd54a, 1).strokeCircle(0, 0, 18);
    ring.setPosition(at[0], at[1] - 6);
    this.world.add(ring);
    if (this.reduced) {
      this.time.delayedCall(1500, () => ring.destroy());
      return;
    }
    this.tweens.add({
      targets: ring,
      scale: 2.2,
      alpha: 0,
      duration: 900,
      repeat: 1,
      onComplete: () => ring.destroy(),
    });
    for (let k = 0; k < 5; k++) {
      const a = (Math.PI * 2 * k) / 5 - Math.PI / 2;
      const star = this.add
        .image(at[0], at[1] - 6, STAR_KEY)
        .setDisplaySize(10, 10)
        .setDepth(5001);
      this.world.add(star);
      this.tweens.add({
        targets: star,
        x: at[0] + Math.cos(a) * 30,
        y: at[1] - 6 + Math.sin(a) * 30,
        alpha: 0,
        duration: 1100,
        ease: 'Cubic.easeOut',
        onComplete: () => star.destroy(),
      });
    }
  }

  private builderAt(regionId: string, target: 'site' | 'slot', position: number): Pt | null {
    if (target === 'site') return this.sitePos.get(`${regionId}:${position}`) ?? null;
    const i = this.view_.regions.findIndex((r) => r.id === regionId);
    const c = this.geo.centres[i];
    // Slots have no marker of their own: the pawn works beside the region's middle, one place per slot.
    return c ? [c[0] - 26 + position * 18, c[1] + 22] : null;
  }

  private drawBuilders() {
    for (const o of this.builders) {
      this.closeObjects = this.closeObjects.filter((x) => x !== o);
      o.destroy();
    }
    this.builders = [];
    const keep = (o: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible) => {
      o.setVisible(this.tier !== 'far');
      this.world.add(o);
      this.builders.push(o);
      this.closeObjects.push(o);
    };
    // Built or not: a site with nothing on it is drawn faded; a built one carries its level on a wood badge.
    for (const [key, img] of this.siteImg) {
      const level = this.levels.get(key) ?? 0;
      img.setAlpha(level > 0 ? 1 : 0.55);
      const at = this.sitePos.get(key);
      if (!at || level === 0) continue;
      const badge = this.add.container(at[0] - 15, at[1] - 16).setDepth(14 + at[1]);
      const g = this.add.graphics();
      g.fillStyle(0x8a5a3a, 1).fillCircle(0, 0, 7);
      g.lineStyle(1.5, WORLD.ink, 1).strokeCircle(0, 0, 7);
      const t = kitText(this, 0, 0, arDigits(level), {
        size: 10,
        bold: true,
        color: '#f4ead2',
        align: 'center',
      });
      t.setOrigin(0.5).setResolution(this.pixelRatio * 2);
      badge.add([g, t]);
      keep(badge);
    }
    if (!this.anims.exists(PAWN_HAMMER) && this.textures.exists(PAWN_HAMMER))
      this.anims.create({
        key: PAWN_HAMMER,
        frames: this.anims.generateFrameNumbers(PAWN_HAMMER, { start: 0, end: 2 }),
        frameRate: 6,
        repeat: -1,
      });
    for (const q of this.queue) {
      const at = this.builderAt(q.regionId, q.target, q.position);
      if (!at) continue;
      const running = q.status === 'in_progress';
      // Scaffold: two posts, two bars and a brace in pack wood, over the site.
      const sc = this.add.graphics().setDepth(12.5 + at[1]);
      const [x, y] = at;
      sc.lineStyle(3, WORLD.ink, running ? 1 : 0.6);
      sc.strokeRect(x - 11, y - 20, 22, 20);
      sc.lineBetween(x - 11, y, x + 11, y - 20);
      sc.lineStyle(1.5, 0x8a5a3a, running ? 1 : 0.6);
      sc.strokeRect(x - 11, y - 20, 22, 20);
      sc.lineBetween(x - 11, y - 10, x + 11, y - 10);
      sc.lineBetween(x - 11, y, x + 11, y - 20);
      keep(sc);
      if (!running || !this.textures.exists(PAWN_HAMMER)) continue;
      const pawn = this.add
        .sprite(x + 14, y + 2, PAWN_HAMMER, 0)
        .setScale(0.26)
        .setDepth(13 + y);
      if (!this.reduced) pawn.play(PAWN_HAMMER);
      keep(pawn);
    }
  }

  /** Clear the highlight (the card was closed). */
  clearSelection() {
    this.selected = null;
    this.drawSelection();
  }

  /**
   * A fresh map from the server: owners recolour their land, armies walk on from where the server says they
   * are now, burned sites smoke and newly taken regions show that they are settling.
   */
  setMap(map: SeasonMapView, fetchedAt: number) {
    this.view_ = map;
    this.fetchedAt = fetchedAt;
    this.ownerOf.clear();
    for (const k of map.kingdoms) this.ownerOf.set(k.id, { name: k.name, color: k.color });
    this.setEconomy(map);
    if (!this.world) return;
    const sig = this.ownersSig();
    const politics = this.politicsSignature();
    const changedOwners = sig !== this.ownerSig;
    if (changedOwners) {
      this.ownerSig = sig;
      this.drawTerritories();
      this.drawRoads();
      this.redrawHouses();
    }
    if (changedOwners || politics !== this.politicsSig) {
      this.politicsSig = politics;
      for (const p of this.nameplates) p.obj.destroy();
      this.nameplates = [];
      this.makeNameplates();
      for (const f of this.farChips) {
        f.full.destroy();
        f.compact.destroy();
        f.flag.destroy();
        f.ring?.destroy();
      }
      this.farChips = [];
      this.makeFarChips();
      this.lastLayout = '';
      this.tier = null;
      this.zoomed();
    }
    this.drawMarks();
    this.armies?.set(map.armies, map.warnings, fetchedAt);
    this.armies?.update(gameNow());
    this.drawTargets();
    this.drawWarningFocus();
  }

  private ownersSig() {
    return this.view_.regions.map((r) => `${r.ownerId ?? '-'}${r.fog[0]}`).join(',');
  }

  private politicsSignature() {
    return this.view_.kingdoms.map((k) => this.politicsLabel(k.id)).join('|');
  }

  private politicsLabel(id: string | null, compact = false): string {
    const owner = this.view_.kingdoms.find((k) => k.id === id);
    if (!owner) return '';
    const pact = this.view_.pacts?.some((p) => p.kingdoms.includes(owner.id));
    return [
      owner.shieldUntil ? '⛺' : '',
      owner.betrayalUntil ? (compact ? '✗' : 'ناقض العهد') : '',
      pact ? 'عهد' : '',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** Planning a march: these regions glow as targets (tap one), every road shows. Null ends it. */
  setTargets(ids: readonly string[] | null) {
    this.targets = ids ? new Set(ids) : null;
    this.showAllRoads(!!ids);
    this.drawTargets();
  }

  /** Fly to a region and highlight it. */
  focusRegion(id: string) {
    const i = this.view_.regions.findIndex((r) => r.id === id);
    const c = this.geo.centres[i];
    if (!c) return;
    this.focus(c[0], c[1] + 20, Math.max(this.zoom, OPENING_ZOOM));
    this.selected = i;
    this.drawSelection();
  }

  /** Frame the current visible leg and the defended region above the warning sheet. */
  focusWarning(w: MapWarningView) {
    this.warningId = w.armyId;
    const target = this.geo.centres[this.view_.regions.findIndex((r) => r.id === w.regionId)];
    const army = visibleWarningLeg(this.view_, w);
    const road = army && this.road(army.from, army.to);
    if (target) {
      const marker = army && road ? pointAlong(road, liveProgress(army, this.fetchedAt, gameNow())) : null;
      const x = marker ? (target[0] + marker.x) / 2 : target[0];
      const y = marker ? (target[1] + marker.y) / 2 : target[1];
      const top = 82;
      const bottom = this.view.height * (1 - WARNING_SHEET_MAX_HEIGHT) - 14;
      const zoom = marker
        ? Math.min(
            OPENING_ZOOM,
            (this.view.width - 88) / (Math.abs(target[0] - marker.x) + 44),
            Math.max(54, bottom - top) / (Math.abs(target[1] - marker.y) + 40),
          )
        : OPENING_ZOOM;
      const fit = Math.max(this.minZoom, zoom);
      const cameraY = y + (this.view.height - top - bottom) / (2 * fit);
      // Leave room to centre a coastal target above the sheet, even at the edge of the map.
      this.warningBaseOverscan ??= this.overscan;
      const mid = this.geo.size / 2;
      this.overscan = Math.max(
        this.warningBaseOverscan,
        2 * (Math.abs(cameraY - mid) - mid) + this.view.height / fit,
        2 * (Math.abs(x - mid) - mid) + this.view.width / fit,
      );
      this.focus(x, cameraY, fit);
    }
    this.drawWarningFocus();
  }

  clearWarningFocus() {
    this.warningId = null;
    this.warningGfx?.clear();
    if (this.warningBaseOverscan !== null) {
      this.overscan = this.warningBaseOverscan;
      this.warningBaseOverscan = null;
      this.focus(this.x, this.y, this.zoom);
    }
  }

  private drawWarningFocus() {
    const g = this.warningGfx;
    if (!g) return;
    g.clear();
    const w = this.view_.warnings.find(
      (warning) => warning.armyId === this.warningId && warning.arrivesAt > gameNow(),
    );
    if (!w) return;
    const i = this.view_.regions.findIndex((r) => r.id === w.regionId);
    const center = this.geo.centres[i];
    const cell = this.geo.cells[i];
    const army = visibleWarningLeg(this.view_, w);
    const road = army && this.road(army.from, army.to);
    if (road) {
      const points = this.poly(road);
      g.lineStyle(13, WORLD.ink, 0.38).strokePoints(points, false);
      g.lineStyle(9, WARNING_COLOR, 0.94).strokePoints(points, false);
      g.lineStyle(2, 0xf4ead2, 0.72).strokePoints(points, false);
    }
    if (cell && center) {
      const border = this.poly(inset(cell, center, 0.95));
      g.fillStyle(WARNING_COLOR, 0.12).fillPoints(border, true);
      g.lineStyle(6, WARNING_COLOR, 0.9).strokePoints(border, true);
    }
  }

  private drawTargets() {
    const g = this.targetGfx;
    if (!g) return;
    g.clear();
    if (!this.targets) return;
    this.view_.regions.forEach((r, i) => {
      const cell = this.geo.cells[i];
      if (!cell || !this.targets?.has(r.id)) return;
      // A gold wash over the whole territory and a thick gold rim: unmistakable at any zoom.
      g.fillStyle(0xffd54a, 0.32).fillPoints(this.poly(cell), true);
      g.lineStyle(12, WORLD.ink, 0.45).strokePoints(
        this.poly(inset(cell, this.geo.centres[i] ?? cell[0] ?? [0, 0], 0.97)),
        true,
        true,
      );
      g.lineStyle(7, 0xffd54a, 1).strokePoints(
        this.poly(inset(cell, this.geo.centres[i] ?? cell[0] ?? [0, 0], 0.97)),
        true,
        true,
      );
    });
  }

  private road(from: string, to: string): Pt[] | null {
    const r = this.roadPts.get(segmentKey(from, to));
    if (r) return r.from === from ? r.pts : [...r.pts].reverse();
    // A road too short to draw: walk straight between the centres.
    const a = this.view_.regions.findIndex((x) => x.id === from);
    const b = this.view_.regions.findIndex((x) => x.id === to);
    const pa = this.geo.centres[a];
    const pb = this.geo.centres[b];
    return pa && pb ? [pa, pb] : null;
  }

  private redrawHouses() {
    for (const h of this.houses) {
      this.closeObjects = this.closeObjects.filter((x) => x !== h);
      h.destroy();
    }
    this.houses = [];
    this.view_.regions.forEach((r, i) => {
      const centre = this.geo.centres[i];
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      if (!centre || !owner || r.isCapital || r.fog === 'unseen') return;
      const house = this.add
        .image(centre[0], centre[1] + 4, buildingTexture(COLOR_FACTION[owner.color % 12] ?? 'blue', 'house1'))
        .setOrigin(0.5, 0.85)
        .setScale(BUILDING_SCALE)
        .setDepth(10 + centre[1])
        .setVisible(this.tier !== 'far');
      this.world.add(house);
      this.closeObjects.push(house);
      this.houses.push(house);
    });
  }

  /**
   * Results that stay (GDD §8): smoke and rubble over a burned site for a day, and a "بيستقر" chip on a region
   * I just took while it makes half.
   */
  private drawMarks() {
    for (const o of this.marks) {
      this.closeObjects = this.closeObjects.filter((x) => x !== o);
      this.nameplates = this.nameplates.filter((p) => p.obj !== o);
      o.destroy();
    }
    this.marks = [];
    this.smokes = [];
    const now = gameNow();
    this.view_.regions.forEach((r, i) => {
      if (r.burned) {
        const at = this.builderAt(r.id, r.burned.target, r.burned.position);
        if (at) {
          const rubble = this.add.graphics().setDepth(13 + at[1]);
          rubble.fillStyle(0x3a2210, 0.55).fillEllipse(at[0], at[1] + 2, 26, 9);
          rubble
            .fillStyle(0x56657e, 0.8)
            .fillCircle(at[0] - 6, at[1], 3)
            .fillCircle(at[0] + 5, at[1] + 1, 2.5);
          this.world.add(rubble);
          const puffs = [0, 1, 2].map((k) =>
            this.add
              .circle(at[0], at[1] - 10 - k * 9, 5 + k * 2, 0x5a5a5a, 0.5 - k * 0.12)
              .setDepth(3200 + at[1]),
          );
          this.world.add(puffs);
          this.smokes.push({ puffs, x: at[0], y: at[1], phase: i * 1.7 });
          for (const o of [rubble, ...puffs]) {
            o.setVisible(this.tier !== 'far');
            this.closeObjects.push(o);
            this.marks.push(o);
          }
        }
      }
      if (r.stabilizingUntil && r.stabilizingUntil > now && r.ownerId === this.view_.myKingdomId) {
        const { c } = this.chip('بيستقر · نص الإنتاج', null, 170, 12);
        this.hud.add(c);
        this.marks.push(c);
        this.nameplates.push({ region: i, obj: c, dy: -86 });
      }
    });
    this.lastLayout = '';
    if (this.ui) this.zoomed();
  }

  // ---------------------------------------------------------------- drawing

  protected paint() {
    ensureSiteTextures(this);
    this.world = this.add.layer();
    this.hud = this.add.layer();
    this.ui = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, 'labels');
    this.ui.setOrigin(0, 0).setZoom(this.pixelRatio).setScroll(0, 0);
    this.cameras.main.ignore(this.hud);
    this.ui.ignore(this.world);
    this.cameras.main.setBackgroundColor(WORLD.water);

    const size = this.geo.size;
    if (this.textures.exists(T_WATER))
      this.world.add(this.add.tileSprite(size / 2, size / 2, size * 3, size * 3, T_WATER).setTileScale(0.5));
    this.drawLand();
    this.drawTerritories();
    this.drawRoads();
    this.drawRegionsArt();
    this.drawClouds();
    this.selection = this.add.graphics().setDepth(4000);
    this.world.add(this.selection);
    this.targetGfx = this.add.graphics().setDepth(3990);
    this.world.add(this.targetGfx);
    this.warningGfx = this.add.graphics().setDepth(2800);
    this.world.add(this.warningGfx);
    this.makeNameplates();
    this.makeFarChips();
    this.drawBuilders();
    this.ownerSig = this.ownersSig();
    this.politicsSig = this.politicsSignature();
    registerTsAnimations(this);
    this.armies = new MapArmies({
      scene: this,
      world: this.world,
      hud: this.hud,
      dpr: this.pixelRatio,
      road: (from, to) => this.road(from, to),
      screen: (p) => this.screen(p),
      zoom: () => this.zoom,
      far: () => this.tier === 'far',
      reduced: () => this.reduced,
    });
    this.drawMarks();
    this.armies.set(this.view_.armies, this.view_.warnings, this.fetchedAt);
    this.drawTargets();
    this.drawWarningFocus();
  }

  private poly(points: readonly Pt[]) {
    return points.map(([x, y]) => new Phaser.Math.Vector2(x, y));
  }

  private drawLand() {
    const g = this.add.graphics().setDepth(1);
    const coast = this.geo.coast;
    // Foam, the cliff edge just below the land, then the grass.
    g.lineStyle(22, WORLD.foam, 0.55).strokePoints(this.poly(coast), true, true);
    g.fillStyle(0x2f4f4b, 1).fillPoints(this.poly(coast.map(([x, y]) => [x, y + 14] as Pt)), true);
    g.fillStyle(WORLD.cliff, 1).fillPoints(this.poly(coast.map(([x, y]) => [x, y + 8] as Pt)), true);
    g.fillStyle(WORLD.grass, 1).fillPoints(this.poly(coast), true);
    this.world.add(g);
  }

  private region(i: number): MapViewRegion {
    return this.view_.regions[i] as MapViewRegion;
  }

  private drawTerritories() {
    for (const g of this.territory) g.destroy();
    const fill = this.add.graphics().setDepth(2);
    const seams = this.add.graphics().setDepth(3);
    const bands = this.add.graphics().setDepth(4);
    this.territory = [fill, seams, bands];
    this.view_.regions.forEach((r, i) => {
      const cell = this.geo.cells[i];
      const centre = this.geo.centres[i];
      if (!cell || cell.length < 3 || !centre) return;
      const pts = this.poly(cell);
      if (r.terrain) {
        const t = TERRAIN_TINT[r.terrain];
        if (t) fill.fillStyle(t.color, t.alpha).fillPoints(pts, true);
      }
      if (r.terrain === 'river') this.drawRiver(fill, centre, innerRadius(cell, centre));
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      if (owner && r.fog !== 'unseen') {
        const colour = playerColor(owner.color);
        fill.fillStyle(colour, r.fog === 'remembered' ? 0.14 : 0.24).fillPoints(pts, true);
        bands
          .lineStyle(7, colour, r.fog === 'remembered' ? 0.6 : 1)
          .strokePoints(this.poly(inset(cell, centre, 0.955)), true, true);
      }
      if (r.fog === 'remembered') fill.fillStyle(0x2f4f4b, 0.18).fillPoints(pts, true);
      if (r.fog === 'unseen') fill.fillStyle(0x2f4f4b, 0.5).fillPoints(pts, true);
      seams.lineStyle(2, WORLD.ink, r.fog === 'unseen' ? 0.12 : 0.35).strokePoints(pts, true, true);
    });
    this.world.add([fill, seams, bands]);
  }

  private drawRiver(g: Phaser.GameObjects.Graphics, [cx, cy]: Pt, r: number) {
    const k = r * 0.95;
    const line: Pt[] = [
      [cx - k, cy + k * 0.35],
      [cx - k * 0.45, cy + k * 0.05],
      [cx, cy + k * 0.2],
      [cx + k * 0.4, cy - k * 0.1],
      [cx + k, cy - k * 0.4],
    ];
    g.lineStyle(16, WORLD.foam, 0.7).strokePoints(this.poly(line), false, true);
    g.lineStyle(10, WORLD.water, 1).strokePoints(this.poly(line), false, true);
  }

  /**
   * Dirt paths below the borders and sites. At far zoom keep only roads that connect two of my regions.
   * Rebuild when ownership or fog changes so a captured or cut-off region updates at either zoom.
   */
  private drawRoads() {
    this.roadsOwn?.destroy();
    this.roadsAll?.destroy();
    this.roadsFar?.destroy();
    this.roadPts.clear();
    const index = new Map(this.view_.regions.map((r, i) => [r.id, i]));
    const mine = this.add.graphics().setDepth(2.5);
    const all = this.add.graphics().setDepth(2.5);
    const far = this.add.graphics().setDepth(2.5);
    const my = this.view_.myKingdomId;
    for (const [a, b] of this.view_.roads) {
      const ia = index.get(a);
      const ib = index.get(b);
      if (ia === undefined || ib === undefined) continue;
      const pa = this.geo.centres[ia];
      const pb = this.geo.centres[ib];
      if (!pa || !pb) continue;
      const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      if (len < ROAD.gap * 2.2) continue;
      const faint = this.region(ia).fog === 'unseen' || this.region(ib).fog === 'unseen';
      const aOwned = my !== null && this.region(ia).ownerId === my;
      const bOwned = my !== null && this.region(ib).ownerId === my;
      const pts = roadCurve(pa, pb, `${a}|${b}`);
      this.roadPts.set(segmentKey(a, b), { from: a, pts });
      if (aOwned || bOwned) paintRoad(mine, pts, faint);
      if (aOwned && bOwned && !faint) paintRoad(far, pts, true);
      paintRoad(all, pts, faint);
    }
    this.roadsOwn = mine;
    this.roadsAll = all;
    this.roadsFar = far;
    this.world.add([mine, all, far]);
    this.applyRoads();
  }

  /** Show every road (e.g. while planning a march) or only those touching your own regions. */
  showAllRoads(on: boolean) {
    this.allRoads = on;
    this.applyRoads();
  }

  private applyRoads() {
    const close = this.tier !== 'far';
    this.roadsOwn?.setVisible(close && !this.allRoads);
    this.roadsAll?.setVisible(close && this.allRoads);
    this.roadsFar?.setVisible(!close);
  }

  /** Decorations by terrain, then site markers with ★ and castles / houses. */
  private drawRegionsArt() {
    this.view_.regions.forEach((r, i) => {
      const cell = this.geo.cells[i];
      const centre = this.geo.centres[i];
      if (!cell || !centre) return;
      const room = innerRadius(cell, centre);
      const rng = createRng(`${r.id}:decor`);
      if (r.terrain && r.fog !== 'unseen') this.decorate(r.terrain, centre, room, rng);
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      if (r.isCapital && owner) {
        const castle = this.add
          .image(
            centre[0],
            centre[1] + 6,
            buildingTexture(COLOR_FACTION[owner.color % 12] ?? 'blue', 'castle'),
          )
          .setOrigin(0.5, 0.85)
          .setScale(BUILDING_SCALE)
          .setDepth(10 + centre[1]);
        this.world.add(castle);
      } else if (owner && r.fog !== 'unseen') {
        const house = this.add
          .image(
            centre[0],
            centre[1] + 4,
            buildingTexture(COLOR_FACTION[owner.color % 12] ?? 'blue', 'house1'),
          )
          .setOrigin(0.5, 0.85)
          .setScale(BUILDING_SCALE)
          .setDepth(10 + centre[1]);
        this.world.add(house);
        this.closeObjects.push(house);
        this.houses.push(house);
      }
      if (r.sites?.length && r.fog !== 'unseen') this.drawSites(r, centre, room, r.isCapital);
    });
  }

  private decorate(terrain: string, [cx, cy]: Pt, room: number, rng: ReturnType<typeof createRng>) {
    const keys =
      terrain === 'forest'
        ? ['ts:tree:1', 'ts:tree:2', 'ts:tree:4']
        : terrain === 'mountain'
          ? ['ts:rock:1', 'ts:rock:3', 'ts:rock:4']
          : ['ts:bush:1', 'ts:bush:2'];
    const count = terrain === 'forest' ? 5 : terrain === 'mountain' ? 4 : 2;
    for (let k = 0; k < count; k++) {
      // Decorations hug the territory's edge; the middle is for the sites and the nameplate.
      const a = rng.next() * Math.PI * 2;
      const d = room * (0.78 + rng.next() * 0.18);
      const x = cx + Math.cos(a) * d;
      const y = cy + Math.sin(a) * d;
      const key = rng.pick(keys);
      if (!this.textures.exists(key)) continue;
      const scale = key.startsWith('ts:tree') ? 0.22 : key.startsWith('ts:rock') ? 0.42 : 0.3;
      const img = this.add
        .image(x, y, key, 0)
        .setOrigin(0.5, 0.9)
        .setScale(scale)
        .setDepth(10 + y);
      this.world.add(img);
      this.closeObjects.push(img);
    }
  }

  /**
   * Sites on an arc around the centre, opening downwards where the nameplate hangs. The castle or house sits
   * in the middle; the arc keeps clear of it. Each site has its ★ on a small paper chip right under it.
   */
  private drawSites(r: MapViewRegion, [cx, cy]: Pt, room: number, capital: boolean) {
    const sites = r.sites ?? [];
    const n = sites.length;
    const radius = Math.max(capital ? 60 : 50, Math.min(room * 0.82, capital ? 66 : 56));
    const span = Math.min(Math.PI * 1.45, (n - 1) * (SITE_STEP / radius));
    const faded = r.fog === 'remembered' ? 0.7 : 1;
    sites.forEach((s, k) => {
      const a = -Math.PI / 2 + (n > 1 ? -span / 2 + (span * k) / (n - 1) : 0);
      const x = cx + Math.cos(a) * radius;
      const y = cy + Math.sin(a) * radius - 4;
      const icon = SITE_ICON[s.kind];
      const parts: Phaser.GameObjects.GameObject[] = [];
      if (this.textures.exists(icon.key)) {
        const img = this.add.image(0, 0, icon.key, icon.frame ?? 0).setOrigin(0.5, 0.75);
        img.setScale((SITE_BOX / Math.max(img.width, img.height)) * (s.kind === 'forest' ? 1.45 : 1.1));
        parts.push(img);
        if (this.levels.has(`${r.id}:${k}`)) this.siteImg.set(`${r.id}:${k}`, img);
      }
      const chip = this.add.graphics();
      const cw = 3 * STAR + 8;
      const ch = STAR + 4;
      const top = SITE_BOX * 0.3 + 2;
      chip.fillStyle(WORLD.paper, 1).fillRoundedRect(-cw / 2, top, cw, ch, ch / 2);
      chip.lineStyle(1.5, WORLD.ink, 1).strokeRoundedRect(-cw / 2, top, cw, ch, ch / 2);
      parts.push(chip);
      for (let st = 0; st < 3; st++) {
        // Filled stars from the start (right) side, as Arabic reads.
        parts.push(
          this.add
            .image((1 - st) * STAR, top + ch / 2, st < s.stars ? STAR_KEY : STAR_EMPTY_KEY)
            .setDisplaySize(STAR, STAR),
        );
      }
      this.sitePos.set(`${r.id}:${k}`, [x, y]);
      const marker = this.add
        .container(x, y, parts)
        .setDepth(12 + y)
        .setAlpha(faded);
      this.world.add(marker);
      this.closeObjects.push(marker);
    });
  }

  private drawClouds() {
    this.view_.regions.forEach((r, i) => {
      if (r.fog !== 'unseen') return;
      const c = this.geo.centres[i];
      if (!c) return;
      const rng = createRng(`${r.id}:cloud`);
      const key = rng.pick(['ts:cloud:1', 'ts:cloud:2', 'ts:cloud:3', 'ts:cloud:5']);
      if (!this.textures.exists(key)) return;
      const x = c[0] + (rng.next() - 0.5) * 30;
      const img = this.add
        .image(x, c[1] + (rng.next() - 0.5) * 30, key)
        .setScale(0.34)
        .setAlpha(0.92)
        .setDepth(3000 + c[1]);
      this.world.add(img);
      this.clouds.push({ img, x, phase: rng.next() * Math.PI * 2 });
    });
  }

  // ---------------------------------------------------------------- labels

  /**
   * Paper pill with ink border. Text never shrinks below its size (13 px): a long label is shortened with
   * `shorten(cut)` (cut = letters to drop) until it fits `maxW`.
   */
  private chip(
    text: string,
    colour: number | null,
    maxW: number,
    size = 13,
    shorten?: (cut: number) => string,
  ) {
    const dot = colour === null ? 0 : 14;
    const make = (label: string) => {
      const t = kitText(this, 0, 0, `‏${label}`, { size, bold: true, align: 'center' }).setOrigin(0.5);
      t.setResolution(this.pixelRatio);
      return t;
    };
    let t = make(text);
    for (let cut = 1; shorten && t.width + 20 + dot > maxW && cut < 14; cut++) {
      t.destroy();
      t = make(shorten(cut));
    }
    const w = Math.min(maxW, Math.ceil(t.width) + 20 + dot);
    t.setX(-dot / 2);
    const h = 26;
    const bg = this.add.graphics();
    bg.fillStyle(WORLD.paper, 1).fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    bg.lineStyle(2, WORLD.ink, 1).strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
    const parts: Phaser.GameObjects.GameObject[] = [bg, t];
    if (colour !== null) {
      // Owner colour on the start (right) side: who the land belongs to at a glance.
      const d = this.add.graphics();
      d.fillStyle(colour, 1).fillCircle(w / 2 - 13, 0, 6);
      d.lineStyle(1.5, WORLD.ink, 1).strokeCircle(w / 2 - 13, 0, 6);
      parts.push(d);
    }
    const c = this.add.container(0, 0, parts);
    return { c, w };
  }

  private makeNameplates() {
    this.view_.regions.forEach((r, i) => {
      if (r.fog === 'unseen' || !r.name) return;
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      const mine = r.ownerId !== null && r.ownerId === this.view_.myKingdomId;
      const who = owner ? (mine ? 'إنت' : owner.name) : 'قطاع طرق';
      const name = r.name;
      const status = this.politicsLabel(r.ownerId);
      const suffix = status ? ` · ${status}` : '';
      const { c } = this.chip(
        `${name} · ${who}${suffix}`,
        owner ? playerColor(owner.color) : WORLD.neutral,
        status ? 220 : 170,
        13,
        (cut) =>
          `${clipName(name, Math.max(3, name.length - cut))} · ${clipName(who, Math.max(3, who.length - cut))}${suffix}`,
      );
      if (r.fog === 'remembered') c.setAlpha(0.8);
      this.hud.add(c);
      this.nameplates.push({ region: i, obj: c, dy: r.isCapital ? 46 : 40 });
    });
  }

  private makeFarChips() {
    const mine = this.view_.myKingdomId;
    const ordered = [...this.view_.kingdoms].sort((a, b) => +(b.id === mine) - +(a.id === mine));
    for (const k of ordered) {
      const region = this.view_.regions.findIndex((r) => r.id === k.capitalRegionId);
      if (region < 0) continue;
      const isMe = k.id === mine;
      const count = arDigits(k.regionCount);
      const name = isMe ? `${k.name} · إنت` : k.name;
      const status = this.politicsLabel(k.id);
      const suffix = status ? ` · ${status}` : '';
      const compact = this.politicsLabel(k.id, true);
      const full = this.chip(
        `${name} · ${count}${suffix}`,
        null,
        status ? 190 : 140,
        13,
        (cut) => `${clipName(name, Math.max(4, name.length - cut))} · ${count}${suffix}`,
      );
      const short = this.chip(
        `${isMe ? 'إنت' : clipName(k.name, 5)}${compact ? ` ${compact}` : ''}`,
        null,
        compact ? 102 : 72,
        13,
        (cut) => `${clipName(k.name, Math.max(2, 5 - cut))}${compact ? ` ${compact}` : ''}`,
      );
      const flag = this.add.image(0, 0, flagKey(this, k.color)).setScale(0.5).setOrigin(0.27, 0.92);
      let ring: Phaser.GameObjects.Graphics | null = null;
      if (isMe) {
        ring = this.add.graphics();
        ring.lineStyle(3, 0xffffff, 1).strokeCircle(0, 0, 11);
        ring.lineStyle(1.5, WORLD.ink, 1).strokeCircle(0, 0, 13);
        this.hud.add(ring);
      }
      this.hud.add([full.c, short.c, flag]);
      this.farChips.push({
        kingdom: k.id,
        region,
        flag,
        ring,
        full: full.c,
        compact: short.c,
        w: full.w,
        compactW: short.w,
      });
    }
  }

  private screen([x, y]: Pt): Pt {
    return [(x - this.x) * this.zoom + this.view.width / 2, (y - this.y) * this.zoom + this.view.height / 2];
  }

  protected override zoomed() {
    if (!this.ui) return;
    this.ui.setSize(this.scale.width, this.scale.height);
    const tier = this.zoom >= CLOSE_ZOOM ? 'close' : 'far';
    if (tier !== this.tier) {
      this.tier = tier;
      for (const o of this.closeObjects)
        (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(tier === 'close');
    }
    for (const p of this.nameplates) {
      const c = this.geo.centres[p.region];
      if (!c) continue;
      const [sx, sy] = this.screen([c[0], c[1] + p.dy]);
      const on =
        tier === 'close' && sx > -80 && sx < this.view.width + 80 && sy > -20 && sy < this.view.height + 20;
      p.obj.setVisible(on);
      if (on) p.obj.setPosition(sx, sy + 12);
    }
    this.applyRoads();
    this.layoutFar(tier === 'far');
    this.armies?.update(gameNow());
  }

  private layoutFar(on: boolean) {
    const anchors = this.farChips.map((f) => {
      const c = this.geo.centres[f.region] as Pt;
      return this.screen(c);
    });
    const key = on ? anchors.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(';') : 'off';
    if (key === this.lastLayout) return;
    this.lastLayout = key;
    if (!on) {
      for (const f of this.farChips) {
        f.full.setVisible(false);
        f.compact.setVisible(false);
        f.flag.setVisible(false);
        f.ring?.setVisible(false);
      }
      return;
    }
    const spots = placeLabels(
      this.farChips.map((f, i) => ({
        x: (anchors[i] as Pt)[0],
        y: (anchors[i] as Pt)[1],
        w: f.w,
        h: 24,
        compactW: f.compactW,
      })),
      { w: this.view.width, h: this.view.height, top: TOP_INSET, bottom: BOTTOM_INSET },
    );
    this.farChips.forEach((f, i) => {
      const [ax, ay] = anchors[i] as Pt;
      const s = spots[i];
      f.flag.setVisible(true).setPosition(ax, ay);
      f.ring?.setVisible(true).setPosition(ax, ay);
      f.full.setVisible(!!s && !s.compact);
      f.compact.setVisible(!!s && s.compact);
      if (s) (s.compact ? f.compact : f.full).setPosition(s.x, s.y);
    });
  }

  // ---------------------------------------------------------------- input and motion

  protected tap(x: number, y: number) {
    const army = this.targets ? null : (this.armies?.hit(x, y) ?? null);
    if (army && this.onArmy) {
      this.onArmy(army);
      return;
    }
    const i = this.geo.regionAt(x, y);
    if (i === null) {
      this.selected = null;
      this.drawSelection();
      this.onSelect(null);
      return;
    }
    if (this.tier === 'far' && !this.targets) {
      // Far-zoom territories are smaller than a finger: fly in first, open the card on the next tap.
      this.focus(x, y, OPENING_ZOOM);
      return;
    }
    this.selected = i;
    this.drawSelection();
    this.onSelect(this.region(i).id);
  }

  private drawSelection() {
    const g = this.selection;
    g.clear();
    if (this.selected === null) return;
    const cell = this.geo.cells[this.selected];
    if (!cell) return;
    g.lineStyle(9, WORLD.ink, 0.5).strokePoints(this.poly(cell), true, true);
    g.lineStyle(5, 0xffffff, 1).strokePoints(this.poly(cell), true, true);
  }

  protected override animate(time: number) {
    this.armies?.update(gameNow());
    if (this.reduced) return;
    // Smoke rises from a burned site (its cause: the raid), puffs loop upward and fade.
    for (const sm of this.smokes)
      sm.puffs.forEach((p, k) => {
        const t = (time / 2400 + sm.phase + k / 3) % 1;
        p.setPosition(sm.x + Math.sin(t * 6 + k) * 3, sm.y - 8 - t * 30).setAlpha(0.55 * (1 - t));
        p.setRadius(4 + t * 7);
      });
    if (this.targetGfx && this.targets) this.targetGfx.setAlpha(0.65 + 0.35 * Math.sin(time / 260));
    // Clouds drift a little over unknown land (motion with a cause: the fog).
    for (const c of this.clouds) c.img.setX(c.x + Math.sin(time / 2600 + c.phase) * 8);
  }

  protected override motionChanged() {
    if (this.reduced) for (const c of this.clouds) c.img.setX(c.x);
    this.armies?.motionChanged();
  }
}

function clipName(s: string, max: number) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
