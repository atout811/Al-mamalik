/**
 * Tiny Swords (Pixel Frog) loader: every texture key, animation and the faction colours.
 * Files live in `public/assets/ts/` under the pack's own folder names (see docs/m4-assets.md).
 *
 * Use:
 *   preload():  loadTsAssets(this)                       // or { groups: ['ui', 'units'], factions: ['blue'] }
 *   create():   registerTsAnimations(this)               // once per game; safe to call again
 *   sprite:     this.add.sprite(x, y, unitTexture('blue', 'warrior', 'run')).play(unitAnim('blue', 'warrior', 'run'))
 *
 * Keys are plain strings built by the helpers below, never typed by hand.
 */
import type Phaser from 'phaser';
import { PAINTED_FILES } from './paintedFiles.ts';

// ---------------------------------------------------------------- factions

export const FACTIONS = ['blue', 'red', 'yellow', 'purple', 'black'] as const;
export type Faction = (typeof FACTIONS)[number];

/** Colours given to players. Black is kept for the neutral bandits only. */
export const PLAYER_FACTIONS: readonly Faction[] = ['blue', 'red', 'yellow', 'purple'];

/** Display colour of each faction (for text, borders, map tint). */
export const FACTION_HEX: Record<Faction, number> = {
  blue: 0x3f8fb0,
  red: 0xc9554a,
  yellow: 0xc9b23a,
  purple: 0x9b6bb0,
  black: 0x56677c,
};

/**
 * Kingdom index (0-based, from the season's kingdom order) to faction colour.
 * `null` / `undefined` / negative = no owner = neutral bandits = black.
 * The pack has only four player colours, so with more than four kingdoms colours repeat
 * (index % 4); screens must also show the owner's name, never colour alone.
 */
