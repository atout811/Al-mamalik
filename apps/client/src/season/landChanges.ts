/** Which lands changed hands since the player last saw the map, and what this device remembers of them. */
import type { SeasonMapView } from '@mamalik/shared';

/** Region id to its owner's id (null: nobody). */
export type Owners = Readonly<Record<string, string | null>>;

export interface LandChange {
  /** The land's place in `map.regions`. */
  readonly index: number;
  readonly from: string | null;
  readonly to: string;
}

/** More than this in one go and the rest just appear on the map. */
export const MOST_SHOWN = 3;

export const ownersOf = (map: SeasonMapView): Owners =>
  Object.fromEntries(map.regions.map((r) => [r.id, r.ownerId]));

/** Lands I lost, then lands I won. A land missing from `seen` was never on this device, so it says nothing. */
export function landChanges(seen: Owners, map: SeasonMapView): LandChange[] {
  const me = map.myKingdomId;
  if (!me) return [];
  const lost: LandChange[] = [];
  const won: LandChange[] = [];
  map.regions.forEach((r, index) => {
    const from = seen[r.id];
    if (from === undefined || r.ownerId === null || r.ownerId === from) return;
    if (!map.kingdoms.some((k) => k.id === r.ownerId)) return;
    if (from === me) lost.push({ index, from, to: r.ownerId });
    else if (r.ownerId === me) won.push({ index, from, to: r.ownerId });
  });
  return [...lost, ...won];
}

/** The new map with these lands still in their old hands, until each one's turn to be shown. */
export function heldBack(map: SeasonMapView, waiting: readonly LandChange[]): SeasonMapView {
  if (!waiting.length) return map;
  const regions = [...map.regions];
  for (const c of waiting) {
    const r = regions[c.index];
    if (r) regions[c.index] = { ...r, ownerId: c.from, stabilizingUntil: null };
  }
  return { ...map, regions };
}

const KEY = 'mamalik.lands.';

export function readOwners(storage: Pick<Storage, 'getItem'> | null, kingdomId: string): Owners | null {
  try {
    const v: unknown = JSON.parse(storage?.getItem(KEY + kingdomId) ?? 'null');
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
    return Object.values(v).every((o) => o === null || typeof o === 'string') ? (v as Owners) : null;
  } catch {
    return null;
  }
}

export function writeOwners(
  storage: Pick<Storage, 'setItem'> | null,
  kingdomId: string,
  owners: Owners,
): void {
  try {
    storage?.setItem(KEY + kingdomId, JSON.stringify(owners));
  } catch {
    // Storage can be blocked; then only changes seen live are shown.
  }
}
