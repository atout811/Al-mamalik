/**
 * Combat V5 formation draft (pure, no Phaser): the squads and fort pieces being edited on a fine-cell arena.
 * The scene turns touches into calls here; the rules come from `@mamalik/shared` (`placementProblemV5`,
 * `legalDeployCell`, `deployFormationV5`), so the editor can never offer what the server would refuse.
 */
import {
  ALL_SIM_UNITS,
  autoFormationV5,
  BATTLE_SIM_V5,
  deployFormationV5,
  expandTemplateV5,
  legalDeployCell,
  placementProblemV5,
  squadFitsAt,
  squadMaxFor,
  type FormationCellV5,
  type FormationKind,
  type FortPieceCellV5,
  type PlacementCodeV5,
  type SimCounts,
  type SimSideId,
  type SimUnit,
  type SimV5Arena,
  type TemplateCellV5,
} from '@mamalik/shared';

export interface DraftV5 {
  cells: FormationCellV5[];
  fortPieces: FortPieceCellV5[];
}

/** Fine cells per squad footprint side (the 3 x 3 squad). */
export const K = BATTLE_SIM_V5.spacing;
/** A drop within this many fine cells of a legal cell snaps to it; farther away it is refused. */
export const SNAP_RADIUS = 2;

export const sideOf = (kind: FormationKind): SimSideId => (kind === 'attack' ? 'attacker' : 'defender');

const sameCell = (a: FormationCellV5, b: FormationCellV5) =>
  a.unit === b.unit && a.size === b.size && a.x === b.x && a.y === b.y;
const samePiece = (a: FortPieceCellV5, b: FortPieceCellV5) =>
  a.piece === b.piece && a.x === b.x && a.y === b.y;

export function sameDraftV5(a: DraftV5, b: DraftV5): boolean {
  return (
    a.cells.length === b.cells.length &&
    a.fortPieces.length === b.fortPieces.length &&
    a.cells.every((c, i) => sameCell(c, b.cells[i] as FormationCellV5)) &&
    a.fortPieces.every((p, i) => samePiece(p, b.fortPieces[i] as FortPieceCellV5))
  );
}

export const toDraftV5 = (v: {
  cells: readonly FormationCellV5[];
  fortPieces?: readonly FortPieceCellV5[];
}): DraftV5 => ({
  cells: v.cells.map((c) => ({ unit: c.unit, size: c.size, x: c.x, y: c.y })),
  fortPieces: (v.fortPieces ?? []).map((p) => ({ piece: p.piece, x: p.x, y: p.y })),
});

// ------------------------------------------------------------------------------------------- reasons

/** Why a spot was refused, in the player's words. */
export const PLACEMENT_REASON_AR: Readonly<Record<PlacementCodeV5, string>> = {
  too_many: 'وصلت أقصى عدد فرق للساحة دي',
  out_of_zone: 'برّه منطقة انتشارك',
  blocked: 'الأرض هنا ميّه أو صخر: مفيش فرقة تقف عليها',
  overlap: 'فيه فرقة تانية قريبة: سيب مسافة',
  wall: 'مفيش فرقة تقف على السور',
  tower: 'البرج للرماة بس',
  pieces_not_allowed: 'القطع للمدافع بس',
  piece_out_of_zone: 'قطعة الحصن لازم تفضل في أرضك',
  piece_blocked: 'مينفعش تتحط قطعة هنا',
  piece_overlap: 'فيه قطعة حصن تانية هنا',
  piece_count: 'عدد قطع الحصن زاد عن اللي حصنك يسمح بيه',
  fence_front: 'السياج لازم يتحط في الصفوف الأمامية',
};

// ------------------------------------------------------------------------------------------- dragging

export type ItemKind = 'squad' | 'piece';

export interface DragTarget {
  /** The fine cell the item would land on (the raw cell when refused). */
  x: number;
  y: number;
  ok: boolean;
  /** True when the raw cell was not legal but a legal one was close enough to snap to. */
  snapped: boolean;
  reason: string | null;
}

/** The draft with one squad or piece moved (no checks). */
export function moveItem(d: DraftV5, kind: ItemKind, index: number, x: number, y: number): DraftV5 {
  if (kind === 'squad') return { ...d, cells: d.cells.map((c, i) => (i === index ? { ...c, x, y } : c)) };
  return { ...d, fortPieces: d.fortPieces.map((p, i) => (i === index ? { ...p, x, y } : p)) };
}

