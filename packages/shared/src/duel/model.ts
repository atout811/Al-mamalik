import type { SimUnit } from '../config/battleSim.ts';
export type Terrain = 'plain' | 'river' | 'forest' | 'mountain';
export type Squad = { id: number; side: 0 | 1; unit: SimUnit; size: number; x: number; y: number };
export type Pose = Squad & { action: 'idle' | 'run' | 'strike' | 'fall'; target?: number };
export type Frame = { ms: number; units: Pose[] };
export type Duel = { frames: Frame[]; winner: 0 | 1 | null };
export const crossings = [90, 300, 510];
export const radius = 20;
export const dt = 100;
// World 600 x 800. Side 0 blue bottom (y 490..770), side 1 red top (30..310), x 30..570.
// River y 355..445. The center allows two 40px squads beside a centered front rank.
export const halfWidths = [55, 60, 55];
// Prototype geography, in world pixels. The forest is passable.
export const forest = [
  { x: 155, y: 215, r: 72 },
  { x: 445, y: 585, r: 72 },
  { x: 155, y: 585, r: 72 },
  { x: 445, y: 215, r: 72 },
  { x: 300, y: 400, r: 75 },
];
export const mountainCrossings = [65, 300, 535];
export const mountainHalfWidths = [65, 41, 65];
// Only the rear third of the deployment zone counts as elevated.
export const highGroundY = 123;
