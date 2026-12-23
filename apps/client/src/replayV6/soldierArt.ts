/**
 * The painted soldiers of the battle field: five drawn directions (the other three are mirrored) and smooth clips.
 * Built by `tools/art/build_soldiers.py` into `/assets/v6/soldiers/<name>.webp`; `soldierCell` finds a drawing in it.
 */
import type Phaser from 'phaser';
import { BATTLE_SIM_RANKS, type CombatRanksFrame } from '@mamalik/shared';
import { recolorTealToRed } from '../formation/characterArt.ts';

export type SoldierDir = 'n' | 'ne' | 'e' | 'se' | 's';
export type SoldierClip = 'idle' | 'walk' | 'attack' | 'hit' | 'fall';

/** Drawings per clip; `COUNT` in `tools/art/build_soldiers.py` must match. */
export const SOLDIER_FRAMES: Readonly<Record<SoldierClip, number>> = {
  idle: 8,
  walk: 12,
  attack: 10,
  hit: 5,
  fall: 8,
};

const SECTORS: readonly (readonly [SoldierDir, boolean])[] = [
  ['n', false],
  ['ne', false],
  ['e', false],
  ['se', false],
  ['s', false],
  ['se', true],
  ['e', true],
  ['ne', true],
];

/** The drawing for a heading in degrees (0 = up the field, clockwise), and whether to mirror it. */
export function facingOf(deg: number): { dir: SoldierDir; flip: boolean } {
  const [dir, flip] = SECTORS[((Math.round(deg / 45) % 8) + 8) % 8] as (typeof SECTORS)[number];
  return { dir, flip };
}

/** Milliseconds of one full loop. */
const LOOP_MS = { idle: 1500, walk: 720, gallop: 460 } as const;

/** Which drawing of a clip to show. `offset` (0..1) sets neighbours a little apart so a rank is not one machine. */
export function soldierFrame(
  clip: SoldierClip,
  count: number,
  at: { timeMs: number; phase: number; offset: number; gallop: boolean },
): number {
  if (clip === 'idle' || clip === 'walk') {
    const loop = clip === 'idle' ? LOOP_MS.idle : at.gallop ? LOOP_MS.gallop : LOOP_MS.walk;
    const t = at.timeMs / loop + at.offset;
    return Math.min(count - 1, Math.floor((t - Math.floor(t)) * count));
  }
  return Math.min(count - 1, Math.max(0, Math.floor(at.phase * count)));
}

const DIR_ORDER: readonly SoldierDir[] = ['n', 'ne', 'e', 'se', 's'];
const CLIP_ORDER: readonly SoldierClip[] = ['idle', 'walk', 'attack', 'hit', 'fall'];
const PER_DIR = CLIP_ORDER.reduce((n, c) => n + SOLDIER_FRAMES[c], 0);
const COLS = 16;
const CELL = 64;
const ROWS = Math.ceil((PER_DIR * DIR_ORDER.length) / COLS);

/** Place of a drawing in the sheet, counted in cells. */
export function soldierCell(dir: SoldierDir, clip: SoldierClip, n: number): { col: number; row: number } {
  let i = DIR_ORDER.indexOf(dir) * PER_DIR + n;
  for (const c of CLIP_ORDER) {
    if (c === clip) break;
    i += SOLDIER_FRAMES[c];
  }
  return { col: i % COLS, row: Math.floor(i / COLS) };
}

const soldierKey = (name: string): string => `soldier-${name}`;

/** Sheets at the size they are shown, kept for the next battle: the painted file is resized only once. */
interface SoldierSheet {
  readonly cell: number;
  readonly mine: HTMLCanvasElement;
  readonly enemy: HTMLCanvasElement;
}
const sheets = new Map<string, SoldierSheet>();

export function preloadSoldiers(scene: Phaser.Scene, names: readonly string[]): void {
  for (const name of names) {
    const key = soldierKey(name);
    if (!sheets.has(name) && !scene.textures.exists(key))
      scene.load.image(key, `/assets/v6/soldiers/${name}.webp`);
  }
}