/** The first problem (in words) of this draft with item `index` of `kind` moved to (x, y), or null. */
function problemAt(
  arena: SimV5Arena,
  side: SimSideId,
  d: DraftV5,
  kind: ItemKind,
  index: number,
  x: number,
  y: number,
): string | null {
  const moved = moveItem(d, kind, index, x, y);
  const p = placementProblemV5(arena, side, moved.cells, moved.fortPieces);
  return p ? PLACEMENT_REASON_AR[p.code] : null;
}

/**
 * Where a dragged squad or fort piece would land when released with its centre at (rawX, rawY) fine cells:
 * the nearest legal cell within `SNAP_RADIUS` (the raw cell first), else a refusal with the reason for the raw cell.
 */
export function dragTarget(
  arena: SimV5Arena,
  side: SimSideId,
  d: DraftV5,
  kind: ItemKind,
  index: number,
  rawX: number,
  rawY: number,
): DragTarget {
  const rx = Math.max(0, Math.min(arena.width - 1, Math.round(rawX)));
  const ry = Math.max(0, Math.min(arena.height - 1, Math.round(rawY)));
  const reason = problemAt(arena, side, d, kind, index, rx, ry);
  if (reason === null) return { x: rx, y: ry, ok: true, snapped: false, reason: null };
  let best: { x: number; y: number; cost: number } | null = null;
  for (let dy = -SNAP_RADIUS; dy <= SNAP_RADIUS; dy++)
    for (let dx = -SNAP_RADIUS; dx <= SNAP_RADIUS; dx++) {
      if (!dx && !dy) continue;
      const x = rx + dx;
      const y = ry + dy;
      if (x < 0 || y < 0 || x >= arena.width || y >= arena.height) continue;
      const cost = dx * dx + dy * dy;
      if (best && cost >= best.cost) continue;
      if (problemAt(arena, side, d, kind, index, x, y) === null) best = { x, y, cost };
    }
  if (best) return { x: best.x, y: best.y, ok: true, snapped: true, reason: null };
  return { x: rx, y: ry, ok: false, snapped: false, reason };
}

// ------------------------------------------------------------------------------------------- squads

/** Soldiers of each unit not yet in a squad. */
export function poolOf(d: DraftV5, roster: SimCounts): SimCounts {
  const out: SimCounts = {};
  for (const u of ALL_SIM_UNITS) {
    const used = d.cells.filter((c) => c.unit === u).reduce((n, c) => n + c.size, 0);
    const left = Math.max(0, Math.floor(roster[u] ?? 0) - used);
    if (left > 0) out[u] = left;
  }
  return out;
}

export const poolTotal = (pool: SimCounts): number => ALL_SIM_UNITS.reduce((n, u) => n + (pool[u] ?? 0), 0);

/** The nearest cell to (tx, ty) where a new squad of `unit` may stand, or null when the band is full. */
export function freeCellNear(
  arena: SimV5Arena,
  side: SimSideId,
  d: DraftV5,
  unit: SimUnit,
  tx: number,
  ty: number,
): { x: number; y: number } | null {
  const z = arena.zones[side];
  let best: { x: number; y: number; cost: number } | null = null;
  for (let y = z.y0; y <= z.y1; y++)
    for (let x = 0; x < arena.width; x++) {
      const cost = (x - tx) ** 2 + (y - ty) ** 2;
      if (best && cost >= best.cost) continue;
      if (squadFitsAt(arena, side, d.cells, d.fortPieces, unit, x, y)) best = { x, y, cost };
    }
  return best ? { x: best.x, y: best.y } : null;
}

/** Where a unit likes to stand: front row for melee, then behind (the shared role order). */
export function preferredSpot(arena: SimV5Arena, side: SimSideId, unit: SimUnit): { x: number; y: number } {
  const z = arena.zones[side];
  const depth = unit === 'archer' ? 0.55 : unit === 'healer' ? 0.75 : unit === 'catapult' ? 0.95 : 0.1;
  const span = z.y1 - z.y0;
  const y = side === 'attacker' ? z.y0 + depth * span : z.y1 - depth * span;
  return { x: Math.floor(arena.width / 2), y: Math.round(y) };
}

export type DraftResultV5 = { ok: true; draft: DraftV5; index: number } | { ok: false; why: string };

