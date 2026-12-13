/**
 * Arena dressing by the region's real map terrain (batch 2): cosmetic props in the strips above and below the
 * board (never on it), from Tiny Swords art the arena already loads. Seeded from the log, so one battle always
 * looks the same. The four sim terrains still shape the board itself; this only tells a gold mine from ruins.
 */
import type { LegacySimLog, SimTerrain, TerrainId } from '@mamalik/shared';
import type { HybridStageBounds } from './hybridStage.ts';
import type { ArenaLayout } from './layout.ts';

export type PropKind =
  'tree' | 'bush' | 'rock' | 'goldstone' | 'sheep' | 'stump' | 'rubble' | 'house' | 'tower' | 'castle';

export interface Prop {
  readonly kind: PropKind;
  /** Variant (texture number, or rubble shape). */
  readonly n: number;
  /** 0..1 across the screen. */
  readonly x: number;
  /** 'field': a flat piece on the board itself, under the squads (depth = 0..1 down the board). */
  readonly band: 'top' | 'bottom' | 'field';
  /** 0..1 inside the band (0 = nearest the board); down the board for a field piece. */
  readonly depth: number;
  readonly scale: number;
  readonly flip: boolean;
}

export interface Dressing {
  /** Which map terrain the props come from. */
  readonly terrain: TerrainId;
  /** Ground wash over the grass lanes (RGB), with its alpha. */
  readonly wash: { readonly color: number; readonly alpha: number } | null;
  readonly props: readonly Prop[];
}

/** Map terrain the arena falls back to when the region's is not known (the public page, training). */
export const SIM_TO_MAP: Readonly<Record<SimTerrain, TerrainId>> = {
  plain: 'plains',
  forest: 'forest',
  mountain: 'mountain',
  river: 'river',
};

const STAGE_TILESET: Readonly<Record<TerrainId, 1 | 2 | 3 | 4 | 5>> = {
  plains: 1,
  pasture: 2,
  river: 2,
  forest: 3,
  gold_mine: 4,
  ruins: 4,
  mountain: 5,
  great_citadel: 1,
};

/** Picks one of the 5 Tiny Swords ground tilesets for the arena stage. */
export function terrainTileset(
  mapTerrain: TerrainId | null | undefined,
  simTerrain: SimTerrain,
): 1 | 2 | 3 | 4 | 5 {
  return STAGE_TILESET[mapTerrain ?? SIM_TO_MAP[simTerrain]];
}

interface Mix {
  readonly kinds: readonly (readonly [PropKind, number])[];
  /** Props per 100 px of width, per band. */
  readonly density: number;
  readonly wash: Dressing['wash'];
}

const MIX: Readonly<Record<TerrainId, Mix>> = {
  plains: {
    kinds: [
      ['bush', 5],
      ['tree', 1],
      ['rock', 1],
    ],
    density: 1.6,
    wash: null,
  },
  forest: {
    kinds: [
      ['tree', 6],
      ['bush', 2],
      ['stump', 1],
    ],
    density: 2.6,
    wash: { color: 0x2f5a2a, alpha: 0.1 },
  },
  mountain: {
    kinds: [
      ['rock', 6],
      ['bush', 1],
      ['tree', 1],
    ],
    density: 2,
    wash: { color: 0x8a8478, alpha: 0.14 },
  },
  river: {
    kinds: [
      ['bush', 4],
      ['tree', 2],
      ['rock', 1],
    ],
    density: 1.6,
    wash: { color: 0x47aba9, alpha: 0.06 },
  },
  gold_mine: {
    kinds: [
      ['goldstone', 4],
      ['rock', 3],
      ['stump', 1],
    ],
    density: 2,
    wash: { color: 0xd9b45a, alpha: 0.16 },
  },
  pasture: {
    kinds: [
      ['sheep', 3],
      ['bush', 4],
      ['tree', 1],
    ],
    density: 1.8,
    wash: { color: 0xb8d86a, alpha: 0.12 },
  },
  ruins: {
    kinds: [
      ['rubble', 4],
      ['rock', 3],
      ['bush', 2],
    ],
    density: 2,
    wash: { color: 0x9d998b, alpha: 0.14 },
  },
  great_citadel: {
    kinds: [
      ['house', 3],
      ['bush', 3],
      ['rock', 1],
    ],
    density: 1.4,
    wash: { color: 0xe8d9a8, alpha: 0.1 },
  },
};

/**
 * Flat ground pieces on the board, under the figures (they never hide a squad): the terrain reads even on a
 * short phone, where the strips above and below the board are mostly covered by the title and narration.
 */
const FIELD: Readonly<Record<TerrainId, readonly PropKind[]>> = {
  plains: ['bush'],
  forest: ['stump', 'bush'],
  mountain: ['rock'],
  river: ['bush', 'rock'],
  gold_mine: ['goldstone', 'rock'],
  pasture: ['bush'],
  ruins: ['rubble', 'rock'],
  great_citadel: ['rubble'],
};
/** Field pieces per arena. */
export const FIELD_PIECES = 9;

