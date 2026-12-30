/**
 * Combat V6 character art (docs/characters/): one atlas per character with `front_*` and `back_*` clips (idle, walk,
 * attack, skill, hit, death, …). The atlases are drawn in the teal team colour; the red team is a recoloured copy
 * made once per game (the same rule as the art lab: teal pixels become red). Frames are 128 px squares with the
 * feet on `FOOT_Y` of the frame.
 */
import type Phaser from 'phaser';
import type { V6Unit } from '@mamalik/shared';

export const ART_OF: Record<V6Unit, string> = {
  shieldbearer: 'sanad',
  swordsman: 'haddam',
  halberdier: 'sakhr',
  cavalry: 'barq',
  archer: 'watar',
  sapper: 'shoela',
  hakim: 'balsam',
};

export type Team = 'teal' | 'red';
export type View = 'front' | 'back';
export type ClipName = 'idle' | 'walk' | 'attack' | 'skill' | 'hit' | 'death' | 'victory';

/** Feet line as a share of the frame height (the atlas pivot). */
export const FOOT_Y = 0.90625;
const BASE = '/assets/v6/characters/';

interface Clip {
  readonly frames: readonly string[];
  readonly fps: number;
  readonly loop: boolean;
  readonly windupMs?: number;
}

/** One drawing per walking fighter and view cut into a body and two legs (`scripts/build-rig.py`). Barq is not cut. */
const RIG = 'v6c:rig';
export type RigPart = 'body' | 'legL' | 'legR';
const rigKey = (team: Team): string => (team === 'red' ? `${RIG}:red` : RIG);
export const rigFrame = (unit: V6Unit, view: View, part: RigPart): string =>
  `${ART_OF[unit]}_${view}_${part}`;

/** The drawing on which the blow lands, where it is not the third one. */
const ATTACK_CONTACT: Partial<Record<V6Unit, Record<View, number>>> = {
  swordsman: { front: 3, back: 3 },
  cavalry: { front: 2, back: 3 },
  archer: { front: 3, back: 3 },
};

export const artKey = (unit: V6Unit, team: Team): string =>
  `v6c:${ART_OF[unit]}${team === 'red' ? ':red' : ''}`;

/** Queues the seven atlases (call from `preload`). Already loaded ones are skipped. */
export function loadCharacterArt(scene: Phaser.Scene): void {
  // Another loader may have set a base path (`loadGameArt` sets `/assets/painted/`): ours are root paths.
  const prev = scene.load.path;
  scene.load.setPath('');
  for (const name of Object.values(ART_OF)) {
    const key = `v6c:${name}`;
    if (!scene.textures.exists(key)) scene.load.atlas(key, `${BASE}${name}.webp`, `${BASE}${name}.json`);
  }
  if (!scene.textures.exists(RIG)) scene.load.atlas(RIG, `${BASE}rig.webp`, `${BASE}rig.json`);
  scene.load.setPath(prev);
}

/** A scene that can load the art on demand and redraw itself once it is in (the pooled panel scene does). */
export interface CharacterArtHost {
  requestCharacterArt(): void;
}

/**
 * Asks the scene to load the art when it has none yet: a scene that implements `requestCharacterArt` loads it and
 * redraws; any other scene keeps the placeholder.
 */
export function wantCharacterArt(scene: Phaser.Scene): void {
  const host = scene as Partial<CharacterArtHost>;
  if (typeof host.requestCharacterArt === 'function') host.requestCharacterArt();
}

/** True once the teal atlas of this unit is in the texture manager. */
export const hasCharacterArt = (scene: Phaser.Scene, unit: V6Unit): boolean =>
  scene.textures.exists(artKey(unit, 'teal'));

/** Makes the red copies of every loaded atlas (call from `create`, after the loader finished). */
export function makeRedTeam(scene: Phaser.Scene): void {
  const pairs = (Object.keys(ART_OF) as V6Unit[]).map((u) => [artKey(u, 'teal'), artKey(u, 'red')] as const);
  for (const [teal, red] of [...pairs, [rigKey('teal'), rigKey('red')] as const]) {
    if (!scene.textures.exists(teal) || scene.textures.exists(red)) continue;
    const src = scene.textures.get(teal);
    const img = src.getSourceImage() as HTMLImageElement;
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) continue;
    ctx.drawImage(img, 0, 0);
    const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
    recolorTealToRed(im.data);
    ctx.putImageData(im, 0, 0);
    const tex = scene.textures.addCanvas(red, canvas);
    if (!tex) continue;
    for (const name of src.getFrameNames()) {
      const f = src.get(name);
      tex.add(name, 0, f.cutX, f.cutY, f.cutWidth, f.cutHeight);
    }
    tex.customData = src.customData;
  }
}