/** A new squad of `unit` from the soldiers not yet in a squad, at the nearest free legal cell. */
export function addSquadV5(
  arena: SimV5Arena,
  side: SimSideId,
  d: DraftV5,
  roster: SimCounts,
  unit: SimUnit,
): DraftResultV5 {
  const left = poolOf(d, roster)[unit] ?? 0;
  if (left <= 0) return { ok: false, why: 'مفيش جنود فاضيين من النوع ده' };
  if (d.cells.length >= arena.squadCap) return { ok: false, why: PLACEMENT_REASON_AR.too_many };
  const t = preferredSpot(arena, side, unit);
  const cell = freeCellNear(arena, side, d, unit, t.x, t.y);
  if (!cell) return { ok: false, why: 'مفيش مكان فاضي في منطقة انتشارك' };
  const size = Math.min(left, squadMaxFor(unit));
  return { ok: true, draft: { ...d, cells: [...d.cells, { unit, size, ...cell }] }, index: d.cells.length };
}

/** The most squad `index` can hold: its unit's squad maximum, and what the pool still has. */
export function sizeLimit(d: DraftV5, roster: SimCounts, index: number): { min: number; max: number } {
  const c = d.cells[index];
  if (!c) return { min: 1, max: 1 };
  const pool = poolOf(d, roster)[c.unit] ?? 0;
  return { min: 1, max: Math.max(c.size, Math.min(squadMaxFor(c.unit), c.size + pool)) };
}

/** Squad `index` set to `size` (clamped), taking from or returning to the pool. */
export function resizeSquadV5(d: DraftV5, roster: SimCounts, index: number, size: number): DraftV5 {
  const c = d.cells[index];
  if (!c) return d;
  const { min, max } = sizeLimit(d, roster, index);
  const next = Math.max(min, Math.min(max, Math.round(size)));
  if (next === c.size) return d;
  return { ...d, cells: d.cells.map((q, i) => (i === index ? { ...q, size: next } : q)) };
}

/** Half of squad `index` splits off into a new squad next to it (the nearest free legal cell). */
export function splitSquadV5(arena: SimV5Arena, side: SimSideId, d: DraftV5, index: number): DraftResultV5 {
  const c = d.cells[index];
  if (!c || c.size < 2) return { ok: false, why: 'الفرقة صغيرة: مينفعش تتقسم' };
  if (d.cells.length >= arena.squadCap) return { ok: false, why: PLACEMENT_REASON_AR.too_many };
  const cell = freeCellNear(arena, side, d, c.unit, c.x + K, c.y);
  if (!cell) return { ok: false, why: 'مفيش مكان فاضي جنبها' };
  const half = Math.floor(c.size / 2);
  const cells = d.cells.map((q, i) => (i === index ? { ...q, size: c.size - half } : q));
  cells.push({ unit: c.unit, size: half, ...cell });
  return { ok: true, draft: { ...d, cells }, index: cells.length - 1 };
}

export function removeSquadV5(d: DraftV5, index: number): DraftV5 {
  return { ...d, cells: d.cells.filter((_, i) => i !== index) };
}

// ------------------------------------------------------------------------------------------- whole formation

/** Every soldier in a squad, every squad legal: what the server will fight with. Fort pieces are kept as they are. */
export function finalizeDraft(
  arena: SimV5Arena,
  kind: FormationKind,
  d: DraftV5,
  roster: SimCounts,
): DraftV5 {
  const side = sideOf(kind);
  const fortPieces = kind === 'attack' ? [] : d.fortPieces;
  return {
    cells: deployFormationV5(arena, side, d.cells, roster, { fortPieces }).map((c) => ({ ...c })),
    fortPieces: fortPieces.map((p) => ({ ...p })),
  };
}

/** The built-in arrangement of all soldiers (fort pieces stay where they are). */
export function autoDraft(arena: SimV5Arena, kind: FormationKind, d: DraftV5, roster: SimCounts): DraftV5 {
  const fortPieces = kind === 'attack' ? [] : d.fortPieces;
  return {
    cells: autoFormationV5(arena, sideOf(kind), roster, kind, { fortPieces }).map((c) => ({ ...c })),
    fortPieces: fortPieces.map((p) => ({ ...p })),
  };
}

