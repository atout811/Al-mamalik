/** Where a cell of the old Hex board (`sim_version` 11 and 12, stored replays only) sits on screen. */
import { type HexCell } from './types.ts';

export const hexCellX = (p: HexCell): number => p.c + (p.r & 1 ? 0.5 : 0);
export const hexCellY = (p: HexCell): number => p.r * 0.866;
