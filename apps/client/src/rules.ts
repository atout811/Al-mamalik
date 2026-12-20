/**
 * Active combat ruleset: Combat Hex (12 v 12 single fighters, 7 V6 types, 7x10 hex board).
 */
import { V6_UNITS, type SimUnit } from '@mamalik/shared';

export const setCombatV6 = (_on: boolean): void => {};
export const isCombatV6 = (): boolean => true;

/** The 7 unit types fielded in Combat Hex. */
export const rosterUnits = (): readonly SimUnit[] => V6_UNITS as unknown as readonly SimUnit[];
/** Every unit id a card may list for a stack of troops. */
export const allUnitsNow = (): readonly SimUnit[] => V6_UNITS as unknown as readonly SimUnit[];
