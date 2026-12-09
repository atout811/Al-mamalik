/**
 * The ruleset of the season being played (owner setting, docs/decisions.md Combat V2 / V3). The server's lobby
 * view says `combatV2: true` or `combatV3: true`; the season screen stores it here once, and every unit list
 * (train, march, formation) asks `rosterUnits()`. Default seasons keep the five-unit roster and nothing else
 * changes.
 */
import { ALL_SIM_UNITS, COMBAT_V2_UNITS, SIM_UNITS, type SimUnit } from '@mamalik/shared';

let combatV2 = false;
let combatV3 = false;
let combatV4 = false;

export const setCombatV2 = (on: boolean): void => {
  combatV2 = on;
};
export const isCombatV2 = (): boolean => combatV2;

export const setCombatV3 = (on: boolean): void => {
  combatV3 = on;
};
export const isCombatV3 = (): boolean => combatV3;

/** Combat V4 seasons: reserves are open (any number of reserve squads; the board stays capped). */
export const setCombatV4 = (on: boolean): void => {
  combatV4 = on;
};
export const isCombatV4 = (): boolean => combatV4;

/** The units a player can see and field: 5 in default, +catapult in Combat V2, +cavalry in Combat V3. */
export const rosterFor = (v2: boolean, v3 = false): readonly SimUnit[] =>
  v3 ? ALL_SIM_UNITS : v2 ? COMBAT_V2_UNITS : SIM_UNITS;
export const rosterUnits = (): readonly SimUnit[] => rosterFor(combatV2, combatV3);
