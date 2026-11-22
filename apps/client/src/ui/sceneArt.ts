import type { CSSProperties } from 'react';
import { createRng } from '@mamalik/shared';
import type Phaser from 'phaser';
import { isRtl } from './kit/text.ts';

export const pigment = {
  ink: 0x35241c,
  umber: 0x583827,
  night: 0x241b17,
  wood: 0x885d3c,
  walnut: 0x613f2a,
  parchment: 0xe5c897,
  cream: 0xffecc0,
  sand: 0xc8a16a,
  adobe: 0xae7950,
  shadow: 0x63452f,
  stone: 0xddb98a,
  clay: 0xa64e38,
  gold: 0xd9a851,
  sun: 0xffdc8b,
  olive: 0x52664a,
  leaf: 0x7e8a53,
  wheat: 0xc4aa5c,
  tile: 0x346e68,
  water: 0x377b7d,
  deepWater: 0x244d53,
  foam: 0xa7c8ad,
  ash: 0x9d8f78,
  rust: 0xa53c2c,
  lapis: 0x406389,
  plum: 0x78506d,
  violet: 0x59445e,
  fieldWash: 0xc7b570,
  forestWash: 0x8b9c67,
  hillWash: 0xbda181,
  riverWash: 0x84aaa0,
  mineWash: 0xd0aa5a,
  pastureWash: 0xaeba7d,
  duneWash: 0xdcb980,
  citadelWash: 0xdcc083,
} as const;

export const rulerPigments = [
  pigment.rust,
  pigment.lapis,
  pigment.olive,
  0x985e23,
  pigment.plum,
  0x207d79,
  0xa44564,
  0x515899,
  0x797625,
  0x814f32,
  0x327a9c,
  0xb45b3b,
  0x365f42,
  0x8a4568,
  0x6b3439,
  0x545953,
] as const;

export const hex = (colour: number) => `#${colour.toString(16).padStart(6, '0')}`;
export const atlasFont = '"Cairo", "Segoe UI", Tahoma, sans-serif';

/** The same pigments feed the scene controls and the illustrated canvases. */
export const atlasChrome = Object.fromEntries(
  (['ink', 'night', 'cream', 'parchment', 'gold', 'sun', 'tile', 'rust'] as const).map((name) => [
    `--atlas-${name}`,
    hex(pigment[name]),
  ]),
) as CSSProperties;

export function mix(a: number, b: number, amount: number): number {
  const channel = (bit: number) => {
    const base = (a >> bit) & 255;
    return Math.round(base + (((b >> bit) & 255) - base) * amount);
  };
  return (channel(16) << 16) | (channel(8) << 8) | channel(0);
}

export const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function fill(
  ctx: CanvasRenderingContext2D,
  colour: number,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.fillStyle = hex(colour);
  ctx.fillRect(x, y, w, h);
}

export function ellipse(
  ctx: CanvasRenderingContext2D,
  colour: number,
  x: number,
  y: number,
  rx: number,
  ry: number,
) {
  ctx.fillStyle = hex(colour);
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
}

export function brush(
  ctx: CanvasRenderingContext2D,
  colour: number,
  x: number,
  y: number,
  radius: number,
  alpha: number,
) {
  const wash = ctx.createRadialGradient(x, y, 0, x, y, radius);
  wash.addColorStop(
    0,
    hex(colour) +
      Math.round(alpha * 255)
        .toString(16)
        .padStart(2, '0'),
  );
  wash.addColorStop(1, hex(colour) + '00');
  ctx.fillStyle = wash;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function grain(ctx: CanvasRenderingContext2D, seed: string, w: number, h: number, count: number) {
  const rng = createRng(seed);
  ctx.save();
  for (let i = 0; i < count; i++) {
    ctx.globalAlpha = 0.06 + rng.next() * 0.13;
    fill(
      ctx,
      i % 3 ? pigment.umber : pigment.cream,
      rng.next() * w,
      rng.next() * h,
      0.5 + rng.next() * 3,
      0.5 + rng.next(),
    );
  }
  ctx.restore();
}

/** Each static painting is deposited in a GPU texture once, then drawn as a single quad. */
export function paintTexture(
  scene: Phaser.Scene,
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
  scale = 1,
) {
  const texture = scene.textures.createCanvas(key, Math.ceil(width * scale), Math.ceil(height * scale));
  if (!texture) throw new Error(`Could not create scene texture ${key}`);
  texture.context.scale(scale, scale);
  draw(texture.context);
  texture.refresh();
  return texture;
}

export function textOnMap(
  scene: Phaser.Scene,
  x: number,
  y: number,
  value: string,
  fontSize: number,
  colour: number = pigment.cream,
) {
  // Not Phaser's `rtl: true`: at resolution > 1 it draws outside the canvas and the text vanishes
  // (see ui/kit/text.ts). Each line goes inside a Unicode RTL embedding instead.
  const text = isRtl(value)
    ? value
        .split('\n')
        .map((line) => `‫${line}‬`)
        .join('\n')
    : value;
  return scene.add
    .text(x, y, text, {
      fontFamily: atlasFont,
      fontSize,
      fontStyle: 'bold',
      color: hex(colour),
      stroke: hex(colour === pigment.cream ? pigment.ink : pigment.cream),
      strokeThickness: 3,
      resolution: globalThis.devicePixelRatio || 1,
      align: 'center',
    })
    .setOrigin(0.5);
}
