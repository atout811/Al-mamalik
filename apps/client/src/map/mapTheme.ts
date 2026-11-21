/**
 * Every number and colour of the calm world map in one place (M5 step 1).
 * The ground tiles are multiplied by a quiet tint per terrain; borders carry ownership; roads stay faint.
 */
import type { TerrainId } from '@mamalik/shared';

/** Multiplied into the green ground tiles, one calm colour per terrain (white = untouched pack green). */
export const TERRAIN_TINT: Record<TerrainId, number> = {
  plains: 0xd7e3c4,
  forest: 0xb9cfae,
  mountain: 0xcfcdc2,
  river: 0xc4dccf,
  gold_mine: 0xe3dcb8,
  pasture: 0xdfe8c0,
  ruins: 0xdad2bd,
  great_citadel: 0xdcd0c0,
};

/** Fog multiplies on top of the terrain tint. */
export const FOG_TINT = { unseen: 0x8f9aa6, 'last-seen': 0xb9c1c9 } as const;

export const BORDER = {
  /** Thick owner-colour line, drawn at this fraction of the way from the centre to the edge. */
  rim: 0.975,
  width: 9,
  shadow: 0x1e2a30,
  shadowAlpha: 0.35,
  /** Soft inner tint: stacked bands that fade towards the centre. */
  bands: [
    { inset: 0.935, width: 12, alpha: 0.2 },
    { inset: 0.89, width: 14, alpha: 0.12 },
    { inset: 0.84, width: 16, alpha: 0.07 },
  ],
  fill: 0.07,
  mineHighlight: 0xf2d27a,
  /** Free land: a thin muted line. Bandit land: a muted brick line with a faint dark wash. */
  neutral: { colour: 0x4a5560, width: 4, alpha: 0.55 },
  bandit: { colour: 0x7a4a40, width: 5, alpha: 0.75, fill: 0x3b2a2a, fillAlpha: 0.14 },
  /** The faint seam between two unseen or old regions. */
  seam: { colour: 0xffffff, width: 1.5, alpha: 0.16 },
} as const;

export const ROAD = {
  /** Always visible, but barely. */
  faint: { colour: 0x8a7352, width: 4, alpha: 0.22 },
  /** Neighbours of the selected region. */
  lit: { colour: 0xf2d27a, width: 5, alpha: 0.95, shadow: 0x2a1d14, shadowAlpha: 0.5 },
  /** Supply lines (mine, joined to the capital / cut). */
  supplyOk: { colour: 0x6fae52, width: 2.4, alpha: 0.28 },
  supplyCut: { colour: 0xd96a4a, width: 3.4, alpha: 0.85 },
  /** A road stops this far (world units) short of each region centre so it never runs through buildings. */
  gap: 26,
} as const;

/** How many decorations, as a fraction of the old counts, and how far from the border they must stay. */
export const DECOR = {
  density: 0.45,
  /** scatter() shrink factor: decorations stay inside this share of the region (1 = the border). */
  inner: 0.6,
  scale: { tree: 0.7, bush: 0.62 },
} as const;

/**
 * Zoom tiers by absolute camera zoom: below `region` the map shows kingdoms as big coloured areas;
 * from `region` to `detail` it shows regions, castles and armies; from `detail` it also shows decorations,
 * garrison counts and owner names.
 */
export const TIER = { region: 0.55, detail: 1.15 } as const;
export type ZoomTier = 'kingdom' | 'region' | 'detail';
export const tierFor = (zoom: number): ZoomTier =>
  zoom < TIER.region ? 'kingdom' : zoom < TIER.detail ? 'region' : 'detail';

export const KINGDOM_FILL = { alpha: 0.3, labelSize: 17 } as const;
export const LABEL = { sizes: { normal: 13, important: 14, mine: 15, owner: 13 }, ownerPrefix: '' } as const;
