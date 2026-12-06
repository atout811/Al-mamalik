/**
 * The arena (step 6, GDD §8 "مشهد المعركة"): two 3×5 halves facing each other on the region's terrain, and the
 * replay of a v2 sim log. "The battle is the show" (docs/visual-language.md § Motion): run, attack, shoot and
 * heal animations, arcing arrows, dust, crits as a special moment, routs, deaths, fort pieces taking hits.
 * Header: two strength bars and the round counter. One narration line. Footer: round controls and share.
 * Everything is Phaser; the React host only mounts the game and does the clipboard / share call.
 */
import Phaser from 'phaser';
import {
  BATTLE_SIM_V4,
  isSimV4Log,
  type AnySimLog,
  type SimEvent,
  type SimFeatureKind,
  type SimLog,
  type SimSideId,
  type SimUnit,
  type SimV4Event,
  type SimV4Log,
  type TerrainId,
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
import {
  CAVALRY_GALLOP_FRAMES,
  CAVALRY_W,
  cavalryFrameKey,
  ensureCavalryArt,
  type CavalryPose,
} from '../ui/cavalryArt.ts';
import { drawEmblemSymbol, emblemForColor, emblemIconKey } from '../ui/emblemArt.ts';
import { registerPaletteSwapFilter } from '../ui/shaders/paletteSwapFilter.ts';
import { registerWaveFilters } from '../ui/shaders/waveShaders.ts';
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
  unitTexture,
  UNIT_DEFS,
  type Faction,
  type LoadOptions,
  type TsBuilding,
  type TsFx,
  type TsGroup,
  type TsUnit,
} from '../ui/tsAssets.ts';
import { ArenaAtmosphere, resolveBattleMood, type BattleMood } from './arenaAtmosphere.ts';
import { ArenaParticles } from './arenaParticles.ts';
import { paintRiver } from '../ui/riverArt.ts';
import {
  ABILITY_AR,
  SYNERGY_AR,
  buildV4NarrationCues,
  effectLine,
  lossLine,
  momentBanner,
  momentLine,
  narrateRound,
  narrateV4At,
  openingLine,
  resultEvidence,
  resultTitle,
  terrainLines,
  type SideNames,
  type V4NarrationCue,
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
  STAGGER_MAX,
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
import {
  buildFrames,
  figureCount,
  leans,
  logFeatures,
  losses,
  type Frame,
  type SquadFrame,
} from './timeline.ts';
import {
  eventsInRange,
  formatV4Clock,
  sampleV4,
  v4Leans,
  type V4Frame,
  type V4SquadFrame,
} from './timelineV4.ts';
import { paintArenaGroundTexture, paintClashRoad, paintFortV2 } from './sceneryArt.ts';
import {
  hybridCameraPose,
  hybridWidePose,
  selectHybridMoments,
  type HybridPose,
  type HybridMoment,
} from './hybridCamera.ts';
import { hybridWaterColumns, paintHybridStage } from './hybridStage.ts';
import {
  dressArena,
  logSeed,
  nonCellStageProps,
  SIM_TO_MAP,
  terrainTileset,
  type Prop,
  type PropKind,
} from './dressing.ts';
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
  readonly log: AnySimLog;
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
  /** UTC ms of when the battle resolved (determines day/dusk/night mood in Africa/Cairo). */
  readonly foughtAt?: number;
  /** Optional explicit mood override (`day` | `dusk` | `night`). */
  readonly mood?: BattleMood;
}

/** Round rhythm at 1× (ms): walk one cell, then strike; the beat closes the round. */
const ROUND_BEAT = 620;
const MOMENT_HOLD = 950;
const MAX_SCARS = 24;
const SYNERGY_PULSE_MS = 650;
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
  // Heavy cavalry uses our procedural warhorse (ui/cavalryArt.ts) paired with a Lancer rider at 0.56×.
  cavalry: 'lancer',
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
type SealGlyph = 'play' | 'pause' | 'skip' | 'replay' | '1x' | '2x' | '4x';
/** The share button art (94 px tall at full size) is drawn at this scale in the compact footer. */
const FOOTER_BUTTON_SCALE = FOOTER_BUTTON_H / 94;

type Engine = {
  readonly box: Phaser.GameObjects.Container;
  readonly arm: Phaser.GameObjects.Image;
  /** Horizontal recoil offset (px) added in `update()` when firing. */
  recoilX: number;
  /** Fading out after its squad broke or died: still drawn until the fade ends. */
  fading: boolean;
};