/** Variants per kind (texture numbers). */
const VARIANTS: Readonly<Record<PropKind, number>> = {
  tree: 4,
  bush: 4,
  rock: 4,
  goldstone: 6,
  sheep: 1,
  stump: 4,
  rubble: 3,
  house: 3,
  tower: 1,
  castle: 1,
};

/** A stable seed for a battle's log (same log, same number). */
export function logSeed(log: LegacySimLog): number {
  let h = 2166136261;
  const mix = (n: number) => {
    h ^= n & 0xffff;
    h = Math.imul(h, 16777619);
  };
  for (const s of log.squads) {
    mix(s.size);
    mix((s.x ?? 9) * 16 + (s.y ?? 9));
    mix(s.unit.length);
  }
  mix(log.summary.rounds);
  mix(log.pieces.length);
  return h >>> 0;
}

/** Mulberry32: a small seeded generator (no Math.random: same picture every replay). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The props for an arena `width` px wide. A great citadel also gets a castle and a tower in the far (top) band.
 */
export function dressArena(
  mapTerrain: TerrainId | null | undefined,
  simTerrain: SimTerrain,
  seed: number,
  width: number,
): Dressing {
  const terrain = mapTerrain ?? SIM_TO_MAP[simTerrain];
  const mix = MIX[terrain];
  const next = rng(seed ^ (terrain.length * 7919));
  const weights = mix.kinds.reduce((n, [, w]) => n + w, 0);
  const pick = (): PropKind => {
    let r = next() * weights;
    for (const [k, w] of mix.kinds) {
      r -= w;
      if (r <= 0) return k;
    }
    return mix.kinds[0]?.[0] ?? 'bush';
  };
  const props: Prop[] = [];
  const per = Math.max(3, Math.round((width / 100) * mix.density));
  for (const band of ['top', 'bottom'] as const) {
    if (terrain === 'great_citadel' && band === 'top') {
      // Off the middle, where the title ribbon hangs.
      const left = next() < 0.5;
      props.push({ kind: 'castle', n: 1, x: left ? 0.17 : 0.83, band, depth: 1, scale: 1, flip: false });
      props.push({ kind: 'tower', n: 1, x: left ? 0.9 : 0.1, band, depth: 0.8, scale: 1, flip: false });
    }
    for (let i = 0; i < per; i++) {
      const kind = pick();
      props.push({
        kind,
        n: 1 + Math.floor(next() * VARIANTS[kind]),
        // Spread evenly with a jitter so the strip never clumps.
        x: Math.min(0.98, Math.max(0.02, (i + 0.15 + next() * 0.7) / per)),
        band,
        depth: next(),
        scale: 0.85 + next() * 0.3,
        flip: next() < 0.5,
      });
    }
  }
  const field = FIELD[terrain];
  for (let i = 0; i < FIELD_PIECES; i++) {
    const kind = field[Math.floor(next() * field.length)] ?? 'bush';
    props.push({
      kind,
      n: 1 + Math.floor(next() * VARIANTS[kind]),
      x: Math.min(0.97, Math.max(0.03, (i + 0.2 + next() * 0.6) / FIELD_PIECES)),
      band: 'field',
      depth: next(),
      scale: 0.8 + next() * 0.4,
      flip: next() < 0.5,
    });
  }
  return { terrain, wash: mix.wash, props };
}

export interface PositionedProp {
  readonly prop: Prop;
  readonly x: number;
  readonly y: number;
  readonly depth: number;
}

/**
 * Places non-cell `dressArena` props alongside `paintHybridStage` (`depth <= -7`), strictly outside the active
 * `3×5` combat cells (never covering any cell or overlapping the river mouth).
 */
export function nonCellStageProps(
  dress: Dressing,
  L: Pick<ArenaLayout, 'w' | 'header' | 'boardX' | 'boardY' | 'cellW' | 'cellH'>,
  stage: HybridStageBounds,
  waterCols: readonly number[] = [],
): readonly PositionedProp[] {
  const out: PositionedProp[] = [];
  const riverXs = waterCols.map((c) => L.boardX + (c + 0.5) * L.cellW);
  const topSpace = L.boardY - 2 - (L.header + 8);
  const frontSpace = stage.cliffBottom - stage.bottom - 4;
  for (const p of dress.props) {
    if (p.band === 'field') continue;
    const x = Math.max(stage.left + 8, Math.min(stage.right - 8, p.x * L.w));
    if (riverXs.some((rx) => Math.abs(x - rx) < L.cellW * 0.7)) continue;
    if (p.band === 'top' && topSpace >= 4) {
      // Keep top margin props strictly above boardY and clear of the very center title ribbon.
      const y = L.header + 10 + (1 - p.depth) * Math.max(0, L.boardY - 3 - (L.header + 10));
      out.push({ prop: p, x, y: Math.min(L.boardY - 2, y), depth: -8 + p.depth * 0.5 });
    } else if (p.band === 'bottom' && frontSpace >= 8) {
      const y = stage.bottom + 4 + p.depth * Math.max(0, frontSpace - 2);
      out.push({ prop: p, x, y: Math.min(stage.cliffBottom - 1, y), depth: -7.4 + p.depth * 0.3 });
    }
  }
  return out;
}
