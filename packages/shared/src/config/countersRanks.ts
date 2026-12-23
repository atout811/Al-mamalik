/**
 * Who beats whom, as shown to players. Copied from the "الكاونتر" table in `docs/characters/README.md`; it is a
 * design target (an edge, not a guarantee), not an input to the simulator.
 */
import type { V6xType } from './battleSimHex.ts';

export interface RanksCounter {
  readonly beats: readonly V6xType[];
  readonly losesTo: readonly V6xType[];
}

export const RANKS_COUNTERS: Readonly<Record<V6xType, RanksCounter>> = {
  shieldbearer: { beats: ['archer', 'cavalry'], losesTo: ['swordsman', 'sapper'] },
  swordsman: { beats: ['shieldbearer', 'halberdier'], losesTo: ['archer', 'sapper'] },
  halberdier: { beats: ['cavalry'], losesTo: ['swordsman', 'sapper'] },
  cavalry: { beats: ['archer', 'sapper', 'hakim'], losesTo: ['halberdier', 'shieldbearer'] },
  archer: { beats: ['swordsman', 'sapper'], losesTo: ['shieldbearer', 'cavalry'] },
  sapper: { beats: ['shieldbearer', 'halberdier'], losesTo: ['archer', 'cavalry'] },
  hakim: { beats: [], losesTo: ['cavalry'] },
};
