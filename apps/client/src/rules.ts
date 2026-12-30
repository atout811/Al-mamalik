/**
 * The 7 unit types of the current battle system.
 */
import { V6_UNITS, type SimUnit } from '@mamalik/shared';

export const setCombatV6 = (_on: boolean): void => {};
export const isCombatV6 = (): boolean => true;

/** The 7 unit types a player can train and field. */
export const rosterUnits = (): readonly SimUnit[] => V6_UNITS as unknown as readonly SimUnit[];
/** Every unit id a card may list for a stack of troops. */
export const allUnitsNow = (): readonly SimUnit[] => V6_UNITS as unknown as readonly SimUnit[];