/** The art lab's team rule: a teal pixel (green and blue both above red, close to each other) turns red. */
export function recolorTealToRed(d: Uint8ClampedArray): void {
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] ?? 0;
    const g = d[i + 1] ?? 0;
    const b = d[i + 2] ?? 0;
    if ((d[i + 3] ?? 0) > 0 && g - r > 11 && b - r > 10 && Math.abs(g - b) < 45) {
      d[i] = Math.min(255, g * 1.32);
      d[i + 1] = g * 0.36;
      d[i + 2] = g * 0.26;
    }
  }
}

function clipOf(scene: Phaser.Scene, unit: V6Unit, view: View, clip: ClipName): Clip | undefined {
  const data = scene.textures.get(artKey(unit, 'teal')).customData as
    { meta?: { clips?: Record<string, Clip> } } | undefined;
  const meta = data?.meta;
  const clips = meta?.clips;
  return clips?.[`${view}_${clip}`] ?? clips?.[`${view}_idle`];
}

/** How many drawings a swing or a cast has, and on which one the blow lands. */
export function clipTiming(
  scene: Phaser.Scene,
  unit: V6Unit,
  view: View,
  clip: 'attack' | 'skill',
): { frames: number; contact: number } | undefined {
  const c = clipOf(scene, unit, view, clip);
  if (!c) return undefined;
  const contact =
    clip === 'attack' ? (ATTACK_CONTACT[unit]?.[view] ?? 2) : Math.round((c.windupMs ?? 200) / 100);
  return { frames: c.frames.length, contact: Math.min(contact, c.frames.length - 1) };
}

/** The name of drawing `i` of a clip (held at its last one). */
export function clipFrame(scene: Phaser.Scene, unit: V6Unit, view: View, clip: ClipName, i: number): string {
  const frames = clipOf(scene, unit, view, clip)?.frames ?? [];
  return frames[Math.min(Math.max(0, i), frames.length - 1)] ?? `${view}_idle_0`;
}

/** True when this fighter has a body + legs cut (`rigFrame`). */
export const hasRig = (scene: Phaser.Scene, unit: V6Unit): boolean =>
  scene.textures.exists(RIG) && scene.textures.get(RIG).has(rigFrame(unit, 'front', 'body'));

/** Middle of each boot in the frame (0..128), left then right. */
export function rigBoots(scene: Phaser.Scene, unit: V6Unit, view: View): readonly [number, number] {
  const data = scene.textures.get(RIG).customData as
    { meta?: { legs?: Record<string, [number, number]> } } | undefined;
  return data?.meta?.legs?.[`${ART_OF[unit]}_${view}`] ?? [44, 84];
}

export const rigTexture = rigKey;

/** Shoela carries the bomb on the right in both views. The other back drawings face left. */
export const mirrored = (view: View, faceLeft: boolean, unit?: V6Unit): boolean =>
  (view === 'front' || unit === 'sapper') === faceLeft;

/** The frame name `ms` into a clip: looping clips wrap, the others hold their last frame. */
export function frameAt(
  scene: Phaser.Scene,
  unit: V6Unit,
  view: View,
  clip: ClipName,
  ms: number,
  loop?: boolean,
): string {
  const c = clipOf(scene, unit, view, clip);
  if (!c || c.frames.length === 0) return `${view}_idle_0`;
  const n = c.frames.length;
  const i = Math.max(0, Math.floor((ms / 1000) * c.fps));
  return c.frames[(loop ?? c.loop) ? i % n : Math.min(i, n - 1)] ?? `${view}_idle_0`;
}

/** A still figure standing with its feet on (0, 0), `size` px frame. */
export function addFigure(
  scene: Phaser.Scene,
  unit: V6Unit,
  o: { size: number; team?: Team | undefined; view?: View | undefined },
): Phaser.GameObjects.Image {
  const view = o.view ?? 'front';
  return scene.add
    .image(0, 0, artKey(unit, o.team ?? 'teal'), frameAt(scene, unit, view, 'idle', 0))
    .setOrigin(0.5, FOOT_Y)
    .setDisplaySize(o.size, o.size);
}
