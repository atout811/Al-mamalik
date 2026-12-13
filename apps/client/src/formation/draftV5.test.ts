import { describe, expect, it } from 'vitest';
import {
  arenaV5For,
  placementProblemV5,
  validateFormationV5,
  type FormationCellV5,
  type SimCounts,
} from '@mamalik/shared';
import {
  addSquadV5,
  autoDraft,
  cellCentre,
  cellFromPixel,
  defenceBody,
  dragTarget,
  finalizeDraft,
  fitBoard,
  freeCellNear,
  hitItem,
  moveItem,
  poolOf,
  PLACEMENT_REASON_AR,
  presetTemplateV5,
  removeSquadV5,
  resizeSquadV5,
  sameDraftV5,
  splitSquadV5,
  type DraftV5,
} from './draftV5.ts';
import { ATTACK_PRESETS, applyPresetV5 } from './forecast.ts';

const plain = arenaV5For({ terrain: 'plain', key: 'test:plain', fortLevel: 2 });
const river = arenaV5For({ terrain: 'river', key: 'test:river' });
const ROSTER: SimCounts = { spearman: 40, archer: 20, cavalry: 8, catapult: 4 };

const attackDraft = (): DraftV5 => autoDraft(plain, 'attack', { cells: [], fortPieces: [] }, ROSTER);
const placed = (d: DraftV5) => placementProblemV5(plain, 'attacker', d.cells);

describe('V5 drag legality and snapping', () => {
  it('the auto arrangement is legal, holds every soldier and the server would accept it', () => {
    const d = attackDraft();
    expect(placed(d)).toBeNull();
    expect(poolOf(d, ROSTER)).toEqual({});
    expect(
      validateFormationV5({ arena: plain, kind: 'attack', cells: d.cells, available: ROSTER }),
    ).toBeNull();
  });

  it('a free legal cell in my band is accepted exactly where it is dropped', () => {
    const d = attackDraft();
    const without = removeSquadV5(d, 0);
    const free = freeCellNear(plain, 'attacker', without, 'spearman', 3, plain.zones.attacker.y1 - 1);
    expect(free).not.toBeNull();
    const t = dragTarget(plain, 'attacker', d, 'squad', 0, free?.x ?? 0, free?.y ?? 0);
    expect(t).toMatchObject({ ok: true, snapped: false, reason: null });
    const moved = moveItem(d, 'squad', 0, t.x, t.y);
    expect(placed(moved)).toBeNull();
  });

  it('refuses the enemy band with a reason and does not move the squad', () => {
    const d = attackDraft();
    const e = plain.zones.defender;
    const t = dragTarget(plain, 'attacker', d, 'squad', 0, 18, e.y0 + 3);
    expect(t.ok).toBe(false);
    expect(t.reason).toBe(PLACEMENT_REASON_AR.out_of_zone);
  });

  it('refuses dropping on top of another squad, and snaps to a legal cell only when one is within reach', () => {
    const d = attackDraft();
    const other = d.cells[1] as FormationCellV5;
    // Exactly on another squad: the nearest legal cell is farther than the snap radius.
    const onTop = dragTarget(plain, 'attacker', d, 'squad', 0, other.x, other.y);
    expect(onTop.ok).toBe(false);
    expect(onTop.reason).toBe(PLACEMENT_REASON_AR.overlap);
    // One cell short of legal spacing: snaps out to the nearest legal cell.
    const near = dragTarget(plain, 'attacker', d, 'squad', 0, other.x + 2, other.y);
    expect(near.ok).toBe(true);
    expect(near.snapped).toBe(true);
    expect(placed(moveItem(d, 'squad', 0, near.x, near.y))).toBeNull();
  });

  it('refuses water, and a bridge or dry ground in the river band is the player to place on', () => {
    const rows = river.rows;
    const y = river.zones.attacker.y0;
    const water = rows.findIndex((r, i) => i >= y && i <= river.zones.attacker.y1 && r.includes('~'));
    if (water >= 0) {
      const x = (rows[water] as string).indexOf('~');
      const d: DraftV5 = {
        cells: [{ unit: 'spearman', size: 10, x: 18, y: river.zones.attacker.y1 - 1 }],
        fortPieces: [],
      };
      const t = dragTarget(river, 'attacker', d, 'squad', 0, x, water);
      // Either refused with the ground reason or snapped to dry ground; never left on the water.
      if (!t.ok) expect(t.reason).toBe(PLACEMENT_REASON_AR.blocked);
      else expect(rows[t.y]?.[t.x]).not.toBe('~');
    }
  });

  it('clamps a drop off the board to the edge instead of throwing', () => {
    const d = attackDraft();
    const t = dragTarget(plain, 'attacker', d, 'squad', 0, -50, 999);
    expect(t.x).toBeGreaterThanOrEqual(0);
    expect(t.x).toBeLessThanOrEqual(2);
    expect(t.y).toBeLessThanOrEqual(plain.height - 1);
    expect(t.y).toBeGreaterThanOrEqual(plain.height - 3);
  });
});

