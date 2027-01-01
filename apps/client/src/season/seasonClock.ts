/**
 * The running season's speed and truce switch (a fast test season, docs/decisions.md 2026-12-02). Set from
 * every map payload; the cards that compute times on the phone (training, moving troops, upgrade preview,
 * army walk) scale with it. The server already sends real-time rates and completion times.
 */
import {
  ACTIVE_ECONOMY,
  NORMAL_CLOCK,
  realRate,
  type EraPlan,
  type SeasonClock,
  type SeasonMapView,
} from '@mamalik/shared';

let current: SeasonClock = NORMAL_CLOCK;
let war = false;
let byHand = false;
let active = false;
let eras: EraPlan | null = null;

export function setSeasonClock(map: Pick<SeasonMapView, 'season'>): void {
  current = map.season?.clock ?? NORMAL_CLOCK;
  war = map.season?.warRules === true;
  byHand = map.season?.assault === true;
  active = map.season?.activeEconomy === true;
  eras = map.season?.eraPlan ?? null;
}

export const seasonClock = (): SeasonClock => current;

/** The running season has the war rules of 2026-12-29. */
export const seasonWarRules = (): boolean => war;

/** Battles over land are led by hand, and the owner builds his defence (2026-12-31). */
export const seasonByHand = (): boolean => byHand;

/** Resources come from playing (ECO-03, 2027-01-01). */
export const seasonActive = (): boolean => active;

/** What a building gives in an hour of this season, in real hours. */
export const madePerHour = (perHour: number): number =>
  realRate(current, perHour * (active ? ACTIVE_ECONOMY.production : 1));

/** When the eras of the running season open. */
export const seasonEras = (): EraPlan | null => eras;