/** The two small copies of a painted sheet: own colours, and the team cloth in red for the enemy. */
function shrink(image: HTMLImageElement, cell: number): SoldierSheet {
  const make = (red: boolean): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = COLS * cell;
    canvas.height = ROWS * cell;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return canvas;
    ctx.imageSmoothingQuality = 'high';
    // Cell by cell, so a neighbour's paint never bleeds over the edge.
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        ctx.drawImage(image, c * CELL, r * CELL, CELL, CELL, c * cell, r * cell, cell, cell);
    if (red) {
      const px = ctx.getImageData(0, 0, canvas.width, canvas.height);
      recolorTealToRed(px.data);
      ctx.putImageData(px, 0, 0);
    }
    return canvas;
  };
  return { cell, mine: make(false), enemy: make(true) };
}

export interface FieldSoldier {
  readonly name: string;
  readonly mine: boolean;
  readonly x: number;
  readonly y: number;
  /** Side of the drawing's square cell on the 400-wide field. */
  readonly size: number;
  readonly angle: number;
  readonly clip: SoldierClip;
  readonly frame: number;
  readonly alpha: number;
  /** Colour of the ring under the feet; none for the fallen. */
  readonly ring?: number;
}

/** Where the feet are inside a cell. */
export const FEET = 0.906;
const RING_KEY = 'soldier-ring';

const { width: FIELD_W, height: FIELD_H } = BATTLE_SIM_RANKS;
const GROUND_KEY = 'soldier-ground';

/**
 * A canvas over the whole field, at twice its size. Phaser's own `createCanvas` asks for one kept in main
 * memory, and copying that to the graphics card every frame costs more than drawing the whole battle.
 */
export function createFieldCanvas(scene: Phaser.Scene, key: string): Phaser.Textures.CanvasTexture | null {
  if (scene.textures.exists(key)) scene.textures.remove(key);
  const canvas = document.createElement('canvas');
  canvas.width = FIELD_W * 2;
  canvas.height = FIELD_H * 2;
  canvas.getContext('2d')?.scale(2, 2);
  return scene.textures.addCanvas(key, canvas);
}

/**
 * The soldiers on the field, drawn by the engine on the graphics card between two canvases: `ground` for what
 * lies under their feet, and the scene's own for badges and effects. Each frame: `clear`, draw on `ground`, `add` every
 * soldier, then `flush`, which sorts them so a nearer man stands in front.
 */
export class SoldierLayer {
  readonly ground: CanvasRenderingContext2D;
  private readonly groundTex: Phaser.Textures.CanvasTexture;
  private readonly groundImg: Phaser.GameObjects.Image;
  private readonly rings: Phaser.GameObjects.Container;
  private readonly men: Phaser.GameObjects.Container;
  private list: FieldSoldier[] = [];

  /** `rect` is where the 400-wide field sits on the scene; `dpr` is the camera zoom. */
  constructor(
    private readonly scene: Phaser.Scene,
    private readonly rect: { readonly x: number; readonly y: number; readonly scale: number },
    private readonly dpr: number,
    depth: number,
  ) {
    if (!scene.textures.exists(RING_KEY)) {
      const ring = scene.textures.createCanvas(RING_KEY, 40, 20);
      const c = ring?.getContext();
      if (ring && c) {
        c.fillStyle = '#ffffff';
        c.beginPath();
        c.ellipse(20, 10, 19, 9, 0, 0, Math.PI * 2);
        c.fill();
        ring.refresh();
      }
    }
    const tex = createFieldCanvas(scene, GROUND_KEY);
    if (!tex) throw new Error('no canvas for the battle ground');
    this.groundTex = tex;
    this.ground = tex.getContext();
    this.groundImg = scene.add
      .image(rect.x, rect.y, GROUND_KEY)
      .setOrigin(0, 0)
      .setDisplaySize(FIELD_W * rect.scale, FIELD_H * rect.scale)
      .setDepth(depth);
    this.rings = scene.add.container(rect.x, rect.y).setScale(rect.scale).setDepth(depth);
    this.men = scene.add.container(rect.x, rect.y).setScale(rect.scale).setDepth(depth);
  }

  get objects(): readonly Phaser.GameObjects.GameObject[] {
    return [this.groundImg, this.rings, this.men];
  }

