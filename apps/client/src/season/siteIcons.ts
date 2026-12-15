import type { MapSiteKind } from '@mamalik/shared';

/** Texture (and frame) per site kind, drawn to fit a box of `SITE_BOX` px. */
export const SITE_ICON: Record<MapSiteKind, { key: string; frame?: number }> = {
  farmland: { key: 'v2:farm' },
  forest: { key: 'ts:tree:3', frame: 0 },
  quarry: { key: 'v2:quarry' },
  iron_mine: { key: 'v2:ironmine' },
  pasture: { key: 'ts:sheep:idle', frame: 0 },
  gold_vein: { key: 'ts:goldstone:4' },
};
