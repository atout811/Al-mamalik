/**
 * The ruleset of the season being played (owner setting, docs/decisions.md Combat V2). The server's lobby view says
 * `combatV2: true`; the season screen stores it here once, and every unit list (train, march, formation) asks
 * `rosterUnits()`. Default seasons keep the five-unit roster and nothing else changes.
 */
import { ALL_SIM_UNITS, SIM_UNITS, type SimUnit } from '@mamalik/shared';

let combatV2 = false;

export const setCombatV2 = (on: boolean): void => {
  combatV2 = on;
};
export const isCombatV2 = (): boolean => combatV2;

/** The units a player can see and field: the five, plus the catapult in Combat V2 seasons. */
export const rosterFor = (v2: boolean): readonly SimUnit[] => (v2 ? ALL_SIM_UNITS : SIM_UNITS);
export const rosterUnits = (): readonly SimUnit[] => rosterFor(combatV2);
