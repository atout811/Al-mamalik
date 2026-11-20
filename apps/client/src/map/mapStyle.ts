import type { MapRegion } from '../api.ts';

/** Distinct, colour-blind-friendlier owner colours. Index is stable per kingdom id within a map. */
const OWNER_COLOURS = [
  0xe6194b, 0x3cb44b, 0x4363d8, 0xf58231, 0x911eb4, 0x42d4f4, 0xf032e6, 0xbfef45, 0xfabed4, 0x469990,
  0xdcbeff, 0x9a6324, 0x800000, 0xaaffc3, 0x808000, 0x000075,
] as const;

export const NEUTRAL_COLOUR = 0x6b7280;
export const MY_RING_COLOUR = 0xfacc15;

/** Colour per owning kingdom, assigned in sorted-id order so every viewer sees the same colours. */
export function ownerColours(regions: readonly MapRegion[]): Map<string, number> {
  const ids = [...new Set(regions.flatMap((r) => (r.ownerKingdomId ? [r.ownerKingdomId] : [])))].sort();
  return new Map(ids.map((id, i) => [id, OWNER_COLOURS[i % OWNER_COLOURS.length] as number]));
}

export function regionColour(region: MapRegion, colours: ReadonlyMap<string, number>): number {
  return (region.ownerKingdomId && colours.get(region.ownerKingdomId)) || NEUTRAL_COLOUR;
}

/** Map 0..1 layout coordinates to pixels inside a square canvas with a margin. */
export function toPixels(
  region: Pick<MapRegion, 'x' | 'y'>,
  size: number,
  margin = 28,
): { x: number; y: number } {
  const inner = size - margin * 2;
  return { x: margin + region.x * inner, y: margin + region.y * inner };
}