  clear(): void {
    this.ground.clearRect(0, 0, FIELD_W, FIELD_H);
  }

  add(soldier: FieldSoldier): void {
    this.list.push(soldier);
  }

  flush(): void {
    this.groundTex.refresh();
    const list = this.list.sort((a, b) => a.y - b.y || a.x - b.x);
    this.list = [];
    let rings = 0;
    for (let i = 0; i < list.length; i++) {
      const m = list[i] as FieldSoldier;
      if (m.ring !== undefined) {
        this.item(this.rings, rings++)
          .setTexture(RING_KEY)
          .setPosition(m.x, m.y + 3)
          .setDisplaySize(9, 4.2)
          .setTint(m.ring)
          .setAlpha(m.alpha);
      }
      const key = this.texture(m);
      const man = this.item(this.men, i);
      if (!key) {
        man.setVisible(false);
        continue;
      }
      const { dir, flip } = facingOf(m.angle);
      const { col, row } = soldierCell(dir, m.clip, m.frame);
      man
        .setTexture(key, row * COLS + col)
        .setOrigin(0.5, FEET)
        .setPosition(m.x, m.y + 3)
        .setDisplaySize(m.size, m.size)
        .setFlipX(flip)
        .setAlpha(m.alpha);
    }
    this.hideFrom(this.rings, rings);
    this.hideFrom(this.men, list.length);
  }

  private item(box: Phaser.GameObjects.Container, i: number): Phaser.GameObjects.Image {
    const had = box.list[i] as Phaser.GameObjects.Image | undefined;
    if (had) return had.setVisible(true);
    const made = this.scene.make.image({}, false).setTexture(RING_KEY);
    box.add(made);
    return made;
  }

  private hideFrom(box: Phaser.GameObjects.Container, from: number): void {
    for (let i = from; i < box.list.length; i++) (box.list[i] as Phaser.GameObjects.Image).setVisible(false);
  }

  /** The texture of this soldier at screen size; made on first use, after which the large painted file is dropped. */
  private texture(m: FieldSoldier): string | undefined {
    const { textures } = this.scene;
    const key = `${soldierKey(m.name)}-${m.mine ? 'mine' : 'enemy'}`;
    if (textures.exists(key)) return key;
    let sheet = sheets.get(m.name);
    if (!sheet) {
      const big = soldierKey(m.name);
      if (!textures.exists(big)) return undefined;
      const cell = Math.min(CELL, Math.ceil(m.size * this.rect.scale * this.dpr));
      sheet = shrink(textures.get(big).getSourceImage() as HTMLImageElement, cell);
      sheets.set(m.name, sheet);
      textures.remove(big);
    }
    const tex = textures.addCanvas(key, m.mine ? sheet.mine : sheet.enemy);
    if (!tex) return undefined;
    for (let r = 0; r < ROWS; r++)
      for (let c = 0; c < COLS; c++)
        tex.add(r * COLS + c, 0, c * sheet.cell, r * sheet.cell, sheet.cell, sheet.cell);
    return key;
  }
}

/** How long a fallen soldier stays on the field: the fall itself, then a fade. */
export const FALL_MS = 1500;
const FALL_PER_FRAME = 4;
const FALL_MAX = 48;

export interface FallenSoldier {
  readonly squad: number;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  /** 0 = just hit, 1 = gone. */
  readonly age: number;
}

/**
 * The soldiers lost in the last `FALL_MS`, read from the log alone, so jumping back and forth in a replay always
 * shows the same picture. `at` is the index of the current frame.
 */
