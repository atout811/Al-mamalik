/**
 * Leaves what stands outside the screen out of the drawing. Phaser 4 sends every visible object to the graphics
 * card wherever it stands, and at the close zoom three quarters of the map's pieces are outside the view.
 */
export type CullView = {
  readonly x: number;
  readonly y: number;
  readonly right: number;
  readonly bottom: number;
};

type Placed = {
  cameraFilter: number;
  type?: string;
  x?: number;
  y?: number;
  displayWidth?: number;
  displayHeight?: number;
};

/** World px kept round the view for pieces with no size of their own (containers: armies, work sites). */
const AROUND = 120;

/** Set or clear camera `id` in each object's filter. Returns how many are left out. */
export function cullOutside(list: readonly object[], id: number, view: CullView): number {
  let out = 0;
  for (const item of list) {
    const o = item as Placed;
    // A Graphics says nothing about where its lines are, so it is always drawn.
    if (o.x === undefined || o.y === undefined || o.type === 'Graphics') continue;
    // A container left at the origin holds pieces placed in world units (the guide's dimmed lands).
    if (o.type === 'Container' && o.x === 0 && o.y === 0) continue;
    // Any origin and any rotation stay within width + height of the anchor.
    const reach = Math.abs(o.displayWidth ?? 0) + Math.abs(o.displayHeight ?? 0) || AROUND;
    if (
      o.x + reach < view.x ||
      o.x - reach > view.right ||
      o.y + reach < view.y ||
      o.y - reach > view.bottom
    ) {
      o.cameraFilter |= id;
      out += 1;
    } else o.cameraFilter &= ~id;
  }
  return out;
}