export function factionForKingdom(index: number | null | undefined): Faction {
  if (index === null || index === undefined || index < 0) return 'black';
  return PLAYER_FACTIONS[index % PLAYER_FACTIONS.length] ?? 'blue';
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- units

export const TS_UNITS = ['warrior', 'archer', 'lancer', 'monk', 'pawn'] as const;
export type TsUnit = (typeof TS_UNITS)[number];

type SheetDef = {
  /** File name without `.png`, inside the unit's folder. */
  file: string;
  frames: number;
  /** Loops forever when true, plays once when false. */
  loop: boolean;
  fps?: number;
};
type UnitDef = { folder: string; frame: number; anims: Record<string, SheetDef> };

export const UNIT_DEFS = {
  warrior: {
    folder: 'Warrior',
    frame: 192,
    anims: {
      idle: { file: 'Warrior_Idle', frames: 8, loop: true },
      run: { file: 'Warrior_Run', frames: 6, loop: true },
      attack: { file: 'Warrior_Attack1', frames: 4, loop: false },
      attack2: { file: 'Warrior_Attack2', frames: 4, loop: false },
      guard: { file: 'Warrior_Guard', frames: 6, loop: true },
    },
  },
  archer: {
    folder: 'Archer',
    frame: 192,
    anims: {
      idle: { file: 'Archer_Idle', frames: 6, loop: true },
      run: { file: 'Archer_Run', frames: 4, loop: true },
      shoot: { file: 'Archer_Shoot', frames: 8, loop: false },
    },
  },
  lancer: {
    folder: 'Lancer',
    frame: 320,
    anims: {
      idle: { file: 'Lancer_Idle', frames: 12, loop: true },
      run: { file: 'Lancer_Run', frames: 6, loop: true },
      attack: { file: 'Lancer_Right_Attack', frames: 3, loop: false },
      guard: { file: 'Lancer_Right_Defence', frames: 6, loop: true },
    },
  },
  monk: {
    folder: 'Monk',
    frame: 192,
    anims: {
      idle: { file: 'Idle', frames: 6, loop: true },
      run: { file: 'Run', frames: 4, loop: true },
      heal: { file: 'Heal', frames: 11, loop: false },
      healFx: { file: 'Heal_Effect', frames: 11, loop: false },
    },
  },
  pawn: {
    folder: 'Pawn',
    frame: 192,
    anims: {
      idle: { file: 'Pawn_Idle', frames: 8, loop: true },
      run: { file: 'Pawn_Run', frames: 6, loop: true },
      idleHammer: { file: 'Pawn_Idle Hammer', frames: 8, loop: true },
      runHammer: { file: 'Pawn_Run Hammer', frames: 6, loop: true },
      hammer: { file: 'Pawn_Interact Hammer', frames: 3, loop: true },
      axe: { file: 'Pawn_Interact Axe', frames: 6, loop: true },
      pickaxe: { file: 'Pawn_Interact Pickaxe', frames: 6, loop: true },
      runWood: { file: 'Pawn_Run Wood', frames: 6, loop: true },
      runGold: { file: 'Pawn_Run Gold', frames: 6, loop: true },
      runMeat: { file: 'Pawn_Run Meat', frames: 6, loop: true },
    },
  },
} as const satisfies Record<TsUnit, UnitDef>;

export type UnitAnim<U extends TsUnit> = keyof (typeof UNIT_DEFS)[U]['anims'] & string;

/** Pack animation speed. */
export const TS_FPS = 10;

/** Texture key and animation key are the same string. */
export const unitTexture = <U extends TsUnit>(f: Faction, u: U, anim: UnitAnim<U>): string =>
  `ts:unit:${f}:${u}:${anim}`;
export const unitAnim = unitTexture;

/** Arrow image (64×64) of the archer, one per faction. */
export const arrowTexture = (f: Faction): string => `ts:arrow:${f}`;

/** Which pack unit stands for a game unit id (config/units.ts). Unknown ids fall back to the warrior. */
export function spriteForUnit(unitId: string): TsUnit {
  switch (unitId) {
    case 'spearman':
    case 'lancer':
    case 'cavalry':
    case 'knight':
      return 'lancer';
    case 'archer':
    case 'crossbowman':
      return 'archer';
    case 'healer':
    case 'monk':
      return 'monk';
    case 'worker':
    case 'pawn':
      return 'pawn';
    default:
      return 'warrior';
  }
}

// ---------------------------------------------------------------- buildings

export const TS_BUILDINGS = [
  'castle',
  'tower',
  'barracks',
  'archery',
  'monastery',
  'house1',
  'house2',
  'house3',
] as const;
export type TsBuilding = (typeof TS_BUILDINGS)[number];

/** Sizes in px: width × height, drawn with the origin at the bottom centre of the footprint. */
export const BUILDING_SIZE: Record<TsBuilding, { w: number; h: number; file: string }> = {
  castle: { w: 320, h: 256, file: 'Castle' },
  tower: { w: 128, h: 256, file: 'Tower' },
  barracks: { w: 192, h: 256, file: 'Barracks' },
  archery: { w: 192, h: 256, file: 'Archery' },
  monastery: { w: 192, h: 320, file: 'Monastery' },
  house1: { w: 128, h: 192, file: 'House1' },
  house2: { w: 128, h: 192, file: 'House2' },
  house3: { w: 128, h: 192, file: 'House3' },
};

export const buildingTexture = (f: Faction, b: TsBuilding): string => `ts:bld:${f}:${b}`;

// ---------------------------------------------------------------- terrain

/** Ground tilesets: 576×384 = 9 columns × 6 rows of 64 px tiles. Five colour variants (1 = summer green). */
export const TILESET_COUNT = 5;
export const tilesetTexture = (n: 1 | 2 | 3 | 4 | 5): string => `ts:tiles:${n}`;
export const TILE = 64;
export const T_WATER = 'ts:water'; // 64×64 tile of flat sea colour
export const T_SHADOW = 'ts:shadow'; // 192×192 blob shadow for buildings
export const T_FOAM = 'ts:foam'; // 16 frames of 192×192, anim 'ts:foam'

type SimpleSheet = { key: string; file: string; fw: number; fh: number; frames: number; fps?: number };
const sheet = (
  key: string,
  file: string,
  fw: number,
  fh: number,
  frames: number,
  fps?: number,
): SimpleSheet => ({
  key,
  file,
  fw,
  fh,
  frames,
  ...(fps ? { fps } : {}),
});

/** Looping decoration/terrain sheets. Texture key = animation key. */
export const TERRAIN_SHEETS: readonly SimpleSheet[] = [
  sheet(T_FOAM, 'Terrain/Tileset/Water Foam.png', 192, 192, 16),
  ...[1, 2].map((n) => sheet(`ts:tree:${n}`, `Terrain/Resources/Wood/Trees/Tree${n}.png`, 192, 256, 8)),
  ...[3, 4].map((n) => sheet(`ts:tree:${n}`, `Terrain/Resources/Wood/Trees/Tree${n}.png`, 192, 192, 8)),
  ...[1, 2, 3, 4].map((n) => sheet(`ts:bush:${n}`, `Terrain/Decorations/Bushes/Bushe${n}.png`, 128, 128, 8)),
  ...[1, 2, 3, 4].map((n) =>
    sheet(`ts:waterrock:${n}`, `Terrain/Decorations/Rocks in the Water/Water Rocks_0${n}.png`, 64, 64, 16),
  ),
  sheet('ts:goldglow', 'Terrain/Resources/Gold/Gold Resource/Gold_Resource_Highlight.png', 128, 128, 6),
  sheet('ts:sheep:idle', 'Terrain/Resources/Meat/Sheep/Sheep_Idle.png', 128, 128, 6),
  sheet('ts:sheep:move', 'Terrain/Resources/Meat/Sheep/Sheep_Move.png', 128, 128, 4),
  sheet('ts:sheep:graze', 'Terrain/Resources/Meat/Sheep/Sheep_Grass.png', 128, 128, 12),
  sheet('ts:goldstone:4:hl', 'Terrain/Resources/Gold/Gold Stones/Gold Stone 4_Highlight.png', 128, 128, 6, 8),
];

/** Single images (not sheets). */
export const TERRAIN_IMAGES: readonly { key: string; file: string }[] = [
  { key: T_WATER, file: 'Terrain/Tileset/Water Background color.png' },
  { key: T_SHADOW, file: 'Terrain/Tileset/Shadow.png' },
  ...[1, 2, 3, 4].map((n) => ({ key: `ts:stump:${n}`, file: `Terrain/Resources/Wood/Trees/Stump ${n}.png` })),
  ...[1, 2, 3, 4].map((n) => ({ key: `ts:rock:${n}`, file: `Terrain/Decorations/Rocks/Rock${n}.png` })),
  ...[1, 2, 3, 4, 5, 6].map((n) => ({
    key: `ts:goldstone:${n}`,
    file: `Terrain/Resources/Gold/Gold Stones/Gold Stone ${n}.png`,
  })),
  { key: 'ts:gold', file: 'Terrain/Resources/Gold/Gold Resource/Gold_Resource.png' },
  { key: 'ts:meat', file: 'Terrain/Resources/Meat/Meat Resource/Meat Resource.png' },
  { key: 'ts:woodpile', file: 'Terrain/Resources/Wood/Wood Resource/Wood Resource.png' },
  ...[1, 2, 3, 4].map((n) => ({ key: `ts:tool:${n}`, file: `Terrain/Resources/Tools/Tool_0${n}.png` })),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
    key: `ts:cloud:${n}`,
    file: `Terrain/Decorations/Clouds/Clouds_0${n}.png`, // 576×256
  })),
];

