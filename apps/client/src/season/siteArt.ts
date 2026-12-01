/**
 * How sites, terrain and richness look and read (docs/visual-language.md "Map marker: site").
 * Pack sprites where the free Tiny Swords pack has them; farm field and iron mine are drawn here as clean
 * placeholders in the same chunky style until real art exists (listed in docs/visual-language.md).
 */
import type Phaser from 'phaser';
import type { MapSiteKind, MapTerrain, Richness } from '@mamalik/shared';
import { WORLD } from '../ui/kit/index.ts';
import type { Faction } from '../ui/tsAssets.ts';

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

/** Pack textures the site icons need (load them with `terrainKeys`). */
export const SITE_TEXTURES = ['ts:tree:3', 'ts:rock:2', 'ts:sheep:idle', 'ts:goldstone:4'];

export const STAR_KEY = 'v2:star';
export const STAR_EMPTY_KEY = 'v2:star-empty';

const INK = WORLD.ink;

/** Draws the placeholder site art and the ★ marks once per scene (64 px textures, shown at half size). */
export function ensureSiteTextures(scene: Phaser.Scene): void {
  const make = (key: string, w: number, h: number, draw: (g: Phaser.GameObjects.Graphics) => void) => {
    if (scene.textures.exists(key)) return;
    const g = scene.make.graphics({}, false);
    draw(g);
    g.generateTexture(key, w, h);
    g.destroy();
  };
  // Farm field: a tilled plot with green rows and a fence post, like the mockup's drawn field.
  make('v2:farm', 64, 64, (g) => {
    g.fillStyle(0x8a5a3a, 1).fillRoundedRect(6, 16, 52, 40, 8);
    g.lineStyle(4, INK, 1).strokeRoundedRect(6, 16, 52, 40, 8);
    g.fillStyle(0xb07a4a, 1).fillRoundedRect(10, 20, 44, 32, 6);
    for (let i = 0; i < 4; i++) {
      g.fillStyle(0x5a9a4a, 1).fillRoundedRect(14, 23 + i * 8, 36, 4, 2);
      g.fillStyle(0x8fb54a, 1).fillRect(16 + ((i * 7) % 20), 23 + i * 8, 8, 2);
    }
    g.fillStyle(0xffd54a, 1).fillCircle(48, 14, 5);
    g.lineStyle(2, INK, 1).strokeCircle(48, 14, 5);
  });
  // Iron mine: a grey rock with a dark timbered entrance and a rusty ore heap.
  make('v2:ironmine', 64, 64, (g) => {
    g.fillStyle(0x7d8590, 1).fillRoundedRect(6, 14, 52, 44, 14);
    g.lineStyle(4, INK, 1).strokeRoundedRect(6, 14, 52, 44, 14);
    g.fillStyle(0x9aa2ab, 1).fillRoundedRect(12, 18, 24, 10, 5);
    g.fillStyle(0x2b2118, 1).fillRoundedRect(22, 32, 20, 26, { tl: 10, tr: 10, bl: 0, br: 0 });
    g.fillStyle(0x8a5a3a, 1).fillRect(19, 30, 26, 5).fillRect(19, 30, 5, 28).fillRect(40, 30, 5, 28);
    g.lineStyle(2, INK, 1).strokeRect(19, 30, 26, 5);
    g.fillStyle(0xa0522d, 1).fillCircle(52, 52, 5).fillCircle(46, 55, 4);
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
