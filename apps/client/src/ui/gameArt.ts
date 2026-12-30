/**
 * The shared art loader: UI kit, map decorations, map workers, small effects and sounds.
 * All of it is our own painted art in `public/assets/painted/` and `public/assets/ui/painted/` (made by `tools/art`).
 *
 * Use:
 *   preload():  loadGameArt(this, { groups: ['ui'] })
 *   create():   registerGameAnimations(this)             // once per game; safe to call again
 *
 * Texture keys are plain strings; an animation has the same key as its sheet.
 */
import type Phaser from 'phaser';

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
 * Only four colours come ready-made, so with more than four kingdoms colours repeat
 * (index % 4); screens must also show the owner's name, never colour alone.
 */
export function factionForKingdom(index: number | null | undefined): Faction {
  if (index === null || index === undefined || index < 0) return 'black';
  return PLAYER_FACTIONS[index % PLAYER_FACTIONS.length] ?? 'blue';
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- map workers

const WORKER_FRAME = 192;
/** The worker who walks and builds on the map: idle, run, hammer. */
export const WORKER_ANIMS = {
  idle: { file: 'Pawn_Idle', frames: 8 },
  run: { file: 'Pawn_Run', frames: 6 },
  hammer: { file: 'Pawn_Interact Hammer', frames: 3 },
} as const;
export type WorkerAnim = keyof typeof WORKER_ANIMS;
const WORKER_ANIM_IDS = Object.keys(WORKER_ANIMS) as WorkerAnim[];

export const ART_FPS = 10;

/** Texture key and animation key are the same string. */
export const workerTexture = (f: Faction, anim: WorkerAnim): string => `ts:worker:${f}:${anim}`;

// ---------------------------------------------------------------- terrain

export const T_WATER = 'ts:water'; // 64×64 tile of flat sea colour
export const T_SHADOW = 'ts:shadow'; // 192×192 soft shadow, scaled under things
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
  { key: T_WATER, file: 'fx/water.webp' },
  { key: T_SHADOW, file: 'fx/shadow.webp' },
  ...[1, 2, 3, 4].map((n) => ({ key: `ts:rock:${n}`, file: `Terrain/Decorations/Rocks/Rock${n}.png` })),
  ...[1, 2, 3, 4, 5, 6].map((n) => ({
    key: `ts:goldstone:${n}`,
    file: `Terrain/Resources/Gold/Gold Stones/Gold Stone ${n}.png`,
  })),
  ...[1, 4].map((n) => ({ key: `ts:tool:${n}`, file: `Terrain/Resources/Tools/Tool_0${n}.png` })),
  ...[1, 2, 3, 5].map((n) => ({
    key: `ts:cloud:${n}`,
    file: `Terrain/Decorations/Clouds/Clouds_0${n}.png`, // 576×256
  })),
];

// ---------------------------------------------------------------- fx

/** One-shot dust and looping fire, 64 px frames (tools/art/build_map_fx.py). Texture key = animation key = `ts:fx:<name>`. */
export const FX_SHEETS = [
  { name: 'dust1', frames: 8, loop: false },
  { name: 'dust2', frames: 10, loop: false },
  { name: 'fire1', frames: 8, loop: true },
  { name: 'fire2', frames: 10, loop: true },
  { name: 'fire3', frames: 12, loop: true },
] as const;
const FX_FRAME = 64;
export type MapFx = (typeof FX_SHEETS)[number]['name'];
export const fxKey = (n: MapFx): string => `ts:fx:${n}`;

// ---------------------------------------------------------------- ui

/** Painted UI kit sheets (tools/art/build_ui.py), under `ART_BASE`. */
export const UI_ART = '../ui/painted';
/** Painted icons (tools/art/build_icons.py). */
const ICON_ART = `${UI_ART}/icons`;

/** Painted bottom-bar tab icons. */
export const NAV_ICONS = {
  map: 'paint:nav:map',
  armies: 'paint:nav:armies',
  diwan: 'paint:nav:diwan',
  news: 'paint:nav:news',
  more: 'paint:nav:more',
} as const;