// ---------------------------------------------------------------- fx

/** One-shot (or looping fire) particle sheets. Texture key = animation key = `ts:fx:<name>`. */
export const FX_SHEETS = [
  { name: 'dust1', file: 'Dust_01', size: 64, frames: 8, loop: false },
  { name: 'dust2', file: 'Dust_02', size: 64, frames: 10, loop: false },
  { name: 'explosion1', file: 'Explosion_01', size: 192, frames: 8, loop: false },
  { name: 'explosion2', file: 'Explosion_02', size: 192, frames: 10, loop: false },
  { name: 'fire1', file: 'Fire_01', size: 64, frames: 8, loop: true },
  { name: 'fire2', file: 'Fire_02', size: 64, frames: 10, loop: true },
  { name: 'fire3', file: 'Fire_03', size: 64, frames: 12, loop: true },
  { name: 'splash', file: 'Water Splash', size: 192, frames: 9, loop: false },
] as const;
export type TsFx = (typeof FX_SHEETS)[number]['name'];
export const fxKey = (n: TsFx): string => `ts:fx:${n}`;

// ---------------------------------------------------------------- ui

/** Painted icons (tools/art/build_icons.py) in `public/assets/ui/painted/icons/`. */
const PAINTED_ICONS = '../ui/painted/icons';

