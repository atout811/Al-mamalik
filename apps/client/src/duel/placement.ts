import { crossings, mountainCrossings, type Squad, type Terrain } from './model.ts';
import { legalDrop } from '../../../../packages/shared/src/duel/plan.ts';

type Point = Pick<Squad, 'x' | 'y'>;
function nearest(value: number, guides: number[]) {
  return guides.reduce<number | undefined>(
    (best, g) =>
      Math.abs(value - g) <= 18 && (best === undefined || Math.abs(value - g) < Math.abs(value - best))
        ? g
        : best,
    undefined,
  );
}

/** Keep the grab offset. Preview and release use the same world-space destination.
 * Only intentional drags engage guides. No cell restrictions between guides. */
export function placement(
  plan: Squad[],
  s: Squad,
  terrain: Terrain,
  start: Point,
  end: Point,
  pixelsPerUnit: number,
) {
  const dx = end.x - start.x,
    dy = end.y - start.y;
  const x = s.x + dx,
    y = s.y + dy;
  const home = { x: s.x, y: s.y, kind: 'home' as const };
  if (Math.hypot(dx, dy) * pixelsPerUnit <= 10 || Math.hypot(dx, dy) <= 18) return home;
  if (!legalDrop(plan, s, x, y)) return { x, y, kind: 'blocked' as const };
  const allies = plan.filter((q) => q.side === s.side && q.id !== s.id);
  const gates = terrain === 'river' ? crossings : terrain === 'mountain' ? mountainCrossings : [];
  const gate = nearest(x, gates);
  const column = gate ?? nearest(x, [s.x, ...allies.map((q) => q.x)]);
  const row = nearest(y, [s.y, ...allies.map((q) => q.y)]);
  const goalX = column ?? x,
    goalY = row ?? y;
  if (!legalDrop(plan, s, goalX, goalY)) return { x, y, kind: 'free' as const };
  if (goalX === s.x && goalY === s.y) return home;
  return {
    x: goalX,
    y: goalY,
    kind: 'move' as const,
    column,
    row,
    gate: gate === undefined ? undefined : gates.indexOf(gate),
  };
}
