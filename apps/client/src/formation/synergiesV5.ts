import {
  BATTLE_SIM_V5,
  type FormationCellV5,
  type SimPieceKind,
  type SimSideId,
  type SimSynergyId,
  type SimUnit,
  type SimV5Arena,
} from '@mamalik/shared';

export interface SynergyTetherV5 {
  readonly synergy: SimSynergyId;
  readonly label: string;
  readonly color: number;
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly from: { readonly x: number; readonly y: number };
  readonly to: { readonly x: number; readonly y: number };
}

export const SYNERGY_LABELS_V5: Readonly<Record<SimSynergyId, string>> = {
  phalanx: 'تلاحم',
  guardedBackline: 'حماية',
  healerSanctuary: 'حرم الحكيم',
};

const GOLD = 0xf2c14e;
const EMERALD = 0x2e8b57;

const isLine = (u: SimUnit): boolean => u === 'spearman' || u === 'swordsman';
const isGuard = (u: SimUnit): boolean => u === 'levy' || u === 'swordsman' || u === 'spearman';
const isRanged = (u: SimUnit): boolean => u === 'archer' || u === 'catapult';
const chebyshev = (ax: number, ay: number, bx: number, by: number): number =>
  Math.max(Math.abs(ax - bx), Math.abs(ay - by));

/**
 * Compute active Combat V5 spatial synergy tethers from placed formation cells, matching
 * `packages/shared/src/battle/v5/sim.ts` geometry (`BATTLE_SIM_V5.geometry`).
 * When `selectedIndex` is provided, only tethers involving that squad are returned.
 */
export function computeSynergyTethersV5(args: {
  readonly cells: readonly FormationCellV5[];
  readonly fortPieces: readonly { readonly piece: SimPieceKind; readonly x: number; readonly y: number }[];
  readonly side: SimSideId;
  readonly arena: Pick<SimV5Arena, 'terrain'>;
  readonly selectedIndex?: number | null;
}): SynergyTetherV5[] {
  const { cells, fortPieces, side, arena, selectedIndex = null } = args;
  const geo = BATTLE_SIM_V5.geometry;
  const minAllies = BATTLE_SIM_V5.base.synergies?.healerSanctuary.minAllies ?? 2;
  const highGroundMaxY = BATTLE_SIM_V5.arena.highGroundMaxY;

  const hasTowerAt = (x: number, y: number): boolean =>
    fortPieces.some((p) => p.piece === 'tower' && chebyshev(x, y, p.x, p.y) <= geo.onPieceDistance);

  const isHighGround = (c: FormationCellV5): boolean =>
    side === 'defender' && arena.terrain === 'mountain' && c.unit === 'archer' && c.y <= highGroundMaxY;

  const isGuardedEligible = (c: FormationCellV5): boolean =>
    isRanged(c.unit) && !hasTowerAt(c.x, c.y) && !isHighGround(c);

  const forwardDelta = (front: FormationCellV5, back: FormationCellV5): number =>
    side === 'attacker' ? back.y - front.y : front.y - back.y;

  const tethers: SynergyTetherV5[] = [];
  const seen = new Set<string>();
  const add = (synergy: SimSynergyId, i: number, j: number, color: number) => {
    if (selectedIndex !== null && i !== selectedIndex && j !== selectedIndex) return;
    const lo = Math.min(i, j);
    const hi = Math.max(i, j);
    const key = `${synergy}:${lo}-${hi}`;
    if (seen.has(key)) return;
    seen.add(key);
    const a = cells[i];
    const b = cells[j];
    if (!a || !b) return;
    tethers.push({
      synergy,
      label: SYNERGY_LABELS_V5[synergy],
      color,
      fromIndex: i,
      toIndex: j,
      from: { x: a.x, y: a.y },
      to: { x: b.x, y: b.y },
    });
  };

  // 1) Phalanx: same-side spearman/swordsman within lateral & depth window.
  for (let i = 0; i < cells.length; i++) {
    const a = cells[i];
    if (!a || !isLine(a.unit)) continue;
    for (let j = i + 1; j < cells.length; j++) {
      const b = cells[j];
      if (!b || !isLine(b.unit)) continue;
      if (Math.abs(a.x - b.x) <= geo.phalanxLateral && Math.abs(a.y - b.y) <= geo.phalanxDepth) {
        add('phalanx', i, j, GOLD);
      }
    }
  }

  // 2) Guarded backline: eligible archer/catapult with a melee guard ahead within guardForward/guardLateral.
  for (let i = 0; i < cells.length; i++) {
    const back = cells[i];
    if (!back || !isGuardedEligible(back)) continue;
    for (let j = 0; j < cells.length; j++) {
      if (i === j) continue;
      const front = cells[j];
      if (!front || !isGuard(front.unit)) continue;
      const ahead = forwardDelta(front, back);
      if (ahead > 0 && ahead <= geo.guardForward && Math.abs(front.x - back.x) <= geo.guardLateral) {
        add('guardedBackline', i, j, GOLD);
        break;
      }
    }
  }

  // 3) Healer sanctuary: healer with >= minAllies non-healer allies within sanctuaryRadius.
  for (let i = 0; i < cells.length; i++) {
    const h = cells[i];
    if (!h || h.unit !== 'healer') continue;
    const adj: number[] = [];
    for (let j = 0; j < cells.length; j++) {
      if (i === j) continue;
      const q = cells[j];
      if (!q || q.unit === 'healer') continue;
      if (chebyshev(h.x, h.y, q.x, q.y) <= geo.sanctuaryRadius) adj.push(j);
    }
    if (adj.length >= minAllies) {
      for (const j of adj) add('healerSanctuary', i, j, EMERALD);
    }
  }

  return tethers;
}