/** Painted bottom-bar tab icons. */
export const NAV_ICONS = {
  map: 'paint:nav:map',
  armies: 'paint:nav:armies',
  diwan: 'paint:nav:diwan',
  news: 'paint:nav:news',
  more: 'paint:nav:more',
} as const;

const UI = 'UI Elements/UI Elements';
/** Raw UI textures: only the ones the game draws, because every canvas holds its own copy. Nine-patch frames are cut from these by `ui/kit/theme.ts`. */
/** Painted UI kit sheets (tools/art/build_ui.py), same nine-patch cells as the pack sheets they replace. */
export const ARABIAN_UI = '../ui/painted';
const UI_IMAGES: readonly { key: string; file: string }[] = [
  { key: 'ts:ui:paper', file: `${ARABIAN_UI}/RegularPaper.png` },
  { key: 'ts:ui:paper2', file: `${ARABIAN_UI}/SpecialPaper.png` },
  { key: 'ts:ui:banner', file: `${ARABIAN_UI}/Banner.png` },
  { key: 'ts:ui:table', file: `${ARABIAN_UI}/WoodTable.png` },
  { key: 'ts:ui:ribbons', file: `${ARABIAN_UI}/BigRibbons.png` },
  { key: 'ts:ui:barBase', file: `${ARABIAN_UI}/BigBar_Base.png` },
  { key: 'ts:ui:barFill', file: `${ARABIAN_UI}/BigBar_Fill.png` },
  { key: 'ts:ui:btnBlue', file: `${ARABIAN_UI}/BigBlueButton_Regular.png` },
  { key: 'ts:ui:btnBluePressed', file: `${ARABIAN_UI}/BigBlueButton_Pressed.png` },
  { key: 'ts:ui:btnRed', file: `${ARABIAN_UI}/BigRedButton_Regular.png` },
  { key: 'ts:ui:btnRedPressed', file: `${ARABIAN_UI}/BigRedButton_Pressed.png` },
  { key: 'ts:ui:sqBlue', file: `${UI}/Buttons/SmallBlueSquareButton_Regular.png` },
  { key: 'ts:ui:sqBluePressed', file: `${UI}/Buttons/SmallBlueSquareButton_Pressed.png` },
  { key: 'ts:ui:sqRed', file: `${UI}/Buttons/SmallRedSquareButton_Regular.png` },
  { key: 'ts:ui:sqRedPressed', file: `${UI}/Buttons/SmallRedSquareButton_Pressed.png` },
  { key: 'ts:ui:roundBlue', file: `${ARABIAN_UI}/SmallBlueRoundButton_Regular.png` },
  { key: 'ts:ui:roundBluePressed', file: `${ARABIAN_UI}/SmallBlueRoundButton_Pressed.png` },
  { key: 'ts:ui:roundRed', file: `${ARABIAN_UI}/SmallRedRoundButton_Regular.png` },
  { key: 'ts:ui:roundRedPressed', file: `${ARABIAN_UI}/SmallRedRoundButton_Pressed.png` },
  ...Array.from({ length: 12 }, (_, i) => ({
    key: iconKey(i + 1),
    file:
      i < 10
        ? `${PAINTED_ICONS}/Icon_${String(i + 1).padStart(2, '0')}.png`
        : `${UI}/Icons/Icon_${String(i + 1).padStart(2, '0')}.png`,
  })),
  ...Object.entries(NAV_ICONS).map(([id, key]) => ({ key, file: `${PAINTED_ICONS}/nav-${id}.png` })),
  { key: 'paint:res:stone', file: `${PAINTED_ICONS}/res-stone.png` },
  { key: 'paint:res:iron', file: `${PAINTED_ICONS}/res-iron.png` },
  { key: 'paint:res:horses', file: `${PAINTED_ICONS}/res-horses.png` },
];