type Actor = {
  readonly id: number;
  readonly side: SimSideId;
  readonly unit: TsUnit;
  readonly simUnit: SimUnit;
  readonly faction: Faction;
  readonly color: number | null;
  readonly size: number;
  readonly figs: Phaser.GameObjects.Sprite[];
  readonly badge: Phaser.GameObjects.Container;
  readonly badgeText: Phaser.GameObjects.Text;
  readonly chargeBar: Phaser.GameObjects.Graphics;
  readonly chargeAura: Phaser.GameObjects.Ellipse;
  readonly horses?: Phaser.GameObjects.Image[] | undefined;
  x: number;
  y: number;
  men: number;
  charge: number;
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
  readonly id: number;
  readonly kind: 'fence' | 'wall' | 'tower';
  readonly gr: Phaser.GameObjects.Graphics;
  readonly gate?: Phaser.GameObjects.Graphics | undefined;
  readonly tower?: Phaser.GameObjects.Image | undefined;
  readonly torch?: Phaser.GameObjects.Sprite | undefined;
  readonly ember?: Phaser.GameObjects.Sprite | undefined;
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

export interface ArenaPreloadPlan {
  readonly main: LoadOptions;
  readonly defenderBuildings: LoadOptions;
}

export function arenaPreloadPlan(
  log: AnySimLog,
  color: Readonly<Record<SimSideId, number | null>>,
  mapTerrain?: TerrainId | null,
): ArenaPreloadPlan {
  const feats = logFeatures(log);
  const nonNull = [color.attacker, color.defender].filter((c): c is number => c !== null);
  const set = new Set<Faction>(nonNull.length ? factionsFor(nonNull) : []);
  if (color.attacker === null || color.defender === null) set.add('black');
  if (color.attacker === null && color.defender === null) set.add('purple');

  const neededUnits = [...new Set(log.squads.map((s) => SPRITE[s.unit]))];
  const animSet = new Set<string>();
  if (neededUnits.length) {
    animSet.add('idle');
    animSet.add('run');
    for (const u of neededUnits) {
      if (u === 'pawn') animSet.add('axe');
      else if (u === 'warrior') {
        animSet.add('attack');
        animSet.add('attack2');
      } else if (u === 'lancer') {
        animSet.add('attack');
        animSet.add('guard');
      } else if (u === 'archer') {
        animSet.add('shoot');
      } else if (u === 'monk') {
        animSet.add('heal');
        animSet.add('healFx');
      }
    }
  }

  const terrain = mapTerrain ?? SIM_TO_MAP[log.terrain];
  const terrainKeys = new Set<string>(['ts:woodpile', 'ts:cloud:1', 'ts:cloud:2', 'ts:rock:2']);
  const addVariants = (prefix: string, count: number) => {
    for (let i = 1; i <= count; i++) terrainKeys.add(`${prefix}:${i}`);
  };
  const addPropKind = (kind: PropKind) => {
    if (kind === 'tree') addVariants('ts:tree', 4);
    else if (kind === 'bush') addVariants('ts:bush', 4);
    else if (kind === 'rock') addVariants('ts:rock', 4);
    else if (kind === 'stump') addVariants('ts:stump', 4);
    else if (kind === 'goldstone') {
      addVariants('ts:goldstone', 6);
      terrainKeys.add('ts:goldglow');
    } else if (kind === 'sheep') terrainKeys.add('ts:sheep:idle');
  };
  if (feats.some((f) => f.kind === 'tree')) addVariants('ts:tree', 2);
  if (feats.some((f) => f.kind === 'rock')) addVariants('ts:rock', 4);
  if (feats.some((f) => f.kind === 'water')) terrainKeys.add(T_FOAM);
  if (log.terrain === 'forest') addVariants('ts:tree', 2);
  else if (log.terrain === 'mountain') addVariants('ts:rock', 4);
  else {
    addVariants('ts:bush', 4);
    addVariants('ts:rock', 4);
  }
  if (terrain === 'plains' || terrain === 'river' || terrain === 'forest' || terrain === 'mountain') {
    addPropKind('bush');
    addPropKind('tree');
    addPropKind('rock');
    if (terrain === 'forest') addPropKind('stump');
  } else if (terrain === 'gold_mine') {
    addPropKind('goldstone');
    addPropKind('rock');
    addPropKind('stump');
  } else if (terrain === 'pasture') {
    addPropKind('sheep');
    addPropKind('bush');
    addPropKind('tree');
  } else if (terrain === 'ruins' || terrain === 'great_citadel') {
    addPropKind('rock');
    addPropKind('bush');
  }

  const neededFx: TsFx[] = ['dust1', 'dust2'];
  if (log.squads.some((s) => s.unit === 'catapult')) neededFx.push('explosion2');
  if (feats.some((f) => f.kind === 'water')) neededFx.push('splash');
  if (log.pieces.length > 0) neededFx.push('fire1');
  if (log.pieces.some((p) => p.kind === 'wall' || p.kind === 'tower')) neededFx.push('fire2');

  const groups: TsGroup[] = ['ui', 'terrain', 'fx'];
  if (neededUnits.length) groups.push('units');

  const defFaction: Faction =
    color.defender === null ? (color.attacker === null ? 'purple' : 'black') : baseFaction(color.defender);
  const buildings = new Set<TsBuilding>([log.pieces.length ? 'castle' : 'house1']);
  if (log.pieces.some((p) => p.kind === 'tower')) buildings.add('tower');
  if (terrain === 'great_citadel') {
    buildings.add('castle');
    buildings.add('tower');
    buildings.add('house1');
    buildings.add('house2');
    buildings.add('house3');
  }

  return {
    main: {
      groups,
      factions: [...set],
      ...(neededUnits.length
        ? { units: neededUnits, anims: [...animSet], arrows: neededUnits.includes('archer') }
        : {}),
      tilesets: [terrainTileset(mapTerrain, log.terrain)],
      terrainKeys: [...terrainKeys],
      fx: neededFx,
    },
    defenderBuildings: {
      groups: ['buildings'],
      factions: [defFaction],
      buildings: [...buildings],
    },
  };
}

export class ArenaScene extends Phaser.Scene {
  private readonly isV4: boolean;
  private readonly features: readonly { readonly kind: SimFeatureKind; readonly x: number; readonly y: number }[];
  private readonly frames: Frame[];
  private readonly moments: Map<number, KeyMoment>;
  /** Terrain moments told in the narration line (rate-limited, see narration.ts). */
  private readonly terrainSays: Map<number, string>;
  private readonly v4Moments: readonly KeyMoment[];
  private readonly v4Cues: readonly V4NarrationCue[];
  private readonly names: SideNames;
  private readonly color: Record<SimSideId, number | null>;
  private readonly faction: Record<SimSideId, Faction>;
  private readonly tint: Record<SimSideId, number>;
  private reduced = false;
  private actors = new Map<number, Actor>();
  private pieces = new Map<number, PieceArt>();
  private particles?: ArenaParticles | undefined;
  private atmosphere?: ArenaAtmosphere | undefined;
  private round = 0;
  private v4TimeMs = 0;
  private v4LastEventT = -1;
  private v4FiredMoments = new Set<number>();
  private v4LastMomentAt = -Infinity;
  private v4DraggingScrub = false;
  private scrubTrack?: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly fill: Phaser.GameObjects.Graphics;
    readonly thumb: Phaser.GameObjects.GameObject & { setPosition: (x: number, y: number) => unknown };
  } | undefined;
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
  /** Persistent battle scars (arrow shafts, catapult scorches), capped at MAX_SCARS. */
  private scars: Phaser.GameObjects.GameObject[] = [];
  /** Round-0 synergy pills and rings (auto-removed after 650 ms or on skip). */
  private synergyNodes: Phaser.GameObjects.GameObject[] = [];
  private hudCamera: Phaser.Cameras.Scene2D.Camera | undefined;
  private hybridMoments: ReadonlyMap<number, HybridMoment> = new Map();
  /** Round pacing on top of the player's speed: movement-only rounds run fast, falls and breaks dwell. */
  private tempo = 1;
  /** A key moment's or tactical hit-stop's shared deadline (`performance.now()` ms). */
  private stopTimer: number | undefined;
  private stopUntil = 0;
  private lastTacticalStopAt = 0;
  /** Draws the header, narration, footer and cards; the main camera is the battlefield, free to lean in. */
  private uiCam: Phaser.Cameras.Scene2D.Camera | undefined;
  private pendingCamSync = new Set<Phaser.GameObjects.GameObject>();
  private zoom = { k: 1, x: 0, y: 0 };
  /** The inbox's "ليه؟" opened the why card once; a replay then plays normally. */
  private whyShown = false;

  constructor(
    private readonly opts: ArenaOptions,
    private readonly dpr: number,
  ) {
    super('arena');
    this.isV4 = isSimV4Log(opts.log);
    this.features = logFeatures(opts.log);
    this.names = { attacker: opts.attacker.name, defender: opts.defender.name };
    if (isSimV4Log(opts.log)) {
      this.frames = [];
      this.moments = new Map();
      this.terrainSays = new Map();
      this.v4Moments = [...pickKeyMoments(detectMoments(opts.log)).values()];
      this.v4Cues = buildV4NarrationCues(opts.log, this.names);
    } else {
      this.frames = buildFrames(opts.log);
      this.moments = pickKeyMoments(detectMoments(opts.log));
      this.terrainSays = terrainLines(opts.log, this.names);
      this.v4Moments = [];
      this.v4Cues = [];
    }
    this.color = { attacker: opts.attacker.color, defender: opts.defender.color };
    const a = this.sideBaseFaction('attacker');
    const d = this.sideBaseFaction('defender');
    this.faction = { attacker: a, defender: d };
    this.tint = {
      attacker: resolveKingdomHex(opts.attacker.color),
      defender:
        opts.defender.color === null && opts.attacker.color === null
          ? FACTION_HEX.purple
          : resolveKingdomHex(opts.defender.color),
    };
  }

  private sideBaseFaction(side: SimSideId): Faction {
    const c = this.color[side];
    if (c === null) return side === 'defender' && this.color.attacker === null ? 'purple' : 'black';
    return baseFaction(c);
  }

  private sideTexture(side: SimSideId, keyOf: (f: Faction) => string): string {
    const c = this.color[side];
    if (c === null) return keyOf(this.sideBaseFaction(side));
    return colorTexture(this, c, keyOf);
  }

  private hasWebGL(): boolean {
    const r = this.renderer as Phaser.Renderer.WebGL.WebGLRenderer | undefined;
    return Boolean(r && r.type === Phaser.WEBGL && r.gl);
  }

  preload() {
    const plan = arenaPreloadPlan(this.log, this.color, this.opts.mapTerrain);
    loadTsAssets(this, plan.main);
    loadTsAssets(this, plan.defenderBuildings);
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
    registerPaletteSwapFilter(this);
    registerWaveFilters(this);
    ensureCavalryArt(this, this.faction.attacker);
    ensureCavalryArt(this, this.faction.defender);
    ensureCatapultArt(this, this.faction.attacker);
    ensureCatapultArt(this, this.faction.defender);
    this.particles = new ArenaParticles(this, this.reduced);
    this.atmosphere = new ArenaAtmosphere(
      this,
      resolveBattleMood(this.opts.foughtAt, this.opts.mood),
      this.reduced,
    );
    this.tempo = 1;
    this.stopTimer = undefined;
    this.stopUntil = 0;
    this.lastTacticalStopAt = 0;
    this.zoom = { k: 1, x: 0, y: 0 };
    this.applyTime();
    this.pendingCamSync.clear();
    if (!this.opts.hybrid) {
      this.uiCam = this.cameras
        .add(0, 0, this.scale.width, this.scale.height, false, 'ui')
        .setZoom(this.dpr)
        .setOrigin(0, 0);
    }
    this.w = this.scale.width / this.dpr;
    this.h = this.scale.height / this.dpr;
    this.layoutBoard();
    if (this.opts.hybrid) this.setupHybridCamera();
    if (this.overlayCam) {
      for (const o of this.children.list) this.assignObjectCamera(o);
      this.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, this.onAddedToScene);
      this.events.on(Phaser.Scenes.Events.REMOVED_FROM_SCENE, this.onRemovedFromScene);
      this.events.on(Phaser.Scenes.Events.PRE_RENDER, this.flushCameraSync);
    }
    this.paintGround();
    this.paintPieces();
    this.paintSquads();
    this.paintHeader();
    this.paintFooter();
    this.events.once('shutdown', () => {
      this.events.off(Phaser.Scenes.Events.ADDED_TO_SCENE, this.onAddedToScene);
      this.events.off(Phaser.Scenes.Events.REMOVED_FROM_SCENE, this.onRemovedFromScene);
      this.events.off(Phaser.Scenes.Events.PRE_RENDER, this.flushCameraSync);
      this.pendingCamSync.clear();
      this.hudCamera = undefined;
      window.clearTimeout(this.stopTimer);
      this.stopTimer = undefined;
      this.stopUntil = 0;
      this.lastTacticalStopAt = 0;
      this.particles?.shutdown();
      this.particles = undefined;
      this.atmosphere?.destroy();
      this.atmosphere = undefined;
      for (const actor of this.actors.values()) {
        for (const f of actor.figs) f.filters?.internal.clear();
      }
      this.uiCam = undefined;
      this.actors.clear();
      this.pieces.clear();
      this.walking.clear();
      this.breaths.clear();
      this.scars = [];
      this.synergyNodes = [];
      this.bars = {};
      this.cohesionBars = {};
      this.troopCounts = {};
      this.scrubTrack = undefined;
      this.v4DraggingScrub = false;
      this.footerLayer = undefined;
      this.card = [];
    });
    if (this.isV4) {
      this.v4TimeMs = 0;
      this.v4LastEventT = -1;
      this.v4FiredMoments.clear();
      this.v4LastMomentAt = -Infinity;
      this.v4DraggingScrub = false;
      const startFrame = sampleV4(this.v4Log, 0);
      this.showV4Frame(startFrame);
      this.say(`${openingLine(this.opts.place)} · الشريط الدهبي تحت الجنود هو التماسك`);
      if (this.opts.startWhy && !this.whyShown) {
        this.whyShown = true;
        this.events.once(Phaser.Scenes.Events.UPDATE, () => {
          this.skip();
          this.showWhy(true);
        });
        return;
      }
      this.showSynergiesPulse(startFrame.synergies);
      return;
    }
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
    this.showRound0Synergies();
    this.next = this.time.delayedCall(900, () => this.playRound(1));
  }

  /** The player's speed × the round's pace, or almost frozen during a hit-stop. */
  private applyTime() {
    const k = this.speed * this.tempo * (this.stopTimer !== undefined ? HIT_STOP_SCALE : 1);
    this.time.timeScale = k;
    this.tweens.timeScale = k;
    this.anims.globalTimeScale = k;
  }

  private get overlayCam(): Phaser.Cameras.Scene2D.Camera | undefined {
    return this.hudCamera ?? this.uiCam;
  }

  private assignObjectCamera(obj: Phaser.GameObjects.GameObject) {
    const ui = this.overlayCam;
    if (!ui) return;
    if (obj.parentContainer) {
      obj.cameraFilter = 0;
      return;
    }
    const depth = (obj as Phaser.GameObjects.GameObject & { depth?: number }).depth ?? 0;
    obj.cameraFilter = depth >= DEPTH_UI - 2 ? this.cameras.main.id : ui.id;
  }

  private readonly onAddedToScene = (obj: Phaser.GameObjects.GameObject) => {
    if (!this.overlayCam) return;
    if (obj.parentContainer) {
      obj.cameraFilter = 0;
      this.pendingCamSync.delete(obj);
      return;
    }
    this.assignObjectCamera(obj);
    this.pendingCamSync.add(obj);
  };

  private readonly onRemovedFromScene = (obj: Phaser.GameObjects.GameObject) => {
    this.pendingCamSync.delete(obj);
    if (obj.parentContainer) obj.cameraFilter = 0;
  };

  private readonly flushCameraSync = () => {
    if (!this.pendingCamSync.size || !this.overlayCam) return;
    for (const obj of this.pendingCamSync) this.assignObjectCamera(obj);
    this.pendingCamSync.clear();
  };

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
    const stage = paintHybridStage(
      this,
      this.L,
      log,
      this.game.renderer.type === Phaser.WEBGL,
      this.reduced,
      this.opts.mapTerrain,
    );
    this.atmosphere?.applyCameraGrading(this.w, this.h);
    const g = this.add.graphics().setDepth(-10);
    // Soft mown lanes so the rows read without a grid.
    for (let r = 0; r < log.board.rows; r++) {
      g.fillStyle(r % 2 ? 0x86ad44 : 0x94ba50, 0.28);
      g.fillRect(stage.left, this.boardY + r * this.cellH, stage.right - stage.left, this.cellH);
    }
    paintArenaGroundTexture(g, this.L, log);
    const road = this.add.graphics().setDepth(-9.5);
    paintClashRoad(road, this.L, log);
    const terrain = log.terrain;
    const features = this.features;
    const water = features.filter((f) => f.kind === 'water');
    for (const col of new Set(water.map((f) => f.x))) {
      paintRiver(this, {
        centerX: this.cx(col),
        width: this.cellW,
        top: stage.top,
        bottom: stage.bottom,
        boardY: this.boardY,
        cellH: this.cellH,
        rows: log.board.rows,
        fordRow: water.some((f) => f.x === col && f.y === log.ford) ? undefined : log.ford,
      });
      this.atmosphere?.attachRiverRipple(this.cx(col), stage.top, stage.bottom, this.cellW);
    }
    for (const f of features) {
      if (f.kind === 'tree') this.tree(this.cx(f.x), this.cy(f.y) + this.cellH * 0.45, 0.32, f.x * 7 + f.y);
      if (f.kind === 'rock') this.rock(this.cx(f.x), this.cy(f.y), f.x + f.y);
    }
    // Dressing beyond the active 3×5 cells, by the region's real map terrain (cosmetic, seeded).
    const dress = dressArena(this.opts.mapTerrain, terrain, logSeed(log), this.w);
    if (dress.wash) {
      const wash = this.add.graphics().setDepth(-9.2);
      wash
        .fillStyle(dress.wash.color, dress.wash.alpha)
        .fillRect(stage.left, stage.top, stage.right - stage.left, stage.bottom - stage.top);
    }
    for (const placed of nonCellStageProps(dress, this.L, stage, hybridWaterColumns(log))) {
      this.prop(placed.prop, placed.x, placed.y, placed.depth);
    }
    this.paintFlankCamps(stage);
    this.paintCloudShadows(stage);
  }

  private makeFlankBannerTexture(side: SimSideId): string {
    const c = this.color[side];
    const key = `mm:arena:banner:${side}:${c ?? 'n'}`;
    if (this.textures.exists(key)) return key;
    const g = this.add.graphics();
    // Vertical swallow-tail Mamluk banner with brass finial, painted onto a bounded Image for WindSway.
    g.fillStyle(0xf2c14e, 1).lineStyle(1, WORLD.ink, 1).fillCircle(10, 2.5, 2).strokeCircle(10, 2.5, 2);
    g.fillStyle(this.tint[side], 1).lineStyle(1.4, WORLD.ink, 1);
    g.beginPath();
    g.moveTo(2, 4);
    g.lineTo(18, 4);
    g.lineTo(18, 22);
    g.lineTo(10, 17);
    g.lineTo(2, 22);
    g.closePath();
    g.fillPath().strokePath();
    const sym = emblemForColor(c);
    if (sym) drawEmblemSymbol(g, 10, 11, sym, 3.2, WORLD.paper, WORLD.ink);
    g.generateTexture(key, 20, 24);
    g.destroy();
    return key;
  }

  /** Left attacker war-camp + banner and right defender house/castle flank + banner, outside 3×5 cells. */
  private paintFlankCamps(stage: { readonly left: number; readonly right: number; readonly top: number }) {
    const campY = Math.min(this.L.boardY - 3, Math.max(HEADER + 22, this.L.boardY - 3));
    const headRoom = Math.max(12, campY - HEADER - 4);
    const depth = -7.5;
    // Left attacker war-camp: small woodpile, canvas tent, emblem medallion, and swaying Mamluk banner.
    const ax = stage.left + 22;
    const cg = this.add.graphics().setDepth(depth);
    // Canvas tent.
    cg.fillStyle(0xf0e2c0, 1).lineStyle(1.5, WORLD.ink, 1);
    cg.fillTriangle(ax - 11, campY, ax + 11, campY, ax, campY - Math.min(14, headRoom * 0.65));
    cg.strokeTriangle(ax - 11, campY, ax + 11, campY, ax, campY - Math.min(14, headRoom * 0.65));
    cg.fillStyle(this.tint.attacker, 1);
    cg.fillTriangle(ax - 3, campY, ax + 3, campY, ax, campY - Math.min(8, headRoom * 0.35));
    // Attacker pennant pole + bounded banner Image (with WindSwayController on WebGL).
    const poleH = Math.min(20, headRoom * 0.9);
    cg.lineStyle(1.8, WORLD.ink, 1).lineBetween(ax + 15, campY, ax + 15, campY - poleH);
    const attBanner = this.add
      .image(ax + 15, campY - poleH + 1, this.makeFlankBannerTexture('attacker'))
      .setOrigin(0.5, 0)
      .setScale(0.78)
      .setDepth(depth + 0.1);
    this.atmosphere?.attachBannerSway(attBanner, 0);
    this.add
      .image(ax, campY - Math.min(6, headRoom * 0.25), emblemIconKey(this, this.color.attacker))
      .setDisplaySize(12, 12)
      .setDepth(depth + 0.15);
    this.atmosphere?.addCampLantern(ax + 4, campY - 4, depth + 0.2, 1);
    if (this.textures.exists('ts:woodpile')) {
      this.add
        .image(ax - 13, campY, 'ts:woodpile')
        .setOrigin(0.5, 0.85)
        .setScale(0.16)
        .setDepth(depth);
    }

    // Right defender house/castle flank + emblem medallion + swaying Mamluk banner.
    const dx = stage.right - 24;
    const defKey = this.sideTexture('defender', (f) =>
      buildingTexture(f, this.log.pieces.length ? 'castle' : 'house1'),
    );
    if (this.textures.exists(defKey)) {
      const bld = this.add.image(dx, campY, defKey).setOrigin(0.5, 1).setDepth(depth);
      bld.setScale(Math.min(26, headRoom * 0.95) / bld.height);
    }
    const dg = this.add.graphics().setDepth(depth);
    dg.lineStyle(1.8, WORLD.ink, 1).lineBetween(dx - 17, campY, dx - 17, campY - poleH);
    const defBanner = this.add
      .image(dx - 17, campY - poleH + 1, this.makeFlankBannerTexture('defender'))
      .setOrigin(0.5, 0)
      .setScale(0.78)
      .setDepth(depth + 0.1);
    this.atmosphere?.attachBannerSway(defBanner, 1.7);
    this.add
      .image(dx, campY - Math.min(6, headRoom * 0.25), emblemIconKey(this, this.color.defender))
      .setDisplaySize(12, 12)
      .setDepth(depth + 0.15);
    this.atmosphere?.addCampLantern(dx - 4, campY - 4, depth + 0.2, 2);
  }

  /** Subtle drifting cloud ground shadows (alpha <= 0.12); static under reduced motion. */
  private paintCloudShadows(stage: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  }) {
    const spanW = stage.right - stage.left;
    const spanH = stage.bottom - stage.top;
    for (let i = 0; i < 2; i++) {
      const key = `ts:cloud:${1 + i}`;
      if (!this.textures.exists(key)) continue;
      const startX = stage.left + spanW * (0.22 + i * 0.52);
      const y = stage.top + spanH * (0.28 + i * 0.42);
      const shadow = this.add
        .image(startX, y, key)
        .setTint(0x1b1410)
        .setAlpha(0.09)
        .setScale(0.26)
        .setDepth(-7.1);
      if (!this.reduced) {
        this.tweens.add({
          targets: shadow,
          x: { from: stage.left - 30, to: stage.right + 30 },
          duration: 28000 + i * 7000,
          delay: i * 4000,
          repeat: -1,
        });
      }
    }
  }

  /** One dressing prop, feet at (x, y). Non-cell stage props keep depth <= -7. */
  private prop(p: Prop, x: number, y: number, overrideDepth?: number) {
    // Field pieces lie flat under every squad and are drawn small.
    const k = (this.cellW / 44) * (p.band === 'field' ? 0.55 : 0.72);
    const depth = overrideDepth ?? (p.band === 'top' ? -7.5 + p.depth * 0.4 : p.band === 'field' ? -8 : -7.2);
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
        if (!this.reduced && this.textures.exists('ts:goldglow') && this.anims.exists('ts:goldglow')) {
          const glow = this.add
            .sprite(x, y - 4 * k, 'ts:goldglow', 0)
            .setOrigin(0.5, 0.8)
            .setScale(0.28 * k * p.scale)
            .setAlpha(0.65)
            .setDepth(depth + 0.05);
          glow.play({ key: 'ts:goldglow', startFrame: Math.floor(p.depth * 6) });
        }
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
        const key = this.sideTexture('defender', (f) => buildingTexture(f, b));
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

  private get log(): AnySimLog {
    return this.opts.log;
  }

  private get v3Log(): SimLog {
    if (isSimV4Log(this.opts.log)) throw new Error('expected SimLog');
    return this.opts.log;
  }

  private get v4Log(): SimV4Log {
    if (!isSimV4Log(this.opts.log)) throw new Error('expected Combat V4 log');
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

  private paintArabianGateOverlay(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const cw = this.cellW;
    const ch = this.cellH;
    const pw = cw * 0.34;
    const left = x - cw * 0.5 - pw * 0.45;
    const top = y - ch * 0.48;
    const height = ch * 0.92;
    const midY = y;
    const archH = Math.min(ch * 0.44, 24);
    const archW = Math.max(8, pw * 0.78);
    // Sandstone merlon battlements flanking the central gateway.
    g.fillStyle(0xe5cfa0, 1).lineStyle(1.4, WORLD.ink, 1);
    for (const my of [top + 3, top + height - 10]) {
      g.fillRoundedRect(left - 2.5, my, pw + 5, 7, 2).strokeRoundedRect(left - 2.5, my, pw + 5, 7, 2);
      g.fillStyle(0xf0e2c0, 1).fillRect(left - 1, my + 1, pw + 2, 2);
      g.fillStyle(0xe5cfa0, 1);
    }
    // Pointed/horseshoe Arabian arch gatehouse housing + timber doors + brass trim.
    const gx = left + pw * 0.5;
    g.fillStyle(0xdfd0ae, 1).lineStyle(1.5, WORLD.ink, 1);
    g.fillRoundedRect(gx - archW * 0.65, midY - archH * 0.58, archW * 1.3, archH * 1.16, 3);
    g.strokeRoundedRect(gx - archW * 0.65, midY - archH * 0.58, archW * 1.3, archH * 1.16, 3);
    // Pointed dark archway & iron-studded timber doors.
    g.fillStyle(0x4b2f1b, 1).lineStyle(1.2, WORLD.ink, 1);
    g.beginPath();
    g.moveTo(gx - archW * 0.46, midY + archH * 0.52);
    g.lineTo(gx - archW * 0.46, midY - archH * 0.08);
    g.lineTo(gx, midY - archH * 0.46);
    g.lineTo(gx + archW * 0.46, midY - archH * 0.08);
    g.lineTo(gx + archW * 0.46, midY + archH * 0.52);
    g.closePath();
    g.fillPath().strokePath();
    g.lineStyle(1, WORLD.ink, 0.9).lineBetween(gx, midY - archH * 0.42, gx, midY + archH * 0.52);
    g.fillStyle(0x8c96a3, 1);
    g.fillCircle(gx - archW * 0.2, midY + 2, 1.1).fillCircle(gx + archW * 0.2, midY + 2, 1.1);
    g.fillStyle(0xf2c14e, 1).fillCircle(gx, midY - archH * 0.52, 1.4);
  }

  private paintPieces() {
    let torches = 0;
    const walls = this.log.pieces.filter((p) => p.kind === 'wall').sort((a, b) => a.y - b.y);
    const centerWallId = walls.length ? walls[Math.floor(walls.length / 2)]?.id : undefined;
    for (const p of this.log.pieces) {
      const x = this.cx(p.x);
      const y = this.cy(p.y);
      // Fence and wall stand on the cell's front edge, in front of the squad behind them.
      const gr = this.add.graphics().setDepth(y + this.cellH * 0.5);
      let gate: Phaser.GameObjects.Graphics | undefined;
      if (p.kind === 'wall' && p.id === centerWallId) {
        gate = this.add.graphics().setDepth(y + this.cellH * 0.51);
        this.paintArabianGateOverlay(gate, x, y);
      }
      let tower: Phaser.GameObjects.Image | undefined;
      if (p.kind === 'tower') {
        const key = this.sideTexture('defender', (f) => buildingTexture(f, 'tower'));
        tower = this.add
          .image(x, y + this.cellH * 0.42, key)
          .setOrigin(0.5, 1)
          .setScale((this.cellH * 1.45) / 256)
          .setDepth(y - this.cellH * 0.6);
      }
      let torch: Phaser.GameObjects.Sprite | undefined;
      if ((p.kind === 'wall' || p.kind === 'tower') && torches < 4 && this.textures.exists(fxKey('fire2'))) {
        torches += 1;
        const tx = p.kind === 'tower' ? x + this.cellW * 0.2 : x - this.cellW * 0.52;
        const ty = p.kind === 'tower' ? y - this.cellH * 0.36 : y - this.cellH * 0.34;
        torch = this.add
          .sprite(tx, ty, fxKey('fire2'), 0)
          .setScale(0.18 * this.fxScale)
          .setDepth(y + this.cellH * 0.52);
        if (!this.reduced && this.anims.exists(fxKey('fire2'))) torch.play(fxKey('fire2'));
        this.atmosphere?.addTorchPool(p.id, tx, ty, y + this.cellH * 0.51);
      }
      let ember: Phaser.GameObjects.Sprite | undefined;
      if (this.textures.exists(fxKey('fire1'))) {
        const ex = p.kind === 'tower' ? x : x - this.cellW * 0.48;
        const ey = y + this.cellH * 0.1;
        ember = this.add
          .sprite(ex, ey, fxKey('fire1'), 0)
          .setScale(0.2 * this.fxScale)
          .setAlpha(0.75)
          .setDepth(y + this.cellH * 0.48)
          .setVisible(false);
        if (!this.reduced && this.anims.exists(fxKey('fire1'))) ember.play(fxKey('fire1'));
      }
      this.pieces.set(p.id, { id: p.id, kind: p.kind, gr, gate, tower, torch, ember, x, y });
    }
  }

  private drawPiece(art: PieceArt, hp: number, maxHp: number, broken: boolean) {
    const { gr, x, y } = art;
    const cw = this.cellW;
    const ch = this.cellH;
    gr.clear();
    art.torch?.setVisible(!broken);
    art.ember?.setVisible(broken);
    art.gate?.setVisible(!broken);
    this.atmosphere?.setPieceBroken(art.id, broken);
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
    paintFortV2(gr, { kind: art.kind, x, y, cellW: cw, cellH: ch, hp, maxHp, broken });
  }

  /** Persistent battle scars (arrow shafts, catapult scorches), capped at MAX_SCARS. */
  private addScar(kind: 'arrow' | 'scorch', x: number, y: number, angle = 0) {
    if (this.scars.length >= MAX_SCARS) return;
    const g = this.add.graphics().setDepth(kind === 'scorch' ? -7.4 : -7.3);
    if (kind === 'scorch') {
      const rw = this.cellW * 0.52;
      const rh = this.cellH * 0.22;
      g.fillStyle(0x2b2118, 0.35).fillEllipse(x, y, rw, rh);
      g.fillStyle(0x4a3828, 0.28).fillEllipse(x, y, rw * 0.55, rh * 0.55);
    } else {
      const len = Math.max(6, this.cellW * 0.16);
      const dx = Math.cos(angle) * len;
      const dy = Math.sin(angle) * len;
      g.lineStyle(1.4, 0x4b2f1b, 0.78).lineBetween(x - dx * 0.5, y - dy * 0.5, x + dx * 0.5, y + dy * 0.5);
      g.fillStyle(0xf0e2c0, 0.8).fillCircle(x - dx * 0.5, y - dy * 0.5, 1.3);
    }
    this.scars.push(g);
  }

  // ------------------------------------------------------------------ squads

  private figBaseScale(simUnit: SimUnit, unit: TsUnit): number {
    if (simUnit === 'cavalry') return this.figScale * 0.56;
    return this.figScale * SPRITE_SCALE[unit] * (simUnit === 'catapult' ? 0.85 : 1);
  }

  private paintSquads() {
    for (const s of this.log.squads) {
      const unit = SPRITE[s.unit];
      const faction = this.faction[s.side];
      const count = s.unit === 'catapult' ? [0] : s.unit === 'cavalry' ? [0, 1] : [0, 1, 2];
      const idleKey = this.sideTexture(s.side, (f) => unitTexture(f, unit, 'idle' as never));
      const figs = count.map(() => {
        const f = this.add.sprite(0, 0, idleKey, 0);
        f.setScale(this.figBaseScale(s.unit, unit)).setFlipX(s.side === 'defender');
        // Feet at the anchor: Tiny Swords figures stand at about two thirds of their frame.
        f.setOrigin(0.5, s.unit === 'cavalry' ? 0.61 : 0.66);
        f.setVisible(false);
        return f;
      });
      let horses: Phaser.GameObjects.Image[] | undefined;
      if (s.unit === 'cavalry') {
        ensureCavalryArt(this, faction);
        const hScale = Math.min(this.L.figure * 0.84, this.cellW * 0.78) / CAVALRY_W;
        const horseKey = this.sideTexture(s.side, (f) => cavalryFrameKey(f, 0));
        horses = count.map(() =>
          this.add
            .image(0, 0, horseKey)
            .setOrigin(0.5, 0.88)
            .setScale(hScale)
            .setFlipX(s.side === 'defender')
            .setVisible(false),
        );
      }
      const bg = this.add.graphics();
      bg.fillStyle(this.tint[s.side], 1).lineStyle(1.5, WORLD.ink, 1);
      bg.fillRoundedRect(-15, -BADGE_H / 2, 30, BADGE_H, 6).strokeRoundedRect(
        -15,
        -BADGE_H / 2,
        30,
        BADGE_H,
        6,
      );
      const badgeText = kitText(this, 0, -1, arDigits(s.size), {
        size: 12,
        bold: true,
        color: COLORS.cream,
        align: 'center',
        stroke: '#2b2118',
      });
      const chargeBar = this.add.graphics();
      const badge = this.add.container(0, 0, [bg, chargeBar, badgeText]).setVisible(false);
      const chargeAura = this.add
        .ellipse(0, 0, this.cellW * 0.9, this.cellH * 0.36, 0xf2c14e, 0.34)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(-6.5)
        .setVisible(false);
      const actor: Actor = {
        id: s.id,
        side: s.side,
        unit,
        simUnit: s.unit,
        faction,
        color: this.color[s.side],
        size: s.size,
        figs,
        badge,
        badgeText,
        chargeBar,
        chargeAura,
        ...(horses ? { horses } : {}),
        x: 0,
        y: 0,
        men: s.size,
        charge: 0,
        gone: false,
        dir: s.side === 'attacker' ? 1 : -1,
        motion: [],
        lean: 'none',
        floats: new FloatSlots(),
        wet: false,
        onTower: false,
      };
      for (const f of figs) actor.motion.push(new FigureAnimator((req) => this.applyAnim(actor, f, req)));
      if (s.unit === 'catapult') actor.engine = this.makeEngine(s.side, faction);
      this.actors.set(s.id, actor);
    }
  }

  /** A slow seeded breathing pulse on every figure, so squads that don't act still live (not under reduced motion). */
  private breathe(actor: Actor) {
    if (this.reduced) return;
    const base = this.figBaseScale(actor.simUnit, actor.unit);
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
      const key = this.sideTexture(actor.side, (f) => unitTexture(f, actor.unit, 'idle' as never));
      if (this.reduced) fig.setTexture(key, 0);
      else fig.play({ key, startFrame: (actor.id * 3 + actor.figs.indexOf(fig)) % 4 }, true);
      return;
    }
    if (req.kind === 'run') {
      const key = this.sideTexture(actor.side, (f) => unitTexture(f, actor.unit, 'run' as never));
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
    fig.play(this.sideTexture(actor.side, (f) => unitTexture(f, actor.unit, STRIKE[actor.unit] as never)));
    const melee = actor.unit === 'warrior' || actor.unit === 'pawn' || actor.unit === 'lancer';
    if (!this.reduced) {
      // Attack anticipation & follow-through squash & stretch (pauses breathing cleanly during strike).
      const base = this.figBaseScale(actor.simUnit, actor.unit);
      const breathTw = this.breaths.get(fig);
      breathTw?.pause();
      this.tweens.chain({
        targets: fig,
        tweens: [
          { scaleX: base * 1.09, scaleY: base * 0.91, duration: 45, ease: 'Quad.easeOut' },
          { scaleX: base * 0.92, scaleY: base * 1.1, duration: 70, ease: 'Quad.easeOut' },
          {
            scaleX: base,
            scaleY: base,
            duration: 65,
            ease: 'Sine.easeInOut',
            onComplete: () => {
              if (fig.active) breathTw?.resume();
            },
          },
        ],
      });
    }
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
      // One crewman stands slightly behind the machine so the catapult silhouette stays clear, nudged inward from screen edges.
      const px = x + lean - this.homeDir(actor) * 0.22 * this.cellW;
      return {
        x: Math.max(22, Math.min(this.w - 22, px)),
        y: y + 0.04 * this.cellH,
      };
    }
    if (actor.simUnit === 'cavalry') {
      const dx = (i === 0 ? -0.07 : 0.07) * this.cellW;
      const dy = (i === 0 ? -0.17 : 0.1) * this.cellH;
      return { x: x + lean + dx, y: y + dy };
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
    if (men <= 0 || actor.gone) actor.chargeAura.setVisible(false);
  }

  /** WebGL-only lead-figure Glow filter when charged (100%) or actively casting an ability. */
  private syncActorGlow(actor: Actor, castColor?: number) {
    for (const f of actor.figs) f.filters?.internal.clear();
    if (!this.hasWebGL() || this.reduced || actor.gone || actor.men <= 0) return;
    const color = castColor ?? (actor.charge >= 100 ? 0xf2c14e : undefined);
    if (color === undefined) return;
    const lead = actor.figs.find((f) => f.visible && f.active);
    if (!lead) return;
    lead.enableFilters();
    const glow = lead.filters?.internal.addGlow(color, 3, 0, 1, false, 4, 4);
    glow?.setPaddingOverride(null);
  }

  /** Draws the 2 px gold progress strip inside the bottom edge of the 30×16 px badge + 100% ground aura. */
  private setCharge(actor: Actor, charge: number, allowGlow = true) {
    actor.charge = Math.max(0, Math.min(100, charge));
    actor.chargeBar.clear();
    if (actor.charge > 0 && actor.men > 0 && !actor.gone) {
      const w = Math.max(2, Math.round((24 * actor.charge) / 100));
      actor.chargeBar.fillStyle(actor.charge >= 100 ? 0xfff0a0 : 0xf2c14e, 1);
      actor.chargeBar.fillRect(-12, BADGE_H / 2 - 3.5, w, 2);
    }
    const ready = actor.charge >= 100 && actor.men > 0 && !actor.gone;
    actor.chargeAura.setVisible(ready);
    if (ready) actor.chargeAura.setPosition(actor.x, actor.y + this.cellH * 0.16);
    if (allowGlow) this.syncActorGlow(actor);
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
    this.particles?.clear();
    for (const o of this.transient) o.destroy();
    this.transient.clear();
    for (const o of this.synergyNodes) o.destroy();
    this.synergyNodes = [];
    if (frame.round === 0) {
      for (const s of this.scars) s.destroy();
      this.scars = [];
    }
    for (const a of this.actors.values()) {
      a.ripple?.remove();
      a.ripple = undefined;
      a.wet = false;
      for (const f of a.figs) f.filters?.internal.clear();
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
      const base = this.figBaseScale(actor.simUnit, actor.unit);
      for (const f of actor.figs) {
        f.filters?.internal.clear();
        f.setScale(base).setAlpha(1).setAngle(0).clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
        f.setFlipX(actor.dir < 0);
        this.anim(actor, f).reset();
        this.applyAnim(actor, f, { kind: 'idle' });
      }
      this.setMen(actor, s.men);
      this.setCharge(actor, s.charge ?? 0, false);
      this.breathe(actor);
    }
    for (const p of frame.pieces) {
      const art = this.pieces.get(p.id);
      if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
    }
    this.refreshTowers(frame, false);
    this.updateHeader(frame);
  }

  /** Draws a V4 continuous frame without motion (start, scrub, skip to result). */
  private showV4Frame(frame: V4Frame) {
    const stand = v4Leans(frame);
    this.particles?.clear();
    for (const o of this.transient) o.destroy();
    this.transient.clear();
    for (const o of this.synergyNodes) o.destroy();
    this.synergyNodes = [];
    if (frame.tMs === 0) {
      for (const s of this.scars) s.destroy();
      this.scars = [];
    }
    for (const a of this.actors.values()) {
      a.ripple?.remove();
      a.ripple = undefined;
      a.wet = false;
      for (const f of a.figs) f.filters?.internal.clear();
    }
    for (const s of frame.squads) {
      const actor = this.actors.get(s.id);
      if (!actor) continue;
      actor.gone = s.state !== 'field';
      actor.onTower = this.isOnStandingTowerV4(s, frame);
      this.resetEngine(actor);
      actor.dir = s.moving
        ? s.moving.to.x >= s.moving.from.x
          ? 1
          : -1
        : this.homeDir(actor);
      actor.lean = stand.get(s.id) ?? 'none';
      for (const t of actor.floats.items()) t.destroy();
      actor.floats.clear();
      if (s.x !== null && s.y !== null) {
        this.setWet(actor, !actor.gone && s.wet);
        actor.x = this.cx(s.x);
        actor.y = this.cy(s.y);
        this.layoutFigs(actor);
      }
      const base = this.figBaseScale(actor.simUnit, actor.unit);
      for (const f of actor.figs) {
        f.filters?.internal.clear();
        f.setScale(base).setAlpha(1).setAngle(0).clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
        f.setFlipX(actor.dir < 0);
        this.anim(actor, f).reset();
        this.applyAnim(actor, f, { kind: 'idle' });
      }
      this.setMen(actor, s.men);
      this.setCharge(actor, s.charge, false);
      this.breathe(actor);
    }
    for (const p of frame.pieces) {
      const art = this.pieces.get(p.id);
      if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
    }
    this.refreshV4Towers(frame, false);
    this.updateV4Header(frame);
    this.updateScrubBar(frame.tMs);
  }

  /** Round-0 synergy pulse (650 ms) with <= 3 Arabic paper/ink pills (>= 12 px), then vanishes cleanly. */
  private showRound0Synergies() {
    this.showSynergiesPulse(this.frames[1]?.synergies);
  }

  private showSynergiesPulse(synergies: Frame['synergies']) {
    if (!synergies) return;
    const items = [
      ...synergies.attacker.map((s) => ({ ...s, side: 'attacker' as const })),
      ...synergies.defender.map((s) => ({ ...s, side: 'defender' as const })),
    ].slice(0, 3);
    if (!items.length) return;
    for (const item of items) {
      const color = item.synergy === 'healerSanctuary' ? 0x5a9a4a : 0xf2c14e;
      const anchor = this.actors.get(item.squads[0] ?? -1);
      for (const id of item.squads) {
        const a = this.actors.get(id);
        if (!a || a.gone) continue;
        const ring = this.add
          .ellipse(a.x, a.y + this.cellH * 0.16, this.cellW * 0.86, this.cellH * 0.36)
          .setFillStyle(color, 0.16)
          .setStrokeStyle(2, color, 0.85)
          .setDepth(a.y - this.cellH * 0.42);
        this.synergyNodes.push(ring);
        if (!this.reduced) {
          this.tweens.add({
            targets: ring,
            scale: 1.15,
            alpha: 0.25,
            duration: SYNERGY_PULSE_MS,
            ease: 'Sine.easeOut',
          });
        }
      }
      if (anchor && !anchor.gone) {
        const t = kitText(this, 0, 0, SYNERGY_AR[item.synergy], {
          size: 12,
          bold: true,
          color: COLORS.ink,
          align: 'center',
        });
        const pw = Math.ceil(t.width + 14);
        const ph = Math.ceil(t.height + 6);
        const bg = this.add.graphics();
        bg.fillStyle(WORLD.paper, 0.96).fillRoundedRect(-pw / 2, -ph / 2, pw, ph, 7);
        bg.lineStyle(1.5, WORLD.ink, 1).strokeRoundedRect(-pw / 2, -ph / 2, pw, ph, 7);
        const pill = this.add
          .container(anchor.x, anchor.y - this.L.figure * 0.92, [bg, t])
          .setDepth(DEPTH_FX + 3);
        this.synergyNodes.push(pill);
      }
    }
    this.time.delayedCall(SYNERGY_PULSE_MS, () => {
      for (const n of this.synergyNodes) {
        this.tweens.killTweensOf(n);
        n.destroy();
      }
      this.synergyNodes = [];
    });
  }

  private isOnStandingTowerV4(s: V4SquadFrame, frame: Pick<V4Frame, 'pieces'>): boolean {
    if (s.state !== 'field' || s.moving !== null || s.cellX === null || s.cellY === null) return false;
    return frame.pieces.some((p) => p.kind === 'tower' && !p.broken && p.x === s.cellX && p.y === s.cellY);
  }

  private refreshV4Towers(frame: V4Frame, animateDrop: boolean) {
    for (const p of frame.pieces) {
      if (p.kind !== 'tower' || p.broken) continue;
      const art = this.pieces.get(p.id)?.tower;
      if (!art) continue;
      const manned = frame.squads.some(
        (s) => s.state === 'field' && s.moving === null && s.cellX === p.x && s.cellY === p.y && s.men > 0,
      );
      if (manned) art.setAlpha(1).clearTint();
      else art.setAlpha(0.72).setTint(0xb8b2a6);
    }
    for (const s of frame.squads) {
      const actor = this.actors.get(s.id);
      if (!actor || actor.gone) continue;
      const want = this.isOnStandingTowerV4(s, frame);
      if (actor.onTower === want) continue;
      const dropped = actor.onTower && !want;
      actor.onTower = want;
      if (!dropped || !animateDrop || this.reduced) {
        if (s.moving === null) this.layoutFigs(actor);
        continue;
      }
      this.dropActorFromTower(actor);
    }
  }

  private dropActorFromTower(actor: Actor) {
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
    const v3 = this.v3Log;
    const events = v3.rounds[r - 1];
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
        ? momentLine(v3, key, this.names)
        : (this.terrainSays.get(r) ?? narrateRound(v3, r, this.names).text),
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
    const walkElapsed = new Map<number, number>();
    const pad = this.reduced ? 0 : 85;
    for (const e of events) {
      if (e.t === 'enter') {
        const dur = this.enter(e.s, e.x, e.y, r);
        walkElapsed.set(e.s, dur + pad);
        walks.push(dur);
      } else if (e.t === 'move') {
        const delay = walkElapsed.get(e.s) ?? 0;
        const crossing = crossings.find((step) => step?.s === e.s && step.x === e.x && step.y === e.y);
        const actor = this.actors.get(e.s);
        const into = this.isWater(e.x, e.y);
        const stepDur = this.ms(into || actor?.wet ? WALK_MS_PER_CELL * WADE_SLOW : WALK_MS_PER_CELL);
        const fordCue: boolean = !fordSound && !!actor && crossing?.t === 'ford';
        const waterCue: boolean = !waterSound && !!actor && !actor.wet && into;
        fordSound ||= fordCue;
        waterSound ||= waterCue;
        if (delay === 0) {
          this.move(e.s, e.x, e.y, r, WALK_MS_PER_CELL, crossing, fordCue || waterCue);
        } else {
          this.time.delayedCall(delay, () => {
            this.move(e.s, e.x, e.y, r, WALK_MS_PER_CELL, crossing, fordCue || waterCue);
          });
        }
        const total = delay + stepDur;
        walkElapsed.set(e.s, total + pad);
        walks.push(total);
      }
    }
    // Strikes wait for every walk of the round (stagger included): moves first, then attacks.
    const attackAt = attackStart(walks);
    let lastLand = 0;
    let heavy = false;
    let breaking = false;
    const strikers = new Set<number>();
    const casts = events.filter((e): e is Extract<SimEvent, { t: 'cast' }> => e.t === 'cast');
    const customCastAnim = new Set(
      casts.filter((c) => c.ability === 'cleave' || c.ability === 'brace').map((c) => c.s),
    );
    for (const c of casts) {
      this.time.delayedCall(attackAt, () => this.playCast(c));
    }
    const chargedShown = new Set<number>();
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
        if (!customCastAnim.has(e.s)) this.time.delayedCall(attackAt, () => this.strike(e));
        if (e.t === 'hit' && (e.high || (a.onTower && a.unit === 'archer')))
          this.time.delayedCall(attackAt, () => this.highAccent(a));
      }
      if (e.t === 'hit') {
        heavy ||= !!e.crit || !!e.charge;
        if (e.charge && !chargedShown.has(e.s)) {
          chargedShown.add(e.s);
          this.time.delayedCall(attackAt, () => {
            if (!a.gone) this.floatOn(a, 'اندفاع!', COLORS.gold, 13, true);
          });
        }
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
        this.time.delayedCall(attackAt + land, () =>
          this.pieceHit(e.piece, e.crit === true, !!a.engine, e.broken === true),
        );
      } else {
        this.time.delayedCall(attackAt + land, () => this.heal(e.s, e.to, e.back));
      }
    }
    if (strikers.size && !breaking)
      this.time.delayedCall(attackAt + lastLand, () => play(heavy ? 'hitHeavy' : 'hit'));

    // Deaths, routs and the true counts from the frame, so the picture never drifts from the log.
    const settle =
      (strikers.size ? attackAt + lastLand : casts.length ? attackAt + 350 : moves.length ? attackAt : 0) +
      120;
    this.time.delayedCall(settle, () => {
      for (const e of events) if (e.t === 'rout') this.rout(e.s);
      for (const e of events) if (e.t === 'die') this.die(e.s);
      for (const p of frame.pieces) {
        const art = this.pieces.get(p.id);
        if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
      }
      for (const s of frame.squads) {
        const actor = this.actors.get(s.id);
        if (actor && s.state === 'field') {
          this.setMen(actor, s.men, true);
          this.setCharge(actor, s.charge ?? 0);
        }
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
    const length = Math.max(settle + beat, 1550) + (key ? MOMENT_HOLD : 0) + cinematicHold;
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
    const dur = this.move(id, x, y, round, ENTER_MS);
    if (!this.reduced) {
      const base = this.figBaseScale(a.simUnit, a.unit);
      this.time.delayedCall(dur + STAGGER_MAX, () => {
        if (a.gone) return;
        for (const f of a.figs) {
          if (!f.visible || !f.active) continue;
          const breathTw = this.breaths.get(f);
          breathTw?.pause();
          this.tweens.add({
            targets: f,
            scaleX: base * 1.12,
            scaleY: base * 0.88,
            duration: 95,
            ease: 'Quad.easeOut',
            yoyo: true,
            onComplete: () => {
              if (f.active) {
                f.setScale(base);
                breathTw?.resume();
              }
            },
          });
        }
      });
    }
    return dur;
  }

  private hasTreeAtOrNear(cx: number, cy: number): boolean {
    if (this.opts.mapTerrain === 'forest' || this.log.terrain === 'forest') return true;
    return this.features.some(
      (f) =>
        f.kind === 'tree' &&
        Math.abs(this.cx(f.x) - cx) <= this.cellW * 1.2 &&
        Math.abs(this.cy(f.y) - cy) <= this.cellH * 1.2,
    );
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
      if (into) {
        this.fx('splash', tx, ty + this.cellH * 0.2, 0.35);
        this.particles?.emitRiverSplash(tx, ty + this.cellH * 0.15);
      } else if (crossing?.t !== 'ford') {
        this.fx('dust1', tx, ty + this.cellH * 0.22, 0.35);
      }
      if (this.hasTreeAtOrNear(tx, ty)) {
        this.particles?.emitLeafScatter(tx, ty, this.cellW, this.cellH);
      }
    });
    return dur;
  }

  private isWater(x: number, y: number): boolean {
    return this.features.some((f) => f.kind === 'water' && f.x === x && f.y === y);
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
            if ((now + i) % 2 === 0 && now < steps && px > 0 && px < this.w) {
              this.fx('dust1', px, py + 2, 0.16);
              if (a.simUnit === 'cavalry') this.particles?.emitHoofDust(px, py + 4, a.dir, false);
            }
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

  /** Combat V3 charged active ability cast animations & Arabic callout pills. */
  private playCast(e: Extract<SimEvent, { t: 'cast' }>) {
    const a = this.actors.get(e.s);
    if (!a || a.gone) return;
    const targetId = e.targets[0];
    const target = targetId !== undefined ? this.actors.get(targetId) : undefined;
    if (target && target.id !== a.id) this.face(a, target.x);
    const label = `${ABILITY_AR[e.ability]}!`;
    const color = e.ability === 'massMend' ? '#c9f7b8' : COLORS.gold;
    this.floatOn(a, label, color, 13, true);
    const glowColor = e.ability === 'cleave' ? 0xe04838 : e.ability === 'massMend' ? 0x7ce06e : 0xf2c14e;
    this.syncActorGlow(a, glowColor);
    this.time.delayedCall(650, () => {
      if (!a.gone) this.syncActorGlow(a);
    });
    switch (e.ability) {
      case 'cleave': {
        for (const f of a.figs) {
          if (!f.visible) continue;
          const k = this.sideTexture(a.side, (fac) => unitTexture(fac, 'warrior', 'attack2'));
          if (!this.reduced && this.anims.exists(k)) {
            f.play(k);
            this.time.delayedCall(SWING_MS.warrior, () => {
              if (f.active && f.visible && !a.gone) this.idle(a, f);
            });
          } else {
            this.anim(a, f).request({ kind: 'strike' });
          }
        }
        if (!this.reduced) {
          for (const tid of e.targets) {
            const tb = this.actors.get(tid);
            if (tb) this.fx('dust2', tb.x, tb.y + this.cellH * 0.1, 0.52);
          }
        }
        return;
      }
      case 'brace': {
        for (const f of a.figs) {
          if (!f.visible) continue;
          const guardKey = this.sideTexture(a.side, (fac) => unitTexture(fac, 'lancer', 'guard'));
          const atkKey = this.sideTexture(a.side, (fac) => unitTexture(fac, 'lancer', 'attack'));
          if (!this.reduced && this.anims.exists(guardKey)) {
            f.play(guardKey);
            this.time.delayedCall(260, () => {
              if (!f.active || !f.visible || a.gone) return;
              if (this.anims.exists(atkKey)) f.play(atkKey);
              this.time.delayedCall(SWING_MS.lancer, () => {
                if (f.active && f.visible && !a.gone) this.idle(a, f);
              });
            });
          }
        }
        const ring = this.add
          .ellipse(a.x, a.y + this.cellH * 0.14, this.cellW * 0.92, this.cellH * 0.42)
          .setFillStyle(0xf2c14e, 0.22)
          .setStrokeStyle(2, 0xf2c14e, 0.9)
          .setDepth(a.y - 2);
        this.tweens.add({
          targets: ring,
          scale: 1.15,
          alpha: 0,
          duration: this.ms(650),
          onComplete: () => ring.destroy(),
        });
        return;
      }
      case 'volley': {
        if (!this.isV4) {
          for (const tid of e.targets) {
            this.time.delayedCall(ARROW_RELEASE + 110, () => this.arrow(e.s, tid, undefined, true));
          }
        }
        return;
      }
      case 'massMend': {
        const ring = this.add
          .ellipse(a.x, a.y + this.cellH * 0.14, this.cellW * 1.4, this.cellH * 0.85, 0xbfffb0, 0.35)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(a.y - 2);
        this.tweens.add({
          targets: ring,
          scale: 1.3,
          alpha: 0,
          duration: this.ms(750),
          onComplete: () => ring.destroy(),
        });
        const fxk = this.sideTexture(a.side, (fac) => unitTexture(fac, 'monk', 'healFx' as never));
        if (!this.reduced && this.anims.exists(fxk)) {
          for (const tid of e.targets) {
            const ally = this.actors.get(tid);
            if (!ally) continue;
            const s = this.add
              .sprite(ally.x, ally.y - this.cellH * 0.05, fxk)
              .setScale(this.figScale * 0.95)
              .setDepth(DEPTH_FX);
            s.play(fxk).once('animationcomplete', () => s.destroy());
          }
        }
        return;
      }
    }
  }

  /** Arrows on an arc, turning along their path, with a small dust puff where they land. */
  private arrow(
    fromId: number,
    toId: number,
    pieceId?: number,
    volleyExtra = false,
    flightMs?: number,
  ) {
    const a = this.actors.get(fromId);
    const b = this.actors.get(toId);
    if (!a || !b) return;
    const piece = pieceId === undefined ? undefined : this.pieces.get(pieceId);
    const ex = piece ? (piece.kind === 'tower' ? piece.x : piece.x - this.cellW * 0.45) : this.badgePos(b).x;
    const ey =
      (piece?.kind === 'tower' ? piece.y - this.cellH * 0.35 : (piece?.y ?? b.y)) - this.cellH * 0.08;
    const dur = flightMs !== undefined ? Math.max(60, flightMs) : this.ms(ARROW_FLIGHT);
    a.figs.forEach((f, i) => {
      if (!f.visible) return;
      // The release: a small recoil, so every volley reads as a shot.
      if (!this.reduced) this.tweens.add({ targets: f, x: f.x - a.dir * 2.5, duration: 60, yoyo: true });
      const sx = f.x + a.dir * 6;
      const sy = f.y - this.L.figure * 0.55;
      const jitter = (hash01(fromId * 7 + i + (volleyExtra ? 19 : 0), toId) - 0.5) * this.cellH * 0.3;
      const lift = Math.max(18, Math.abs(ex - sx) * (volleyExtra ? 0.42 : 0.32));
      const art = this.add
        .image(sx, sy, this.sideTexture(a.side, arrowTexture))
        .setScale(0.3 * this.fxScale)
        .setDepth(DEPTH_FX);
      this.tweens.addCounter({
        from: 0,
        to: 1,
        duration: dur,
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
          if (i === 0 && !volleyExtra) this.addScar('arrow', art.x, art.y + this.cellH * 0.16, art.rotation);
          art.destroy();
        },
      });
    });
  }

  /** A blow lands: white hit flash, knockback, sparks/dust/splash particles, tactical hit-stop and camera shake. */
  private land(e: Extract<SimEvent, { t: 'hit' }>) {
    this.landHit(e.s, e.to, e.kill, e);
  }

  private landV4(e: Extract<SimV4Event, { kind: 'hit' }>) {
    const a = this.actors.get(e.s);
    if (e.charge && a && !a.gone) this.floatOn(a, 'اندفاع!', COLORS.gold, 13, true);
    if (e.dmg <= 0 && e.killed <= 0 && e.piece === undefined) return;
    this.landHit(e.s, e.target, e.killed, e);
    const heavy = isHeavyHit(e);
    play(e.broken ? 'buildStart' : heavy || e.charge ? 'hitHeavy' : 'hit');
  }

  private landHit(
    fromId: number,
    toId: number,
    kill: number,
    flags: {
      readonly crit?: true;
      readonly wet?: true;
      readonly cover?: true;
      readonly charge?: true;
      readonly piece?: number;
      readonly broken?: true;
    },
  ) {
    const b = this.actors.get(toId);
    const a = this.actors.get(fromId);
    if (!b) return;
    const away = a ? (b.x >= a.x ? 1 : -1) : -b.dir;
    const heavy = isHeavyHit({ ...(flags.crit ? { crit: true } : {}), kill });
    const fatalOrHeavy = !!flags.crit || kill > 0 || heavy;
    const figs = b.figs.filter(
      (f) => f.visible && (!this.opts.visualV2 || flags.piece === undefined || kill > 0),
    );
    for (const f of figs) {
      f.setTint(0xffffff).setTintMode(Phaser.TintModes.FILL);
      this.time.delayedCall(65, () => {
        if (!f.active) return;
        if (fatalOrHeavy) {
          f.setTint(0xff6a5a).setTintMode(Phaser.TintModes.MULTIPLY);
          this.time.delayedCall(65, () => {
            if (f.active) f.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
          });
        } else {
          f.clearTint().setTintMode(Phaser.TintModes.MULTIPLY);
        }
      });
      if (!this.reduced) this.tweens.add({ targets: f, x: f.x + away * 3, duration: 80, yoyo: true });
    }
    if (flags.piece !== undefined) this.pieceHit(flags.piece, false, !!a?.engine, flags.broken === true);
    if (!this.reduced) {
      const melee =
        a && (a.unit === 'warrior' || a.unit === 'lancer' || a.unit === 'pawn' || a.simUnit === 'cavalry');
      if (melee) this.particles?.emitMetalSparks(b.x, b.y - this.cellH * 0.1, heavy || !!flags.charge);
      if (flags.wet || b.wet) this.particles?.emitRiverSplash(b.x, b.y + this.cellH * 0.12);
      if (flags.cover || this.hasTreeAtOrNear(b.x, b.y)) {
        this.particles?.emitLeafScatter(b.x, b.y, this.cellW, this.cellH);
      }
    }
    if (flags.charge && !this.reduced) {
      const burst = this.add
        .ellipse(b.x, b.y + this.cellH * 0.12, this.cellW * 0.85, this.cellH * 0.36, 0xf2c14e, 0.5)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(DEPTH_FX);
      this.tweens.add({
        targets: burst,
        scale: 1.35,
        alpha: 0,
        duration: 280,
        onComplete: () => burst.destroy(),
      });
      this.fx('dust2', b.x - away * this.cellW * 0.15, b.y + this.cellH * 0.14, 0.48);
      this.particles?.emitHoofDust(
        b.x - away * this.cellW * 0.15,
        b.y + this.cellH * 0.14,
        a?.dir ?? 1,
        true,
      );
    } else if (!this.reduced && kill > 0 && a && a.unit !== 'archer') {
      // One grounded impact at the actual target, not a fabricated attack or casualty.
      this.fx('dust1', b.x - away * this.cellW * 0.15, b.y + this.cellH * 0.12, flags.crit ? 0.48 : 0.3);
    }
    if (kill > 0)
      // A blow struck from the water is weaker: smaller, water-tinted number.
      this.floatOn(
        b,
        `−${arDigits(kill)}`,
        flags.crit ? COLORS.gold : flags.wet ? '#a9dcff' : '#ffd9cc',
        flags.crit ? 18 : flags.wet ? 11 : 14,
      );
    if (flags.cover) this.coverPop(b);
    if ((heavy || flags.charge || flags.broken) && !this.reduced) {
      this.tacticalHitStop(50);
      if (flags.broken) this.cameras.main.shake(140, 0.0045);
      else if (flags.crit) this.cameras.main.shake(130, 0.004);
      else if (flags.charge) this.cameras.main.shake(110, 0.0032);
      else this.cameras.main.shake(100, 0.0028);
    }
    if (kill <= 0) return;
    const left = Math.max(0, b.men - kill);
    if (left > 0) this.setMen(b, left, true);
    else {
      // The last figure stays up until the squad's death or rout plays.
      b.men = 0;
      setKitText(b.badgeText, arDigits(0));
    }
  }

  private pieceHit(id: number, heavy: boolean, stone = false, broken = false) {
    const art = this.pieces.get(id);
    if (!art) return;
    if (art.tower) this.tweens.add({ targets: art.tower, alpha: 0.45, duration: 80, yoyo: true, repeat: 1 });
    else this.tweens.add({ targets: art.gr, alpha: 0.45, duration: 80, yoyo: true, repeat: 1 });
    if (this.reduced) return;
    const fxX = art.kind === 'tower' ? art.x : art.x - this.cellW * 0.45;
    const fxY = art.kind === 'tower' ? art.y - this.cellH * 0.28 : art.y;
    // A catapult stone hits harder than a blade: an explosion puff and the dust cloud.
    if (stone) {
      this.fx('explosion2', fxX, fxY, 0.5);
      this.addScar('scorch', fxX, fxY + this.cellH * 0.12);
    }
    this.fx('dust2', fxX, fxY, heavy ? 0.6 : 0.45);
    this.particles?.emitMetalSparks(fxX, fxY, heavy || broken);
    if (broken) {
      this.particles?.attachPersistentSmoke(fxX, fxY);
      this.tacticalHitStop(55);
      this.cameras.main.shake(140, 0.0045);
    }
  }

  // ------------------------------------------------------------------ catapult (Combat V2)

  /** The machine: frame with the faction pennant, the arm (cocked), a log pile from the pack beside it. */
  private makeEngine(side: SimSideId, faction: Faction): Engine {
    ensureCatapultArt(this, faction);
    const frame = this.add.image(0, 0, this.sideTexture(side, catapultFrameKey));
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
    return { box, arm, recoilX: 0, fading: false };
  }

  /** The machine & horses follow their crew, so they walk, step back and fall with the squad. Called every frame. */
  override update(_time: number, delta: number) {
    this.atmosphere?.update(delta);
    if (this.isV4 && this.playing && !this.finished && !this.v4DraggingScrub) {
      const dt = Math.min(Math.max(0, delta), 100);
      const scale = this.speed * (this.stopTimer !== undefined ? HIT_STOP_SCALE : 1);
      this.stepV4(Math.min(this.v4Log.durationMs, this.v4TimeMs + dt * scale));
    }
    for (const a of this.actors.values()) {
      if (a.horses) {
        a.figs.forEach((f, i) => {
          const h = a.horses?.[i];
          if (!h) return;
          h.setVisible(f.visible);
          if (!f.visible) return;
          const moving =
            !this.reduced &&
            (this.walking.has(f) ||
              a.motion.some((m) => m.moving) ||
              (a.gone && Math.abs(f.angle) < 15));
          const pose: CavalryPose = moving
            ? (((Math.floor(this.time.now / 75) + i) % CAVALRY_GALLOP_FRAMES) as CavalryPose)
            : 0;
          const key = this.sideTexture(a.side, (fac) => cavalryFrameKey(fac, pose));
          if (h.texture.key !== key) h.setTexture(key);
          h.setPosition(f.x + (f.flipX ? -2 : 2), f.y + this.L.figure * 0.26)
            .setDepth(f.depth - 0.5)
            .setFlipX(f.flipX)
            .setAlpha(f.alpha)
            .setAngle(f.angle);
        });
      }
      if (a.chargeAura.visible) {
        a.chargeAura.setPosition(a.x, a.y + this.cellH * 0.16);
      }
      const e = a.engine;
      if (!e) continue;
      const seen = a.figs.filter((f) => f.visible);
      e.box.setVisible(!a.gone || e.fading);
      if (a.gone || !seen.length) continue;
      const x = seen.reduce((n, f) => n + f.x, 0) / seen.length;
      const y = seen.reduce((n, f) => n + f.y, 0) / seen.length;
      const k = Math.abs(e.box.scaleX);
      const halfCat = (CATAPULT_W * k) / 2;
      const bx = Math.max(halfCat + 3, Math.min(this.w - halfCat - 3, x + a.dir * this.cellW * 0.14));
      e.box.setPosition(bx + e.recoilX, y - this.cellH * 0.04).setDepth(y + 4);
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
    this.tweens.killTweensOf(e);
    this.tweens.killTweensOf(e.box);
    this.tweens.killTweensOf(e.arm);
    e.recoilX = 0;
    e.fading = false;
    e.box.setAlpha(1);
    e.arm.setAngle(CATAPULT_ARM.cocked);
  }

  /** The arm swings: forward fast, a short settle, then back to cocked (three drawn states). */
  private fireEngine(a: Actor) {
    const e = a.engine;
    const arm = e?.arm;
    if (!e || !arm) return;
    this.tweens.killTweensOf(arm);
    this.tweens.killTweensOf(e);
    e.recoilX = 0;
    if (this.reduced) {
      arm.setAngle(CATAPULT_ARM.release);
      this.time.delayedCall(220, () => arm.setAngle(CATAPULT_ARM.cocked));
      return;
    }
    this.tweens.add({
      targets: e,
      recoilX: -a.dir * 3,
      duration: 90,
      ease: 'Quad.easeOut',
      yoyo: true,
      onComplete: () => {
        e.recoilX = 0;
      },
    });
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

  /** Advances Combat V4 continuous playback from `v4LastEventT` to `nextT` without round barriers. */
  private stepV4(nextT: number) {
    const prevT = this.v4LastEventT;
    const frame = sampleV4(this.v4Log, nextT);
    const leansNow = v4Leans(frame);

    // 1. Continuous interpolation for every moving squad + arrival settling.
    for (const s of frame.squads) {
      const a = this.actors.get(s.id);
      if (!a || s.state !== 'field' || s.x === null || s.y === null) continue;
      if (s.moving) {
        const px = this.cx(s.x);
        const py = this.cy(s.y);
        this.face(a, this.cx(s.moving.to.x));
        a.x = px;
        a.y = py;
        a.lean = 'none';
        a.onTower = false;
        const frames = this.runFrames(a);
        const span = Math.max(1, s.moving.arriveT - s.moving.startT);
        const cells = Math.max(1, Math.hypot(s.moving.to.x - s.moving.from.x, s.moving.to.y - s.moving.from.y));
        const { steps, frameRate } = gait(frames, cells, span);
        const bob = bobAt(s.moving.progress, steps) * this.bobPx;
        const leanDeg = this.reduced ? 0 : a.dir * WALK_LEAN_DEG * leanAt(s.moving.progress);
        a.figs.forEach((f, i) => {
          if (!f.visible) return;
          const gate = this.anim(a, f);
          if (!gate.moving) gate.startMove(frameRate, footOffset(i, frames));
          const p = this.slotPos(a, i);
          f.setPosition(p.x, p.y - bob).setDepth(p.y).setAngle(leanDeg);
        });
        this.placeBadge(a);
      } else {
        const wasMoving = a.motion.some((m) => m.moving);
        const nextLean = leansNow.get(s.id) ?? 'none';
        const leanChanged = a.lean !== nextLean;
        const tx = this.cx(s.x);
        const ty = this.cy(s.y);
        const posChanged = Math.abs(a.x - tx) > 0.5 || Math.abs(a.y - ty) > 0.5;
        if (wasMoving || leanChanged || posChanged) {
          a.x = tx;
          a.y = ty;
          a.lean = nextLean;
          a.figs.forEach((f, i) => {
            const gate = this.anim(a, f);
            if (gate.moving) gate.endMove();
            if (!f.visible) return;
            f.setAngle(0);
            const p = this.slotPos(a, i);
            f.setPosition(p.x, p.y).setDepth(a.onTower ? a.y - this.cellH * 0.5 + i : p.y);
          });
          this.placeBadge(a);
        }
      }
    }

    // 2. Sync charge before event dispatch so cast glow isn't overwritten on the cast frame.
    for (const s of frame.squads) {
      const a = this.actors.get(s.id);
      if (a && s.state === 'field' && a.charge !== s.charge) this.setCharge(a, s.charge);
    }

    // 3. Dispatch timestamped V4 events in (prevT, nextT].
    for (const { event } of eventsInRange(this.v4Log, prevT, nextT)) {
      this.dispatchV4Event(event, frame);
    }

    // 4. Reconcile piece HP, towers, wet state, men, header, narration, and scrub bar.
    for (const p of frame.pieces) {
      const art = this.pieces.get(p.id);
      if (art) this.drawPiece(art, p.hp, p.maxHp, p.broken);
    }
    this.refreshV4Towers(frame, true);
    for (const s of frame.squads) {
      const a = this.actors.get(s.id);
      if (!a) continue;
      if (s.state === 'field') {
        this.setWet(a, s.wet, true);
        if (s.men > 0 && a.men !== s.men) this.setMen(a, s.men, false);
      }
    }
    this.updateV4Header(frame);
    this.say(narrateV4At(this.v4Cues, nextT, openingLine(this.opts.place)));
    this.updateScrubBar(nextT);

    // 4. Staged Key Moments at their exact timestamps.
    for (let i = 0; i < this.v4Moments.length; i++) {
      if (this.v4FiredMoments.has(i)) continue;
      const m = this.v4Moments[i];
      if (!m) continue;
      const at = m.tMs ?? m.round * BATTLE_SIM_V4.roundMs;
      if (at <= nextT) {
        this.v4FiredMoments.add(i);
        if (nextT - this.v4LastMomentAt >= 1200) {
          this.v4LastMomentAt = nextT;
          this.moment(m, m.kind !== 'breach');
        }
      }
    }

    this.v4TimeMs = nextT;
    this.v4LastEventT = nextT;

    if (nextT >= this.v4Log.durationMs) {
      this.showV4Frame(sampleV4(this.v4Log, this.v4Log.durationMs));
      this.say(resultTitle(this.log, this.names));
      this.finish();
    }
  }

  private dispatchV4Event(e: SimV4Event, frame: V4Frame) {
    switch (e.kind) {
      case 'enter': {
        const a = this.actors.get(e.s);
        if (!a) return;
        a.gone = false;
        this.resetEngine(a);
        a.dir = this.homeDir(a);
        const sqFrame = frame.squads[e.s];
        a.onTower = sqFrame ? this.isOnStandingTowerV4(sqFrame, frame) : false;
        a.x = this.cx(e.x);
        a.y = this.cy(e.y);
        this.layoutFigs(a);
        this.setMen(a, a.size);
        if (!this.reduced) {
          this.fx('dust1', a.x, a.y + this.cellH * 0.2, 0.42);
          const base = this.figBaseScale(a.simUnit, a.unit);
          for (const f of a.figs) {
            if (!f.visible || !f.active) continue;
            f.setScale(base * 1.15);
            this.tweens.add({
              targets: f,
              scaleX: base,
              scaleY: base,
              duration: 180,
              ease: 'Back.easeOut',
            });
          }
        }
        return;
      }
      case 'move': {
        const a = this.actors.get(e.s);
        if (!a || a.gone) return;
        if (!this.reduced && a.x > 0 && a.x < this.w) {
          this.fx('dust1', a.x, a.y + this.cellH * 0.22, 0.28);
          if (a.simUnit === 'cavalry') this.particles?.emitHoofDust(a.x, a.y + this.cellH * 0.2, a.dir, false);
        }
        return;
      }
      case 'wade': {
        const a = this.actors.get(e.s);
        if (!a || a.gone) return;
        this.floatOn(a, 'عبور بطيء', '#d0f3ff', 13, true);
        play('waterStep');
        if (!this.reduced) {
          const wx = this.cx(e.x);
          const wy = this.cy(e.y);
          this.fx('splash', wx, wy + this.cellH * 0.18, 0.42);
          this.particles?.emitRiverSplash(wx, wy + this.cellH * 0.15);
        }
        return;
      }
      case 'ford': {
        const a = this.actors.get(e.s);
        if (!a || a.gone) return;
        this.floatOn(a, 'المخاضة', '#ffe7a8', 13, true);
        play('step');
        return;
      }
      case 'dry': {
        const a = this.actors.get(e.s);
        if (a) this.setWet(a, false, true);
        return;
      }
      case 'attack': {
        const a = this.actors.get(e.s);
        const b = this.actors.get(e.target);
        if (!a || a.gone) return;
        if (b) this.face(a, b.x);
        const sFrame = frame.squads[e.s];
        const high =
          a.simUnit === 'archer' &&
          a.side === 'defender' &&
          ((this.log.terrain === 'mountain' &&
            sFrame?.cellX !== null &&
            sFrame?.cellX !== undefined &&
            sFrame.cellX - (this.log.board.cols + this.log.board.gap) >=
              BATTLE_SIM_V4.base.terrainRules.highGroundFromCol) ||
            a.onTower);
        if (high) this.highAccent(a);
        const span = Math.max(80, e.hitT - e.t);
        if (a.engine) {
          this.fireEngine(a);
          const release = Math.min(ENGINE_RELEASE, Math.round(span * 0.35));
          const flight = Math.max(100, span - release);
          this.time.delayedCall(release, () => {
            if (!a.gone) this.lob(e.s, { squad: e.target }, flight);
          });
          return;
        }
        a.figs.forEach((f, i) => {
          if (!f.visible) return;
          this.time.delayedCall(this.reduced ? 0 : i * 35, () => {
            if (f.visible && !a.gone) this.anim(a, f).request({ kind: 'strike' });
          });
        });
        if (a.unit === 'archer') {
          const release = Math.min(ARROW_RELEASE, Math.round(span * 0.55));
          const flight = Math.max(80, span - release);
          this.time.delayedCall(release, () => {
            if (!a.gone) this.arrow(e.s, e.target, undefined, false, flight);
          });
        }
        return;
      }
      case 'hit': {
        this.landV4(e);
        return;
      }
      case 'wall': {
        const a = this.actors.get(e.s);
        const art = this.pieces.get(e.piece);
        if (a && !a.gone) {
          if (art) this.face(a, art.x);
          if (a.engine) {
            this.fireEngine(a);
            this.lob(e.s, { piece: e.piece }, ENGINE_FLIGHT);
          } else {
            a.figs.forEach((f, i) => {
              if (!f.visible) return;
              this.time.delayedCall(this.reduced ? 0 : i * 35, () => {
                if (f.visible && !a.gone) this.anim(a, f).request({ kind: 'strike' });
              });
            });
          }
        }
        this.pieceHit(e.piece, e.crit === true, !!a?.engine, e.broken === true);
        play(e.broken ? 'buildStart' : 'hit');
        return;
      }
      case 'heal': {
        const a = this.actors.get(e.s);
        const b = this.actors.get(e.target);
        if (a && !a.gone) {
          if (b) this.face(a, b.x);
          a.figs.forEach((f, i) => {
            if (!f.visible) return;
            this.time.delayedCall(this.reduced ? 0 : i * 35, () => {
              if (f.visible && !a.gone) this.anim(a, f).request({ kind: 'strike' });
            });
          });
        }
        this.heal(e.s, e.target, e.back);
        return;
      }
      case 'cast': {
        this.playCast({
          t: 'cast',
          s: e.s,
          ability: e.ability,
          targets: e.targets,
          ...(e.cohesionGain !== undefined ? { cohesionGain: e.cohesionGain } : {}),
        });
        return;
      }
      case 'rout':
        this.rout(e.s);
        return;
      case 'death':
        this.die(e.s);
        return;
      case 'break':
        for (const a of this.actors.values()) {
          if (a.side === e.side && !a.gone) this.rout(a.id);
        }
        play('hitHeavy');
        return;
      case 'synergy':
      case 'cohesion':
      case 'charge':
      case 'end':
        return;
    }
  }

  /** Seeks Combat V4 playback cleanly to any timestamp `tMs` (scrub bar). */
  seekV4(tMs: number) {
    if (!this.isV4) return;
    const clamped = Math.max(0, Math.min(this.v4Log.durationMs, tMs));
    this.time.removeAllEvents();
    this.tweens.killAll();
    this.restoreHybridWide();
    this.resetCamera();
    if (this.finished && clamped < this.v4Log.durationMs) {
      for (const o of this.card) o.destroy();
      this.card = [];
      this.footerLayer?.setVisible(true);
      this.finished = false;
    }
    this.v4TimeMs = clamped;
    this.v4LastEventT = clamped;
    this.v4FiredMoments.clear();
    this.v4Moments.forEach((m, idx) => {
      if ((m.tMs ?? m.round * BATTLE_SIM_V4.roundMs) <= clamped) this.v4FiredMoments.add(idx);
    });
    this.showV4Frame(sampleV4(this.v4Log, clamped));
    this.say(
      clamped >= this.v4Log.durationMs
        ? resultTitle(this.log, this.names)
        : narrateV4At(this.v4Cues, clamped, openingLine(this.opts.place)),
    );
    this.refreshSeals();
  }

  private updateScrubBar(tMs: number) {
    const bar = this.scrubTrack;
    if (!bar) return;
    const dur = Math.max(1, this.v4Log.durationMs);
    const ratio = Math.max(0, Math.min(1, tMs / dur));
    const fillW = Math.max(0, bar.w * ratio);
    bar.fill.clear();
    if (fillW > 0) {
      bar.fill.fillStyle(0xf2c14e, 1);
      bar.fill.fillRoundedRect(bar.x, bar.y - 3, fillW, 6, 3);
    }
    bar.thumb.setPosition(bar.x + fillW, bar.y);
  }

  /** The stone: a pack rock on a high arc from the machine to a wall piece or a squad, with a shadow-less puff at the end. */
  private lob(fromId: number, to: { squad?: number; piece?: number | undefined }, flightMs?: number) {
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
      ? this.add
          .image(sx, sy, key)
          .setScale(0.28 * this.fxScale)
          .setTint(0xffb56b)
      : this.add.circle(sx, sy, 5 * this.fxScale, 0x5a4a3c).setStrokeStyle(1.5, WORLD.ink);
    art.setDepth(DEPTH_FX);
    const ember = this.add
      .circle(sx, sy, 4 * this.fxScale, 0xff8c2b, 0.72)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH_FX - 1);
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: flightMs !== undefined ? Math.max(80, flightMs) : this.ms(ENGINE_FLIGHT),
      onUpdate: (tw) => {
        const t = tw.getValue() ?? 0;
        const px = sx + (ex - sx) * t;
        const py = sy + (ey - sy) * t - lift * 4 * t * (1 - t);
        art.setPosition(px, py);
        ember.setPosition(px, py);
        if (!this.reduced && 'setRotation' in art) art.setRotation(t * 9 * a.dir);
      },
      onComplete: () => {
        // A wall piece shows its own explosion when the hit lands (pieceHit); a squad gets Explosion_02 + scorch scar.
        if (!this.reduced && !piece) {
          this.fx('explosion2', art.x, art.y, 0.42);
          this.addScar('scorch', art.x, art.y + this.cellH * 0.12);
        }
        ember.destroy();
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
    const fxk = healer
      ? this.sideTexture(healer.side, (fac) => unitTexture(fac, 'monk', 'healFx' as never))
      : '';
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
    for (const f of a.figs) f.filters?.internal.clear();
    a.badge.setVisible(false);
    a.chargeAura.setVisible(false);
    a.chargeBar.clear();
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
    for (const f of a.figs) f.filters?.internal.clear();
    a.badge.setVisible(false);
    a.chargeAura.setVisible(false);
    a.chargeBar.clear();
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
    const now = performance.now();
    const deadline = now + HIT_STOP_MS;
    this.stopUntil = Math.max(this.stopUntil, deadline);
    window.clearTimeout(this.stopTimer);
    const wait = Math.max(1, Math.round(this.stopUntil - now));
    this.stopTimer = window.setTimeout(() => {
      this.stopTimer = undefined;
      this.stopUntil = 0;
      if (this.sys.isActive()) this.applyTime();
    }, wait);
    this.applyTime();
  }

  /**
   * Short tactical hit-stop (40–60 ms) for heavy hits, cavalry charges, and fort breaks.
   * Uses the shared `stopUntil` deadline so it never truncates an active 300 ms Key Moment `hitStop()`.
   */
  private tacticalHitStop(ms = 50) {
    if (this.reduced) return;
    const now = performance.now();
    if (now - this.lastTacticalStopAt < 180) return;
    const dur = Math.max(40, Math.min(60, Math.round(ms / this.speed)));
    const deadline = now + dur;
    if (deadline <= this.stopUntil) return;
    this.lastTacticalStopAt = now;
    this.stopUntil = deadline;
    window.clearTimeout(this.stopTimer);
    this.stopTimer = window.setTimeout(() => {
      this.stopTimer = undefined;
      this.stopUntil = 0;
      if (this.sys.isActive()) this.applyTime();
    }, dur);
    this.applyTime();
  }

  /** Back to the plain view: no lean-in, no hit-stop (skip, replay). */
  private resetCamera() {
    window.clearTimeout(this.stopTimer);
    this.stopTimer = undefined;
    this.stopUntil = 0;
    this.lastTacticalStopAt = 0;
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
    for (const a of this.actors.values()) {
      for (const f of a.figs) f.filters?.internal.clear();
    }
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
    if (this.isV4) {
      this.speed = this.speed === 1 ? 2 : this.speed === 2 ? 4 : 1;
    } else {
      this.speed = this.speed === 1 ? 2 : 1;
    }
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
    if (this.isV4) {
      this.v4TimeMs = this.v4Log.durationMs;
      this.v4LastEventT = this.v4Log.durationMs;
      this.showV4Frame(sampleV4(this.v4Log, this.v4Log.durationMs));
    } else {
      this.round = this.v3Log.rounds.length;
      this.showFrame(this.frames.at(-1));
    }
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
      const emblemX = side === 'attacker' ? x + 9 : x + barW - 9;
      this.add
        .image(emblemX, nameY, emblemIconKey(this, this.color[side]))
        .setDisplaySize(18, 18)
        .setDepth(DEPTH_UI + 2);
      const nameMax = Math.max(40, (this.opts.visualV2 ? barW - 36 : barW) - 22);
      const name = kitText(this, side === 'attacker' ? x + 22 : x + barW - 22, nameY, this.names[side], {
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
      if (this.isV4 || this.frames[0]?.cohesion) {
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

  private drawHeaderBars(
    men: Readonly<Record<SimSideId, number>>,
    strength: Readonly<Record<SimSideId, number>>,
    cohesion: Readonly<Record<SimSideId, number>> | null,
  ) {
    for (const side of ['attacker', 'defender'] as const) {
      const bar = this.bars[side];
      if (!bar) continue;
      const count = this.troopCounts[side];
      if (count) setKitText(count, arDigits(men[side]));
      const fillW = Math.max(0, (bar.w - 4) * strength[side]);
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
      const fillW = Math.max(0, (bar.w - 4) * ((cohesion?.[side] ?? 100) / 100));
      bar.fill.clear();
      if (fillW > 0) {
        bar.fill.fillStyle(cohesion && cohesion[side] <= 30 ? 0xd9a23b : 0xf2c14e, 1);
        const x = side === 'attacker' ? bar.x + 2 : bar.x + bar.w - 2 - fillW;
        bar.fill.fillRoundedRect(x, bar.y + 1, fillW, 4, Math.min(2, fillW / 2));
      }
    }
  }

  private updateHeader(frame: Frame) {
    this.drawHeaderBars(frame.men, frame.strength, frame.cohesion);
    if (this.roundText)
      setKitText(this.roundText, frame.round === 0 ? 'استعداد' : `الجولة ${arDigits(frame.round)}`);
  }

  private updateV4Header(frame: V4Frame) {
    this.drawHeaderBars(frame.men, frame.strength, frame.cohesion);
    if (this.roundText) {
      this.roundText.setScale(1);
      setKitText(this.roundText, formatV4Clock(frame.tMs, frame.durationMs));
      const barW = Math.min(150, (this.w - 116) / 2);
      const maxGapW = Math.max(48, this.w - 2 * (12 + barW) - 8);
      if (this.roundText.width > maxGapW) this.roundText.setScale(maxGapW / this.roundText.width);
    }
  }

  private say(text: string) {
    if (this.narration) setKitText(this.narration, text);
  }

  private paintFooter() {
    const top = this.h - FOOTER;
    const footer = this.add.container(0, 0).setDepth(DEPTH_UI);
    this.footerLayer = footer;
    footer.add(new Patch(this, 'table', -6, top, this.w + 12, Math.max(94, FOOTER + 8), 0.5));
    if (this.isV4) {
      const trackX = 20;
      const trackW = Math.max(80, this.w - 40);
      const trackY = top + 10;
      const trackBg = this.add.graphics();
      trackBg.fillStyle(0x3a2210, 1).fillRoundedRect(trackX, trackY - 3, trackW, 6, 3);
      trackBg.lineStyle(1, 0x1b1410, 1).strokeRoundedRect(trackX, trackY - 3, trackW, 6, 3);
      const trackFill = this.add.graphics();
      const thumb = this.add.circle(trackX, trackY, 7, 0xf2c14e, 1).setStrokeStyle(2, 0x1b1410, 1);
      const hit = this.add
        .rectangle(trackX + trackW / 2, trackY, trackW, 24, 0x000000, 0)
        .setInteractive({ useHandCursor: true });
      const seekAtPointer = (px: number) => {
        const ratio = Math.max(0, Math.min(1, (px - trackX) / trackW));
        this.seekV4(Math.round(ratio * this.v4Log.durationMs));
      };
      hit.on?.('pointerdown', (p: Phaser.Input.Pointer) => {
        this.v4DraggingScrub = true;
        seekAtPointer(p.x / this.dpr);
      });
      const onMove = (p: Phaser.Input.Pointer) => {
        if (this.v4DraggingScrub && p.isDown) seekAtPointer(p.x / this.dpr);
      };
      const onUp = () => {
        this.v4DraggingScrub = false;
      };
      this.input?.on?.('pointermove', onMove);
      this.input?.on?.('pointerup', onUp);
      this.events.once('shutdown', () => {
        this.input?.off?.('pointermove', onMove);
        this.input?.off?.('pointerup', onUp);
      });
      footer.add([trackBg, trackFill, thumb, hit]);
      this.scrubTrack = { x: trackX, y: trackY, w: trackW, fill: trackFill, thumb };
    }
    const sealY = top + (this.isV4 ? 42 : FOOTER_SEAL_Y);
    const sealScale = this.isV4 ? 0.85 : 1;
    const gap = Math.min(64, (this.w - 32) / 4);
    // Reading order from the right: close, play/pause, speed, skip.
    const n = this.opts.publicPage ? 3 : 4;
    const slots = Array.from({ length: n }, (_, k) => this.w / 2 + gap * ((n - 1) / 2 - k));
    let i = 0;
    if (!this.opts.publicPage)
      footer.add(
        toolSeal(this, slots[i++] ?? 0, sealY, undefined, iconKey(ICON.close), undefined, () =>
          this.opts.onClose(),
        ).setScale(sealScale),
      );
    this.playSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggle(), 'pause').setScale(sealScale);
    this.speedSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.toggleSpeed(), '1x').setScale(sealScale);
    const skipSeal = this.sealAt(slots[i++] ?? 0, sealY, () => this.skip(), 'skip').setScale(sealScale);
    footer.add([this.playSeal, this.speedSeal, skipSeal]);
    this.refreshSeals();

    // Slim buttons: the button art at FOOTER_BUTTON_SCALE (52 px tall, the tap target included).
    const btnY = top + (this.isV4 ? 90 : FOOTER_BUTTON_Y);
    const k = FOOTER_BUTTON_SCALE * (this.isV4 ? 0.9 : 1);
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
      gr.fillPoints([P(3, -11), P(9, -6), P(2, -4)], true);
    }
  }

  private refreshSeals() {
    this.paintSeal(this.playSeal, this.finished ? 'replay' : this.playing ? 'pause' : 'play');
    this.paintSeal(this.speedSeal, this.speed === 1 ? '1x' : this.speed === 2 ? '2x' : '4x');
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
    const label = kitText(this, x0 + pw - 24, y + 6, this.isV4 ? 'مين كان متقدم كل ثانية' : 'مين كان متقدم كل جولة', {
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
