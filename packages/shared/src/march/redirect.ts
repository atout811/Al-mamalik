import { findRoute, marchLegHours, type MarchEdge, type MarchRegion } from '../army/march.ts';
import type { ArmyPosition } from './march.ts';

export interface RoadRedirect {
  path: string[];
  startFraction: number;
  hours: number;
  /** A friendly end of the road that the army can use as an origin for its next return. */
  home: string;
}

export function redirectRoute(
  regions: readonly MarchRegion[],
  roads: readonly MarchEdge[],
  owned: ReadonlySet<string>,
  position: ArmyPosition,
  target: string,
): RoadRedirect | null {
  const currentRoad = roads.find(
    ({ a, b }) => (a === position.from && b === position.to) || (b === position.from && a === position.to),
  );
  if (!currentRoad && position.from !== position.to) return null;
  const allowed = (id: string) => owned.has(id) || id === target;
  const continuation = roads.filter((r) => r !== currentRoad && allowed(r.a) && allowed(r.b));
  const terrain = new Map(regions.map((r) => [r.id, r.terrain]));
  let best: RoadRedirect | null = null;
  const directions = [
    { behind: position.from, ahead: position.to, fraction: position.progress },
    { behind: position.to, ahead: position.from, fraction: 1 - position.progress },
  ];
  for (const { behind, ahead, fraction } of directions) {
    if (!allowed(ahead)) continue;
    const home = owned.has(ahead) ? ahead : owned.has(behind) ? behind : null;
    const aheadTerrain = terrain.get(ahead);
    if (!home || !aheadTerrain) continue;
    const onward = findRoute(regions, continuation, ahead, target);
    if (!onward) continue;
    const partialHours = currentRoad
      ? (1 - fraction) * marchLegHours(aheadTerrain, currentRoad.crossesRiver)
      : 0;
    const hours = partialHours + onward.hours;
    // Postgres stores start_fraction as real and requires it to be below 1.
    const atJunction = Math.fround(fraction) === 1;
    const skipFirstRoad = !!currentRoad && atJunction && onward.path.length > 1;
    const path = currentRoad && !skipFirstRoad ? [behind, ...onward.path] : onward.path;
    const startFraction = currentRoad && !skipFirstRoad ? Math.min(fraction, 1 - 2 ** -24) : 0;
    if (path.length < 2) continue;
    if (!best || hours < best.hours || (hours === best.hours && behind < (best.path[0] ?? ''))) {
      best = { path, startFraction, hours, home };
    }
  }
  return best;
}