/** A template filled from the roster on this arena. */
export function draftFromTemplate(
  arena: SimV5Arena,
  kind: FormationKind,
  template: readonly TemplateCellV5[],
  roster: SimCounts,
  fortPieces: readonly FortPieceCellV5[],
): DraftV5 {
  const pieces = kind === 'attack' ? [] : fortPieces;
  return {
    cells: expandTemplateV5(arena, sideOf(kind), template, roster, { fortPieces: pieces }).map((c) => ({
      ...c,
    })),
    fortPieces: pieces.map((p) => ({ ...p })),
  };
}

/** Wire shapes: the server's schemas are strict, so nothing but these keys goes out. */
export const wireCells = (cells: readonly FormationCellV5[]) =>
  cells.map((c) => ({ unit: c.unit, size: c.size, x: c.x, y: c.y }));
export const wirePieces = (pieces: readonly FortPieceCellV5[]) =>
  pieces.map((p) => ({ piece: p.piece, x: p.x, y: p.y }));

/** The body of a defence save. */
export const defenceBody = (d: DraftV5) => ({
  cells: wireCells(d.cells),
  fortPieces: wirePieces(d.fortPieces),
});

// ------------------------------------------------------------------------------------------- board geometry

export interface BoardFit {
  /** Pixels per fine cell. */
  cell: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The arena fitted into a rectangle: as large as fits, centred. */
export function fitBoard(
  arena: Pick<SimV5Arena, 'width' | 'height'>,
  rect: { x: number; y: number; w: number; h: number },
): BoardFit {
  const cell = Math.max(1, Math.min(rect.w / arena.width, rect.h / arena.height));
  const w = cell * arena.width;
  const h = cell * arena.height;
  return { cell, x: rect.x + (rect.w - w) / 2, y: rect.y + (rect.h - h) / 2, w, h };
}

/** The centre of a squad (or piece) footprint, in pixels. */
export const cellCentre = (b: BoardFit, x: number, y: number) => ({
  x: b.x + (x + 0.5) * b.cell,
  y: b.y + (y + 0.5) * b.cell,
});

/** The (fractional) fine-cell coordinate under a pixel; round it for a cell. */
export const cellFromPixel = (b: BoardFit, px: number, py: number) => ({
  x: (px - b.x) / b.cell - 0.5,
  y: (py - b.y) / b.cell - 0.5,
});

/** The squad or piece nearest a pixel within `radius` px, or null. Pieces only when `pieces`. */
export function hitItem(
  b: BoardFit,
  d: DraftV5,
  pieces: boolean,
  px: number,
  py: number,
  radius = Math.max(K * 0.5 * b.cell + 4, 20),
): { kind: ItemKind; index: number } | null {
  let best: { kind: ItemKind; index: number; dist: number } | null = null;
  const list: { kind: ItemKind; index: number; x: number; y: number }[] = pieces
    ? d.fortPieces.map((p, index) => ({ kind: 'piece' as const, index, x: p.x, y: p.y }))
    : d.cells.map((c, index) => ({ kind: 'squad' as const, index, x: c.x, y: c.y }));
  for (const it of list) {
    const c = cellCentre(b, it.x, it.y);
    const dist = Math.hypot(c.x - px, c.y - py);
    if (dist <= radius && (!best || dist < best.dist)) best = { ...it, dist };
  }
  return best ? { kind: best.kind, index: best.index } : null;
}

/** True when a squad centred here would be a legal spot on bare ground (ignoring other squads): for the legal-ground hint. */
export const groundLegal = (arena: SimV5Arena, side: SimSideId, x: number, y: number): boolean =>
  legalDeployCell(arena, side, x, y);

// ------------------------------------------------------------------------------------------- attack presets

/**
 * The three built-in attack shapes (V4's wedge, wall and pincer) as V5 templates: the V4 board's rows spread
 * across the band's width and its columns step back from the front line. `expandTemplateV5` then moves any
 * squad the ground does not allow.
 */
export function presetTemplateV5(
  arena: SimV5Arena,
  side: SimSideId,
  v4: readonly { unit: SimUnit; share: number; col: number; row: number }[],
): TemplateCellV5[] {
  const z = arena.zones[side];
  const rowStep = (arena.width - 2 * (K + 1)) / 4;
  return v4.map((c) => {
    const x = Math.round(K + 1 + c.row * rowStep);
    const depth = c.col * (K + 1);
    const y = side === 'attacker' ? z.y0 + 1 + depth : z.y1 - 1 - depth;
    return { unit: c.unit, share: c.share, x, y };
  });
}