export function fallenSoldiers(
  frames: readonly CombatRanksFrame[],
  at: number,
  tick: number,
  tickMs: number,
): FallenSoldier[] {
  const out: FallenSoldier[] = [];
  for (let k = at; k > 0 && out.length < FALL_MAX; k--) {
    const now = frames[k] as CombatRanksFrame;
    const age = ((tick - now.tick) * tickMs) / FALL_MS;
    if (age >= 1) break;
    const before = frames[k - 1] as CombatRanksFrame;
    for (let i = 0; i < now.squads.length; i++) {
      const a = before.squads[i];
      const b = now.squads[i];
      if (!a || !b) continue;
      const lost = Math.min(FALL_PER_FRAME, a[2] - b[2]);
      for (let m = 0; m < lost; m++) {
        // A fixed scatter over the front of the squad: no two of one volley land on the same spot.
        const u = ((k * 7 + i * 13 + m * 5) % 11) / 10 - 0.5;
        const v = ((k * 3 + i * 5 + m * 7) % 7) / 6;
        const rad = (a[4] * Math.PI) / 180;
        const side = u * Math.max(12, (a[2] / Math.max(1, a[3])) * 8);
        const ahead = v * Math.max(4, a[3] * 5);
        out.push({
          squad: i,
          x: a[0] + side * Math.cos(rad) + ahead * Math.sin(rad),
          y: a[1] + side * Math.sin(rad) - ahead * Math.cos(rad),
          angle: a[4],
          age,
        });
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ replay copies */

/** Frame number of a drawing in the textures made by `soldierTexture` (and by `SoldierLayer`). */
export function soldierFrameId(dir: SoldierDir, clip: SoldierClip, n: number): number {
  const { col, row } = soldierCell(dir, clip, n);
  return row * COLS + col;
}

/** Full-size sheets with the team ring under the feet: the replay zooms in, and needs one image per soldier. */
const ringed = new Map<string, HTMLCanvasElement>();
const ringedKey = (name: string, mine: boolean): string => `replay-soldier-${name}-${mine ? 'a' : 'd'}`;

export function preloadReplaySoldiers(
  scene: Phaser.Scene,
  squads: readonly { readonly name: string; readonly mine: boolean }[],
): void {
  for (const { name, mine } of squads) {
    const key = soldierKey(name);
    if (!ringed.has(ringedKey(name, mine)) && !scene.textures.exists(key))
      scene.load.image(key, `/assets/v6/soldiers/${name}.webp`);
  }
}

/** One soldier's texture for one side, framed by `soldierFrameId`; undefined until its file has loaded. */
export function soldierTexture(scene: Phaser.Scene, name: string, mine: boolean): string | undefined {
  const { textures } = scene;
  const key = ringedKey(name, mine);
  if (textures.exists(key)) return key;
  let canvas = ringed.get(key);
  if (!canvas) {
    const big = soldierKey(name);
    if (!textures.exists(big)) return undefined;
    canvas = document.createElement('canvas');
    canvas.width = COLS * CELL;
    canvas.height = ROWS * CELL;
    const c = canvas.getContext('2d', { willReadFrequently: true });
    if (!c) return undefined;
    c.drawImage(textures.get(big).getSourceImage() as HTMLImageElement, 0, 0);
    if (!mine) {
      const px = c.getImageData(0, 0, canvas.width, canvas.height);
      recolorTealToRed(px.data);
      c.putImageData(px, 0, 0);
    }
    // The ring goes behind the figure; the fallen get none.
    c.globalCompositeOperation = 'destination-over';
    c.lineWidth = 2;
    c.strokeStyle = mine ? '#8ffbea' : '#ffb09e';
    c.fillStyle = mine ? 'rgba(0,120,112,0.85)' : 'rgba(190,46,30,0.85)';
    for (const dir of DIR_ORDER) {
      for (const clip of CLIP_ORDER) {
        if (clip === 'fall') continue;
        for (let n = 0; n < SOLDIER_FRAMES[clip]; n++) {
          const { col, row } = soldierCell(dir, clip, n);
          c.beginPath();
          c.ellipse(
            (col + 0.5) * CELL,
            (row + FEET) * CELL - 1,
            CELL * 0.22,
            CELL * 0.085,
            0,
            0,
            Math.PI * 2,
          );
          c.stroke();
          c.fill();
        }
      }
    }
    c.globalCompositeOperation = 'source-over';
    ringed.set(key, canvas);
  }
  const tex = textures.addCanvas(key, canvas);
  if (!tex) return undefined;
  for (let r = 0; r < ROWS; r++)
    for (let col = 0; col < COLS; col++) tex.add(r * COLS + col, 0, col * CELL, r * CELL, CELL, CELL);
  return key;
}
