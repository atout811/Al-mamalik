/** Integrity checks so a balance edit can't leave the config tables pointing at nothing. */
import { expect, it } from 'vitest';
import { RESOURCE_IDS, RESOURCES } from './resources.ts';
import { TERRAIN_IDS, TERRAINS } from './terrain.ts';

it('every table is keyed by its own id and named in Arabic', () => {
  for (const id of TERRAIN_IDS) expect(TERRAINS[id].id).toBe(id);
  expect(RESOURCES.map((r) => r.id)).toEqual([...RESOURCE_IDS]);
  for (const def of [...RESOURCES, ...Object.values(TERRAINS)]) expect(def.nameAr.trim()).not.toBe('');
});
