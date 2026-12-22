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
   * (a headland reaches 1). Found by a numeric search, so that the land that touches in the drawing is exactly the
   * land joined by a road or split by a ridge, and the capital is the largest region (`mapgenKingdoms.test.ts`).
   */
  layout: [
    { players: 3, capital: 0.7, gate: 0.64, border: 0.6, heart: 0.28, bay: 0.795 },
    { players: 4, capital: 0.709, gate: 0.577, border: 0.52, heart: 0.318, bay: 0.736 },
    { players: 6, capital: 0.739, gate: 0.543, border: 0.481, heart: 0.367, bay: 0.767 },
    { players: 8, capital: 0.755, gate: 0.53, border: 0.491, heart: 0.389, bay: 0.725 },
    { players: 10, capital: 0.803, gate: 0.525, border: 0.508, heart: 0.406, bay: 0.723 },
    { players: 13, capital: 0.864, gate: 0.507, border: 0.509, heart: 0.446, bay: 0.743 },
    { players: 16, capital: 0.851, gate: 0.512, border: 0.526, heart: 0.495, bay: 0.717 },
    { players: 20, capital: 0.92, gate: 0.563, border: 0.564, heart: 0.413, bay: 0.77 },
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
  /** 14★ on 5 sites. The round map starts with 18★ on 11 sites over 3 regions; the schema allows 5 sites of 3★. */
  capitalSites: [
    { kind: 'farmland', stars: 3 },
    { kind: 'forest', stars: 3 },
    { kind: 'quarry', stars: 3 },
    { kind: 'iron_mine', stars: 3 },
    { kind: 'gold_vein', stars: 2 },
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