/** The 64×64 icons, numbered 1–12 as in the pack's file names (1–10 are painted replacements). */
export function iconKey(n: number): string {
  return `ts:ui:icon${n}`;
}

/** Named icons (by looking at the sheet). Others: 7 play, 8 back arrow, 9 cross, 10 gear, 11 and 12 spiral and wave marks. */
export const ICON = {
  hammer: 1,
  wood: 2,
  gold: 3,
  meat: 4,
  sword: 5,
  shield: 6,
  play: 7,
  back: 8,
  close: 9,
  gear: 10,
} as const;

export const RESOURCE_ICONS = {
  food: iconKey(ICON.meat),
  wood: iconKey(ICON.wood),
  gold: iconKey(ICON.gold),
  stone: 'paint:res:stone',
  iron: 'paint:res:iron',
  horses: 'paint:res:horses',
} as const;

// ---------------------------------------------------------------- loader

export type TsGroup = 'ui' | 'units' | 'buildings' | 'terrain' | 'fx';
export const ALL_GROUPS: readonly TsGroup[] = ['ui', 'units', 'buildings', 'terrain', 'fx'];
export type LoadOptions = {
  groups?: readonly TsGroup[];
  factions?: readonly Faction[];
  /** Only these units (default all). The map needs just the warrior, which saves hundreds of requests. */
  units?: readonly TsUnit[];
  /** Only these animations of each unit (default all), e.g. ['idle'] for a card icon. */
  anims?: readonly string[];
  /** Only these buildings (default all). */
  buildings?: readonly TsBuilding[];
  /** Load archer arrows when loading `units` (default true). */
  arrows?: boolean;
  /** Only these particle FX sheets (default all). */
  fx?: readonly TsFx[];
  /** Only these ground tilesets, 1–5 (default all). */
  tilesets?: readonly number[];
  /** Load only these terrain textures when the scene just needs a few icons. */
  terrainKeys?: readonly string[];
};

export const TS_BASE = '/assets/ts/';
/** A pack file, or its painted replacement when one exists (docs/decisions.md 2026-12-20). */
const url = (path: string): string => encodeURI(PAINTED_FILES.has(path) ? `../painted/${path}` : path);

/** Queue the pack's files on the scene loader. Call inside `preload()`. */
export function loadTsAssets(scene: Phaser.Scene, opts: LoadOptions = {}): void {
  const groups = opts.groups ?? ALL_GROUPS;
  const factions = opts.factions ?? FACTIONS;
  const load = scene.load;
  load.setPath(TS_BASE);
  const sheetOnce = (key: string, file: string, fw: number, fh: number) => {
    if (!scene.textures.exists(key)) load.spritesheet(key, url(file), { frameWidth: fw, frameHeight: fh });
  };
  const imageOnce = (key: string, file: string) => {
    if (!scene.textures.exists(key)) load.image(key, url(file));
  };

  if (groups.includes('ui')) for (const i of UI_IMAGES) imageOnce(i.key, i.file);
  if (groups.includes('units')) {
    for (const f of factions) {
      for (const u of opts.units ?? TS_UNITS) {
        const def: UnitDef = UNIT_DEFS[u];
        for (const [anim, a] of Object.entries(def.anims)) {
          if (opts.anims && !opts.anims.includes(anim)) continue;
          sheetOnce(
            unitTexture(f, u, anim as never),
            `Units/${cap(f)} Units/${def.folder}/${a.file}.png`,
            def.frame,
            def.frame,
          );
        }
      }
      if (opts.arrows ?? true) {
        imageOnce(arrowTexture(f), `Units/${cap(f)} Units/Archer/Arrow.png`);
      }
    }
  }
  if (groups.includes('buildings')) {
    for (const f of factions) {
      for (const b of opts.buildings ?? TS_BUILDINGS) {
        imageOnce(buildingTexture(f, b), `Buildings/${cap(f)} Buildings/${BUILDING_SIZE[b].file}.png`);
      }
    }
  }
  if (groups.includes('terrain')) {
    // Ground tilesets: all of them for a full load, or just the listed ones (also beside `terrainKeys`).
    if (!opts.terrainKeys || opts.tilesets)
      for (let n = 1; n <= TILESET_COUNT; n++) {
        if (opts.tilesets && !opts.tilesets.includes(n)) continue;
        sheetOnce(tilesetTexture(n as 1), `Terrain/Tileset/Tilemap_color${n}.png`, TILE, TILE);
      }
    for (const t of TERRAIN_IMAGES)
      if (!opts.terrainKeys || opts.terrainKeys.includes(t.key)) imageOnce(t.key, t.file);
    for (const s of TERRAIN_SHEETS)
      if (!opts.terrainKeys || opts.terrainKeys.includes(s.key)) sheetOnce(s.key, s.file, s.fw, s.fh);
  }
  if (groups.includes('fx')) {
    for (const x of FX_SHEETS) {
      if (opts.fx && !opts.fx.includes(x.name)) continue;
      sheetOnce(fxKey(x.name), `Particle FX/${x.file}.png`, x.size, x.size);
    }
  }
}

