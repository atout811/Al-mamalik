/**
 * How sites, terrain and richness look and read (docs/visual-language.md "Map marker: site").
 * Pack sprites where the free Tiny Swords pack has them. The pack has no farm field or iron mine, so those are
 * composed here from pack pieces: the golden ground tile with furrows and wheat for the field, the big rock
 * with a timbered entrance and the pack pickaxe for the mine.
 */
import type Phaser from 'phaser';
import type { MapSiteKind, MapTerrain, Richness } from '@mamalik/shared';
import { WORLD } from '../ui/kit/index.ts';
import { TILE, tilesetTexture, type Faction } from '../ui/tsAssets.ts';

/** Nearest pack faction for each of the 12 player colours (castles, houses). The palette-swap shader is still to come. */
export const COLOR_FACTION: readonly Faction[] = [
  'blue',
  'red',
  'yellow',
  'purple',
  'yellow',
  'red',
  'red',
  'blue',
  'blue',
  'yellow',
  'red',
  'red',
];

export const SITE_NAME: Record<MapSiteKind, string> = {
  farmland: 'أرض زراعية',
  forest: 'غابة',
  quarry: 'محجر',
  iron_mine: 'منجم حديد',
  pasture: 'مرعى',
  gold_vein: 'عِرق دهب',
};

export const TERRAIN_NAME: Record<MapTerrain, string> = {
  plains: 'سهل',
  forest: 'غابة',
  mountain: 'جبل',
  river: 'نهر',
};

export const RICHNESS_NAME: Record<Richness, string> = { poor: 'فقيرة', normal: 'عادية', rich: 'غنية' };

/** Texture (and frame) per site kind, drawn to fit a box of `SITE_BOX` px. */
export const SITE_ICON: Record<MapSiteKind, { key: string; frame?: number }> = {
  farmland: { key: 'v2:farm' },
  forest: { key: 'ts:tree:3', frame: 0 },
  quarry: { key: 'ts:rock:2' },
  iron_mine: { key: 'v2:ironmine' },
  pasture: { key: 'ts:sheep:idle', frame: 0 },
  gold_vein: { key: 'ts:goldstone:4' },
};

/** Pack textures the site icons need (load them with `terrainKeys`; the farm also needs tileset 4). */
export const SITE_TEXTURES = [
  'ts:tree:3',
  'ts:rock:2',
  'ts:rock:4',
  'ts:tool:4',
  'ts:sheep:idle',
  'ts:sheep:graze',
  'ts:sheep:move',
  'ts:goldstone:4',
  'ts:goldstone:4:hl',
];

/** Looping sheet a site marker plays (texture key = animation key), if it has one. */
export const SITE_ANIM: Partial<Record<MapSiteKind, string>> = {
  forest: 'ts:tree:3',
  pasture: 'ts:sheep:graze',
  gold_vein: 'ts:goldstone:4:hl',
};

export const STAR_KEY = 'v2:star';
export const STAR_EMPTY_KEY = 'v2:star-empty';

const INK = WORLD.ink;

/** Composes the farm and mine art and draws the ★ marks once per scene (64 px textures, shown at half size). */
export function ensureSiteTextures(scene: Phaser.Scene): void {
  const make = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({}, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  const source = (key: string) =>
    scene.textures.exists(key) ? (scene.textures.get(key).getSourceImage() as CanvasImageSource) : null;
  const compose = (key: string, draw: (c: CanvasRenderingContext2D) => void) => {
    if (scene.textures.exists(key)) return;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d');
    if (!c) return;
    draw(c);
    scene.textures.addCanvas(key, canvas);
  };
  // Farm field: the pack's one-tile island in its golden ground colour, tilled into rows of wheat.
  compose('v2:farm', (c) => {
    const ground = source(tilesetTexture(4)) ?? source(tilesetTexture(1));
    if (ground) c.drawImage(ground, 3 * TILE, 3 * TILE, TILE, TILE, 0, 2, 64, 64);
    else {
      c.fillStyle = '#c9a83d';
      c.fillRect(6, 8, 52, 50);
    }
    // Four ripe rows (star gold with an ink edge) on the tilled ground.
    for (let row = 0; row < 4; row++) {
      const y = 15 + row * 11;
      c.fillStyle = '#3a2210';
      c.beginPath();
      c.roundRect(9, y - 1, 46, 9, 4);
      c.fill();
      c.fillStyle = '#ffd54a';
      c.beginPath();
      c.roundRect(10.5, y + 0.5, 43, 6, 3);
      c.fill();
      c.fillStyle = '#c9a83d';
      for (let k = 0; k < 6; k++) c.fillRect(13 + k * 7 + (row % 2) * 3, y + 2, 2, 4);
    }
  });
  // Iron mine: the pack's big rock with a timbered dark entrance, rust ore and the pack pickaxe.
  compose('v2:ironmine', (c) => {
    const rock = source('ts:rock:4');
    if (rock) c.drawImage(rock, -4, -6, 72, 72);
    c.fillStyle = '#3a2210';
    c.beginPath();
    c.moveTo(22, 58);
    c.lineTo(22, 42);
    c.arc(32, 42, 10, Math.PI, 0);
    c.lineTo(42, 58);
    c.closePath();
    c.fill();
    c.fillStyle = '#8a5a3a';
    c.fillRect(19, 36, 4, 22);
    c.fillRect(41, 36, 4, 22);
    c.fillRect(18, 33, 28, 5);
    c.strokeStyle = '#3a2210';
    c.lineWidth = 2;
    c.strokeRect(18, 33, 28, 5);
    c.fillStyle = '#8a2a20';
    for (const [x, y, r] of [
      [10, 54, 4],
      [15, 58, 3],
      [8, 59, 2.5],
    ] as const) {
      c.beginPath();
      c.arc(x, y, r, 0, Math.PI * 2);
      c.fill();
    }
    const pick = source('ts:tool:4');
    if (pick) c.drawImage(pick, 38, 34, 30, 30);
  });
  // ★: star gold with an ink outline; the empty one is a faint outline.
  make(STAR_KEY, 24, 24, (g) => {
    g.fillStyle(0xffd54a, 1).lineStyle(2.5, INK, 1);
    starPath(g, 12, 12.5, 10.5);
  });
  make(STAR_EMPTY_KEY, 24, 24, (g) => {
    g.fillStyle(0xf0e2c0, 0.55).lineStyle(2, INK, 0.45);
    starPath(g, 12, 12.5, 10.5);
  });
}

function starPath(g: Phaser.GameObjects.Graphics, cx: number, cy: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.48 : r;
    const x = cx + Math.cos(a) * rr;
    const y = cy + Math.sin(a) * rr;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fillPath();
  g.strokePath();
}