describe('V5 squads', () => {
  it('adding a squad takes soldiers from the pool and places it legally', () => {
    const roster: SimCounts = { spearman: 40 };
    const start = autoDraft(plain, 'attack', { cells: [], fortPieces: [] }, { spearman: 30 });
    expect(poolOf(start, roster).spearman).toBe(10);
    const r = addSquadV5(plain, 'attacker', start, roster, 'spearman');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.cells).toHaveLength(start.cells.length + 1);
    expect(placed(r.draft)).toBeNull();
    expect(poolOf(r.draft, roster)).toEqual({});
    expect(addSquadV5(plain, 'attacker', r.draft, roster, 'spearman')).toMatchObject({ ok: false });
  });

  it('resizing is bounded by the pool and the unit maximum; removing returns soldiers to the pool', () => {
    const roster: SimCounts = { cavalry: 8 };
    const d = autoDraft(plain, 'attack', { cells: [], fortPieces: [] }, roster);
    const total = (x: DraftV5) => x.cells.reduce((n, c) => n + c.size, 0);
    expect(total(d)).toBe(8);
    const smaller = resizeSquadV5(d, roster, 0, 3);
    expect(total(smaller)).toBe(3);
    expect(poolOf(smaller, roster).cavalry).toBe(5);
    expect(resizeSquadV5(smaller, roster, 0, 99).cells[0]?.size).toBe(8);
    expect(poolOf(removeSquadV5(d, 0), roster).cavalry).toBe(8);
  });

  it('splitting halves a squad into a new legal one', () => {
    const d: DraftV5 = { cells: [{ unit: 'spearman', size: 21, x: 18, y: 36 }], fortPieces: [] };
    const r = splitSquadV5(plain, 'attacker', d, 0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.draft.cells.map((c) => c.size)).toEqual([11, 10]);
    expect(placed(r.draft)).toBeNull();
    expect(
      splitSquadV5(plain, 'attacker', { cells: [{ unit: 'levy', size: 1, x: 5, y: 40 }], fortPieces: [] }, 0),
    ).toMatchObject({
      ok: false,
    });
  });

  it('finalising puts every soldier in a squad (leftover soldiers join one)', () => {
    const small: DraftV5 = { cells: [{ unit: 'spearman', size: 10, x: 18, y: 36 }], fortPieces: [] };
    const full = finalizeDraft(plain, 'attack', small, { spearman: 25, archer: 5 });
    const sum = (u: string) => full.cells.filter((c) => c.unit === u).reduce((n, c) => n + c.size, 0);
    expect(sum('spearman')).toBe(25);
    expect(sum('archer')).toBe(5);
    expect(placed(full)).toBeNull();
  });
});

describe('V5 save payload and board geometry', () => {
  it('the defence body carries only the keys the strict server schema allows', () => {
    const d: DraftV5 = {
      cells: [{ unit: 'archer', size: 12, x: 10, y: 5, ...({ extra: 1 } as object) } as FormationCellV5],
      fortPieces: [{ piece: 'wall', x: 18, y: 9, ...({ more: 2 } as object) } as never],
    };
    expect(defenceBody(d)).toEqual({
      cells: [{ unit: 'archer', size: 12, x: 10, y: 5 }],
      fortPieces: [{ piece: 'wall', x: 18, y: 9 }],
    });
  });

  it('sameDraftV5 sees a moved squad and ignores identity', () => {
    const a = attackDraft();
    expect(sameDraftV5(a, { cells: a.cells.map((c) => ({ ...c })), fortPieces: [] })).toBe(true);
    expect(sameDraftV5(a, moveItem(a, 'squad', 0, 3, 40))).toBe(false);
  });

  it('fits the 36 x 48 arena to a phone width and round-trips pixels to cells', () => {
    const b = fitBoard(plain, { x: 0, y: 130, w: 390, h: 540 });
    expect(b.cell).toBeCloseTo(390 / 36, 5);
    expect(b.x).toBeCloseTo(0, 5);
    const c = cellCentre(b, 12, 40);
    const back = cellFromPixel(b, c.x, c.y);
    expect(Math.round(back.x)).toBe(12);
    expect(Math.round(back.y)).toBe(40);
    // A short screen shrinks the board to the height and centres it sideways.
    const short = fitBoard(plain, { x: 0, y: 130, w: 390, h: 336 });
    expect(short.cell).toBeCloseTo(7, 5);
    expect(short.x).toBeGreaterThan(0);
  });

  it('hit-tests the nearest squad within a finger, and nothing far away', () => {
    const b = fitBoard(plain, { x: 0, y: 130, w: 390, h: 540 });
    const d = attackDraft();
    const s = d.cells[2] as FormationCellV5;
    const c = cellCentre(b, s.x, s.y);
    expect(hitItem(b, d, false, c.x + 3, c.y - 2)).toEqual({ kind: 'squad', index: 2 });
    expect(hitItem(b, d, true, c.x, c.y)).toBeNull();
    expect(hitItem(b, d, false, 1, 1)).toBeNull();
  });
});

describe('V5 attack presets', () => {
  it('each preset lays the whole army out legally on the arena', () => {
    for (const p of ATTACK_PRESETS) {
      const t = presetTemplateV5(plain, 'attacker', p.cells);
      expect(t.every((c) => c.x >= 0 && c.x < plain.width)).toBe(true);
      const cells = applyPresetV5(p.id, ROSTER, plain);
      expect(placementProblemV5(plain, 'attacker', cells)).toBeNull();
      expect(cells.reduce((n, c) => n + c.size, 0)).toBe(72);
    }
  });
});
