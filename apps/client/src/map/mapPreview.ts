import type { MapView } from '../api.ts';
import type { MapVisualFeed, RegionVision } from './mapStyle.ts';

export function mapPreview(map: MapView, now: number): MapVisualFeed {
  const capital = map.regions.find((r) => r.isCapital && r.ownerKingdomId === map.myKingdomId);
  if (!capital) return map;
  const next = map.edges.flatMap(({ a, b }) => (a === capital.id ? [b] : b === capital.id ? [a] : []));
  const destination =
    map.regions.find((r) => next.includes(r.id) && r.ownerKingdomId !== map.myKingdomId) ??
    map.regions.find((r) => next.includes(r.id));
  if (!destination) return map;
  const vision: Record<string, RegionVision> = {};
  const besieged = map.regions.find((r) => r.isCapital && r.ownerKingdomId !== map.myKingdomId);
  for (const [i, region] of map.regions.entries()) {
    vision[region.id] = { kind: 'visible' };
    if (region.id === destination.id) vision[region.id] = { kind: 'visible', conflict: 'contested' };
    else if (region.id === besieged?.id) vision[region.id] = { kind: 'visible', conflict: 'siege' };
    else if (!region.isCapital && region.ownerKingdomId !== map.myKingdomId) {
      if (i % 7 === 3 || i % 7 === 4) vision[region.id] = { kind: 'unseen' };
      else if (i % 4 === 1)
        vision[region.id] = { kind: 'last-seen', seenAt: now - 7_200_000, snapshot: region };
    }
  }
  return {
    ...map,
    vision,
    marches: [
      {
        id: 'demo-march',
        ownerKingdomId: map.myKingdomId,
        path: [capital.id, destination.id],
        departsAt: now - 45_000,
        arrivesAt: now + 160_000,
      },
    ],
  };
}
