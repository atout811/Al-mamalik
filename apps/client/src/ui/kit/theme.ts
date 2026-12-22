/* eslint-disable @typescript-eslint/no-non-null-assertion -- cell tables have fixed length 3 */
/**
 * Kit theme: colours, fonts and the nine-patch cut lines of the Tiny Swords UI sheets.
 * Each sheet is a 3×3 grid of pieces; only the opaque rectangle of each piece is used, so a patch of
 * width `w` is exactly `w` px of visible art.
 */
import type Phaser from 'phaser';

export const COLORS = {
  ink: '#2b2118', // text on paper
  inkSoft: '#54452f', // muted text on paper: 7:1 or better on the sheet colours
  cream: '#f4ead2', // text on dark
  gold: '#f2c14e',
  good: '#4d8f3c',
  bad: '#b8453b',
  shade: 0x1b1410, // modal dim
} as const;

/** Arabic type roles at the default scale (CSS px). Numbers inherit the role of their label. */
export const TYPE = {
  display: { size: 30, lineHeight: 1.3, font: 'display', bold: true },
  title: { size: 22, lineHeight: 1.35, font: 'body', bold: true },
  headline: { size: 18, lineHeight: 1.45, font: 'body', bold: true },
  body: { size: 16, lineHeight: 1.6, font: 'body', bold: false },
  caption: { size: 14, lineHeight: 1.5, font: 'body', bold: false },
  micro: { size: 13, lineHeight: 1.4, font: 'body', bold: true },
} as const;

/** Display = titles (Lalezar, docs/visual-language.md); body = everything else (Cairo). Loaded by index.html. */
export const FONTS = {
  display: "'Lalezar', 'Aref Ruqaa', serif",
  body: "'Cairo', 'Segoe UI', Tahoma, system-ui, sans-serif",
} as const;

type Cell = readonly [x: number, size: number];
export type PatchSpec = {
  /** Texture key of the source sheet. */
  key: string;
  cols: readonly [Cell, Cell, Cell];
  /** Three rows (top, middle, bottom), or one row for fixed-height strips (ribbons, bars). */
  rows: readonly [Cell, Cell, Cell] | readonly [Cell];
};

const paper = (key: string, cols: PatchSpec['cols'], rows: PatchSpec['rows']): PatchSpec => ({
  key,
  cols,
  rows,
});

export const PATCHES = {
  paper: paper(
    'ts:ui:paper',
    [
      [12, 52],
      [128, 64],
      [256, 52],
    ],
    [
      [20, 44],
      [128, 64],
      [256, 45],
    ],
  ),
  paper2: paper(
    'ts:ui:paper2',
    [
      [9, 55],
      [128, 64],
      [256, 55],
    ],
    [
      [20, 44],
      [128, 64],
      [256, 43],
    ],
  ),
  banner: paper(
    'ts:ui:banner',
    [
      [28, 100],
      [192, 64],
      [320, 84],
    ],
    [
      [60, 68],
      [192, 64],
      [320, 111],
    ],
  ),
  table: paper(
    'ts:ui:table',
    [
      [44, 84],
      [192, 64],
      [320, 84],
    ],
    [
      [43, 85],
      [192, 64],
      [320, 103],
    ],
  ),
  btnBlue: paper(
    'ts:ui:btnBlue',
    [
      [19, 45],
      [128, 64],
      [256, 45],
    ],
    [
      [17, 47],
      [128, 64],
      [256, 47],
    ],
  ),
  btnBluePressed: paper(
    'ts:ui:btnBluePressed',
    [
      [14, 50],
      [128, 64],
      [256, 50],
    ],
    [
      [28, 36],
      [128, 64],
      [256, 49],
    ],
  ),
  btnRed: paper(
    'ts:ui:btnRed',
    [
      [19, 45],
      [128, 64],
      [256, 45],
    ],
    [
      [17, 47],
      [128, 64],
      [256, 47],
    ],
  ),
  btnRedPressed: paper(
    'ts:ui:btnRedPressed',
    [
      [14, 50],
      [128, 64],
      [256, 50],
    ],
    [
      [28, 36],
      [128, 64],
      [256, 49],
    ],
  ),
  /** One-row patch (height fixed): left tail, middle, right tail. Pick the colour row with `ribbon(row)`. */
  ribbonBlue: ribbonSpec(0),
  ribbonRed: ribbonSpec(1),
  ribbonYellow: ribbonSpec(2),
  ribbonPurple: ribbonSpec(3),
  ribbonBlack: ribbonSpec(4),
  bar: paper(
    'ts:ui:barBase',
    [
      [40, 24],
      [128, 64],
      [256, 24],
    ],
    [[9, 51]],
  ),
} as const satisfies Record<string, PatchSpec>;

function ribbonSpec(row: number): PatchSpec {
  const y: Cell = [20 + 128 * row, 103];
  return {
    key: 'ts:ui:ribbons',
    cols: [
      [30, 98],
      [192, 64],
      [320, 97],
    ],
    rows: [y],
  };
}
export type PatchName = keyof typeof PATCHES;

/** Frame name for one piece of a patch. */
export const patchFrame = (name: PatchName, c: number, r: number): string => `kit:${name}:${c}${r}`;

/** Cut the nine pieces of every patch into named frames of their source texture. Idempotent. */
export function prepareKit(scene: Phaser.Scene): void {
  for (const name of Object.keys(PATCHES) as PatchName[]) {
    const spec: PatchSpec = PATCHES[name];
    if (!scene.textures.exists(spec.key)) continue;
    const tex = scene.textures.get(spec.key);
    for (let r = 0; r < spec.rows.length; r++) {
      for (let c = 0; c < 3; c++) {
        const f = patchFrame(name, c, r);
        if (tex.has(f)) continue;
        const row = spec.rows[r]!;
        tex.add(f, 0, spec.cols[c]![0], row[0], spec.cols[c]![1], row[1]);
      }
    }
  }
}

/** The 12 player colours (docs/visual-language.md § Palette), indexed by a kingdom's or member's `color`. */
export const PLAYER_COLORS = [
  0x3d8aa6, 0xc8544a, 0xc9a83d, 0x9a68a3, 0x5a9a4a, 0xd9823b, 0xd06a96, 0x2f9e8f, 0x4a5fa8, 0x9bb83a,
  0x8a2f45, 0x8a5a3a,
  // 13–20 (rooms of up to 20): ivory, sky, violet, dark green, magenta, lavender, charcoal, peach.
  0xf2e8d2, 0x8fd3f0, 0x5b2c91, 0x2d5a34, 0xc81e9c, 0xb9a2f0, 0x2c2f3a, 0xf4b8a6,
] as const;
export const playerColor = (i: number): number => PLAYER_COLORS[i % PLAYER_COLORS.length] ?? PLAYER_COLORS[0];

/** World palette (Arabian Magical Fantasy, 2026-12-20) for drawn map pieces. */
export const WORLD = {
  grass: 0x6ea848,
  water: 0x1c7c9c,
  foam: 0xfff3d6,
  cliff: 0x7d4a2d,
  ink: 0x3a2210,
  paper: 0xf7ebd0,
  neutral: 0x56657e,
} as const;