// ---------------------------------------------------------------- animations

function makeAnim(scene: Phaser.Scene, key: string, frames: number, loop: boolean, fps = TS_FPS): void {
  if (scene.anims.exists(key) || !scene.textures.exists(key)) return;
  scene.anims.create({
    key,
    frames: scene.anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }),
    frameRate: fps,
    repeat: loop ? -1 : 0,
  });
}

/** Create an animation for every loaded sheet (key = texture key). Safe to call many times. */
export function registerTsAnimations(scene: Phaser.Scene): void {
  for (const f of FACTIONS) {
    for (const u of TS_UNITS) {
      for (const [anim, a] of Object.entries(UNIT_DEFS[u].anims) as [string, SheetDef][]) {
        makeAnim(scene, unitTexture(f, u, anim as never), a.frames, a.loop, a.fps);
      }
    }
  }
  for (const s of TERRAIN_SHEETS) makeAnim(scene, s.key, s.frames, true, s.fps);
  for (const x of FX_SHEETS) makeAnim(scene, fxKey(x.name), x.frames, x.loop);
}

/**
 * Phaser game-config fragment for the game's canvases. Since the painted style (docs/decisions.md 2026-12-20) all
 * art is painted, so textures are filtered smoothly; the name is kept so every canvas still shares one setting.
 */
export const PIXEL_ART_CONFIG = {
  pixelArt: false,
  roundPixels: false,
  antialias: true,
  stencil: false,
} as const;

/** Every unit animation key for a faction, in a stable order (used by the kit demo and tests). */
export function allUnitAnimKeys(f: Faction): string[] {
  return TS_UNITS.flatMap((u) => Object.keys(UNIT_DEFS[u].anims).map((a) => unitTexture(f, u, a as never)));
}

// ---------------------------------------------------------------- sound effects

/** CC0 Kenney sounds in `public/assets/sfx/<name>.ogg` (sources in docs/m4-assets.md). Key = `sfx:<name>`. */
export const SFX = [
  'tap',
  'confirm',
  'error',
  'back',
  'open',
  'close',
  'page',
  'coin',
  'buildStart',
  'buildDone',
  'train',
  'march',
  'arrival',
  'step',
  'draw',
  'slash',
  'hit',
  'hitHeavy',
  'win',
  'lose',
  // Battle effects (tools/audio/build_battle_sfx.py).
  'arrows',
  'arrowsHit',
  'aimed',
  'mirror',
  'potThrow',
  'potSmash',
  'burst',
  'charge',
  'brace',
  'breach',
  'heal',
  'shieldWall',
  'fireTrap',
  'sandPit',
  'stakes',
  'storm',
  'horn',
  'clash',
] as const;
export type SfxName = (typeof SFX)[number];
export const sfxKey = (n: SfxName): string => `sfx:${n}`;

/** Queue every sound effect on the scene loader (about 160 KB). Call inside `preload()`. */
export function loadSfx(scene: Phaser.Scene): void {
  scene.load.setPath('/assets/sfx/');
  for (const n of SFX) if (!scene.cache.audio.exists(sfxKey(n))) scene.load.audio(sfxKey(n), `${n}.ogg`);
}
