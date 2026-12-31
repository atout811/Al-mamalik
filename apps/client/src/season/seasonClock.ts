/**
 * The running season's speed and truce switch (a fast test season, docs/decisions.md 2026-12-02). Set from
 * every map payload; the cards that compute times on the phone (training, moving troops, upgrade preview,
 * army walk) scale with it. The server already sends real-time rates and completion times.
 */
import { NORMAL_CLOCK, type SeasonClock, type SeasonMapView } from '@mamalik/shared';

let current: SeasonClock = NORMAL_CLOCK;
let war = false;
let byHand = false;

export function setSeasonClock(map: Pick<SeasonMapView, 'season'>): void {
  current = map.season?.clock ?? NORMAL_CLOCK;
  war = map.season?.warRules === true;
  byHand = map.season?.assault === true;
}

export const seasonClock = (): SeasonClock => current;

/** The running season has the war rules of 2026-12-29. */
export const seasonWarRules = (): boolean => war;

/** Battles over land are led by hand, and the owner builds his defence (2026-12-31). */
export const seasonByHand = (): boolean => byHand;
