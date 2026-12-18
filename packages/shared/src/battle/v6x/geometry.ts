/**
 * Combat V6x diagonal field geometry. The sim field is the portrait phone play area (width x height).
 * Defender (red) deploys from the top-left corner, attacker (teal) from the bottom-right corner.
 * Both sides use the same own-frame coordinates: `depth` = distance advanced along the screen diagonal from
 * their own corner (forward), `lateral` = signed offset across it. Teal's frame is red's rotated 180 degrees
 * about the field centre, so the two sides are exact mirror images and nothing is drawn rotated.
 */
import { BATTLE_SIM_V6X, type BattleSimV6xConfig, type V6xFormat } from '../../config/battleSimV6x.ts';
import type { V6xSideId } from './types.ts';

export interface V6xGeometry {
  readonly width: number;
  readonly height: number;
  /** Corner-to-corner length of the diagonal. */
  readonly length: number;
  /** Forward unit vector of a side (towards the enemy corner). */
  fwd(side: V6xSideId): { x: number; y: number };
  /** Lateral unit vector of a side (perpendicular to forward; positive lateral lies along it). */
  lat(side: V6xSideId): { x: number; y: number };
  depth(side: V6xSideId, x: number, y: number): number;
  lateral(side: V6xSideId, x: number, y: number): number;
  toWorld(side: V6xSideId, depth: number, lateral: number): { x: number; y: number };
  /** Widest a row at this depth can be without leaving the field on the corner side. */
  rowHalfWidth(depth: number, radius: number): number;
}

export function buildV6xGeometry(cfg: BattleSimV6xConfig = BATTLE_SIM_V6X): V6xGeometry {
  const w = cfg.arenaWidth;
  const h = cfg.arenaHeight;
  const length = Math.hypot(w, h);
  const dx = w / length;
  const dy = h / length;
  const fwd = (side: V6xSideId): { x: number; y: number } => (side === 'defender' ? { x: dx, y: dy } : { x: -dx, y: -dy });
  const lat = (side: V6xSideId): { x: number; y: number } => (side === 'defender' ? { x: -dy, y: dx } : { x: dy, y: -dx });
  const depth = (side: V6xSideId, x: number, y: number): number =>
    side === 'defender' ? x * dx + y * dy : length - (x * dx + y * dy);
  const lateral = (side: V6xSideId, x: number, y: number): number =>
    side === 'defender' ? -x * dy + y * dx : x * dy - y * dx;
  const toWorld = (side: V6xSideId, d: number, s: number): { x: number; y: number } => {
    const x = d * dx - s * dy;
    const y = d * dy + s * dx;
    return side === 'defender' ? { x, y } : { x: w - x, y: h - y };
  };
  const rowHalfWidth = (d: number, radius: number): number => Math.max(4, Math.min(cfg.deploy.maxHalfWidth, (w / h) * d - radius / dy - 0.5));
  return { width: w, height: h, length, fwd, lat, depth, lateral, toWorld, rowHalfWidth };
}

/** World position of a slot: row index (0 = front), column fraction in [-1, 1] of the row half-width. */
export function v6xSlotWorld(
  format: V6xFormat,
  side: V6xSideId,
  row: number,
  column: number,
  cfg: BattleSimV6xConfig = BATTLE_SIM_V6X,
): { x: number; y: number } {
  const geo = buildV6xGeometry(cfg);
  const depth = cfg.deploy.rowDepths[format][row] ?? cfg.deploy.rowDepths[format][0]!;
  const radius = cfg.formats[format].radius;
  return geo.toWorld(side, depth, (cfg.deploy.columns[column] ?? 0) * geo.rowHalfWidth(depth, radius));
}
