interface SupplyMap {
  regions: readonly { id: string; ownerKingdomId: string | null }[];
  edges: readonly { a: string; b: string }[];
  myKingdomId: string;
}

/** Region ids reachable from the capital by walking only through owned regions. */
export function suppliedRegions(map: SupplyMap, capitalId: string | null): Set<string> {
  const mine = new Set(map.regions.filter((r) => r.ownerKingdomId === map.myKingdomId).map((r) => r.id));
  const seen = new Set<string>();
  if (!capitalId || !mine.has(capitalId)) return seen;
  const queue = [capitalId];
  seen.add(capitalId);
  for (const at of queue) {
    for (const { a, b } of map.edges) {
      const next = a === at ? b : b === at ? a : null;
      if (next && mine.has(next) && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** Round neutral strength into a range for display. */
export function banditEstimate(troops: number): string {
  if (troops <= 0) return '0';
  const step = troops < 30 ? 5 : 10;
  if (troops < step) return String(troops);
  const low = Math.max(step, Math.floor((troops * 0.75) / step) * step);
  const high = Math.ceil((troops * 1.25) / step) * step;
  return `${low}–${high}`;
}
