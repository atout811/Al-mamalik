/** Where her parts are on the field, however she leans or lies. No drawing here. */
export interface Lying {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Degrees: 180 lies on her back. */
  readonly roll: number;
}
type Point = { x: number; y: number };

const turned = (p: Point, degrees: number): Point => {
  const a = (degrees * Math.PI) / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
};

/** A place on her body, given in her own measure, on the field. */
export function placeOn(her: Lying, x: number, y: number): Point {
  const p = turned({ x, y }, her.roll);
  return { x: her.x + p.x * her.size, y: her.y + p.y * her.size };
}

/** Whether this place on the field is on her: body, legs or claws. */
export function onHer(her: Lying, p: Point): boolean {
  const d = turned({ x: (p.x - her.x) / her.size, y: (p.y - her.y) / her.size }, -her.roll);
  return Math.hypot(d.x / 104, (d.y - 4) / 74) <= 1 || Math.hypot(Math.abs(d.x) - 88, d.y - 74) <= 44;
}
