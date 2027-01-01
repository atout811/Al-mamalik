/**
 * The "kingdoms and passes" map (direction approved 2026-12-22, off in real rooms). Numbers for `map/mapgenKingdoms.ts`;
 * anything not here (site rolls, terrain weights, bandits, names) comes from `MAPGEN`.
 */
import type { MapSiteKind, Richness } from './mapgen.ts';

/** Region roles in one kingdom's wedge, in index order. */
export const KINGDOM_ROLES = ['capital', 'gate', 'border', 'heart'] as const;
export type KingdomRole = (typeof KINGDOM_ROLES)[number];

type KingdomsLayoutRow = Readonly<Record<KingdomRole | 'bay' | 'players', number>>;

export const KINGDOMS_MAP = {
  /** One big capital instead of capital + 2 protected regions, and the same 3 neutral regions as the round map. */
  regionsPerPlayer: 4,
  /**
   * Radii in the unit disk by player count (straight line between rows): the four roles, then the coast in a bay
   * (a headland reaches 1). Found by a numeric search for the most room in the tightest region, so that the land that touches in the drawing is exactly the
   * land joined by a road or split by a ridge, and the capital is the largest region (`mapgenKingdoms.test.ts`).
   */
  layout: [
    { players: 3, capital: 0.652, gate: 0.589, border: 0.61, heart: 0.255, bay: 0.743 },
    { players: 4, capital: 0.763, gate: 0.436, border: 0.593, heart: 0.268, bay: 0.84 },
    { players: 5, capital: 0.766, gate: 0.455, border: 0.576, heart: 0.254, bay: 0.84 },
    { players: 6, capital: 0.756, gate: 0.491, border: 0.598, heart: 0.249, bay: 0.84 },
    { players: 8, capital: 0.789, gate: 0.515, border: 0.657, heart: 0.344, bay: 0.84 },
    { players: 10, capital: 0.784, gate: 0.565, border: 0.671, heart: 0.395, bay: 0.84 },
    { players: 11, capital: 0.773, gate: 0.583, border: 0.678, heart: 0.403, bay: 0.84 },
    { players: 12, capital: 0.766, gate: 0.595, border: 0.682, heart: 0.426, bay: 0.84 },
    { players: 13, capital: 0.756, gate: 0.614, border: 0.683, heart: 0.431, bay: 0.838 },
    { players: 14, capital: 0.755, gate: 0.625, border: 0.683, heart: 0.442, bay: 0.84 },
    { players: 15, capital: 0.756, gate: 0.631, border: 0.683, heart: 0.457, bay: 0.84 },
    { players: 16, capital: 0.767, gate: 0.618, border: 0.689, heart: 0.504, bay: 0.84 },
    { players: 17, capital: 0.757, gate: 0.625, border: 0.688, heart: 0.514, bay: 0.823 },
    { players: 18, capital: 0.766, gate: 0.627, border: 0.692, heart: 0.532, bay: 0.84 },
    { players: 19, capital: 0.754, gate: 0.653, border: 0.69, heart: 0.513, bay: 0.837 },
    { players: 20, capital: 0.759, gate: 0.644, border: 0.68, heart: 0.522, bay: 0.811 },
  ] as readonly KingdomsLayoutRow[],
  /**
   * The same land for all: easy land behind your gate, normal land shared with each neighbour, rich land round the
   * middle. With rich borders 2 of a capital's 3 first targets were too strong (12 bot seasons: 12 of 72 kingdoms
   * never expanded, against 4 of 72 this way).
   */
  tiers: { gate: 'poor', border: 'normal', heart: 'rich' } as Readonly<
    Record<Exclude<KingdomRole, 'capital'>, Richness>
  >,
  capitalSlots: 4,
  /** Rich, with every resource at 3★ (owner decision 2027-01-01): what the schema allows at most on one land. */
  capitalTier: 'rich' as Richness,
  capitalSites: [
    { kind: 'farmland', stars: 3 },
    { kind: 'forest', stars: 3 },
    { kind: 'quarry', stars: 3 },
    { kind: 'iron_mine', stars: 3 },
    { kind: 'gold_vein', stars: 3 },
  ] as readonly { kind: MapSiteKind; stars: 1 | 2 | 3 }[],
} as const;

/** The layout for a player count. */
export function kingdomsLayout(players: number): KingdomsLayoutRow {
  const rows = KINGDOMS_MAP.layout;
  const hi = rows.find((r) => r.players >= players) ?? (rows[rows.length - 1] as KingdomsLayoutRow);
  const lo = [...rows].reverse().find((r) => r.players <= players) ?? (rows[0] as KingdomsLayoutRow);
  const t = hi.players === lo.players ? 0 : (players - lo.players) / (hi.players - lo.players);
  const mix = (k: keyof KingdomsLayoutRow) => lo[k] + (hi[k] - lo[k]) * t;
  return {
    players,
    capital: mix('capital'),
    gate: mix('gate'),
    border: mix('border'),
    heart: mix('heart'),
    bay: mix('bay'),
  };
}

/** Coast radius in the unit disk at `angle` from a capital's direction. */
export function kingdomsCoast(players: number, angle: number): number {
  const { bay } = kingdomsLayout(players);
  return (1 + bay) / 2 + ((1 - bay) / 2) * Math.cos(players * angle);
}
