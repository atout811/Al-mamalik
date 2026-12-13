import type Phaser from 'phaser';
import { WORLD } from '../ui/kit/theme.ts';
import { loadTsAssets, registerTsAnimations, tilesetTexture } from '../ui/tsAssets.ts';
import {
  crossings,
  halfWidths,
  forest,
  highGroundY,
  mountainCrossings,
  mountainHalfWidths,
  type Terrain,
} from './model.ts';

export function preloadField(scene: Phaser.Scene): void {
  loadTsAssets(scene, {
    groups: ['terrain'],
    tilesets: [1, 3, 5],
    terrainKeys: [
      'ts:bush:1',
      'ts:bush:3',
      'ts:tree:3',
      'ts:tree:4',
      'ts:waterrock:2',
      'ts:waterrock:4',
      'ts:rock:1',
      'ts:rock:2',
      'ts:rock:3',
    ],
  });
}

// The walkable deck spans the simulation width. Timber posts sit outside it.
function bridge(ctx: CanvasRenderingContext2D, x: number, half: number): void {
  const left = x - half;
  const width = half * 2;
  ctx.fillStyle = '#224b4c66';
  ctx.fillRect(left - 8, 355, width + 20, 90);
  ctx.fillStyle = '#583a29';
  ctx.fillRect(left - 5, 340, width + 10, 124);
  for (let i = 0; i < 10; i++) {
    const y = 340 + 12 * i;
    ctx.fillStyle = i % 3 === 1 ? '#c18048' : '#d49856';
    ctx.fillRect(left, y, width, 10);
    ctx.fillStyle = '#f8c780';
    ctx.fillRect(left, y, width, 2);
    ctx.fillStyle = '#9b5c38';
    ctx.fillRect(left + 12 + ((i * 23) % (width - 50)), y + 6, 22, 2);
    for (const edge of [left + 4, left + width - 7]) ctx.fillRect(edge, y + 4, 3, 3);
  }
  for (const edge of [left - 6, x + half]) {
    ctx.fillStyle = '#efb665';
    ctx.fillRect(edge, 340, 4, 120);
    for (const y of [340, 400, 460]) {
      ctx.fillStyle = '#67432f';
      ctx.fillRect(edge - 5, y - 8, 14, 18);
      ctx.fillStyle = '#edbc7d';
      ctx.fillRect(edge - 3, y - 6, 10, 10);
      ctx.fillStyle = '#b37448';
      ctx.fillRect(edge, y - 3, 4, 4);
    }
  }
}

// Forest shade is passable. Keep its centre clear for troops and use a broken sunlit rim.
function groves(ctx: CanvasRenderingContext2D): void {
  for (const { x, y, r } of forest) {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = '#124f43a0';
    ctx.fill();
    ctx.strokeStyle = '#cef184';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 6]);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 46; i++) {
      const a = i * 2.4;
      const distance = r * (0.4 + ((i * 23) % 50) / 100);
      ctx.fillStyle = i % 3 === 0 ? '#c1e66b7a' : '#1e4d3488';
      ctx.fillRect(x + Math.round(distance * Math.cos(a)), y + Math.round(distance * Math.sin(a)), 6, 3);
    }
  }
}

function heights(scene: Phaser.Scene, ctx: CanvasRenderingContext2D, tiles: HTMLImageElement): void {
  // A shallow, stepped lip on the walkable high ground, a solid drop on the impassable crags.
  ctx.fillStyle = '#c8bd7966';
  ctx.fillRect(0, 0, 600, highGroundY);
  for (let x = 0; x < 600; x += 50) {
    ctx.drawImage(tiles, 384, 320, 64, 64, x, highGroundY - 2, 50, 15);
    ctx.drawImage(tiles, 64, 128, 64, 64, x, highGroundY - 22, 50, 23);
  }
  ctx.fillStyle = '#ebd692';
  for (let x = 0; x < 600; x += 12) ctx.fillRect(x, highGroundY - 4, 8, 3);
  for (const [i, centre] of mountainCrossings.entries()) {
    const half = mountainHalfWidths[i];
    const next = mountainCrossings[i + 1];
    const nextHalf = mountainHalfWidths[i + 1];
    if (half === undefined || next === undefined || nextHalf === undefined) continue;
    const left = centre + half;
    const width = next - nextHalf - left;
    ctx.fillStyle = '#21404c77';
    ctx.fillRect(left + 3, 365, width, 85);
    ctx.fillStyle = '#26424b';
    ctx.fillRect(left + 3, 365, width - 6, 76);
    const col = width / 3;
    for (let n = 0; n < 3; n++) {
      const x = left + col * n;
      ctx.drawImage(tiles, 320 + n * 64, 320, 64, 64, x, 403, col, 42);
      ctx.drawImage(tiles, 320 + n * 64, 192, 64, 64, x, 355, col, 55);
    }
    for (const [j, k] of [2, 3, 1].entries()) {
      const rock = scene.textures.get('ts:rock:' + k).getSourceImage() as HTMLImageElement;
      const size = j === 1 ? 72 : 52;
      const offset = i === 0 ? j : 2 - j;
      ctx.drawImage(rock, left + 12 + (offset * (width - 24)) / 3, j === 1 ? 339 : 357, size, size);
    }
  }
}

