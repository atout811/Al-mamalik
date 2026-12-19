/**
 * The ruleset of the season being played (owner setting, docs/decisions.md Combat V2 / V3). The server's lobby
 * view says `combatV2: true` or `combatV3: true`; the season screen stores it here once, and every unit list
 * (train, march, formation) asks `rosterUnits()`. Default seasons keep the five-unit roster and nothing else
 * changes.
 */
import { ALL_SIM_UNITS, COMBAT_V2_UNITS, SIM_UNITS, V6_UNITS, type SimUnit } from '@mamalik/shared';

let combatV2 = false;
let combatV3 = false;
let combatV4 = false;
let combatV5 = false;
let combatV6 = false;

export const setCombatV2 = (on: boolean): void => {
  combatV2 = on;
};
export const isCombatV2 = (): boolean => combatV2;

export const setCombatV3 = (on: boolean): void => {
  combatV3 = on;
};
export const isCombatV3 = (): boolean => combatV3;

/** Combat V4 seasons deploy all troops from the opening frame. */
export const setCombatV4 = (on: boolean): void => {
  combatV4 = on;
};
export const isCombatV4 = (): boolean => combatV4;

/** Combat V5 seasons: free-form deployment on a fine-cell arena, cavalry and catapults from the start. */
export const setCombatV5 = (on: boolean): void => {
  combatV5 = on;
};
export const isCombatV5 = (): boolean => combatV5;

/** Combat V6 seasons: 12 v 12 single fighters on the diagonal field, kingdom-wide levels. */
export const setCombatV6 = (on: boolean): void => {
  combatV6 = on;
};
export const isCombatV6 = (): boolean => combatV6;

/** The units a player can see and field: 5 in default, +catapult in Combat V2, +cavalry in Combat V3. */
export const rosterFor = (v2: boolean, v3 = false, v5 = false): readonly SimUnit[] =>
  v3 || v5 ? ALL_SIM_UNITS : v2 ? COMBAT_V2_UNITS : SIM_UNITS;
export const rosterUnits = (): readonly SimUnit[] =>
  // Combat V6 fields the seven V6 types (their ids are not all `SimUnit`s; every caller only indexes by id).
  combatV6 ? (V6_UNITS as unknown as readonly SimUnit[]) : rosterFor(combatV2, combatV3, combatV5);
/** Every unit id a card may list for a stack of troops in the current season (V6: the seven V6 types). */
export const allUnitsNow = (): readonly SimUnit[] =>
  combatV6 ? (V6_UNITS as unknown as readonly SimUnit[]) : ALL_SIM_UNITS;
