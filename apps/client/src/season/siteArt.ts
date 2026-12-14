/**
 * How sites, terrain and richness look and read (docs/visual-language.md "Map marker: site").
 * Pack sprites where the free Tiny Swords pack has them. The pack has no farm field or iron mine, so those are
 * composed here from pack pieces: the golden ground tile with furrows and wheat for the field, the big rock
 * with a timbered entrance and the pack pickaxe for the mine.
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
  quarry: { key: 'v2:quarry' },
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
  // Farm field: wooden split-rail fenced golden wheat plot with sunlit sheaves & tiny grain stack.
  compose('v2:farm', (c) => {
    // Ground shadow + organic tilled soil base with stepped Tiny Swords ink outline
    c.fillStyle = 'rgba(42, 30, 18, 0.35)';
    c.beginPath();
    c.ellipse(32, 54, 27, 8, 0, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#2b2118';
    c.beginPath();
    c.roundRect(5, 18, 54, 38, 9);
    c.fill();
    c.fillStyle = '#7c5530';
    c.beginPath();
    c.roundRect(7, 20, 50, 34, 7);
    c.fill();
    // Furrow soil stripes
    c.fillStyle = '#5e3e20';
    for (let fy = 26; fy <= 48; fy += 7) c.fillRect(10, fy, 44, 2.5);

    // Back wooden split-rail fence (posts + rails)
    c.fillStyle = '#3a2210';
    c.fillRect(8, 12, 48, 3);
    c.fillRect(8, 17, 48, 2.5);
    c.fillStyle = '#a87444';
    c.fillRect(9, 12.5, 46, 1.8);
    c.fillRect(9, 17.5, 46, 1.4);
    for (const px of [9, 23, 39, 52]) {
      c.fillStyle = '#2b2118';
      c.fillRect(px - 1, 9, 5, 13);
      c.fillStyle = '#c48d56';
      c.fillRect(px, 10, 3, 11);
    }

    // Lush golden wheat tufts across 3 staggered rows (upper-left sunlit tips)
    const tufts: readonly [number, number][] = [
      [15, 29],
      [25, 28],
      [36, 29],
      [47, 28],
      [19, 38],
      [31, 37],
      [43, 38],
      [15, 47],
      [27, 46],
      [39, 47],
      [49, 46],
    ];
    for (const [tx, ty] of tufts) {
      c.fillStyle = '#3a2210';
      c.beginPath();
      c.ellipse(tx, ty, 6.2, 5.2, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#d9a432';
      c.beginPath();
      c.ellipse(tx, ty - 0.5, 5, 4.2, 0, 0, Math.PI * 2);
      c.fill();
      // Sunlit golden wheat crown
      c.fillStyle = '#ffe066';
      c.beginPath();
      c.ellipse(tx - 1, ty - 2, 3.6, 2.6, 0, 0, Math.PI * 2);
      c.fill();
      // Individual wheat blades
      c.fillStyle = '#fff3b0';
      c.fillRect(tx - 2, ty - 4.5, 1.5, 2.5);
      c.fillRect(tx + 1, ty - 4, 1.5, 2.5);
    }

    // Bound golden hay bale / wheat sheaf on bottom-right corner
    c.fillStyle = '#2b2118';
    c.beginPath();
    c.roundRect(43, 36, 16, 15, 4);
    c.fill();
    c.fillStyle = '#e5b53a';
    c.beginPath();
    c.roundRect(44.5, 37.5, 13, 12, 3);
    c.fill();
    c.fillStyle = '#ffe57f';
    c.fillRect(45.5, 38.5, 11, 4);
    c.fillStyle = '#8a3a20';
    c.fillRect(44.5, 43, 13, 2);
  });

  // Stone quarry: stepped warm limestone quarry cliff with neatly cut masonry blocks & wooden hoist.
  compose('v2:quarry', (c) => {
    // Ground shadow
    c.fillStyle = 'rgba(32, 42, 38, 0.35)';
    c.beginPath();
    c.ellipse(32, 54, 26, 8, 0, 0, Math.PI * 2);
    c.fill();

    // Back stepped limestone cliff mass
    c.fillStyle = '#2b2118';
    c.beginPath();
    c.moveTo(8, 50);
    c.lineTo(10, 22);
    c.lineTo(22, 12);
    c.lineTo(44, 12);
    c.lineTo(56, 24);
    c.lineTo(56, 50);
    c.closePath();
    c.fill();

    // Upper sunlit limestone terrace
    c.fillStyle = '#ded4b4';
    c.beginPath();
    c.moveTo(12, 24);
    c.lineTo(23, 14);
    c.lineTo(43, 14);
    c.lineTo(53, 24);
    c.lineTo(42, 30);
    c.lineTo(20, 30);
    c.closePath();
    c.fill();

    // Middle chiseled rock face (cool slate-limestone)
    c.fillStyle = '#a8a28c';
    c.fillRect(11, 26, 42, 22);
    c.fillStyle = '#7d7b6c';
    c.fillRect(28, 28, 25, 20);
    // Horizontal chisel ledges
    c.fillStyle = '#4e524a';
    c.fillRect(12, 34, 40, 2);
    c.fillRect(14, 42, 38, 2);

    // Three neatly cut foreground stone blocks (stacked)
    const drawBlock = (bx: number, by: number, bw: number, bh: number) => {
      c.fillStyle = '#2b2118';
      c.fillRect(bx - 1.5, by - 1.5, bw + 3, bh + 3);
      c.fillStyle = '#ece3c4';
      c.fillRect(bx, by, bw, bh * 0.42);
      c.fillStyle = '#bdb59a';
      c.fillRect(bx, by + bh * 0.42, bw, bh * 0.58);
      c.fillStyle = '#8d8774';
      c.fillRect(bx + bw * 0.65, by + bh * 0.42, bw * 0.35, bh * 0.58);
    };
    drawBlock(12, 42, 16, 11);
    drawBlock(30, 44, 15, 10);
    drawBlock(19, 32, 14, 10);

    // Timber A-frame hoist / pulley beam on right side
    c.fillStyle = '#2b2118';
    c.fillRect(45, 16, 5, 30);
    c.fillRect(36, 16, 18, 4.5);
    c.fillStyle = '#9c6638';
    c.fillRect(46.2, 17, 2.6, 28);
    c.fillRect(37, 17.2, 16, 2.2);
    // Rope hanging from beam
    c.fillStyle = '#f0e2c0';
    c.fillRect(39, 20.5, 1.6, 13);
  });

  // Iron mine: rugged dark slate hill with arched oak timber portal, glowing lantern, iron ore veins & rails.
  compose('v2:ironmine', (c) => {
    // Ground shadow
    c.fillStyle = 'rgba(24, 34, 34, 0.38)';
    c.beginPath();
    c.ellipse(32, 56, 26, 8, 0, 0, Math.PI * 2);
    c.fill();

    // Rugged slate crag mound
    c.fillStyle = '#2b2118';
    c.beginPath();
    c.moveTo(6, 53);
    c.lineTo(10, 26);
    c.lineTo(22, 12);
    c.lineTo(42, 11);
    c.lineTo(55, 25);
    c.lineTo(58, 53);
    c.closePath();
    c.fill();
    c.fillStyle = '#5e7370';
    c.beginPath();
    c.moveTo(9, 51);
    c.lineTo(13, 27);
    c.lineTo(24, 14);
    c.lineTo(41, 13);
    c.lineTo(52, 26);
    c.lineTo(55, 51);
    c.closePath();
    c.fill();
    // Upper-left sunlit rock facet
    c.fillStyle = '#7e9692';
    c.beginPath();
    c.moveTo(13, 27);
    c.lineTo(24, 14);
    c.lineTo(39, 14);
    c.lineTo(31, 28);
    c.closePath();
    c.fill();

    // Gleaming steel-blue iron ore veins embedded in the rock face
    const veins: readonly [number, number, number][] = [
      [16, 30, 4.5],
      [48, 32, 4.5],
      [13, 44, 3.8],
      [50, 45, 3.5],
    ];
    for (const [vx, vy, vr] of veins) {
      c.fillStyle = '#2b2118';
      c.beginPath();
      c.arc(vx, vy, vr + 1.2, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#8aa8c2';
      c.beginPath();
      c.arc(vx, vy, vr, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#e4f2ff';
      c.fillRect(vx - 1.5, vy - 2, 2.2, 2);
    }

    // Dark tunnel arch
    c.fillStyle = '#1b1410';
    c.beginPath();
    c.moveTo(21, 53);
    c.lineTo(21, 36);
    c.arc(32, 36, 11, Math.PI, 0);
    c.lineTo(43, 53);
    c.closePath();
    c.fill();

    // Heavy oak timber portal frame (posts + top lintel)
    c.fillStyle = '#2b2118';
    c.fillRect(17, 29, 7, 25);
    c.fillRect(40, 29, 7, 25);
    c.fillRect(15, 25, 34, 7);
    c.fillStyle = '#9e683a';
    c.fillRect(18.5, 30.5, 4, 22);
    c.fillRect(41.5, 30.5, 4, 22);
    c.fillRect(16.5, 26.5, 31, 4);
    c.fillStyle = '#c48c54';
    c.fillRect(16.5, 26.5, 31, 1.5);

    // Warm glowing lantern hanging inside the mine entrance
    c.fillStyle = 'rgba(255, 213, 74, 0.35)';
    c.beginPath();
    c.arc(32, 36, 6.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffd54a';
    c.fillRect(30, 34, 4, 4.5);
    c.fillStyle = '#fff9d6';
    c.fillRect(31, 35, 2, 2.5);

    // Wooden sleepers & iron minecart rails coming out of the tunnel
    c.fillStyle = '#5e3c20';
    c.fillRect(23, 51, 18, 2.5);
    c.fillRect(21, 55, 22, 2.5);
    c.fillStyle = '#b8cad8';
    c.fillRect(26, 48, 2, 10);
    c.fillRect(36, 48, 2, 10);

    const pick = source('ts:tool:4');
    if (pick) c.drawImage(pick, 40, 34, 24, 24);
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
