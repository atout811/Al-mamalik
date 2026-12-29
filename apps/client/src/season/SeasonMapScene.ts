import { CAPITAL_KEY, buildingVariant } from './capitalArt.ts';
import { HOUSE_KEY, loadSeasonBuildings, slotBuildingKey } from './seasonBuildings.ts';
import {
  PALM_SHEETS,
  createSeasonEnvironmentAnims,
  loadSeasonEnvironment,
  siteSheetKey,
} from './seasonEnvironment.ts';
/**
 * The season's world map (step 3), the home screen of a running season. One round island in the Tiny Swords
 * diorama style (docs/visual-language.md): territories with owner-colour borders, roads, site sprites with ★,
 * castles at capitals, clouds over land nobody has seen.
 *
 * Two zooms: close (region names at the closest band, sites; stars and levels at the closest band) and far (a flag and a name chip at every
 * capital). Labels live on a second, unzoomed camera so they keep one readable size at any zoom; far-zoom
 * chips are placed so they never overlap. Tapping a region at the close zoom opens its card; at the far zoom
 * it flies in first, because far-zoom territories are smaller than a finger.
 */
import Phaser from 'phaser';
import {
  createRng,
  decreeMultiplier,
  type BuildQueueEntryView,
  type StockCost,
  type TrainingEntryView,
  type MapArmyView,
  type MapWarningView,
  type SeasonMapView,
  type MapViewRegion,
} from '@mamalik/shared';
import { gameNow } from './gameClock.ts';
import { MapArmies } from './mapArmies.ts';
import { mapSoldierTexture, preloadMapSoldiers } from './mapSoldiers.ts';
import {
  liveProgress,
  onRoad,
  pointAlong,
  roadCurve,
  segmentKey,
  settleChipText,
  visibleWarningLeg,
  WARNING_SHEET_MAX_HEIGHT,
  type ArmyGroup,
} from './marchView.ts';
import { arDigits } from '../digits.ts';
import {
  arabBannerKey,
  DOME_KEY,
  ensureArabicDioramaArt,
  GATE_KEY,
  PALM_KEYS,
} from '../ui/arabicDioramaArt.ts';
import { AtlasScene } from '../ui/AtlasScene.ts';
import { emblemIconKey } from '../ui/emblemArt.ts';
import { markDirty } from '../ui/gameLife.ts';
import { guideHand, tapHand } from '../ui/kit/guideSpot.ts';
import { gemKey, kitText, paintedTexture, playerColor, prepareKit, shade, WORLD } from '../ui/kit/index.ts';
import { registerPaletteSwapFilter } from '../ui/shaders/paletteSwapFilter.ts';
import { registerWaveFilters, WindSwayController } from '../ui/shaders/waveShaders.ts';
import {
  buildingTexture,
  fxKey,
  loadTsAssets,
  registerTsAnimations,
  T_FOAM,
  T_SHADOW,
  T_WATER,
  unitTexture,
  type Faction,
  type TsBuilding,
} from '../ui/tsAssets.ts';
import { wavingFlagKey } from '../screens/roomArt.ts';
import { LandTaken } from './landTaken.ts';
import { heldBack, landChanges, MOST_SHOWN, ownersOf, type LandChange, type Owners } from './landChanges.ts';
import { colorTexture, factionsFor } from './factionArt.ts';
import { MapAtmosphere, resolveMapMood, type TorchAnchor } from './mapAtmosphere.ts';
import { GROUND_TILESETS, loadArabianBiomes, groundPieces, SeaLife, WATER_ROCKS } from './mapGround.ts';
import { addCrossings, planRivers, RiverFlow, waterDistance, type River } from './mapRivers.ts';
import { planMountains } from './mapMountains.ts';
import { MapBake } from './mapBake.ts';
import { cullOutside } from './mapCull.ts';
import { FrameShare } from '../ui/frameShare.ts';
import { MapLife } from './mapLife.ts';
import { LANDMARK_HEIGHT, landmarkTexture, loadLandmarkArt } from './landmarkArt.ts';
import { mapRoad } from './mapPasses.ts';
import { CastleOmen, loadOmenArt, omenArtReady, type OmenStage } from './castleOmen.ts';
import { buildIslandsGeometry } from './islandsGeometry.ts';
import { paintMist } from './mapWoods.ts';
import { MapHomeUi, type HomeUiHandlers, type HomeUiState } from './mapHomeUi.ts';
import { MapBuild } from './mapBuild.ts';
import { MapArmyUi } from './mapArmyUi.ts';
import { nextArmy, type ArmyRingId } from './armyView.ts';
import { levelLook, type BuildTarget, type RingOption } from './buildRing.ts';
import type { RegionTab } from './regionBuildCard.ts';
import {
  buildArt,
  buildDockId,
  guessMoveStart,
  moveDockId,
  movingArmies,
  trainArt,
  trainDockId,
  type DockDone,
} from './workDock.ts';
import { seasonClock } from './seasonClock.ts';
import {
  buildKingdomsGeometry,
  buildSeasonGeometry,
  offsetInward,
  turnOf,
  innerRadius,
  inset,
  placeLabels,
  type Pt,
  type SeasonGeometry,
} from './mapGeometry.ts';
import {
  detailVisible,
  isClearOfPoints,
  midKingdomAlpha,
  nameAlpha,
  nameScale,
  siteArcPositions,
  territoryEdgeRuns,
} from './mapDeclutter.ts';
import {
  ensureSiteTextures,
  SITE_ANIM,
  SITE_ICON,
  SITE_TEXTURES,
  STAR_EMPTY_KEY,
  STAR_KEY,
} from './siteArt.ts';

/** Screen px per world unit at which the close zoom (sites, nameplates) takes over from the far zoom. */
export const CLOSE_ZOOM = 0.85;
/** Region names fade in from NAME_ZOOM_FROM to full at NAME_ZOOM_FULL; below that they would cover the land. */
export const NAME_ZOOM_FROM = 1.0;
export const NAME_ZOOM_FULL = 1.2;
/** Name text scales with zoom around NAME_SCALE_REF, kept within [NAME_SCALE_MIN, NAME_SCALE_MAX]. */
const NAME_SCALE_REF = 1.2;
const NAME_SCALE_MIN = 0.8;
const NAME_SCALE_MAX = 1.1;
/** Star badges and building level discs show from this zoom up, and always on the picked region. */
export const DETAIL_ZOOM = 1.4;
const OPENING_ZOOM = 1.15;
const MAX_ZOOM = 2.4;
/** Labels sit below this many px of top chrome (the season chip) and above this much bottom room. */
const TOP_INSET = 136;
const BOTTOM_INSET = 12;
const WARNING_COLOR = 0x8a2a20;

/** Fallback terrain wash, only used when the ground tilesets failed to load. */
const TERRAIN_TINT: Record<string, { color: number; alpha: number }> = {
  plains: { color: 0xc8dc8a, alpha: 0.18 },
  pasture: { color: 0x99cc66, alpha: 0.18 },
  forest: { color: 0x3f7a3a, alpha: 0.22 },
  mountain: { color: 0x8e9a86, alpha: 0.3 },
  river: { color: 0x6cc0a8, alpha: 0.18 },
  gold_mine: { color: 0xd9b854, alpha: 0.2 },
  ruins: { color: 0xb8a374, alpha: 0.2 },
  great_citadel: { color: 0xd9c08a, alpha: 0.2 },
};

const ROAD = { width: 5, colour: 0xd9c08a, edge: 0x8a5a3a, gap: 30 };
const SITE_BOX = 26;
const STAR = 12;
/** Centre-to-centre distance between neighbouring site markers, so each ★ group reads as its own. */
const SITE_STEP = 52;
/** Centre-to-centre distance between neighbouring slot spots, widened cleanly in Spotlight mode. */
const SLOT_STEP = 38;
const SLOT_DY = 36;
const SLOT_STEP_SPOTLIGHT = 54;
const SLOT_DY_SPOTLIGHT = 44;
/** Landmark scale hierarchy: castles dominate, region houses sit mid-size, sites stay compact. */
const CAPITAL_SCALE = 0.34;
const HOUSE_SCALE = 0.27;
/** Active 60 FPS window after interaction; after this, open-map ambient life drops to a gentle 12 FPS cadence. */
const IDLE_SETTLE_MS = 1200;
/** Gentle diorama cadence (~12 FPS) while idle on the open map; drops to 0 FPS under sheets or reduced motion. */
const AMBIENT_FRAME_MS = 84;