/** Bake each static board once. Only foliage and small water ripples animate. */
function ground(scene: Phaser.Scene, terrain: Terrain): string {
  const key = 'duel:ground:' + terrain;
  if (scene.textures.exists(key)) return key;
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create battlefield canvas');
  ctx.imageSmoothingEnabled = false;
  const tile = terrain === 'forest' ? 3 : terrain === 'mountain' ? 5 : 1;
  const tiles = scene.textures.get(tilesetTexture(tile)).getSourceImage() as HTMLImageElement;
  ctx.fillStyle =
    terrain === 'forest' ? '#679d50' : terrain === 'mountain' ? '#81a58a' : '#' + WORLD.grass.toString(16);
  ctx.fillRect(0, 0, 600, 800);
  ctx.globalAlpha = 0.52;
  for (let x = 0; x < 600; x += 50) {
    for (let y = 0; y < 800; y += 50) {
      ctx.drawImage(tiles, 64, 64, 64, 64, x, y, 50, 50);
    }
  }
  ctx.globalAlpha = 1;
  // Broken, worn grass at the approaches, without marking mandatory paths.
  for (const x of terrain === 'mountain' ? mountainCrossings : crossings) {
    for (let i = 0; i < 70; i++) {
      const y = ((i * 47) % 310) - 155;
      const dx = ((i * 31 + x) % 76) - 38;
      ctx.fillStyle = Math.abs(y) < 86 ? '#ecc47346' : '#e4c17729';
      ctx.fillRect(x + dx, 400 + y, 10 + (i % 5) * 4, 8 + (i % 7));
    }
  }
  if (terrain === 'forest') groves(ctx);
  if (terrain === 'mountain') heights(scene, ctx, tiles);
  if (terrain === 'river') {
    ctx.fillStyle = '#' + WORLD.water.toString(16);
    ctx.fillRect(0, 345, 600, 110);
    ctx.fillStyle = '#337f8799';
    ctx.fillRect(0, 354, 600, 12);
    ctx.fillStyle = '#' + WORLD.foam.toString(16);
    for (let x = 0; x < 600; x += 10) {
      const dy = Math.round(3 * Math.sin(x * 0.13));
      ctx.fillRect(x, 352, 10, 8 + dy);
      ctx.fillRect(x, 440 + dy, 10, 8);
    }
    for (let x = 0; x < 600; x += 50) {
      ctx.drawImage(tiles, 64, 128, 64, 64, x, 308, 50, 50);
      ctx.drawImage(tiles, 64, 0, 64, 64, x, 442, 50, 50);
    }
    ctx.fillStyle = '#c5fff088';
    for (let i = 0; i < 48; i++) ctx.fillRect((i * 89) % 600, 370 + ((i * 37) % 64), 6 + (i % 13), 2);
    crossings.forEach((x, i) => {
      const half = halfWidths[i];
      if (half !== undefined) bridge(ctx, x, half);
    });
  }
  scene.textures.addCanvas(key, canvas);
  return key;
}

export function drawField(scene: Phaser.Scene, parent: Phaser.GameObjects.Container, terrain: Terrain): void {
  registerTsAnimations(scene);
  parent.add(scene.add.image(0, 0, ground(scene, terrain)).setOrigin(0));
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  function detail(key: string, x: number, y: number, size: number) {
    const sprite = scene.add.sprite(x, y, key, 0).setDisplaySize(size, size);
    if (!reduced) sprite.play(key);
    parent.add(sprite);
  }
  if (terrain === 'forest') {
    for (const { x, y, r } of forest) {
      const dir = x < 300 ? -1 : 1;
      detail('ts:tree:4', x + dir * r * 0.5, y - r * 0.32, 88);
      detail('ts:tree:3', x - dir * r * 0.38, y - r * 0.57, 76);
      detail('ts:bush:3', x - dir * r * 0.74, y + 12, 53);
      detail('ts:bush:1', x + dir * r * 0.3, y + r * 0.75, 48);
    }
  }
  for (const flip of [false, true]) {
    const x = flip ? 600 : 0;
    const dir = flip ? -1 : 1;
    detail('ts:tree:3', x + dir * 43, flip ? 756 : 44, 86);
    detail('ts:bush:1', x + dir * 74, flip ? 776 : 24, 48);
    detail('ts:bush:3', x + dir * 22, flip ? 525 : 275, 44);
    detail('ts:bush:1', x + dir * 21, flip ? 148 : 652, 42);
    if (terrain === 'river') {
      detail('ts:waterrock:2', x + dir * 180, flip ? 384 : 416, 42);
      detail('ts:waterrock:4', x + dir * 198, flip ? 418 : 382, 28);
    }
  }
}