/** Raw UI textures: only the ones the game draws, because every canvas holds its own copy. Nine-patch frames are cut from these by `ui/kit/theme.ts`. */
const UI_IMAGES: readonly { key: string; file: string }[] = [
  { key: 'ts:ui:paper', file: `${UI_ART}/RegularPaper.png` },
  { key: 'ts:ui:paper2', file: `${UI_ART}/SpecialPaper.png` },
  { key: 'ts:ui:banner', file: `${UI_ART}/Banner.png` },
  { key: 'ts:ui:table', file: `${UI_ART}/WoodTable.png` },
  { key: 'ts:ui:ribbons', file: `${UI_ART}/BigRibbons.png` },
  { key: 'ts:ui:barBase', file: `${UI_ART}/BigBar_Base.png` },
  { key: 'ts:ui:barFill', file: `${UI_ART}/BigBar_Fill.png` },
  { key: 'ts:ui:btnBlue', file: `${UI_ART}/BigBlueButton_Regular.png` },
  { key: 'ts:ui:btnBluePressed', file: `${UI_ART}/BigBlueButton_Pressed.png` },
  { key: 'ts:ui:btnRed', file: `${UI_ART}/BigRedButton_Regular.png` },
  { key: 'ts:ui:btnRedPressed', file: `${UI_ART}/BigRedButton_Pressed.png` },
  { key: 'ts:ui:roundBlue', file: `${UI_ART}/SmallBlueRoundButton_Regular.png` },
  { key: 'ts:ui:roundBluePressed', file: `${UI_ART}/SmallBlueRoundButton_Pressed.png` },
  { key: 'ts:ui:roundRed', file: `${UI_ART}/SmallRedRoundButton_Regular.png` },
  { key: 'ts:ui:roundRedPressed', file: `${UI_ART}/SmallRedRoundButton_Pressed.png` },
  ...Array.from({ length: 10 }, (_, i) => ({
    key: iconKey(i + 1),
    file: `${ICON_ART}/Icon_${String(i + 1).padStart(2, '0')}.png`,
  })),
  ...Object.entries(NAV_ICONS).map(([id, key]) => ({ key, file: `${ICON_ART}/nav-${id}.png` })),
  { key: 'paint:res:stone', file: `${ICON_ART}/res-stone.png` },
  { key: 'paint:res:iron', file: `${ICON_ART}/res-iron.png` },
  { key: 'paint:res:horses', file: `${ICON_ART}/res-horses.png` },
];

/** The 64×64 icons, numbered 1–10 (names in `ICON`). */
export function iconKey(n: number): string {
  return `ts:ui:icon${n}`;
}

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

export type ArtGroup = 'ui' | 'workers' | 'terrain' | 'fx';
export const ALL_GROUPS: readonly ArtGroup[] = ['ui', 'workers', 'terrain', 'fx'];
export type LoadOptions = {
  groups?: readonly ArtGroup[];
  /** Colours of the workers to load. */
  factions?: readonly Faction[];
  /** Load only these terrain textures when the scene just needs a few icons. */
  terrainKeys?: readonly string[];
};

export const ART_BASE = '/assets/painted/';

/** Queue the shared art on the scene loader. Call inside `preload()`. */
export function loadGameArt(scene: Phaser.Scene, opts: LoadOptions = {}): void {
  const groups = opts.groups ?? ALL_GROUPS;
  const load = scene.load;
  load.setPath(ART_BASE);
  const sheetOnce = (key: string, file: string, fw: number, fh: number) => {
    if (!scene.textures.exists(key))
      load.spritesheet(key, encodeURI(file), { frameWidth: fw, frameHeight: fh });
  };
  const imageOnce = (key: string, file: string) => {
    if (!scene.textures.exists(key)) load.image(key, encodeURI(file));
  };

  if (groups.includes('ui')) for (const i of UI_IMAGES) imageOnce(i.key, i.file);
  if (groups.includes('workers')) {
    for (const f of opts.factions ?? FACTIONS)
      for (const a of WORKER_ANIM_IDS)
        sheetOnce(
          workerTexture(f, a),
          `Units/${cap(f)} Units/Pawn/${WORKER_ANIMS[a].file}.png`,
          WORKER_FRAME,
          WORKER_FRAME,
        );
  }
  if (groups.includes('terrain')) {
    for (const t of TERRAIN_IMAGES)
      if (!opts.terrainKeys || opts.terrainKeys.includes(t.key)) imageOnce(t.key, t.file);
    for (const s of TERRAIN_SHEETS)
      if (!opts.terrainKeys || opts.terrainKeys.includes(s.key)) sheetOnce(s.key, s.file, s.fw, s.fh);
  }
  if (groups.includes('fx'))
    for (const x of FX_SHEETS) sheetOnce(fxKey(x.name), `fx/${x.name}.webp`, FX_FRAME, FX_FRAME);
}

// ---------------------------------------------------------------- animations

function makeAnim(scene: Phaser.Scene, key: string, frames: number, loop: boolean, fps = ART_FPS): void {
  if (scene.anims.exists(key) || !scene.textures.exists(key)) return;
  scene.anims.create({
    key,
    frames: scene.anims.generateFrameNumbers(key, { start: 0, end: frames - 1 }),
    frameRate: fps,
    repeat: loop ? -1 : 0,
  });
}

/** Create an animation for every loaded sheet (key = texture key). Safe to call many times. */
export function registerGameAnimations(scene: Phaser.Scene): void {
  for (const f of FACTIONS)
    for (const a of WORKER_ANIM_IDS) makeAnim(scene, workerTexture(f, a), WORKER_ANIMS[a].frames, true);
  for (const s of TERRAIN_SHEETS) makeAnim(scene, s.key, s.frames, true, s.fps);
  for (const x of FX_SHEETS) makeAnim(scene, fxKey(x.name), x.frames, x.loop);
}

/** Phaser game-config fragment every canvas shares: painted art, filtered smoothly. */
export const PAINTED_ART_CONFIG = {
  pixelArt: false,
  roundPixels: false,
  antialias: true,
  stencil: false,
} as const;

// ---------------------------------------------------------------- sound effects

/** CC0 Kenney sounds in `public/assets/sfx/<name>.ogg` (sources in docs/assets.md). Key = `sfx:<name>`. */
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