/** Trim `trimPx` off both ends of a polyline so roads stop cleanly at settlement courtyards instead of stabbing under castles. */
function trimPolyline(pts: readonly Pt[], trimStart: number, trimEnd: number): Pt[] {
  if (pts.length < 2) return [...pts];
  const dists = [0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1] as Pt;
    const b = pts[i] as Pt;
    dists.push((dists[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = dists[dists.length - 1] as number;
  if (total <= trimStart + trimEnd + 12) return [];
  const sampleAt = (target: number): Pt => {
    for (let i = 1; i < dists.length; i++) {
      const d0 = dists[i - 1] as number;
      const d1 = dists[i] as number;
      if (target <= d1 || i === dists.length - 1) {
        const t = d1 > d0 ? (target - d0) / (d1 - d0) : 0;
        const a = pts[i - 1] as Pt;
        const b = pts[i] as Pt;
        return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      }
    }
    return pts[pts.length - 1] as Pt;
  };
  const out: Pt[] = [sampleAt(trimStart)];
  for (let i = 1; i < pts.length - 1; i++) {
    const d = dists[i] as number;
    if (d > trimStart && d < total - trimEnd) out.push(pts[i] as Pt);
  }
  out.push(sampleAt(total - trimEnd));
  return out;
}

/** Stroke a polyline as a hand-drawn cartographic dashed line (avoids harsh geometric Voronoi grids). */
function strokeDashed(
  g: Phaser.GameObjects.Graphics,
  pts: readonly Pt[],
  dash: number,
  gap: number,
  closed: boolean,
) {
  if (pts.length < 2) return;
  const count = closed ? pts.length : pts.length - 1;
  const period = dash + gap;
  let carry = 0;
  for (let i = 0; i < count; i++) {
    const a = pts[i] as Pt;
    const b = pts[(i + 1) % pts.length] as Pt;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 0.5) continue;
    let d = 0;
    while (d < len) {
      const inPeriod = (carry + d) % period;
      if (inPeriod < dash) {
        const seg = Math.min(dash - inPeriod, len - d);
        const t0 = d / len;
        const t1 = (d + seg) / len;
        g.lineBetween(a[0] + dx * t0, a[1] + dy * t0, a[0] + dx * t1, a[1] + dy * t1);
        d += seg;
      } else {
        d += Math.min(period - inPeriod, len - d);
      }
    }
    carry = (carry + len) % period;
  }
}

/**
 * Soft worn dirt footpath: trimmed cleanly outside settlement courtyards so roads never form a thick spiderweb
 * through castles and resource sites. Stronger when `emph` is true (e.g. while planning a march).
 */
function paintRoad(
  g: Phaser.GameObjects.Graphics,
  rawPts: readonly Pt[],
  faint: boolean,
  emph = false,
  painted = false,
) {
  const pts = painted ? trimPolyline(rawPts, 24, 24) : trimPolyline(rawPts, 38, 38);
  if (pts.length < 2) return;
  const n = pts.length - 1;
  // A painted road keeps its width to the doorstep; only its last step fades.
  const fade = (i: number) =>
    painted ? (i === 0 || i === n ? 0.7 : 1) : Math.min(1, Math.min(i, n - i) / 3);
  const side = (c: Pt, d: Pt, w: number, f: number): Pt => {
    const l = Math.hypot(d[0] - c[0], d[1] - c[1]) || 1;
    const k = (w / 2) * (0.2 + 0.8 * f);
    return [(-(d[1] - c[1]) / l) * k, ((d[0] - c[0]) / l) * k];
  };
  const ribbon = (w: number, colour: number, alpha: number) => {
    for (let i = 0; i < n; i++) {
      const p = pts[i] as Pt;
      const q = pts[i + 1] as Pt;
      const o1 = side(pts[Math.max(0, i - 1)] as Pt, q, w, fade(i));
      const o3 = side(p, pts[Math.min(n, i + 2)] as Pt, w, fade(i + 1));
      const mid = (fade(i) + fade(i + 1)) / 2;
      g.fillStyle(colour, alpha * (faint ? 0.32 : 1) * (0.15 + 0.85 * mid));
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
  if (painted) {
    // Packed sand with a dark verge, a lit middle and a few stones: the same warm stone as the ridges.
    const w = emph ? 9 : 7.5;
    ribbon(w + 3, 0x5a3a20, 0.4);
    ribbon(w, 0xc79a62, 0.95);
    ribbon(w - 3.5, 0xe9cd94, 0.9);
    if (faint) return;
    for (let i = 2; i < n - 1; i += 2) {
      const [x, y] = pts[i] as Pt;
      const s = i % 4 ? 1 : -1;
      g.fillStyle(0x8a6238, 0.8).fillCircle(x + s * 3.6, y + s * 1.4, 1.1);
      g.fillStyle(0xfbe9c0, 0.8).fillCircle(x - s * 2.6, y + s * 0.8, 0.8);
    }
    return;
  }
  const w = emph ? ROAD.width : 3.4;
  ribbon(w + 2.2, ROAD.edge, emph ? 0.42 : 0.26);
  ribbon(w - 0.6, ROAD.colour, emph ? 0.88 : 0.56);
}

type Label = {
  region: number;
  obj: Phaser.GameObjects.Container;
  /** Anchor offset from the region centre (world units) before projecting. */
  dy: number;
  /** A plain region name: fades and scales with zoom. Other labels (status chips) keep full size. */
  name?: boolean;
  /** Everything a name shows, so an unchanged one is kept. */
  key?: string;
};

/** A star badge or level disc, shown only at the closest zoom or on the picked region. */
type DetailBadge = { obj: Phaser.GameObjects.GameObject; region: number };
type FarChip = {
  key: string;
  kingdom: string;
  region: number;
  flag: Phaser.GameObjects.Sprite;
  ring: Phaser.GameObjects.Graphics | null;
  full: Phaser.GameObjects.Container;
  compact: Phaser.GameObjects.Container;
  w: number;
  compactW: number;
};

type PaintedLand = { ground: Phaser.GameObjects.Image | null; rivers: readonly River[] };

/** One piece of a map redraw; true: it has more to do and wants the next frame too. */
type Step = () => unknown;

export class SeasonMapScene extends AtlasScene {
  /** The newest map from the server, while some of its lands still wait to be shown changing hands. */
  private latest: { map: SeasonMapView; fetchedAt: number } | null = null;
  private taking: LandTaken | null = null;
  /** Pieces of a map redraw still to be drawn, one per frame. */
  private steps: Step[] = [];
  /** Lands shown one after the other so far. */
  private shown = 0;
  /** Nothing covers the map, so a land changing hands would be seen. */
  mayShow: () => boolean = () => true;
  /** Lands start or stop changing hands on the screen. */
  onShowing: ((on: boolean) => void) | null = null;
  /** The player has now seen the map with these owners. */
  onOwners: ((owners: Owners) => void) | null = null;

  private geo: SeasonGeometry;
  private world!: Phaser.GameObjects.Layer;
  private hud!: Phaser.GameObjects.Layer;
  private ui!: Phaser.Cameras.Scene2D.Camera;
  private closeObjects: Phaser.GameObjects.GameObject[] = [];
  private nameplates: Label[] = [];
  private midKingdomLabels: { key: string; region: number; obj: Phaser.GameObjects.Container }[] = [];
  private details: DetailBadge[] = [];
  private farChips: FarChip[] = [];
  private landmarks = new Map<number, Phaser.GameObjects.Image>();
  private clouds: { img: Phaser.GameObjects.Image; x: number; y: number; phase: number }[] = [];
  private sea: SeaLife | null = null;
  private rivers: readonly River[] = [];
  private riverFlow: RiverFlow | null = null;
  private life: MapLife | null = null;
  /** True once the land is painted from the pack tiles (false: the flat drawn fallback). */
  private painted = false;
  private atmosphere: MapAtmosphere | null = null;
  private moodChecked = -1e9;
  private castles: Phaser.GameObjects.GameObject[] = [];
  private banners: {
    img: Phaser.GameObjects.Image;
    x: number;
    y: number;
    ctrl: WindSwayController | null;
  }[] = [];
  private selection!: Phaser.GameObjects.Graphics;
  private tier: 'close' | 'far' | null = null;
  private lastLayout = '';
  private selected: number | null = null;
  private readonly ownerOf = new Map<string, { name: string; color: number }>();
  /** Where each drawn site marker stands (`regionId:position`), for the building pawns. */
  private readonly sitePos = new Map<string, Pt>();
  /** The painted ground and river crossings, replaced together. */
  private land: Phaser.GameObjects.Image[] = [];
  /** Regions whose sites and decorations are on the map. */
  private readonly drawnRegions = new Set<string>();
  /** Own sites' sprites (`regionId:position`): faded while nothing is built, with a level badge once built. */
  private readonly siteImg = new Map<string, Phaser.GameObjects.Image | Phaser.GameObjects.Sprite>();
  private levels = new Map<string, number>();
  private queue: readonly BuildQueueEntryView[] = [];
  private builders: Phaser.GameObjects.GameObject[] = [];
  private roadsOwn: Phaser.GameObjects.Graphics | null = null;
  private roadsAll: Phaser.GameObjects.Graphics | null = null;
  private roadsFar: Phaser.GameObjects.Graphics | null = null;
  private allRoads = false;
  /** Landmark seasons: regions with the castle or a tower. */
  private landmarkRegions: ReadonlySet<string> = new Set();
  /** Kingdoms map: one soft mist over all unseen land. */
  private mist: Phaser.GameObjects.Image | null = null;
  /** Each drawn road's points, from the first id of its key to the second. */
  private readonly roadPts = new Map<string, { from: string; pts: Pt[] }>();
  private armies: MapArmies | null = null;
  private fetchedAt = gameNow();
  /** Territory wash, fog, seams, borders and roads: drawn once into a texture, not every frame. */
  private bake: MapBake | null = null;
  private houses: Phaser.GameObjects.Image[] = [];
  private marks: Phaser.GameObjects.GameObject[] = [];
  private targetGfx: Phaser.GameObjects.Graphics | null = null;
  private targets: Set<string> | null = null;
  private warningGfx?: Phaser.GameObjects.Graphics;
  private warningId: string | null = null;
  private warningBaseOverscan: number | null = null;
  private ownerSig = '';
  private politicsSig = '';
  /** A tap on an army marker (merged armies come as one group). */
  onArmy: ((g: ArmyGroup) => void) | null = null;
  /** Building on the map (ring menu): an order was tapped, a cancel was confirmed, a button is off (a toast). */
  onOrder: ((t: BuildTarget, o: RingOption) => void) | null = null;
  onCancelBuild: ((q: BuildQueueEntryView) => void) | null = null;
  onExplain: ((text: string) => void) | null = null;
  onOpenRegion: ((regionId: string, opts?: { tab?: RegionTab; slot?: number }) => void) | null = null;
  onZoomTier: ((tier: 'close' | 'far') => void) | null = null;
  onHomeUi: HomeUiHandlers | null = null;
  private homeUi: MapHomeUi | null = null;
  private homeUiState: HomeUiState | null = null;
  onSpotlightTrain: ((regionId: string) => void) | null = null;
  onSpotlightFormation: ((regionId: string) => void) | null = null;
  /** What is happening at the castle: nothing, a sandstorm, or the scorpion out of it. */
  private omenStage: OmenStage | null = null;
  /** Sanad's sheet is over a map that is being shown: it goes on moving, unlike under any other sheet. */
  staged = false;
  /** A tap on what is at the castle. */
  onOmen: (() => void) | null = null;
  private omen: CastleOmen | null = null;
  private build: MapBuild | null = null;
  private spotlightRegionId: string | null = null;
  private spotlightGfx: Phaser.GameObjects.Graphics | null = null;
  private farDramaGfx: Phaser.GameObjects.Graphics | null = null;
  private farDramaObjs: Phaser.GameObjects.GameObject[] = [];
  private farDramaBadges: { capitalRegionIdx: number; container: Phaser.GameObjects.Container }[] = [];
  private farDramaKey: string | null = null;
  private slotBuilders: {
    regionId: string;
    position: number;
    x: number;
    y: number;
    objs: (Phaser.GameObjects.GameObject & { x: number; y: number })[];
    dustTween?: Phaser.Tweens.Tween;
    bar?: { g: Phaser.GameObjects.Graphics; x: number; y: number; q: BuildQueueEntryView };
  }[] = [];
  private builderPawns: Phaser.GameObjects.Sprite[] = [];
  private lastActivityAt = 0;
  private lastAmbientTick = -1e9;
  private ambientPaused = false;
  private dockHidden_ = false;
  private pendingBusy = false;
  private pendingBottomOffset: number | null = null;
  private pendingFocusRegionId: string | null = null;
  private pendingWarning: MapWarningView | null = null;
  private lastProgressTick = -1e9;
  /** Free armies (v2.1): banners, the ring around a tapped one, the walk of fresh soldiers. */
  private armyUi: MapArmyUi | null = null;
  onArmyAction: ((id: ArmyRingId | 'rename', armyId: string) => void) | null = null;
  private readonly moveStarts = new Map<string, number>();
  private cycleId: string | null = null;
  private dimGfx: Phaser.GameObjects.Graphics | null = null;
  private picked: string | null = null;
  private bars: { g: Phaser.GameObjects.Graphics; x: number; y: number; q: BuildQueueEntryView }[] = [];
  private barsAt = -1e9;
  /** Chips over land I just took, counting down to full output. */
  private settling: { region: number; until: number; text: string; obj: Phaser.GameObjects.Container }[] = [];

  constructor(
    host: HTMLDivElement,
    private readonly pixelRatio: number,
    private view_: SeasonMapView,
    private readonly onSelect: (regionId: string | null) => void,
  ) {
    const geo = view_.season.kingdomsMap
      ? view_.season.kingdomsMap.islands
        ? buildIslandsGeometry(view_.regions, view_.season.kingdomsMap.islands)
        : buildKingdomsGeometry(view_.regions)
      : buildSeasonGeometry(view_.regions);
    const fit = geo.land ? [geo.land.w * 1.08, geo.land.h * 1.1] : [geo.size * 0.96, geo.size * 0.98];
    super(host, pixelRatio, geo.size, geo.size, fit[0] as number, fit[1] as number, 1, {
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
    loadArabianBiomes(this);
    loadSeasonEnvironment(this);
    loadLandmarkArt(this);
    preloadMapSoldiers(this);
    loadSeasonBuildings(this, true);
    // Colours 4–11 are palette swaps of the blue sheets (factionArt.ts).
    const factions = factionsFor(this.view_.kingdoms.map((k) => k.color));
    loadTsAssets(this, {
      groups: ['buildings', 'terrain', 'units', 'ui', 'fx'],
      factions,
      buildings: ['castle', 'tower', 'barracks', 'house1'],
      units: ['pawn'],
      anims: ['run', 'idle', 'hammer'],
      arrows: false,
      fx: ['fire1', 'fire2', 'fire3', 'dust1'],
      tilesets: GROUND_TILESETS,
      terrainKeys: [
        T_WATER,
        T_FOAM,
        T_SHADOW,
        ...WATER_ROCKS,
        ...SITE_TEXTURES,
        'ts:tool:1',
        'ts:tree:1',
        'ts:tree:2',
        'ts:tree:3',
        'ts:tree:4',
        'ts:rock:1',
        'ts:rock:2',
        'ts:rock:3',
        'ts:rock:4',
        'ts:bush:1',
        'ts:bush:2',
        'ts:bush:3',
        'ts:bush:4',
        'ts:goldstone:1',
        'ts:goldstone:2',
        'ts:goldstone:3',
        'ts:goldstone:4',
        'ts:goldstone:5',
        'ts:goldstone:6',
        'ts:goldglow',
        'ts:sheep:idle',
        'ts:sheep:move',
        'ts:sheep:graze',
        'ts:cloud:1',
        'ts:cloud:2',
        'ts:cloud:3',
        'ts:cloud:5',
      ],
    });
  }

  /** A pack texture in a player's colour (palette-swapped for colours 4–11). */
  private tinted(color: number, keyOf: (f: Faction) => string): string {
    return colorTexture(this, color, keyOf);
  }

  private building(color: number, b: TsBuilding): string {
    return this.tinted(color, (f) => buildingTexture(f, b));
  }

  /** The pack's soft blob shadow on the ground under something `w` world units wide. */
  private shadow(x: number, y: number, w: number, list?: Phaser.GameObjects.GameObject[]) {
    if (!this.textures.exists(T_SHADOW)) return null;
    const s = this.add
      .image(x, y, T_SHADOW)
      .setScale(w / 90, (w / 90) * 0.42)
      .setAlpha(0.32)
      .setDepth(4.5);
    this.world.add(s);
    list?.push(s);
    return s;
  }

  /** What must be painted before the map can stand: done over several frames, so the phone never stops for it. */
  private opening: Generator<unknown, void, undefined> | null = null;
  /** The first ground, painted while the map was opening; `landPieces` takes it. */
  private firstLand: PaintedLand | null = null;

  override create() {
    this.opening = this.openingPieces();
  }

  /** The map opens: painting takes two thirds of the time. */
  private readonly openingShare = new FrameShare(12, 200, 2);
  /** The player is already looking at the map: what else moves needs its share. */
  private readonly landShare = new FrameShare(5, 40, 0.5);

  private *openingPieces() {
    const seen = () => this.view_.regions.map((r) => (r.fog === 'unseen' ? 0 : 1)).join('');
    let known: string;
    do {
      // A newer map can arrive meanwhile and show more land: paint again.
      known = seen();
      this.firstLand?.ground?.destroy();
      this.firstLand = yield* this.paintGround();
    } while (known !== seen());
    for (const k of this.view_.kingdoms) {
      if (this.textures.exists(CAPITAL_KEY)) yield buildingVariant(this, k.color, CAPITAL_KEY);
      if (this.textures.exists(HOUSE_KEY)) yield buildingVariant(this, k.color, HOUSE_KEY);
      yield wavingFlagKey(this, k.color);
    }
  }

  override update(time: number, delta: number) {
    if (!this.opening) {
      super.update(time, delta);
      return;
    }
    const opening = this.opening;
    let painted = false;
    const more = this.openingShare.run(() => {
      if (opening.next().done) return false;
      return (painted = true);
    });
    // Standing the map up has a frame of its own.
    if (more || painted) return;
    this.opening = null;
    this.stand();
  }

  /** Everything is painted: put the map on the screen. */
  private stand() {
    super.create();
    if (this.guideRegionId) this.flyToGuide();
    createSeasonEnvironmentAnims(this);
    if (this.pendingFocusRegionId) {
      const id = this.pendingFocusRegionId;
      this.pendingFocusRegionId = null;
      this.focusRegion(id);
    }
    if (this.pendingWarning) {
      const w = this.pendingWarning;
      this.pendingWarning = null;
      this.focusWarning(w);
    }
    // Let the map come on screen first; then what changed while the player was away.
    if (this.latest) this.time.delayedCall(700, () => this.showWaiting());
  }

  // ---------------------------------------------------------------- on-demand settle

  public override onDemandHeartbeatMs(): number {
    return Infinity;
  }

  protected override onActivity(): void {
    this.noteActivity();
  }

  private noteActivity(): void {
    this.lastActivityAt = performance.now();
    if (this.ambientPaused) this.setAmbientPaused(false);
    markDirty(this.game);
  }

  private hasActiveMotionOrTransientWork(): boolean {
    if (this.hasCameraMotion()) return true;
    if (this.load?.isLoading()) return true;
    if (this.tweens) {
      for (const tw of this.tweens.getTweens()) {
        if (!tw.isInfinite && tw.isPlaying()) return true;
      }
    }
    if (this.sys?.updateList) {
      for (const obj of this.sys.updateList.getActive()) {
        const anims = (obj as { anims?: Phaser.Animations.AnimationState }).anims;
        if (anims?.isPlaying && anims.currentAnim && anims.currentAnim.repeat !== -1) {
          return true;
        }
      }
    }
    return false;
  }

  public override isRenderBusy(): boolean {
    // Nothing to draw yet: a slow phone keeps the time for loading and painting (`create` asks for the first frame).
    if (!this.ready) return false;
    if (this.hasActiveMotionOrTransientWork()) return true;
    if (this.reduced || this.dockHidden_) return false;
    return performance.now() - this.lastActivityAt < IDLE_SETTLE_MS;
  }

  private hasLiveProgress(): boolean {
    if (this.bars.length > 0 || this.queue.length > 0 || this.settling.length > 0) return true;
    if (this.build?.hasPendingDock()) return true;
    return (
      this.view_.armies.some((a) => a.status !== 'idle') ||
      (this.view_.aid ?? []).some((aid) => aid.status === 'marching')
    );
  }

  private setAmbientPaused(paused: boolean): void {
    if (this.ambientPaused === paused) return;
    this.ambientPaused = paused;
    this.life?.setAmbientPaused(paused);
    this.sea?.setAmbientPaused(paused);
    this.riverFlow?.setAmbientPaused(paused);
    this.armies?.setAmbientPaused(paused);
    this.armyUi?.setAmbientPaused(paused);
    for (const f of this.farChips) {
      if (paused || this.reduced) {
        if (f.flag.anims?.isPlaying) f.flag.anims.pause();
      } else if (f.flag.anims?.isPaused) {
        f.flag.anims.resume();
      } else if (!f.flag.anims?.isPlaying && this.anims?.exists(f.flag.texture.key)) {
        f.flag.play(f.flag.texture.key);
      }
    }
    for (const pawn of this.builderPawns) {
      if (paused || this.reduced) {
        if (pawn.anims?.isPlaying) pawn.anims.pause();
      } else if (pawn.anims?.isPaused) {
        pawn.anims.resume();
      } else if (!pawn.anims?.isPlaying && this.anims?.exists(pawn.texture.key)) {
        pawn.play(pawn.texture.key);
      }
    }
    if (paused) {
      for (const b of this.banners) {
        if (b.ctrl) b.ctrl.active = false;
      }
    } else if (!this.reduced) {
      this.syncBannerWind(this.time?.now ?? 0);
    }
    if (this.tweens) {
      for (const tw of this.tweens.getTweens()) {
        if (!tw.isInfinite) continue;
        if (paused || this.reduced) tw.pause();
        else tw.resume();
      }
    }
  }

  // ---------------------------------------------------------------- public

  /** Fit the whole island (the far zoom), or come back to the close zoom on the current centre. */
  toggleFar() {
    if (!this.ready) return;
    if (this.tier === 'far') this.goHome();
    else this.zoomBy(0);
    this.noteActivity();
  }

  /** Back over my capital at the close zoom, from wherever the player wandered. */
  goHome() {
    if (!this.ready) return;
    const mine = this.view_.kingdoms.find((k) => k.id === this.view_.myKingdomId);
    const at = this.geo.centres[this.view_.regions.findIndex((r) => r.id === mine?.capitalRegionId)];
    this.focus(at?.[0] ?? this.x, at?.[1] ?? this.y, OPENING_ZOOM);
    this.noteActivity();
  }

  /**
   * Your build queue and site levels: a wooden scaffold stands on every site or slot with an order (a pawn
   * hammers while it runs), and a built site shows its level.
   */
  setEconomy(map: SeasonMapView) {
    this.takeEconomy(map);
    if (this.world) {
      // The same levels and works over the same sites: what stands there is already right.
      if (this.buildersSig === this.buildersSignature()) this.build?.redraw();
      else this.drawBuilders();
    }
    this.noteActivity();
  }

  private buildersSig = '';

  private buildersSignature(): string {
    const built = [...this.levels].filter(([, level]) => level > 0);
    return JSON.stringify([built, this.queue, this.myColor(), this.siteImg.size, this.drawnRegions.size]);
  }

  private takeEconomy(map: SeasonMapView) {
    this.queue = map.economy?.queue ?? [];
    this.levels = new Map();
    for (const r of map.regions)
      if (r.ownerId && r.ownerId === map.myKingdomId)
        (r.sites ?? []).forEach((s, k) => this.levels.set(`${r.id}:${k}`, s.level ?? 0));
  }

  /** A build just finished: its dock portrait waits with a gold ✓, and a short gold burst plays over it. */
  buildDone(q: BuildQueueEntryView) {
    this.flashDone(q.regionId, q.target, q.position);
    this.build?.markDone({
      id: buildDockId(q),
      kind: 'build',
      regionId: q.regionId,
      art: buildArt(q),
    });
    this.noteActivity();
  }

  /** A training batch just finished: same ✓ in the dock. */
  trainDone(t: TrainingEntryView) {
    this.build?.markDone({ id: trainDockId(t), kind: 'train', regionId: t.regionId, art: trainArt(t) });
    this.walkToBanner(t.regionId, t.unit);
    this.noteActivity();
  }

  /** The soldiers of a finished batch walk from the barracks to the army banner (or the reserve spot). */
  private walkToBanner(regionId: string, role: TrainingEntryView['unit']) {
    const region = this.view_.regions.find((r) => r.id === regionId);
    const slot = region?.slots?.findIndex((s) => s.building === 'barracks') ?? -1;
    const from = slot >= 0 ? this.slotPos(regionId, slot) : null;
    const to = this.armyUi?.gatherSpot(regionId) ?? null;
    if (from && to) this.armyUi?.walk(from, to, this.myColor(), role);
  }

  /** Remember when an own-land move began (the dock's progress ring); the move order's own time is exact. */
  noteMoveStart(armyId: string, startedAt: number) {
    this.moveStarts.set(armyId, startedAt);
    markDirty(this.game);
  }

  /** A move or an attack is being planned: the banner ring goes, own-land targets glow. */
  setPicked(regionId: string | null) {
    this.picked = regionId;
    this.drawTargets();
    this.noteActivity();
  }

  /** The "جيوشي" button: fly to the next army of mine (standing or on the road) and show its name and count. */
  cycleArmies(): boolean {
    const next = nextArmy(this.view_, this.cycleId);
    if (!next) return false;
    this.cycleId = next.id;
    this.closeRing();
    this.armyUi?.flash(next);
    this.noteActivity();
    return true;
  }

  /** Where an army on the road stands now, in world units. */
  private armyRoadPos(a: MapArmyView): Pt | null {
    const road = this.road(a.from, a.to);
    if (!road) return null;
    const p = pointAlong(road, onRoad(liveProgress(a, this.fetchedAt, gameNow())));
    return [p.x, p.y];
  }

  /** Move starts and arrivals: a walk that ended while the map was open leaves a gold check in the dock. */
  private trackMoves(prev: SeasonMapView | null, map: SeasonMapView, fetchedAt: number) {
    for (const a of movingArmies(map.armies))
      if (!this.moveStarts.has(a.id)) this.moveStarts.set(a.id, guessMoveStart(a, fetchedAt));
    for (const a of movingArmies(prev?.armies)) {
      const now = map.armies.find((x) => x.id === a.id);
      if (!now || now.status === 'moving') continue;
      this.moveStarts.delete(a.id);
      if (now.status === 'idle' && now.regionId)
        this.build?.markDone({
          id: moveDockId(a),
          kind: 'move',
          regionId: now.regionId,
          art: { type: 'army' },
        });
    }
  }

  /** Dock portraits that finished stay until tapped (kept here so the screen only reports events). */
  markDockDone(d: DockDone) {
    this.build?.markDone(d);
    this.noteActivity();
  }

  /** The paid resources fly from the HUD to the building (called when the server accepted the order). */
  paid(cost: StockCost | undefined, t: BuildTarget) {
    this.build?.paid(cost, t);
    this.noteActivity();
  }

  /** A command is on its way: the ring's order buttons are off until it answers. */
  setBusy(busy: boolean) {
    this.pendingBusy = busy;
    this.build?.setBusy(busy);
    this.armyUi?.setBusy(busy);
    markDirty(this.game);
  }

  /** The work dock hides while a sheet or the march picker is up (it must not cover them). */
  setDockHidden(hidden: boolean) {
    this.dockHidden_ = hidden;
    this.build?.setDockHidden(hidden);
    this.layoutHomeUi();
    if (!hidden) this.noteActivity();
    else markDirty(this.game);
  }

  /** Keep the work dock clear of the bottom nav bar and optional advisor pill. */
  setDockBottomOffset(px: number) {
    this.pendingBottomOffset = px;
    this.build?.setBottomOffset(px);
    this.layoutHomeUi();
    markDirty(this.game);
  }

  /** The build button, the world toggle and the season chip (`mapHomeUi.ts`). */
  setHomeUi(state: HomeUiState) {
    this.homeUiState = state;
    this.homeUi?.set(state);
    markDirty(this.game);
  }

  /** The buttons stand above the bars, and above the work dock when it is wide enough to reach them. */
  private layoutHomeUi() {
    if (!this.homeUi) return;
    this.homeUi.setHidden(this.dockHidden_ || !!this.targets);
    this.homeUi.setLift((this.pendingBottomOffset ?? 74) + (this.build?.dockRoom(this.view.width) ?? 0));
  }

  closeRing() {
    this.build?.closeRing();
    this.armyUi?.closeRing();
    markDirty(this.game);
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
    for (let k = 0; k < 8; k++) {
      const a = (Math.PI * 2 * k) / 8 - Math.PI / 2;
      const star = this.add
        .image(at[0], at[1] - 6, STAR_KEY)
        .setDisplaySize(10, 10)
        .setDepth(5001);
      this.world.add(star);
      this.tweens.add({
        targets: star,
        x: at[0] + Math.cos(a) * 34,
        y: at[1] - 6 + Math.sin(a) * 34,
        alpha: 0,
        duration: 1100,
        ease: 'Cubic.easeOut',
        onComplete: () => star.destroy(),
      });
    }
  }

  private builderAt(regionId: string, target: 'site' | 'slot', position: number): Pt | null {
    return target === 'site'
      ? (this.sitePos.get(`${regionId}:${position}`) ?? null)
      : this.slotPos(regionId, position);
  }

  /** Where an own region's slot stands: widened cleanly when that region is in Spotlight mode. */
  private slotPos(regionId: string, position: number): Pt | null {
    const i = this.view_.regions.findIndex((r) => r.id === regionId);
    const c = this.geo.centres[i];
    const r = this.view_.regions[i];
    if (!c || !r) return null;
    const n = Math.max(1, r.slots?.length ?? r.slotCount ?? 1);
    const focused = regionId === this.spotlightRegionId;
    const step = focused ? SLOT_STEP_SPOTLIGHT : SLOT_STEP;
    const dy = focused ? SLOT_DY_SPOTLIGHT : SLOT_DY;
    return [c[0] + (position - (n - 1) / 2) * step, c[1] + dy];
  }

  private myColor(): number {
    return this.view_.kingdoms.find((k) => k.id === this.view_.myKingdomId)?.color ?? 0;
  }

  /** A level badge, and a small flag from level 3, at a building's foot (ground objects, close zoom only). */
  private levelMarks([x, y]: Pt, level: number, list: Phaser.GameObjects.GameObject[]) {
    const add = (o: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible) => {
      o.setVisible(this.tier !== 'far');
      this.world.add(o);
      this.closeObjects.push(o);
      list.push(o);
    };
    if (level <= 0) return;
    const badge = this.add.container(x - 16, y - 17).setDepth(14 + y);
    const g = this.disc(0, 0, 8.5, 0x8a5a3a);
    const t = kitText(this, 0, 0, arDigits(level), {
      size: 12,
      bold: true,
      color: '#f4ead2',
      align: 'center',
    });
    t.setOrigin(0.5).setResolution(Math.min(2, Math.max(1, this.pixelRatio)));
    badge.add([g, t]);
    add(badge);
    const region = this.geo.regionAt(x, y);
    if (region !== null) {
      this.details.push({ obj: badge, region });
      badge.setVisible(this.detailShown(region));
    }
    if (!levelLook(level).flag) return;
    const flag = this.add
      .sprite(x + 9, y - 14, wavingFlagKey(this, this.myColor()), 0)
      .setOrigin(0.27, 0.92)
      .setScale(0.3)
      .setDepth(14.5 + y);
    add(flag);
    this.life?.loop(flag, flag.x, flag.y, 'builds');
  }

  private drawBuilders() {
    this.buildersSig = this.buildersSignature();
    for (const o of this.builders) {
      this.tweens.killTweensOf(o);
      this.closeObjects = this.closeObjects.filter((x) => x !== o);
      o.destroy();
    }
    this.builders = [];
    this.details = this.details.filter((d) => d.obj.active);
    this.bars = [];
    this.slotBuilders = [];
    this.builderPawns = [];
    this.life?.clear('builds');
    const keep = (o: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible) => {
      o.setVisible(this.tier !== 'far');
      this.world.add(o);
      this.builders.push(o);
      this.closeObjects.push(o);
    };
    // Level look: a site with nothing on it is drawn small and faded; a built one grows with its level
    // (1 small, 2 bigger, 3 biggest with a flag) and carries its level on a wood badge.
    for (const [key, img] of this.siteImg) {
      const level = this.levels.get(key) ?? 0;
      const look = levelLook(level);
      const base = (img.getData('base') as number | undefined) ?? img.scaleX;
      img.setData('base', base);
      img.setScale(base * look.scale);
      img.setAlpha(level > 0 ? 1 : 0.55);
      const at = this.sitePos.get(key);
      if (at) this.levelMarks(at, level, this.builders);
    }
    const myColor = this.myColor();
    const hammer = this.tinted(myColor, (f) => unitTexture(f, 'pawn', 'hammer'));
    for (const q of this.queue) {
      const at = this.builderAt(q.regionId, q.target, q.position);
      if (!at) continue;
      const running = q.status === 'in_progress';
      const tracked: (Phaser.GameObjects.GameObject & { x: number; y: number })[] = [];
      let barEntry:
        { g: Phaser.GameObjects.Graphics; x: number; y: number; q: BuildQueueEntryView } | undefined;
      let dustTween: Phaser.Tweens.Tween | undefined;
      // Scaffold: two posts, two bars and a brace in pack wood, over the site.
      const sc = this.add.graphics().setDepth(12.5 + at[1]);
      const [x, y] = at;
      sc.lineStyle(3, WORLD.ink, running ? 1 : 0.6);
      sc.strokeRect(-11, -20, 22, 20);
      sc.lineBetween(-11, 0, 11, -20);
      sc.lineStyle(1.5, 0x8a5a3a, running ? 1 : 0.6);
      sc.strokeRect(-11, -20, 22, 20);
      sc.lineBetween(-11, -10, 11, -10);
      sc.lineBetween(-11, 0, 11, -20);
      sc.setPosition(x, y);
      keep(sc);
      tracked.push(sc);
      if (running) {
        // A thin progress bar under the scaffold (refreshed once a second in `animate`).
        const bar = this.add
          .graphics()
          .setPosition(x, y)
          .setDepth(13 + y);
        keep(bar);
        tracked.push(bar);
        barEntry = { g: bar, x, y, q };
        this.bars.push(barEntry);
        this.paintBar(barEntry);
        if (this.textures.exists(hammer)) {
          const pawn = this.add
            .sprite(x + 14, y + 2, hammer, 0)
            .setScale(0.26)
            .setDepth(13 + y);
          if (!this.reduced && !this.ambientPaused && this.anims.exists(hammer)) pawn.play(hammer);
          keep(pawn);
          tracked.push(pawn);
          this.builderPawns.push(pawn);
          // Dust where the hammer lands, once per swing cycle.
          if (!this.reduced) {
            const dust = this.add.circle(x + 5, y + 4, 3, 0xf0e2c0, 0.7).setDepth(13.2 + y);
            keep(dust);
            tracked.push(dust);
            dustTween = this.tweens.add({
              targets: dust,
              scale: 2.4,
              alpha: 0,
              y: y - 2,
              duration: 700,
              repeat: -1,
              repeatDelay: 500,
            });
            if (this.ambientPaused) dustTween.pause();
          }
        }
      }
      if (q.target === 'slot') {
        this.slotBuilders.push({
          regionId: q.regionId,
          position: q.position,
          x,
          y,
          objs: tracked,
          ...(dustTween ? { dustTween } : {}),
          ...(barEntry ? { bar: barEntry } : {}),
        });
      }
    }
    this.build?.redraw();
  }

  private paintBar(b: (typeof this.bars)[number]) {
    const { g, q } = b;
    if (!q.startedAt || !q.completesAt) return;
    const f = Math.min(1, Math.max(0, (gameNow() - q.startedAt) / Math.max(1, q.completesAt - q.startedAt)));
    g.clear();
    g.fillStyle(WORLD.ink, 0.85).fillRoundedRect(-12, 6, 24, 5, 2);
    if (f > 0) g.fillStyle(0xffd54a, 1).fillRoundedRect(-12 + 24 * (1 - f), 6, 24 * f, 5, 2);
  }

  /** Clear the highlight (the card was closed). */
  clearSelection() {
    this.selected = null;
    this.drawSelection();
    markDirty(this.game);
  }

  /**
   * A fresh map from the server: owners recolour their land, armies walk on from where the server says they
   * are now, burned sites smoke and newly taken regions show that they are settling.
   */
  setMap(map: SeasonMapView, fetchedAt: number) {
    this.latest = { map, fetchedAt };
    if (!this.taking) this.nextTaken();
  }

  /** The screen is free again (or a land's turn came): show what is waiting, if anything is. */
  showWaiting() {
    if (this.latest && this.world && !this.taking) this.nextTaken();
  }

  /** A land is changing hands on the screen now. */
  get showingLand(): boolean {
    return this.taking !== null;
  }

  /** Stop showing lands changing hands and draw the map as it is now. True if there was something to stop. */
  skipTaken(): boolean {
    const latest = this.latest;
    if (!latest || !this.world) return false;
    this.taking?.stop();
    this.taking = null;
    this.sea?.setRipple(true);
    this.onShowing?.(false);
    this.shown = 0;
    this.latest = null;
    if (this.view_ !== latest.map) this.applyMap(latest.map, latest.fetchedAt, true);
    this.onOwners?.(ownersOf(latest.map));
    return true;
  }

  private nextTaken() {
    const latest = this.latest;
    if (!latest) return;
    const changes = landChanges(ownersOf(this.view_), latest.map);
    // Before `create` the lands wait: the first drawing is made with their old owners.
    if (!this.world) {
      this.applyMap(heldBack(latest.map, changes), latest.fetchedAt);
      return;
    }
    const change = changes[0];
    if (this.reduced || !change || this.shown >= MOST_SHOWN) {
      this.skipTaken();
      return;
    }
    if (!this.mayShow()) {
      this.applyMap(heldBack(latest.map, changes), latest.fetchedAt, true);
      return;
    }
    this.shown += 1;
    // Everything but the owners is drawn as it is now, or the real army would stand among the marching men.
    // The scene waits for the last piece (`ready`).
    this.applyMap(heldBack(latest.map, changes), latest.fetchedAt, true);
    this.showTaken(change, latest.map);
  }

  /** One land changes hands on the screen; the map itself is redrawn under the colour. */
  private showTaken({ index, from, to }: LandChange, map: SeasonMapView) {
    const land = map.regions[index];
    const cell = this.geo.cells[index];
    const centre = this.geo.centres[index];
    const owner = map.kingdoms.find((k) => k.id === to);
    if (!land || !cell || !centre || !owner) {
      this.skipTaken();
      return;
    }
    const near = this.view_.roads
      .filter((r) => r.includes(land.id))
      .map(([a, b]) => (a === land.id ? b : a))
      .find((id) => this.view_.regions.find((r) => r.id === id)?.ownerId === to);
    const road = near ? this.road(near, land.id) : null;
    const good = to === map.myKingdomId;
    this.closeRing();
    this.clearSelection();
    this.taking = new LandTaken(this, {
      cell,
      centre,
      road: road ? road.slice(Math.floor(road.length * 0.35)) : [],
      from: map.kingdoms.find((k) => k.id === from)?.color ?? null,
      to: owner.color,
      title: good ? `${land.name ?? 'الأرض'} بقت أرضك` : `${owner.name} أخد ${land.name ?? 'أرضك'}`,
      good,
      unit: 'shieldbearer',
      width: this.view.width,
      world: (o) => this.world.add(o),
      hud: (o) => this.hud.add(o),
      ready: () => !this.steps.length,
      begin: () => this.focus(centre[0], centre[1] - 8, Math.max(this.zoom, 1.45)),
      settle: () => {
        const latest = this.latest;
        if (!latest) return;
        const waiting = landChanges(ownersOf(this.view_), latest.map).filter((c) => c.index !== index);
        this.applyMap(heldBack(latest.map, waiting), latest.fetchedAt, true, () => this.popLandmark(index));
      },
      done: () => {
        this.sea?.setRipple(true);
        this.taking = null;
        this.nextTaken();
      },
    });
    this.onShowing?.(true);
    this.noteActivity();
  }

  /** Leave what stands outside the screen out of this frame (just before it is drawn). */
  private cull() {
    const halfW = this.view.width / (2 * this.zoom);
    const halfH = this.view.height / (2 * this.zoom);
    cullOutside(this.world.list, this.cameras.main.id, {
      x: this.x - halfW,
      y: this.y - halfH,
      right: this.x + halfW,
      bottom: this.y + halfH,
    });
  }

  /**
   * Draw the map as `map` says. With `spread` the work is cut into pieces, one per frame, so something moving on
   * the screen never stops for it; `after` runs with the last piece.
   */
  private applyMap(map: SeasonMapView, fetchedAt: number, spread = false, after?: () => void) {
    this.finishSteps();
    const steps: Step[] = [];
    const prev = this.view_;
    this.view_ = map;
    this.fetchedAt = fetchedAt;
    this.ownerOf.clear();
    for (const k of map.kingdoms) this.ownerOf.set(k.id, { name: k.name, color: k.color });
    this.setEconomy(map);
    if (!this.world) return;
    ensureArabicDioramaArt(
      this,
      map.kingdoms.map((k) => k.color),
    );
    const sig = this.ownersSig();
    const politics = this.politicsSignature();
    const changedOwners = sig !== this.ownerSig;
    if (changedOwners) {
      this.ownerSig = sig;
      if (this.hasNewLand()) steps.push(this.landStep(), () => this.drawRegionsArt());
      steps.push(
        () => this.drawTerritories(),
        () => this.drawRoads(),
        () => {
          this.drawBuildings();
          this.drawClouds();
        },
      );
    }
    if (changedOwners || politics !== this.politicsSig) {
      this.politicsSig = politics;
      steps.push(...this.labelSteps());
    }
    steps.push(() => {
      this.drawMarks();
      this.trackMoves(prev, map, fetchedAt);
      this.armies?.set(map.armies, map.warnings, fetchedAt, map);
      this.armies?.update(gameNow());
      this.armyUi?.set();
      this.drawTargets();
      this.drawWarningFocus();
      this.farDramaKey = null;
      this.drawFarDrama();
      this.noteActivity();
      after?.();
    });
    this.steps = steps;
    if (!spread) this.finishSteps();
  }

  /** The ground as one step that takes as many frames as its pieces need. */
  private landStep(): Step {
    let pieces: Generator<undefined, void, undefined> | null = null;
    return () => {
      pieces ??= this.landPieces();
      const left = pieces;
      return this.landShare.run(() => !left.next().done);
    };
  }

  private labelSteps(): Step[] {
    return [
      () => this.makeNameplates(),
      () => this.makeMidKingdomLabels(),
      () => {
        this.makeFarChips();
        this.lastLayout = '';
        this.tier = null;
        this.zoomed();
      },
    ];
  }

  private nextStep() {
    const step = this.steps[0];
    if (step && step() !== true) this.steps.shift();
  }

  /** Draw at once whatever a spread-out redraw still has waiting. */
  private finishSteps() {
    while (this.steps.length) this.nextStep();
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
    if (!ids) this.picked = null;
    if (ids) this.closeRing();
    this.showAllRoads(!!ids);
    this.drawTargets();
    this.layoutHomeUi();
    this.noteActivity();
  }

  /** Raises the sandstorm at the castle, or brings the scorpion out of it. */
  setOmen(stage: OmenStage | null) {
    if (stage === this.omenStage) return;
    this.omenStage = stage;
    if (this.ready) this.drawOmen();
  }

  private castleAt(): Pt | null {
    const id = this.view_.landmarks?.places.find((p) => p.kind === 'castle')?.regionId;
    return this.geo.centres[this.view_.regions.findIndex((r) => r.id === id)] ?? null;
  }

  private drawOmen() {
    const at = this.castleAt();
    const stage = this.omenStage;
    if (!stage || !at) {
      this.omen?.destroy();
      this.omen = null;
      return;
    }
    if (!omenArtReady(this)) {
      loadOmenArt(this);
      this.load.once('complete', () => this.drawOmen());
      this.load.start();
      return;
    }
    this.omen ??= new CastleOmen(this, this.world, at, this.reduced);
    this.omen.show(stage);
    this.noteActivity();
  }

  /** Fly to what is happening at the castle; `covered`: how much of the screen's foot a sheet hides. */
  focusOmen(covered = 0) {
    const at = this.castleAt();
    if (!at || !this.ready) return;
    this.closeRing();
    // From the storm's crown to the name under her, in what is left of the screen.
    const zoom = Math.min(OPENING_ZOOM, (this.view.height - covered - 16) / 340);
    this.focus(at[0], at[1] - 82 + covered / (2 * zoom), zoom);
  }

  /** Back over my own capital. */
  focusHome(covered = 0) {
    const mine = this.view_.kingdoms.find((k) => k.id === this.view_.myKingdomId);
    const at = this.geo.centres[this.view_.regions.findIndex((r) => r.id === mine?.capitalRegionId)];
    if (at) this.focus(at[0], at[1] + covered / (2 * OPENING_ZOOM), OPENING_ZOOM);
  }

  /** Fly to a region and highlight it. */
  focusRegion(id: string) {
    const i = this.view_.regions.findIndex((r) => r.id === id);
    const c = this.geo.centres[i];
    if (!c) return;
    this.closeRing();
    this.selected = i;
    if (!this.ready) {
      this.pendingFocusRegionId = id;
      return;
    }
    this.focus(c[0], c[1] + 20, Math.max(this.zoom, OPENING_ZOOM));
    this.drawSelection();
    this.noteActivity();
  }

  /** Frame the current visible leg and the defended region above the warning sheet. */
  focusWarning(w: MapWarningView) {
    this.warningId = w.armyId;
    if (!this.ready) {
      this.pendingWarning = w;
      return;
    }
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
    this.noteActivity();
  }

  clearWarningFocus() {
    this.warningId = null;
    this.pendingWarning = null;
    this.warningGfx?.clear();
    if (this.warningBaseOverscan !== null) {
      this.overscan = this.warningBaseOverscan;
      this.warningBaseOverscan = null;
      if (this.ready) this.focus(this.x, this.y, this.zoom);
    }
    markDirty(this.game);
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
    this.dimGfx?.clear();
    if (!this.targets) return;
    this.view_.regions.forEach((r, i) => {
      const cell = this.geo.cells[i];
      if (!cell) return;
      if (!this.targets?.has(r.id)) {
        // Everything that is not a target steps back, so the glowing lands read at once.
        this.dimGfx?.fillStyle(WORLD.ink, 0.38).fillPoints(this.poly(cell), true);
        return;
      }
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
      if (this.picked === r.id)
        g.lineStyle(4, 0xffffff, 1).strokePoints(
          this.poly(inset(cell, this.geo.centres[i] ?? cell[0] ?? [0, 0], 0.9)),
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

  /**
   * Castles at capitals (seen at both zooms, with a waving flag and chimney smoke) and a house in every other
   * owned region, each in its owner's colour on a soft shadow. Rebuilt when owners change; a few sheep and
   * pawns wander in my own land.
   */
  private drawBuildings() {
    this.landmarkRegions = new Set(this.view_.landmarks?.places.map((p) => p.regionId));
    for (const b of this.banners) {
      b.img.filters?.internal?.clear();
      b.ctrl?.destroy();
    }
    this.banners = [];
    const drop = new Set<Phaser.GameObjects.GameObject>([...this.houses, ...this.castles]);
    this.closeObjects = this.closeObjects.filter((x) => !drop.has(x));
    for (const o of drop) o.destroy();
    this.houses = [];
    this.castles = [];
    this.landmarks.clear();
    this.life?.clear('castles');
    const close = (o: Phaser.GameObjects.GameObject & Phaser.GameObjects.Components.Visible) => {
      o.setVisible(this.tier !== 'far');
      this.closeObjects.push(o);
    };
    const torches: TorchAnchor[] = [];
    const shadows: Phaser.GameObjects.GameObject[] = [];
    this.view_.regions.forEach((r, i) => {
      const centre = this.geo.centres[i];
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      if (!centre) return;
      const [cx, cy] = centre;
      if (r.fog !== 'unseen' && r.slots) {
        r.slots.forEach((slot, sIdx) => {
          if (slot.building !== 'watchtower' && slot.building !== 'fort') return;
          const pos = this.slotPos(r.id, sIdx);
          if (pos) torches.push({ x: pos[0], y: pos[1], kind: 'watchtower' });
        });
      }
      // The castle and the towers stand in the open for everyone, fog or not.
      if (this.drawLandmark(r.id, i, centre)) return;
      if (!owner) return;
      if (r.isCapital) {
        this.shadow(cx, cy + 4, 74, this.castles);
        const custom = this.textures.exists(CAPITAL_KEY);
        const big = this.geo.kingdoms ? 1.4 : 1;
        const castle = this.add
          .image(
            cx,
            cy + 6,
            custom ? buildingVariant(this, owner.color, CAPITAL_KEY) : this.building(owner.color, 'castle'),
          )
          .setOrigin(0.5, custom ? 0.89 : 0.85)
          .setScale(custom ? 0.38 * big : CAPITAL_SCALE)
          .setDepth(10 + cy);
        this.landmarks.set(i, castle);
        // The owner's flag on the keep: colour plus symbol, the second cue at the close zoom.
        const flag = this.add
          .sprite(
            cx + (custom ? 21 * big : 28),
            cy - (custom ? 26 * big : 46),
            wavingFlagKey(this, owner.color),
            0,
          )
          .setOrigin(0.27, 0.92)
          .setScale(0.46)
          .setDepth(10.5 + cy);
        this.world.add([castle, flag]);
        this.castles.push(castle, flag);
        if (custom) {
          // Living capital: twin animated gate lantern flames, warm glow, and rising chimney smoke
          const lantern = this.add
            .circle(cx, cy - 5, 8, 0xffcc55, 0.34)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setDepth(11 + cy);
          this.life?.glint(lantern, cx, cy - 5, i * 1.7);
          this.world.add(lantern);
          this.castles.push(lantern);
          const fireKey = fxKey('fire2');
          if (this.textures.exists(fireKey)) {
            for (const dx of [-10 * big, 10 * big]) {
              const torch = this.add
                .sprite(cx + dx, cy - 7 * big, fireKey, 0)
                .setOrigin(0.5, 0.78)
                .setScale(0.16)
                .setDepth(11.5 + cy);
              this.life?.loop(torch, cx + dx, cy - 7, 'castles');
              this.world.add(torch);
              this.castles.push(torch);
            }
          }
          const puffs = this.life?.smoke(cx + 14 * big, cy - 36 * big, 'chimney', (i * 0.37) % 1, 'castles');
          if (puffs) this.castles.push(...puffs);
        }
        close(flag);
        this.life?.loop(flag, flag.x, flag.y, 'castles');

        // The new artwork includes its own gate and dome and has no chimney.
        if (custom) {
          if (r.fog !== 'unseen') torches.push({ x: cx, y: cy + 6, kind: 'capital' });
          return;
        }

        if (r.fog !== 'unseen') {
          if (this.textures.exists(GATE_KEY)) {
            const gate = this.add
              .image(cx, cy + 10, GATE_KEY)
              .setOrigin(0.5, 0.85)
              .setScale(0.34)
              .setDepth(10.2 + cy);
            this.world.add(gate);
            this.castles.push(gate);
            close(gate);
          }
          if (this.textures.exists(DOME_KEY)) {
            const dome = this.add
              .image(cx - 28, cy + 1, DOME_KEY)
              .setOrigin(0.5, 0.85)
              .setScale(0.3)
              .setDepth(10.1 + cy);
            this.world.add(dome);
            this.castles.push(dome);
            close(dome);
          }
          const bKey = arabBannerKey(owner.color);
          if (this.textures.exists(bKey)) {
            const banner = this.add
              .image(cx - 32, cy - 4, bKey)
              .setOrigin(0.22, 0.92)
              .setScale(0.42)
              .setDepth(10.4 + cy);
            this.world.add(banner);
            this.castles.push(banner);
            close(banner);
            this.banners.push({ img: banner, x: cx - 32, y: cy - 4, ctrl: null });
          }
          torches.push({ x: cx, y: cy + 6, kind: 'capital' });
        }

        if (r.fog === 'unseen') return;
        if (!custom) {
          for (const p of this.life?.smoke(cx - 20, cy - 56, 'chimney', i * 0.37, 'castles') ?? []) {
            close(p);
            this.castles.push(p);
          }
        }
        return;
      }
      if (r.fog === 'unseen') return;
      this.shadow(cx, cy + 3, 42, shadows);
      const hasHouse = this.textures.exists(HOUSE_KEY);
      const house = this.add
        .image(
          cx,
          cy + 4,
          hasHouse ? buildingVariant(this, owner.color, HOUSE_KEY) : this.building(owner.color, 'house1'),
        )
        .setOrigin(0.5, 0.85)
        .setScale(hasHouse ? 0.34 : HOUSE_SCALE)
        .setDepth(10 + cy);
      this.landmarks.set(i, house);
      this.world.add(house);
      close(house);
      this.houses.push(house);
    });
    for (const s of shadows) {
      close(s as Phaser.GameObjects.Image);
      this.houses.push(s as Phaser.GameObjects.Image);
    }
    this.atmosphere?.syncTorches(torches);
    this.syncBannerWind(this.time?.now ?? 0);
    this.drawWalkers();
  }

  /** Up to six wanderers: grazing sheep on visible pasture regions and pawns/sheep in my own land. */
  private drawWalkers() {
    const life = this.life;
    if (!life) return;
    this.closeObjects = this.closeObjects.filter((o) => !life.walkerObjects().includes(o));
    life.clear('walkers');
    const me = this.view_.kingdoms.find((k) => k.id === this.view_.myKingdomId);
    const idle = me ? this.tinted(me.color, (f) => unitTexture(f, 'pawn', 'idle')) : '';
    const run = me ? this.tinted(me.color, (f) => unitTexture(f, 'pawn', 'run')) : '';
    let n = 0;
    const spawned = new Set<string>();
    const spawnSheep = (r: MapViewRegion, i: number) => {
      const c = this.geo.centres[i];
      const cell = this.geo.cells[i];
      if (!c || !cell) return false;
      const room = innerRadius(cell, c) * 0.85;
      const home: [number, number] = [c[0] + room * 0.35, c[1] + room * 0.45];
      life.walker('ts:sheep:idle', 'ts:sheep:move', home, room, 0.2, 7, 'ts:sheep:graze');
      spawned.add(r.id);
      n++;
      return true;
    };

    // Visible pasture regions first so grazing/wandering sheep populate meadow territories.
    this.view_.regions.forEach((r, i) => {
      if (n >= 6 || r.fog === 'unseen') return;
      const isPasture =
        (r.terrain as string | null) === 'pasture' || r.sites?.some((s) => s.kind === 'pasture');
      if (isPasture) spawnSheep(r, i);
    });

    if (me) {
      this.view_.regions.forEach((r, i) => {
        if (n >= 8 || r.ownerId !== me.id || r.fog === 'unseen') return;
        const c = this.geo.centres[i];
        const cell = this.geo.cells[i];
        if (!c || !cell) return;
        const room = innerRadius(cell, c) * 0.9;
        const keepDoor: [number, number] = [c[0] + 10, c[1] + 14];
        const sites = r.sites ?? [];
        // Purposeful commuting villagers walking between the keep and active resource sites.
        const maxCommuters = r.isCapital ? 2 : 1;
        let added = 0;
        for (let k = 0; k < sites.length && added < maxCommuters && n < 8; k++) {
          const siteAt = this.sitePos.get(`${r.id}:${k}`);
          if (!siteAt) continue;
          const dest: [number, number] = [siteAt[0], siteAt[1] + 8];
          life.walker(idle, run, keepDoor, room, 0.21, 13 + added * 2, undefined, dest);
          n++;
          added++;
        }
        if (added === 0 && !spawned.has(r.id) && n < 8) {
          n++;
          const home: [number, number] = [c[0] + room * 0.35, c[1] + room * 0.45];
          life.walker(idle, run, home, room, 0.2, 10);
        }
      });
    }
    for (const o of life.walkerObjects()) {
      (o as Phaser.GameObjects.Sprite).setVisible(this.tier !== 'far');
      this.closeObjects.push(o);
    }
  }

  /**
   * Results that stay (GDD §8): smoke and rubble over a burned site for a day, and a chip on a region I
   * just took saying when it settles (it makes half until then).
   */
  private drawMarks() {
    for (const o of this.marks) {
      this.closeObjects = this.closeObjects.filter((x) => x !== o);
      this.nameplates = this.nameplates.filter((p) => p.obj !== o);
      o.destroy();
    }
    this.marks = [];
    this.settling = [];
    this.life?.clear('marks');
    const now = gameNow();
    this.view_.regions.forEach((r, i) => {
      if (r.burned) {
        const at = this.builderAt(r.id, r.burned.target, r.burned.position);
        if (at) {
          // Scorched ground, pack fire on it and dark smoke rising (the raid's result stays for a day).
          const scorch = this.add.graphics().setDepth(13 + at[1]);
          scorch.fillStyle(0x3a2210, 0.6).fillEllipse(at[0], at[1] + 2, 30, 10);
          this.world.add(scorch);
          const parts: Phaser.GameObjects.GameObject[] = [scorch];
          (
            [
              [-6, 1, 'fire1', 0.42],
              [6, 3, 'fire2', 0.36],
              [0, -2, 'fire3', 0.34],
            ] as const
          ).forEach(([dx, dy, fx, scale]) => {
            const key = fxKey(fx);
            if (!this.textures.exists(key)) return;
            const f = this.add
              .sprite(at[0] + dx, at[1] + dy, key, 0)
              .setOrigin(0.5, 0.85)
              .setScale(scale)
              .setDepth(13.5 + at[1] + dy);
            this.world.add(f);
            this.life?.loop(f, f.x, f.y, 'marks');
            parts.push(f);
          });
          parts.push(...(this.life?.smoke(at[0], at[1] - 14, 'fire', i * 1.7, 'marks') ?? []));
          for (const o of parts) {
            (o as Phaser.GameObjects.Image).setVisible(this.tier !== 'far');
            this.closeObjects.push(o);
            this.marks.push(o);
          }
        }
      }
      if (r.stabilizingUntil && r.stabilizingUntil > now && r.ownerId === this.view_.myKingdomId) {
        this.addSettleChip(i, r.stabilizingUntil, settleChipText(r.stabilizingUntil - now));
      }
      // Under siege: no road of mine to the capital (seasons with the war rules).
      else if (this.view_.season?.warRules && r.economy?.supplied === false) {
        const { c } = this.chip('⚠ محاصر', null, 170, 12);
        this.hud.add(c);
        this.marks.push(c);
        this.nameplates.push({ region: i, obj: c, dy: -86 });
      }
    });
    this.lastLayout = '';
    if (this.ui) this.zoomed();
  }

  private addSettleChip(region: number, until: number, text: string) {
    const { c } = this.chip(text, null, 170, 12);
    this.hud.add(c);
    this.marks.push(c);
    this.nameplates.push({ region, obj: c, dy: -86 });
    this.settling.push({ region, until, text, obj: c });
    return c;
  }

  /** Once a second: redraw the settling chips whose words changed, and drop those that are done. */
  private tickSettling() {
    const now = gameNow();
    for (const s of [...this.settling]) {
      const text = s.until > now ? settleChipText(s.until - now) : null;
      if (text === s.text) continue;
      const { x, y, visible } = s.obj;
      this.settling = this.settling.filter((o) => o !== s);
      this.marks = this.marks.filter((o) => o !== s.obj);
      this.nameplates = this.nameplates.filter((p) => p.obj !== s.obj);
      s.obj.destroy();
      if (text) this.addSettleChip(s.region, s.until, text).setPosition(x, y).setVisible(visible);
      markDirty(this.game);
    }
  }

  // ---------------------------------------------------------------- drawing

  protected paint() {
    // Measured in the browser's performance timeline ("season-map-paint"): ground, swaps and sprites.
    performance.mark('season-map-paint:start');
    prepareKit(this);
    registerTsAnimations(this);
    ensureSiteTextures(this);
    registerPaletteSwapFilter(this);
    registerWaveFilters(this);
    ensureArabicDioramaArt(
      this,
      this.view_.kingdoms.map((k) => k.color),
    );
    this.land = [];
    this.drawnRegions.clear();
    this.world = this.add.layer();
    this.hud = this.add.layer();
    this.ui = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, 'labels');
    this.ui.setOrigin(0, 0).setZoom(this.pixelRatio).setScroll(0, 0);
    this.cameras.main.ignore(this.hud);
    this.ui.ignore(this.world);
    this.cameras.main.setBackgroundColor(WORLD.water);
    this.build = new MapBuild(
      {
        scene: this,
        world: this.world,
        hud: this.hud,
        dpr: this.pixelRatio,
        reduced: () => this.reduced,
        view: () => this.view_,
        decreeMultiplier: () => decreeMultiplier(this.view_.decree, 'build'),
        screen: (p) => this.screen(p),
        size: () => ({ w: this.view.width, h: this.view.height }),
        sitePos: (id, pos) => this.sitePos.get(`${id}:${pos}`) ?? null,
        slotPos: (id, pos) => this.slotPos(id, pos),
        slotTexture: (b) => slotBuildingKey(this, b, this.myColor()),
        unitTexture: (u) => mapSoldierTexture(this, u, this.myColor()),
        addClose: (o) => {
          (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(this.tier !== 'far');
          this.closeObjects.push(o);
        },
        dropClose: (list) => {
          const drop = new Set(list);
          this.closeObjects = this.closeObjects.filter((x) => !drop.has(x));
        },
        focusAt: ([x, y]) => {
          // The anchor lands a little below the middle: the ring needs the room above it.
          const z = Math.max(this.zoom, 1.4);
          this.focus(x, y - (0.12 * this.view.height) / z, z);
        },
        flyToRegion: (id) => {
          // A dock tap only flies there: the highlight fades again, no card opens.
          this.focusRegion(id);
          const mark = this.selected;
          this.time.delayedCall(1400, () => {
            if (this.selected === mark) this.clearSelection();
          });
        },
        levelMarks: (at, level, list) => this.levelMarks(at, level, list),
        moveStarts: () => this.moveStarts,
      },
      {
        onOrder: (t, o) => this.onOrder?.(t, o),
        onCancel: (q) => this.onCancelBuild?.(q),
        onExplain: (text) => this.onExplain?.(text),
        onPickTarget: (t) => {
          const r = this.view_.regions.find((x) => x.id === t.regionId);
          // Construction is managed inside the region sheet, not through map objects.
          // Keep the approved barracks-to-training shortcut.
          if (t.target === 'slot' && r?.slots?.[t.position]?.building === 'barracks') {
            this.routeOwnRegion(t.regionId, { tab: 'train' });
            return true;
          }
          return false;
        },
        onSpotlight: (regionId) => this.applySpotlight(regionId),
        onDock: () => this.layoutHomeUi(),
        onTrain: (regionId) => this.onSpotlightTrain?.(regionId),
        onFormation: (regionId) => this.onSpotlightFormation?.(regionId),
      },
    );

    this.armyUi = new MapArmyUi(
      {
        scene: this,
        world: this.world,
        hud: this.hud,
        dpr: this.pixelRatio,
        reduced: () => this.reduced,
        view: () => this.view_,
        screen: (p) => this.screen(p),
        size: () => ({ w: this.view.width, h: this.view.height }),
        far: () => this.tier === 'far',
        regionPos: (id) => {
          const i = this.view_.regions.findIndex((r) => r.id === id);
          return this.geo.centres[i] ?? null;
        },
        roadPos: (a) => this.armyRoadPos(a),
        focusAt: ([x, y]) => {
          const z = Math.max(this.zoom, 1.4);
          this.focus(x, y - (0.12 * this.view.height) / z, z);
        },
        flyTo: ([x, y]) => this.focus(x, y, Math.max(this.zoom, OPENING_ZOOM)),
      },
      {
        onAction: (id, armyId) => this.onArmyAction?.(id, armyId),
        onExplain: (text) => this.onExplain?.(text),
      },
    );

    const size = this.geo.size;
    let seaTile: Phaser.GameObjects.TileSprite | null = null;
    if (this.textures.exists(T_WATER)) {
      seaTile = this.add.tileSprite(size / 2, size / 2, size * 3, size * 3, T_WATER).setTileScale(0.5);
      this.world.add(seaTile);
    }
    this.life = new MapLife(this, this.world, () => this.reduced);
    this.life.addCloudShadows(size, 7);
    this.life.addBirdFlocks(size, 4);
    this.paintLand();
    this.sea = new SeaLife(this, this.world, this.geo, seaTile);
    this.sea.setMotion(!this.reduced);
    this.atmosphere = new MapAtmosphere({
      scene: this,
      world: this.world,
      hud: this.hud,
      viewSize: () => ({ w: this.view.width, h: this.view.height }),
      reduced: () => this.reduced,
    });
    this.atmosphere.setMood(resolveMapMood(seasonClock(), gameNow(), this.view_.season));
    this.bake = new MapBake(this, this.world, 2);
    this.drawTerritories();
    this.drawRoads();
    this.drawRegionsArt();
    this.drawBuildings();
    this.drawClouds();
    if (this.omenStage) this.drawOmen();
    this.selection = this.add.graphics().setDepth(4000);
    this.world.add(this.selection);
    this.dimGfx = this.add.graphics().setDepth(3980);
    this.world.add(this.dimGfx);
    this.spotlightGfx = this.add.graphics().setDepth(3975);
    this.world.add(this.spotlightGfx);
    this.farDramaGfx = this.add.graphics().setDepth(2850);
    this.world.add(this.farDramaGfx);
    this.targetGfx = this.add.graphics().setDepth(3990);
    this.world.add(this.targetGfx);
    this.warningGfx = this.add.graphics().setDepth(2800);
    this.world.add(this.warningGfx);
    // Words are slow to draw on a phone: they come in over the next frames.
    this.steps = this.labelSteps();
    this.drawBuilders();
    this.ownerSig = this.ownersSig();
    this.politicsSig = this.politicsSignature();
    this.armies = new MapArmies({
      scene: this,
      world: this.world,
      hud: this.hud,
      dpr: this.pixelRatio,
      road: (from, to) => this.road(from, to),
      regionTerrain: (id) => this.view_.regions.find((r) => r.id === id)?.terrain ?? undefined,
      screen: (p) => this.screen(p),
      zoom: () => this.zoom,
      far: () => this.tier === 'far',
      reduced: () => this.reduced,
    });
    this.drawMarks();
    this.trackMoves(null, this.view_, this.fetchedAt);
    this.armies.set(this.view_.armies, this.view_.warnings, this.fetchedAt, this.view_);
    this.armyUi.set();
    if (this.pendingBusy) {
      this.build.setBusy(true);
      this.armyUi.setBusy(true);
    }
    if (this.dockHidden_) this.build.setDockHidden(true);
    if (this.pendingBottomOffset !== null) this.build.setBottomOffset(this.pendingBottomOffset);
    this.homeUi = new MapHomeUi(
      this,
      this.hud,
      this.pixelRatio,
      () => ({ w: this.view.width, h: this.view.height }),
      () => this.onHomeUi,
    );
    this.homeUi.setFar(this.tier === 'far');
    if (this.homeUiState) this.homeUi.set(this.homeUiState);
    this.layoutHomeUi();
    if (this.selected !== null) this.drawSelection();
    if (this.spotlightRegionId) this.paintSpotlightGfx(this.spotlightRegionId);
    this.guideLayer = null;
    if (this.guideRegionId) {
      this.drawGuide();
    }
    this.drawTargets();
    this.drawWarningFocus();
    this.farDramaKey = null;
    this.drawFarDrama();
    this.lastActivityAt = performance.now();
    this.events.on('prerender', this.cull, this);
    this.events.once('shutdown', () => {
      this.events.off('prerender', this.cull, this);
      for (const b of this.banners) {
        b.img.filters?.internal?.clear();
        b.ctrl?.destroy();
      }
      this.banners = [];
      this.atmosphere?.destroy();
      this.atmosphere = null;
      this.armies?.destroy();
    });
    markDirty(this.game);
    performance.measure('season-map-paint', 'season-map-paint:start');
  }

  private poly(points: readonly Pt[]) {
    return points.map(([x, y]) => new Phaser.Math.Vector2(x, y));
  }

  private drawLand() {
    const g = this.add.graphics().setDepth(1);
    // Foam, the cliff edge just below the land, then the grass.
    const lines = this.geo.coasts.map((c) => c.line);
    const down = (line: readonly Pt[], dy: number) => this.poly(line.map(([x, y]) => [x, y + dy] as Pt));
    for (const c of lines) g.lineStyle(22, WORLD.foam, 0.55).strokePoints(this.poly(c), true, true);
    for (const c of lines) g.fillStyle(0x2f4f4b, 1).fillPoints(down(c, 14), true);
    for (const c of lines) g.fillStyle(WORLD.cliff, 1).fillPoints(down(c, 8), true);
    for (const c of lines) g.fillStyle(WORLD.grass, 1).fillPoints(this.poly(c), true);
    for (const b of this.geo.bridges ?? [])
      g.lineStyle(14, WORLD.cliff, 1).lineBetween(b.from[0], b.from[1], b.to[0], b.to[1]);
    this.world.add(g);
  }

  private region(i: number): MapViewRegion {
    return this.view_.regions[i] as MapViewRegion;
  }

  private drawTerritories() {
    const bake = this.bake;
    if (!bake) return;
    const fill = bake.make(2);
    const seams = bake.make(3);
    const bands = bake.make(4);
    // Unseen land has no owner on the map; neutral land is never filled or outlined.
    const edgeRuns = territoryEdgeRuns(
      this.geo.cells,
      this.view_.regions.map((r) => (r.fog === 'unseen' ? null : r.ownerId)),
    );
    const mine = this.view_.myKingdomId;
    this.view_.regions.forEach((r, i) => {
      const cell = this.geo.cells[i];
      const centre = this.geo.centres[i];
      if (!cell || cell.length < 3 || !centre) return;
      const pts = this.poly(cell);
      // The painted ground already shows the terrain; the flat fallback island needs the wash.
      if (r.terrain && !this.painted) {
        const t = TERRAIN_TINT[r.terrain];
        if (t) fill.fillStyle(t.color, t.alpha).fillPoints(pts, true);
        if (r.terrain === 'river') this.drawRiver(fill, centre, innerRadius(cell, centre));
      }
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      if (owner && r.fog !== 'unseen') {
        const colour = playerColor(owner.color);
        const own = mine !== null && r.ownerId === mine;
        const dim = r.fog === 'remembered';
        // Lighter territory wash so the painted meadows, wildflowers and courtyards shine through.
        fill.fillStyle(colour, dim ? 0.08 : own ? 0.15 : 0.11).fillPoints(pts, true);
        // Cartographic territory frontier: wide soft inner colour glow + crisp inked outer line;
        // same-owner inner edges become ultra-subtle dotted lines so the kingdom reads as one realm.
        for (const run of edgeRuns[i] ?? []) {
          if (run.kind === 'inner') {
            seams.lineStyle(1.2, WORLD.ink, 0.12);
            strokeDashed(seams, run.pts, 5, 7, run.closed);
            continue;
          }
          if (this.geo.kingdoms) {
            // Embroidered cloth: soft colour fading inward, one quiet dark hem, the cloth, and a pale stitch.
            const k = dim ? 0.55 : 1;
            const way = turnOf(cell);
            const at = (d: number) => this.poly(offsetInward(run.pts, run.closed, way, d));
            for (const [w, d, a] of [
              [22, 13, 0.1],
              [12, 8, 0.14],
            ] as const)
              bands.lineStyle(w, colour, a * k).strokePoints(at(d), run.closed, run.closed);
            const hem = offsetInward(run.pts, run.closed, way, 3.5);
            bands.lineStyle(6, shade(colour, -0.45), 0.7 * k).strokePoints(at(3.5), run.closed, run.closed);
            bands.lineStyle(4, colour, dim ? 0.6 : 0.95).strokePoints(at(3.5), run.closed, run.closed);
            bands.lineStyle(1.1, 0xf7e6b8, 0.85 * k);
            strokeDashed(bands, hem, 4, 4, run.closed);
            continue;
          }
          // Painted frontier ribbon: a soft wash fading inward, a cast shadow to the lower right (light from
          // the upper left), an inked edge, the owner's colour and a lit top edge.
          const k = dim ? 0.55 : 1;
          bands
            .lineStyle(22, colour, (own ? 0.1 : 0.07) * k)
            .strokePoints(this.poly(inset(run.pts, centre, 0.88)), run.closed, run.closed);
          bands
            .lineStyle(12, colour, (own ? 0.16 : 0.11) * k)
            .strokePoints(this.poly(inset(run.pts, centre, 0.925)), run.closed, run.closed);
          const ribbon = inset(run.pts, centre, 0.96);
          const line = this.poly(ribbon);
          bands
            .lineStyle(7, WORLD.ink, 0.22 * k)
            .strokePoints(
              this.poly(ribbon.map(([x, y]) => [x + 1.6, y + 2.2] as Pt)),
              run.closed,
              run.closed,
            );
          bands.lineStyle(7.4, WORLD.ink, dim ? 0.3 : 0.6).strokePoints(line, run.closed, run.closed);
          bands
            .lineStyle(4.6, shade(colour, -0.18), dim ? 0.62 : 1)
            .strokePoints(line, run.closed, run.closed);
          bands
            .lineStyle(2.6, colour, dim ? 0.62 : 1)
            .strokePoints(
              this.poly(ribbon.map(([x, y]) => [x - 0.5, y - 0.7] as Pt)),
              run.closed,
              run.closed,
            );
          bands
            .lineStyle(1, shade(colour, 0.5), dim ? 0.4 : 0.85)
            .strokePoints(
              this.poly(ribbon.map(([x, y]) => [x - 0.9, y - 1.4] as Pt)),
              run.closed,
              run.closed,
            );
        }
      }
      if (r.fog === 'remembered') fill.fillStyle(0x2f4f4b, 0.18).fillPoints(pts, true);
      if (r.fog === 'unseen' && !this.geo.kingdoms) {
        // Fog: a dark gradient towards the middle, in three soft steps (no extra full-size layer to blend).
        fill.fillStyle(0x2f4f4b, 0.28).fillPoints(pts, true);
        fill.fillStyle(0x2f4f4b, 0.14).fillPoints(this.poly(inset(cell, centre, 0.72)), true);
        fill.fillStyle(0x2f4f4b, 0.14).fillPoints(this.poly(inset(cell, centre, 0.45)), true);
      }
      if ((!owner || r.fog === 'unseen') && !(this.geo.kingdoms && r.fog === 'unseen')) {
        seams.lineStyle(1.3, WORLD.ink, r.fog === 'unseen' ? 0.1 : 0.18);
        strokeDashed(seams, cell, 6, 6, true);
      }
    });
    bake.set('territory', [fill, seams, bands]);
    if (this.geo.kingdoms) {
      this.mist?.destroy();
      const unseen = this.view_.regions.flatMap((r, i) => (r.fog === 'unseen' ? [i] : []));
      this.mist = paintMist(this, this.geo, unseen);
      if (this.mist) this.world.add(this.mist);
    }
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
    const bake = this.bake;
    if (!bake) return;
    this.roadPts.clear();
    const index = new Map(this.view_.regions.map((r, i) => [r.id, i]));
    const mine = bake.make(2.5);
    const all = bake.make(2.5);
    const far = bake.make(2.5);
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
      const pts = mapRoad(this.geo, ia, ib, `${a}|${b}`);
      this.roadPts.set(segmentKey(a, b), { from: a, pts });
      if (aOwned || bOwned) paintRoad(mine, pts, faint, false, this.geo.kingdoms);
      if (aOwned && bOwned && !faint) paintRoad(far, pts, !this.geo.kingdoms, false, this.geo.kingdoms);
      paintRoad(all, pts, faint, true, this.geo.kingdoms);
    }
    this.roadsOwn = mine;
    this.roadsAll = all;
    this.roadsFar = far;
    bake.set('roads', [mine, all, far]);
    this.applyRoads();
  }

  /** Show every road (e.g. while planning a march) or only those touching your own regions. */
  showAllRoads(on: boolean) {
    this.allRoads = on;
    this.applyRoads();
    markDirty(this.game);
  }

  private applyRoads() {
    const close = this.tier !== 'far';
    const was = [this.roadsOwn?.visible, this.roadsAll?.visible, this.roadsFar?.visible].join();
    this.roadsOwn?.setVisible(close && !this.allRoads);
    this.roadsAll?.setVisible(close && this.allRoads);
    this.roadsFar?.setVisible(!close);
    if ([this.roadsOwn?.visible, this.roadsAll?.visible, this.roadsFar?.visible].join() !== was)
      this.bake?.invalidate();
  }

  /** The ground with its rivers, woods and mountains. Painted again when land is discovered during a visit. */
  private paintLand() {
    const pieces = this.landPieces();
    while (!pieces.next().done);
  }

  /** `paintLand` in pieces; the old ground stays until the new one is whole. */
  private *landPieces(): Generator<undefined, void, undefined> {
    const { ground, rivers } = this.firstLand ?? (yield* this.paintGround());
    this.firstLand = null;
    for (const o of this.land) o.destroy();
    this.land = [];
    this.riverFlow?.destroy();
    this.riverFlow = null;
    this.rivers = rivers;
    this.painted = !!ground;
    if (ground) {
      this.land = [ground, ...addCrossings(this, this.rivers)];
      for (const o of this.land) this.world.add(o);
      this.riverFlow = new RiverFlow(this, this.world, this.rivers);
      this.riverFlow.setMotion(!this.reduced);
    } else {
      this.rivers = [];
      this.drawLand();
    }
  }

  private *paintGround(): Generator<undefined, PaintedLand, undefined> {
    performance.mark('season-land-paint:start');
    const { regions, roads } = this.view_;
    const rivers = planRivers(this.geo, regions, roads);
    const mountains = planMountains(this.geo, regions, roads, SITE_STEP);
    const walls = this.view_.season.kingdomsMap?.walls;
    const ground = yield* groundPieces(this, this.geo, regions, rivers, mountains, walls, roads);
    performance.measure('season-land-paint', 'season-land-paint:start');
    return { ground, rivers };
  }

  /** Regions whose ground and sites are known but not drawn yet. */
  private hasNewLand() {
    return this.view_.regions.some((r) => r.fog !== 'unseen' && !this.drawnRegions.has(r.id));
  }

  /** Decorations by terrain, then site markers with ★ (castles and houses: `drawBuildings`). */
  private drawRegionsArt() {
    this.view_.regions.forEach((r, i) => {
      if (r.fog === 'unseen' || this.drawnRegions.has(r.id)) return;
      this.drawnRegions.add(r.id);
      const cell = this.geo.cells[i];
      const centre = this.geo.centres[i];
      if (!cell || !centre) return;
      const room = innerRadius(cell, centre);
      const rng = createRng(`${r.id}:decor`);
      const occupied: Pt[] = [centre, [centre[0], centre[1] + (r.isCapital ? 48 : 40)]];
      if (r.sites?.length) {
        occupied.push(...this.drawSites(r, centre, room, r.isCapital));
      }
      if (r.terrain) this.decorate(r.terrain, centre, room, rng, occupied);
    });
  }

  private decorate(
    terrain: string,
    [cx, cy]: Pt,
    room: number,
    rng: ReturnType<typeof createRng>,
    occupied: readonly Pt[],
  ) {
    if (terrain === 'great_citadel') {
      if (this.textures.exists(DOME_KEY)) {
        const dome = this.add
          .image(cx - 24, cy + 2, DOME_KEY)
          .setOrigin(0.5, 0.85)
          .setScale(0.38)
          .setDepth(10.1 + cy);
        this.world.add(dome);
        this.closeObjects.push(dome);
      }
      if (this.textures.exists(GATE_KEY)) {
        const gate = this.add
          .image(cx + 22, cy + 8, GATE_KEY)
          .setOrigin(0.5, 0.85)
          .setScale(0.36)
          .setDepth(10.2 + cy);
        this.world.add(gate);
        this.closeObjects.push(gate);
      }
      return;
    }

    const keys =
      terrain === 'forest'
        ? ['ts:tree:1', 'ts:tree:2', 'ts:tree:3', 'ts:tree:4']
        : terrain === 'mountain'
          ? ['ts:rock:1', 'ts:rock:2', 'ts:rock:3', 'ts:rock:4']
          : terrain === 'gold_mine'
            ? [
                'ts:goldstone:1',
                'ts:goldstone:2',
                'ts:goldstone:3',
                'ts:goldstone:4',
                'ts:goldstone:5',
                'ts:goldstone:6',
              ]
            : terrain === 'ruins'
              ? ['ts:rock:1', 'ts:rock:3', 'ts:bush:3', 'ts:bush:4']
              : ['ts:bush:1', 'ts:bush:2', 'ts:bush:3', 'ts:bush:4'];
    // The kingdoms map paints its own woods into the ground (`mapWoods.ts`).
    const count =
      terrain === 'forest'
        ? this.geo.kingdoms
          ? 0
          : 4
        : terrain === 'mountain'
          ? 0
          : terrain === 'gold_mine'
            ? 2
            : 2;
    const placed: Pt[] = [...occupied];
    // Nothing grows in a river or on its crossings, or in front of a river region's ★ chips.
    const water =
      terrain === 'river' ? this.rivers.filter((v) => this.geo.centres[v.region]?.[0] === cx) : [];
    const dry = (p: Pt) =>
      water.every(
        (v) =>
          waterDistance(p, [v]) > 8 &&
          v.crossings.every((c) => Math.hypot(c.at[0] - p[0], c.at[1] - p[1]) > c.half + 12) &&
          occupied.slice(2).every(([x, y]) => Math.abs(x - p[0]) > 30 || Math.abs(y + 20 - (p[1] - 18)) > 26),
      );
    for (let k = 0; k < count; k++) {
      // Decorations hug the territory's outer rim and stay clear of sites, landmarks and nameplates.
      let pos: Pt | null = null;
      for (let tries = 0; tries < 6; tries++) {
        const a = rng.next() * Math.PI * 2;
        const d = room * (0.76 + rng.next() * 0.18);
        const cand: Pt = [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
        if (isClearOfPoints(cand, placed, 28) && dry(cand)) {
          pos = cand;
          break;
        }
      }
      if (!pos) continue;
      const [x, y] = pos;
      placed.push(pos);
      const key = rng.pick(keys);
      if (!this.textures.exists(key)) continue;
      const tree = key.startsWith('ts:tree');
      const rock = key.startsWith('ts:rock');
      const gold = key.startsWith('ts:goldstone');
      const scale = tree ? 0.22 : rock ? 0.42 : gold ? 0.28 : 0.3;
      // Trees and bushes sway (pack sheets, on screen only); everything stands on a soft shadow.
      const img = rock || gold ? this.add.image(x, y, key) : this.add.sprite(x, y, key, 0);
      img
        .setOrigin(0.5, 0.9)
        .setScale(scale)
        .setDepth(10 + y);
      this.world.add(img);
      this.closeObjects.push(img);
      if (img instanceof Phaser.GameObjects.Sprite) this.life?.loop(img, x, y);
      if (gold && this.textures.exists('ts:goldglow')) {
        const glow = this.add
          .sprite(x, y - 4, 'ts:goldglow', 0)
          .setOrigin(0.5, 0.8)
          .setScale(0.26)
          .setDepth(10.1 + y);
        this.world.add(glow);
        this.closeObjects.push(glow);
        this.life?.loop(glow, x, y);
      }
      if (tree || rock || gold) {
        const sh = this.shadow(x, y - 1, tree ? 30 : 20);
        if (sh) {
          this.closeObjects.push(sh);
        }
      }
      // Natural grove pairing: tuck a smaller companion tree beside forest trees for handcrafted silhouettes.
      if (tree && k < 2) {
        const cx2 = x + (k % 2 === 0 ? 13 : -13);
        const cy2 = y + 5;
        const subKey = rng.pick(keys);
        if (this.textures.exists(subKey) && isClearOfPoints([cx2, cy2], occupied, 24)) {
          const sub = this.add
            .sprite(cx2, cy2, subKey, 0)
            .setOrigin(0.5, 0.9)
            .setScale(scale * 0.78)
            .setDepth(10 + cy2);
          this.world.add(sub);
          this.closeObjects.push(sub);
          this.life?.loop(sub, cx2, cy2);
        }
      }
    }

    // Arabesque date palms on plains, pasture, river, and gold_mine regions (clear of centre sites & roads)
    if (terrain === 'plains' || terrain === 'pasture' || terrain === 'river' || terrain === 'gold_mine') {
      const palmCount = terrain === 'pasture' || terrain === 'river' ? 2 : 1;
      for (let p = 0; p < palmCount; p++) {
        const variant = (p + Math.floor(rng.next() * 2)) % PALM_KEYS.length;
        const sheet = PALM_SHEETS[variant];
        const animated = sheet && this.textures.exists(sheet.key);
        const key = animated ? sheet.key : PALM_KEYS[variant];
        if (!key || !this.textures.exists(key)) continue;
        let pos: Pt | null = null;
        for (let tries = 0; tries < (terrain === 'river' ? 16 : 6); tries++) {
          const a = rng.next() * Math.PI * 2;
          const d = room * (0.74 + rng.next() * 0.18);
          const cand: Pt = [cx + Math.cos(a) * d, cy + Math.sin(a) * d];
          if (isClearOfPoints(cand, placed, 30) && dry(cand)) {
            pos = cand;
            break;
          }
        }
        if (!pos) continue;
        const [x, y] = pos;
        placed.push(pos);
        const palm = this.add
          .sprite(x, y, key, 0)
          .setOrigin(0.5, 0.92)
          .setScale(animated ? 0.42 : 0.36)
          .setDepth(10 + y);
        if (animated) {
          this.life?.loop(palm, x, y);
          this.life?.sway(palm, x, y, x * 0.05 + y * 0.03, 0.048);
        }
        this.world.add(palm);
        this.closeObjects.push(palm);
        const sh = this.shadow(x, y - 1, 24);
        if (sh) {
          this.closeObjects.push(sh);
        }
      }
    }
  }

  /**
   * Sites on an upper arch around the centre, keeping clear of the castle/house, bottom slots and nameplate.
   * Each site has its ★ on a small paper chip right under it. Returns placed world positions for decor clearance.
   */
  private drawSites(r: MapViewRegion, [cx, cy]: Pt, room: number, capital: boolean): Pt[] {
    const sites = r.sites ?? [];
    const n = sites.length;
    const spots = siteArcPositions([cx, cy], room, n, capital, SITE_STEP).map(([x, y]) =>
      capital ? ([cx + (x - cx) * 1.1, y - (y < cy - 25 ? 10 : 0)] as Pt) : ([x, y] as Pt),
    );
    // The castle is far bigger than a house: its sites stand in a row in front of it.
    if (this.view_.landmarks?.places.some((p) => p.kind === 'castle' && p.regionId === r.id))
      spots.forEach((p, k) => {
        p[0] = cx + (k - (n - 1) / 2) * SITE_STEP * 0.8;
        p[1] = cy + 44 - Math.abs(k - (n - 1) / 2) * 7;
      });
    const faded = r.fog === 'remembered' ? 0.7 : 1;
    const ri = this.view_.regions.indexOf(r);
    sites.forEach((s, k) => {
      const [x, y] = spots[k] ?? [cx, cy - 40];
      const customSite = siteSheetKey(this, s.kind);
      const icon = SITE_ICON[s.kind];
      const parts: Phaser.GameObjects.GameObject[] = [];
      const loop = customSite ?? SITE_ANIM[s.kind];
      if (customSite || this.textures.exists(icon.key)) {
        const sh = this.shadow(x, y + 1, s.kind === 'forest' ? 30 : 26);
        if (sh) this.closeObjects.push(sh);
        // Live sites: custom 40x40 animated sheets when loaded, falling back to pack icons/sheets.
        const img =
          loop && this.textures.exists(loop)
            ? this.add.sprite(0, 0, loop, 0)
            : this.add.image(0, 0, icon.key, icon.frame ?? 0);
        img.setOrigin(0.5, 0.75);
        img.setScale((SITE_BOX / Math.max(img.width, img.height)) * (s.kind === 'forest' ? 1.45 : 1.1));
        if (img instanceof Phaser.GameObjects.Sprite) this.life?.loop(img, x, y);
        parts.push(img);
        if (!customSite && s.kind === 'gold_vein' && this.textures.exists('ts:goldglow')) {
          const glow = this.add.sprite(0, -3, 'ts:goldglow', 0).setOrigin(0.5, 0.75).setScale(0.24);
          this.life?.loop(glow, x, y);
          parts.push(glow);
        }
        if (s.kind === 'gold_vein' || s.kind === 'iron_mine') {
          const spark = this.add.circle(4, -8, 2.2, s.kind === 'gold_vein' ? 0xffe27a : 0xdce8f4, 0.55);
          this.life?.glint(spark, x, y, ri * 1.1 + k * 2.1);
          parts.push(spark);
        }
        if (this.levels.has(`${r.id}:${k}`)) this.siteImg.set(`${r.id}:${k}`, img);
      }
      const cw = 3 * STAR + 8;
      const ch = STAR + 4;
      const top = SITE_BOX * 0.3 + 2;
      // The ★ badge is a detail: hidden at the default close zoom, shown at the closest band or when picked.
      const badge = this.add
        .image(0, top + ch / 2, this.starChip(s.stars, cw, ch))
        .setDisplaySize(cw + 4, ch + 4)
        .setVisible(this.detailShown(ri));
      this.details.push({ obj: badge, region: ri });
      parts.push(badge);
      this.sitePos.set(`${r.id}:${k}`, [x, y]);
      const marker = this.add
        .container(x, y, parts)
        .setDepth(12 + y)
        .setAlpha(faded);
      this.world.add(marker);
      this.closeObjects.push(marker);
    });
    return spots;
  }

  /** The paper chip with its three stars as one picture: five pieces per site cost too much on every frame. */
  private starChip(stars: number, w: number, h: number): string {
    const key = `map:stars:${stars}`;
    const k = 5;
    return paintedTexture(this, key, (w + 4) * k, (h + 4) * k, (ctx) => {
      ctx.scale(k, k);
      ctx.beginPath();
      ctx.roundRect(2, 2, w, h, h / 2);
      ctx.fillStyle = css(WORLD.paper);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = css(WORLD.ink);
      ctx.stroke();
      ctx.imageSmoothingQuality = 'high';
      for (let i = 0; i < 3; i++) {
        // Filled stars from the start (right) side, as Arabic reads.
        const star = this.textures.get(i < stars ? STAR_KEY : STAR_EMPTY_KEY).getSourceImage();
        const x = 2 + w / 2 + (1 - i) * STAR - STAR / 2;
        ctx.drawImage(star as CanvasImageSource, x, 2 + (h - STAR) / 2, STAR, STAR);
      }
    });
  }

  /*
   * Paper pills are Shape objects, not Graphics: a Graphics rebuilds and re-triangulates its path on
   * every frame, a Shape keeps its triangles. Same vector look at every zoom.
   */
  private pill(x: number, y: number, w: number, h: number, fill: number, line: number) {
    return this.add
      .rectangle(x, y, w, h, fill, 1)
      .setRounded(h / 2)
      .setStrokeStyle(line, WORLD.ink, 1);
  }

  /** Painted enamel-and-brass owner dot, `size` px across. */
  private gem(x: number, y: number, size: number, color: number) {
    return this.add.image(x, y, gemKey(this, color)).setDisplaySize(size, size);
  }

  private disc(x: number, y: number, r: number, fill: number) {
    const size = 2 * r + 2;
    const k = 6;
    const key = paintedTexture(this, `map:disc:${r}:${fill.toString(16)}`, size * k, size * k, (ctx) => {
      ctx.scale(k, k);
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
      ctx.fillStyle = css(fill);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = css(WORLD.ink);
      ctx.stroke();
    });
    return this.add.image(x, y, key).setDisplaySize(size, size);
  }

  /**
   * Land nobody has seen: a dark soft gradient under drifting pack clouds (docs/visual-language.md "Fog").
   * Rebuilt when fog lifts.
   */
  private drawClouds() {
    for (const c of this.clouds) c.img.destroy();
    this.clouds = [];
    this.view_.regions.forEach((r, i) => {
      if (r.fog !== 'unseen' || this.landmarkRegions.has(r.id)) return;
      const c = this.geo.centres[i];
      if (!c) return;
      const rng = createRng(`${r.id}:cloud`);
      const key = rng.pick(['ts:cloud:1', 'ts:cloud:2', 'ts:cloud:3', 'ts:cloud:5']);
      if (!this.textures.exists(key)) return;
      const x = c[0] + (rng.next() - 0.5) * 30;
      const y = c[1] + (rng.next() - 0.5) * 30;
      const img = this.add
        .image(x, y, key)
        .setScale(0.34)
        .setAlpha(0.92)
        .setDepth(3000 + c[1]);
      this.world.add(img);
      this.clouds.push({ img, x, y, phase: rng.next() * Math.PI * 2 });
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
    emblemColor?: number | null,
  ) {
    const hasBadge = colour !== null || emblemColor !== undefined;
    const dot = hasBadge ? 14 : 0;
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
    const parts: Phaser.GameObjects.GameObject[] = [this.pill(0, 0, w, h, WORLD.paper, 2), t];
    // Owner colour + secondary emblem medallion on the start (right) side: who the land belongs to at a glance.
    if (emblemColor !== undefined && typeof this.make?.graphics === 'function') {
      parts.push(this.add.image(w / 2 - 13, 0, emblemIconKey(this, emblemColor)).setDisplaySize(14, 14));
    } else if (colour !== null) {
      parts.push(this.gem(w / 2 - 13, 0, 13, colour));
    }
    const c = this.add.container(0, 0, parts);
    return { c, w };
  }

  /**
   * Region names only: outlined text, no pill. Who owns the land shows as territory colour; politics status
   * lives on the far-zoom kingdom chips. Names fade with zoom (see zoomed()).
   */
  private makeNameplates() {
    // A label that would read the same is kept: drawing words is slow on a phone.
    const old = new Map(this.nameplates.filter((p) => p.name).map((p) => [p.key, p]));
    this.nameplates = this.nameplates.filter((p) => !p.name);
    this.view_.regions.forEach((r, i) => {
      if (r.fog === 'unseen' || !r.name) return;
      const owner = r.ownerId ? this.ownerOf.get(r.ownerId) : undefined;
      const key = [i, r.name, r.fog, owner?.color ?? '-', r.isCapital].join('|');
      const kept = old.get(key);
      if (kept) {
        old.delete(key);
        this.nameplates.push(kept);
        return;
      }
      const t = kitText(this, 0, 0, `‏${clipName(r.name, 14)}`, {
        size: 13,
        bold: true,
        color: '#fff8e4',
        stroke: '#1b1410',
        align: 'center',
      })
        .setOrigin(0.5)
        .setResolution(this.pixelRatio);
      const parts: Phaser.GameObjects.GameObject[] = [t];
      // A small owner-colour dot beside the name (start side) keeps ownership readable without words.
      if (owner) {
        parts.push(this.gem(t.width / 2 + 10, 0, 11, playerColor(owner.color)));
      }
      const c = this.add.container(0, 0, parts);
      const rest = r.fog === 'remembered' ? 0.8 : 1;
      c.setData('rest', rest);
      this.hud.add(c);
      this.nameplates.push({ region: i, obj: c, dy: r.isCapital ? 52 : 42, name: true, key });
    });
    for (const p of old.values()) p.obj.destroy();
  }

  /** Mid-zoom kingdom titles over each visible capital: fill the gap between far chips and close region names. */
  private makeMidKingdomLabels() {
    const old = new Map(this.midKingdomLabels.map((m) => [m.key, m]));
    this.midKingdomLabels = [];
    for (const k of this.view_.kingdoms) {
      const idx = this.view_.regions.findIndex((r) => r.id === k.capitalRegionId);
      const r = this.view_.regions[idx];
      if (idx < 0 || !r || r.fog === 'unseen') continue;
      const key = [idx, k.id, k.name, k.color].join('|');
      const kept = old.get(key);
      if (kept) {
        old.delete(key);
        this.midKingdomLabels.push(kept);
        continue;
      }
      const t = kitText(this, 0, 0, `‏${clipName(k.name, 14)}`, {
        size: 15,
        bold: true,
        color: '#fff6d8',
        stroke: '#1b1410',
        align: 'center',
      })
        .setOrigin(0.5)
        .setResolution(Math.min(2, Math.max(1, this.pixelRatio)));
      const parts: Phaser.GameObjects.GameObject[] = [t];
      if (typeof this.make?.graphics === 'function') {
        parts.push(this.add.image(t.width / 2 + 12, 0, emblemIconKey(this, k.color)).setDisplaySize(16, 16));
      } else {
        parts.push(this.gem(t.width / 2 + 12, 0, 13, playerColor(k.color)));
      }
      const c = this.add.container(0, 0, parts).setVisible(false);
      this.hud.add(c);
      this.midKingdomLabels.push({ key, region: idx, obj: c });
    }
    for (const m of old.values()) m.obj.destroy();
  }

  /** Place the nameplates and mid-zoom kingdom titles for the current zoom and show zoom-gated badges. */
  private layoutNames(tier: 'close' | 'far') {
    this.applyDetail();
    const nameA = nameAlpha(this.zoom, NAME_ZOOM_FROM, NAME_ZOOM_FULL);
    const nameS = nameScale(this.zoom, NAME_SCALE_REF, NAME_SCALE_MIN, NAME_SCALE_MAX);
    const midA = midKingdomAlpha(this.zoom, CLOSE_ZOOM, NAME_ZOOM_FROM, 1.1);
    for (const m of this.midKingdomLabels) {
      const c = this.geo.centres[m.region];
      if (!c) continue;
      const [sx, sy] = this.screen([c[0], c[1] - 66]);
      const on =
        tier === 'close' &&
        midA > 0 &&
        sx > -90 &&
        sx < this.view.width + 90 &&
        sy > TOP_INSET - 24 &&
        sy < this.view.height - BOTTOM_INSET;
      m.obj.setVisible(on);
      if (on) m.obj.setPosition(sx, sy).setAlpha(midA);
    }
    for (const p of this.nameplates) {
      const c = this.geo.centres[p.region];
      if (!c) continue;
      const [sx, sy] = this.screen([c[0], c[1] + p.dy]);
      // A region name fades out when zoomed out (it would cover the land), except on the picked region.
      const a = !p.name ? 1 : this.selected === p.region ? 1 : nameA;
      const on =
        tier === 'close' &&
        a > 0 &&
        sx > -80 &&
        sx < this.view.width + 80 &&
        sy > -20 &&
        sy < this.view.height + 20;
      p.obj.setVisible(on);
      if (on) {
        p.obj.setPosition(sx, sy + 12);
        if (p.name) p.obj.setAlpha(a * ((p.obj.getData('rest') as number | undefined) ?? 1)).setScale(nameS);
      }
    }
  }

  private detailShown(region: number): boolean {
    return this.tier !== 'far' && detailVisible(this.zoom, DETAIL_ZOOM, this.selected === region);
  }

  /** Show or hide the ★ badges and level discs for the current zoom and the picked region. */
  private applyDetail() {
    this.details = this.details.filter((d) => d.obj.active);
    for (const d of this.details) {
      (d.obj as unknown as Phaser.GameObjects.Components.Visible).setVisible(this.detailShown(d.region));
    }
  }

  /** Too many kingdoms for a name right under every flag: chips move off the flags and carry the owner's mark. */
  private crowded() {
    return this.view_.kingdoms.length > 12;
  }

  private makeFarChips() {
    const mark = (color: number) => (this.crowded() ? color : undefined);
    const old = new Map(this.farChips.map((f) => [f.key, f]));
    this.farChips = [];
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
      const key = [region, k.id, name, count, status, compact, k.color, this.crowded()].join('|');
      const kept = old.get(key);
      if (kept) {
        old.delete(key);
        this.farChips.push(kept);
        continue;
      }
      const full = this.chip(
        `${name} (${count})${suffix}`,
        null,
        status ? 190 : this.crowded() ? 112 : 140,
        13,
        (cut) => `${clipName(name, Math.max(4, name.length - cut))} (${count})${suffix}`,
        mark(k.color),
      );
      const short = this.chip(
        `${isMe ? 'إنت' : clipName(k.name, 5)}${compact ? ` ${compact}` : ''}`,
        null,
        compact ? 102 : 72,
        13,
        (cut) => `${clipName(k.name, Math.max(2, 5 - cut))}${compact ? ` ${compact}` : ''}`,
        mark(k.color),
      );
      const flag = this.add.sprite(0, 0, wavingFlagKey(this, k.color), 0).setScale(0.5).setOrigin(0.27, 0.92);
      if (!this.reduced) flag.play(flag.texture.key);
      let ring: Phaser.GameObjects.Graphics | null = null;
      if (isMe) {
        ring = this.add.graphics();
        ring.lineStyle(3, 0xffffff, 1).strokeCircle(0, 0, 11);
        ring.lineStyle(1.5, WORLD.ink, 1).strokeCircle(0, 0, 13);
        this.hud.add(ring);
      }
      this.hud.add([full.c, short.c, flag]);
      this.farChips.push({
        key,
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
    for (const f of old.values()) {
      f.full.destroy();
      f.compact.destroy();
      f.flag.destroy();
      f.ring?.destroy();
    }
  }

  /** The castle or a tower with its holder's domes and flag. False: this region has none. */
  private drawLandmark(regionId: string, index: number, [cx, cy]: Pt): boolean {
    const place = this.view_.landmarks?.places.find((p) => p.regionId === regionId);
    if (!place) return false;
    const owner = place.ownerId ? this.ownerOf.get(place.ownerId) : undefined;
    const key = landmarkTexture(this, place.kind, owner?.color ?? null);
    if (!key) return false;
    const castle = place.kind === 'castle';
    // Alone on its island the castle has room to be the largest building of the map.
    const grow = castle && this.geo.bridges ? 1.5 : 1;
    const h = LANDMARK_HEIGHT[place.kind] * grow;
    this.shadow(cx, cy + 8, castle ? 104 * grow : 40, this.castles);
    const img = this.add
      .image(cx, cy + 14, key)
      .setOrigin(0.5, 1)
      .setDepth(10 + cy);
    img.setScale(h / img.height);
    this.landmarks.set(index, img);
    this.world.add(img);
    this.castles.push(img);
    if (owner) {
      const flag = this.add
        .sprite(
          cx + (castle ? 30 : 12),
          cy + 14 - h * (castle ? 0.62 : 0.55),
          wavingFlagKey(this, owner.color),
          0,
        )
        .setOrigin(0.27, 0.92)
        .setScale(castle ? 0.6 : 0.46)
        .setDepth(10.5 + cy);
      this.world.add(flag);
      this.castles.push(flag);
      this.life?.loop(flag, flag.x, flag.y, 'castles');
    }
    return true;
  }

  private screen([x, y]: Pt): Pt {
    return [(x - this.x) * this.zoom + this.view.width / 2, (y - this.y) * this.zoom + this.view.height / 2];
  }

  protected override zoomed() {
    if (!this.ui) return;
    if (this.ui.width !== this.scale.width || this.ui.height !== this.scale.height) {
      this.ui.setSize(this.scale.width, this.scale.height);
    }
    const tier = this.zoom >= CLOSE_ZOOM ? 'close' : 'far';
    if (tier !== this.tier) {
      this.tier = tier;
      this.onZoomTier?.(tier);
      for (const o of this.closeObjects)
        (o as unknown as Phaser.GameObjects.Components.Visible).setVisible(tier === 'close');
    }
    this.layoutNames(tier);
    if (tier === 'far') this.closeRing();
    this.build?.layoutAll();
    this.homeUi?.setFar(tier === 'far');
    this.homeUi?.layout();
    this.armyUi?.update();
    this.applyRoads();
    this.drawFarDrama();
    this.atmosphere?.setClose(tier === 'close');
    this.atmosphere?.resize();
    this.layoutFar(tier === 'far');
    this.armies?.update(gameNow());
    this.syncBannerWind(this.time?.now ?? 0);
  }

  /** New-player guide: dim the other lands and point a hand at this one (null: off). */
  setGuideRegion(id: string | null) {
    if (this.guideRegionId === id) return;
    this.guideRegionId = id;
    if (!this.ready) return;
    this.drawGuide();
    this.flyToGuide();
  }

  private flyToGuide() {
    const id = this.guideRegionId;
    // Fly there once per target: closing a sheet must not pull the camera away from where the player was looking.
    if (!id || this.guideFocusedId === id) return;
    this.guideFocusedId = id;
    const centre = this.geo.centres[this.view_.regions.findIndex((r) => r.id === id)];
    if (centre) this.focus(centre[0], centre[1] + 20, Math.max(this.zoom, OPENING_ZOOM));
  }

  private guideRegionId: string | null = null;
  private guideFocusedId: string | null = null;
  private guideLayer: Phaser.GameObjects.Container | null = null;

  private drawGuide() {
    if (this.guideLayer) {
      this.tweens.killTweensOf(this.guideLayer.list);
      this.guideLayer.destroy();
      this.guideLayer = null;
    }
    const idx = this.view_.regions.findIndex((r) => r.id === this.guideRegionId);
    const centre = this.geo.centres[idx];
    const target = this.geo.cells[idx];
    markDirty(this.game);
    if (!centre || !target) return;
    const g = this.add.graphics();
    this.geo.cells.forEach((cell, i) => {
      if (i !== idx) g.fillStyle(WORLD.ink, 0.4).fillPoints(this.poly(cell), true);
    });
    const border = this.poly(inset(target, centre, 0.965));
    g.lineStyle(8, WORLD.ink, 0.65).strokePoints(border, true, true);
    g.lineStyle(4, 0xffd54a, 1).strokePoints(border, true, true);
    const hand = guideHand(this, 1.15).setPosition(centre[0] + 6, centre[1] + 16);
    this.guideLayer = this.add.container(0, 0, [g, hand]).setDepth(4050);
    this.world.add(this.guideLayer);
    tapHand(this, hand);
  }

  private paintSpotlightGfx(regionId: string | null) {
    const g = this.spotlightGfx;
    if (!g) return;
    g.clear();
    if (!regionId) return;
    const idx = this.view_.regions.findIndex((r) => r.id === regionId);
    this.view_.regions.forEach((r, i) => {
      const cell = this.geo.cells[i];
      if (!cell) return;
      if (r.id !== regionId) {
        g.fillStyle(0x1b1410, 0.45).fillPoints(this.poly(cell), true);
      }
    });
    const cell = this.geo.cells[idx];
    const centre = this.geo.centres[idx];
    if (cell && centre) {
      const border = this.poly(inset(cell, centre, 0.965));
      g.lineStyle(8, WORLD.ink, 0.65).strokePoints(border, true, true);
      g.lineStyle(4, 0xffd54a, 1).strokePoints(border, true, true);
      if (this.ready) {
        const z = Math.max(this.zoom, 1.45);
        this.focus(centre[0], centre[1] + (0.14 * this.view.height) / z, z);
      }
    }
  }

  private applySpotlight(regionId: string | null) {
    const prevId = this.spotlightRegionId;
    this.spotlightRegionId = regionId;
    this.paintSpotlightGfx(regionId);
    // Reposition only slot builders inside the entering/leaving spotlight region instead of rebuilding all builders.
    if (prevId !== regionId) {
      for (const sb of this.slotBuilders) {
        if (sb.regionId !== prevId && sb.regionId !== regionId) continue;
        const next = this.slotPos(sb.regionId, sb.position);
        if (!next) continue;
        const dx = next[0] - sb.x;
        const dy = next[1] - sb.y;
        if (dx === 0 && dy === 0) continue;
        sb.x = next[0];
        sb.y = next[1];
        for (const obj of sb.objs) {
          obj.x += dx;
          obj.y += dy;
        }
        if (sb.bar) {
          sb.bar.x = next[0];
          sb.bar.y = next[1];
          this.paintBar(sb.bar);
        }
        sb.dustTween?.updateTo('y', next[1] - 2);
      }
    }
    this.noteActivity();
  }

  /** Far-zoom social drama layers: burned-region smoke, active 21:00 war arcs, and oathbreaker badges. */
  private syncFarDrama(now: number): void {
    const centreById = new Map<string, Pt>();
    const burnedIds: string[] = [];
    const arcs: { fromId: string; toId: string; key: string }[] = [];
    const drawnPairs = new Set<string>();
    this.view_.regions.forEach((r, i) => {
      const c = this.geo.centres[i];
      if (c) centreById.set(r.id, c);
      if (r.burned && c) burnedIds.push(r.id);
    });
    for (const a of this.view_.armies) {
      if (a.status === 'marching' || a.status === 'fighting') {
        const key = `${a.from}->${a.to}`;
        if (!drawnPairs.has(key)) {
          drawnPairs.add(key);
          arcs.push({ fromId: a.from, toId: a.to, key });
        }
      }
    }
    for (const w of this.view_.warnings) {
      if (w.arrivesAt <= now) continue;
      const srcCap = this.view_.kingdoms.find((k) => k.id === w.attackerKingdomId)?.capitalRegionId;
      if (!srcCap) continue;
      const key = `${srcCap}->${w.regionId}`;
      if (!drawnPairs.has(key)) {
        drawnPairs.add(key);
        arcs.push({ fromId: srcCap, toId: w.regionId, key });
      }
    }
    const betrayed: { kingdomId: string; regionIdx: number }[] = [];
    for (const k of this.view_.kingdoms) {
      if (!k.betrayalUntil || k.betrayalUntil <= now || !k.capitalRegionId) continue;
      const idx = this.view_.regions.findIndex((r) => r.id === k.capitalRegionId);
      if (idx >= 0 && this.geo.centres[idx]) betrayed.push({ kingdomId: k.id, regionIdx: idx });
    }
    const pactArcs: { fromId: string; toId: string; key: string }[] = [];
    const seenPacts = new Set<string>();
    for (const p of this.view_.pacts ?? []) {
      const [ka, kb] = p.kingdoms;
      if (!ka || !kb) continue;
      const capA = this.view_.kingdoms.find((k) => k.id === ka)?.capitalRegionId;
      const capB = this.view_.kingdoms.find((k) => k.id === kb)?.capitalRegionId;
      if (!capA || !capB || capA === capB) continue;
      const key = capA < capB ? `${capA}=${capB}` : `${capB}=${capA}`;
      if (seenPacts.has(key)) continue;
      seenPacts.add(key);
      pactArcs.push({ fromId: capA, toId: capB, key });
    }
    const sig = `${burnedIds.join(',')}|${arcs.map((a) => a.key).join(',')}|${pactArcs.map((a) => a.key).join(',')}|${betrayed.map((b) => b.kingdomId).join(',')}`;
    if (sig === this.farDramaKey) return;
    this.farDramaKey = sig;

    const g = this.farDramaGfx;
    if (g) {
      g.clear();
      for (const pact of pactArcs) {
        const a = centreById.get(pact.fromId);
        const b = centreById.get(pact.toId);
        if (!a || !b) continue;
        const pts = roadCurve(a, b, pact.key);
        // Dashed gold treaty line between allied capitals (docs/visual-language.md "Politics line").
        for (let k = 0; k < pts.length - 1; k += 2) {
          const p0 = pts[k] as Pt;
          const p1 = pts[k + 1] as Pt;
          g.lineStyle(5, WORLD.ink, 0.35).lineBetween(p0[0], p0[1], p1[0], p1[1]);
          g.lineStyle(2.8, 0xffd54a, 0.92).lineBetween(p0[0], p0[1], p1[0], p1[1]);
        }
      }
      for (const id of burnedIds) {
        const c = centreById.get(id);
        if (!c) continue;
        g.fillStyle(0x3a2210, 0.55).fillCircle(c[0], c[1], 14);
        g.fillStyle(0x554940, 0.45).fillCircle(c[0] - 4, c[1] - 12, 11);
        g.fillStyle(0x6b6058, 0.32).fillCircle(c[0] + 3, c[1] - 24, 9);
      }
      for (const arc of arcs) {
        const a = centreById.get(arc.fromId);
        const b = centreById.get(arc.toId);
        if (!a || !b) continue;
        const pts = roadCurve(a, b, arc.key);
        g.lineStyle(7, WORLD.ink, 0.45).strokePoints(this.poly(pts), false);
        g.lineStyle(4, 0xc83e32, 0.92).strokePoints(this.poly(pts), false);
      }
    }

    for (const o of this.farDramaObjs) o.destroy();
    this.farDramaObjs = [];
    this.farDramaBadges = [];
    for (const b of betrayed) {
      const badge = this.add.container(0, 0);
      const bg = this.add.circle(0, 0, 11, 0x8a2a20, 1).setStrokeStyle(2, WORLD.ink, 1);
      const txt = kitText(this, 0, 0, '✗', {
        size: 13,
        bold: true,
        color: '#f4ead2',
        align: 'center',
      })
        .setOrigin(0.5)
        .setResolution(Math.min(2, Math.max(1, this.pixelRatio)));
      badge.add([bg, txt]);
      this.hud.add(badge);
      this.farDramaObjs.push(badge);
      this.farDramaBadges.push({ capitalRegionIdx: b.regionIdx, container: badge });
    }
  }

  private drawFarDrama() {
    this.syncFarDrama(gameNow());
    const far = this.tier === 'far';
    this.farDramaGfx?.setVisible(far);
    for (const b of this.farDramaBadges) {
      b.container.setVisible(far);
      if (!far) continue;
      const c = this.geo.centres[b.capitalRegionIdx];
      if (!c) continue;
      const [sx, sy] = this.screen(c);
      b.container.setPosition(sx, sy - 26);
    }
  }

  /** Screen boxes of the castle and the towers in the far view: names stay off them. */
  private landmarkBoxes() {
    return (this.view_.landmarks?.places ?? []).flatMap((l) => {
      const at = this.geo.centres[this.view_.regions.findIndex((r) => r.id === l.regionId)];
      if (!at) return [];
      const [x, y] = this.screen([...at] as Pt);
      const [w, h] = l.kind === 'castle' ? [24, 28] : [6, 15];
      return [{ l: x - w, r: x + w, t: y - h, b: y + h / 2 }];
    });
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
      this.crowded() ? 2 : 4,
      30,
      this.crowded() ? this.screen([...this.geo.centre] as Pt) : null,
      this.crowded() ? this.landmarkBoxes() : [],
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
    this.noteActivity();
    // A tap while a land changes hands goes straight to the finished map.
    const showing = this.showingLand;
    if (this.skipTaken() && showing) return;
    // Spotlight/tray, army ring, work dock and own sites/slots come first (screen px).
    const [sx, sy] = this.screen([x, y]);
    if (this.armyUi?.ringOpen) {
      this.armyUi.tapRing(sx, sy);
      return;
    }
    if (this.build?.ringOpen) {
      this.build.tap(sx, sy, true);
      return;
    }
    if (this.homeUi?.tap(sx, sy)) return;
    if (!this.targets && this.tier === 'close') {
      const banner = this.armyUi?.pickBanner(sx, sy);
      if (banner) {
        this.armyUi?.open(banner);
        return;
      }
    }
    if (this.build?.tap(sx, sy, this.tier === 'close' && !this.targets)) return;
    const army = this.targets ? null : (this.armies?.hit(x, y) ?? null);
    if (army?.aid && army.lead.targetRegionId) {
      this.onSelect(army.lead.targetRegionId);
      return;
    }
    if (army && this.onArmy) {
      this.onArmy(army);
      return;
    }
    if (!this.targets && this.onOmen && this.omen?.contains(x, y)) {
      this.spawnTapRipple(x, y);
      this.onOmen();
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
      this.spawnTapRipple(x, y);
      this.focus(x, y, OPENING_ZOOM);
      return;
    }
    this.spawnTapRipple(x, y);
    this.popLandmark(i);
    this.nudgeAboveSheet(i);
    const region = this.region(i);
    if (
      !this.targets &&
      region.ownerId !== null &&
      region.ownerId === this.view_.myKingdomId &&
      region.fog !== 'unseen'
    ) {
      this.routeOwnRegion(region.id, { tab: 'build' });
      return;
    }
    this.selected = i;
    this.drawSelection();
    this.onSelect(region.id);
  }

  /** Crisp, short-lived ground ring where the player tapped so the map feels directly responsive. */
  private spawnTapRipple(x: number, y: number) {
    if (this.reduced || !this.world) return;
    const ring = this.add.circle(x, y, 8, 0xfff3c4, 0.22).setStrokeStyle(2.5, 0xffd54a, 0.9).setDepth(4100);
    this.world.add(ring);
    this.tweens.add({
      targets: ring,
      scale: 2.6,
      alpha: 0,
      duration: 280,
      ease: 'Cubic.easeOut',
      onComplete: () => ring.destroy(),
    });
  }

  /** Gentle tactile squash-and-pop on a tapped region's castle or house. */
  private popLandmark(regionIdx: number) {
    if (this.reduced) return;
    const img = this.landmarks.get(regionIdx);
    if (!img || !img.active) return;
    const base = (img.getData('popBase') as number | undefined) ?? img.scaleX;
    img.setData('popBase', base);
    this.tweens.killTweensOf(img);
    img.setScale(base * 1.07, base * 0.9);
    this.tweens.add({
      targets: img,
      scaleX: base,
      scaleY: base,
      duration: 140,
      ease: 'Back.easeOut',
    });
  }

  /** If the tapped region sits in the lower half where the bottom sheet opens, gently frame it above the sheet. */
  private nudgeAboveSheet(regionIdx: number) {
    if (!this.ready || this.targets) return;
    const c = this.geo.centres[regionIdx];
    if (!c) return;
    const [, sy] = this.screen(c);
    const safeBottom = this.view.height * 0.52;
    if (sy > safeBottom) {
      const shiftWorld = (sy - this.view.height * 0.36) / Math.max(0.5, this.zoom);
      this.focus(this.x, this.y + shiftWorld, this.zoom);
    }
  }

  private routeOwnRegion(regionId: string, opts: { tab?: RegionTab; slot?: number }) {
    const i = this.view_.regions.findIndex((r) => r.id === regionId);
    if (i >= 0) {
      this.selected = i;
      this.drawSelection();
    }
    if (this.onOpenRegion) this.onOpenRegion(regionId, opts);
    else this.onSelect(regionId);
  }

  private drawSelection() {
    const g = this.selection;
    if (!g) return;
    g.clear();
    if (this.selected !== null) {
      const cell = this.geo.cells[this.selected];
      if (cell) {
        const pts = this.poly(cell);
        g.fillStyle(0xffd54a, 0.1).fillPoints(pts, true);
        g.lineStyle(9, WORLD.ink, 0.52).strokePoints(pts, true, true);
        g.lineStyle(4.5, 0xfff3c4, 1).strokePoints(pts, true, true);
      }
    }
    // The picked region keeps its name, stars and levels even when zoomed out.
    if (this.ui && this.tier) this.layoutNames(this.tier);
    markDirty(this.game);
  }

  protected override animate(time: number) {
    if (this.steps.length) {
      this.nextStep();
      markDirty(this.game);
    }
    // The ripple rests while a land changes hands.
    this.sea?.setRipple(!(this.taking?.started && !this.hasCameraMotion()));
    // After the camera settled for this frame: redraw the still layers only if the view left the baked area.
    this.bake?.update(this.x, this.y, this.zoom, this.view.width, this.view.height, this.pixelRatio, {
      moving: this.hasCameraMotion(),
      deferUpsample: this.isZooming(),
      targetZoom: this.getTargetZoom(),
      worldSize: this.geo.size,
    });
    const busy = this.hasActiveMotionOrTransientWork();
    const hardPause = this.reduced || (this.dockHidden_ && !this.staged);
    if (hardPause) {
      if (!this.ambientPaused) this.setAmbientPaused(true);
      if (this.targets && this.targetGfx) this.targetGfx.setAlpha(0.95);
      if (!this.dockHidden_ && this.hasLiveProgress() && time - this.lastProgressTick >= 1000) {
        this.lastProgressTick = time;
        this.armies?.update(gameNow());
        this.armyUi?.update();
        this.build?.tick(time);
        this.barsAt = time;
        for (const b of this.bars) this.paintBar(b);
        this.tickSettling();
        if (time - this.moodChecked > 500) {
          this.moodChecked = time;
          this.atmosphere?.setMood(resolveMapMood(seasonClock(), gameNow(), this.view_.season));
        }
        markDirty(this.game);
      }
      return;
    }
    if (this.ambientPaused) this.setAmbientPaused(false);
    const active = busy || performance.now() - this.lastActivityAt < IDLE_SETTLE_MS;
    if (!active) {
      // Gentle living-diorama cadence (~12 FPS) while admiring the open map: keeps flags, smoke, waves and glints alive cheaply.
      if (time - this.lastAmbientTick < AMBIENT_FRAME_MS) return;
      this.lastAmbientTick = time;
      markDirty(this.game);
    }
    this.armies?.update(gameNow());
    this.armyUi?.update();
    // Day / dusk / truce-night atmosphere follows Cairo/virtual time; checking twice a second is plenty.
    if (time - this.moodChecked > 500) {
      this.moodChecked = time;
      this.atmosphere?.setMood(resolveMapMood(seasonClock(), gameNow(), this.view_.season));
    }
    this.build?.tick(time);
    if (time - this.barsAt > 1000) {
      this.barsAt = time;
      for (const b of this.bars) this.paintBar(b);
      this.tickSettling();
    }
    if (this.reduced) return;
    const view = this.cameras.main.worldView;
    this.sea?.tick(time, view);
    this.riverFlow?.tick(time, view);
    this.life?.tick(time, view, this.tier !== 'far');
    // Its first seconds are played at full pace; after that it turns with the rest of the living map.
    if (this.omen?.tick(time)) this.noteActivity();
    this.atmosphere?.tick(time);
    this.syncBannerWind(time);
    if (this.targetGfx && this.targets) this.targetGfx.setAlpha(0.65 + 0.35 * Math.sin(time / 260));
    if (this.selected !== null && this.selection) {
      this.selection.setAlpha(0.78 + 0.22 * Math.sin(time / 420));
    }
    // Clouds drift slowly over unknown land and sit a little above the ground (parallax with the camera).
    const mid = this.geo.size / 2;
    const px = (this.x - mid) * 0.05;
    const py = (this.y - mid) * 0.05;
    for (const c of this.clouds)
      c.img.setPosition(
        c.x + Math.sin(time / 9000 + c.phase) * 16 - px,
        c.y + Math.cos(time / 13000 + c.phase) * 4 - py,
      );
  }

  private syncBannerWind(time: number) {
    if (!this.banners.length) return;
    const renderer = this.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
    const hasWebGL = Boolean(renderer && renderer.type === (Phaser.WEBGL ?? 2) && renderer.gl);
    if (!hasWebGL || this.reduced || this.tier !== 'close') {
      for (const b of this.banners) {
        if (!b.ctrl) continue;
        b.img.filters?.internal?.clear();
        b.ctrl.destroy();
        b.ctrl = null;
      }
      return;
    }
    const visible = this.banners
      .filter((b) => b.img.visible && this.inView(b.x, b.y, 48))
      .sort((a, b) => Math.hypot(a.x - this.x, a.y - this.y) - Math.hypot(b.x - this.x, b.y - this.y));
    const activeSet = new Set(visible.slice(0, 3));
    for (const b of this.banners) {
      if (activeSet.has(b)) {
        if (!b.ctrl) {
          b.img.enableFilters();
          const ctrl = new WindSwayController(this.cameras.main, {
            amplitude: 0.014,
            speed: 2.4,
            phase: (b.x + b.y) * 0.01,
          });
          ctrl.setPaddingOverride(-4, 0, 4, 0);
          b.img.filters?.internal?.add(ctrl);
          b.ctrl = ctrl;
        }
        b.ctrl.reduced = false;
        b.ctrl.active = true;
        b.ctrl.time = time / 1000;
      } else if (b.ctrl) {
        b.img.filters?.internal?.clear();
        b.ctrl.destroy();
        b.ctrl = null;
      }
    }
  }

  protected override motionChanged() {
    if (this.reduced) for (const c of this.clouds) c.img.setPosition(c.x, c.y);
    this.sea?.setMotion(!this.reduced);
    this.riverFlow?.setMotion(!this.reduced);
    this.life?.motionChanged();
    this.atmosphere?.motionChanged();
    this.syncBannerWind(this.time?.now ?? 0);
    if (this.world) this.drawBuilders();
    for (const f of this.farChips) {
      if (this.reduced) f.flag.stop().setFrame(0);
      else if (!this.ambientPaused) f.flag.play(f.flag.texture.key);
    }
    this.armies?.motionChanged();
    this.armyUi?.motionChanged();
    this.noteActivity();
  }
}

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

function clipName(s: string, max: number) {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
