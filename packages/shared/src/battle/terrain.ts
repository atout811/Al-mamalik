/**
 * Terrain rules helpers (GDD §8 "الأرض"): the ford lane, and what every board cell does, for the formation
 * editor and the replay. Pure; all numbers come from `config/battleSim.ts`.
 */
import { BATTLE_SIM, type BattleSimConfig, type SimTerrain } from '../config/battleSim.ts';
import { hashSeed } from '../random.ts';
import type { SimSideId } from './types.ts';

/** The ford lane of a river map: the same key (a region id) always gives the same lane; no key = middle. */
export function fordRow(key: string | number | undefined, cfg: BattleSimConfig = BATTLE_SIM): number {
  const rows = cfg.board.rows;
  if (key === undefined) return Math.floor(rows / 2);
  return hashSeed(`ford:${String(key)}`) % rows;
}

export type TerrainEffectKind =
  | 'water' // river lane: 2 rounds to cross, -25% damage while in it
  | 'ford' // the river's shallow lane: no delay, no penalty
  | 'tree' // tree cell: arrows do ×0.5 to whoever stands here; archers here also get +1 range
  | 'tree_near' // next to a tree: archers get +1 range and take ×0.5 from arrows
  | 'rock' // blocks the way
  | 'high_ground'; // defender back columns on a mountain: archers deal +20%

export interface TerrainCellEffect {
  /** Board x across both halves, and row. */
  readonly x: number;
  readonly y: number;
  /** Which half the cell is on; null = the gap between them. */
  readonly side: SimSideId | null;
  /** Column inside that half (0 = front line); null in the gap. */
  readonly col: number | null;
  readonly effect: TerrainEffectKind;
  /** One short Arabic line for the editor's cell hint. */
  readonly text: string;
}

const TEXT: Record<TerrainEffectKind, string> = {
  water: 'مية: العبور بياخد جولتين، والفرقة بتضرب أضعف 25%',
  ford: 'مخاضة: عدّي من غير تأخير ولا ضعف',
  tree: 'شجر: السهام بتوصل بنصها، والرماة بيشوفوا أبعد خانة',
  tree_near: 'جنب الشجر: الرماة بيشوفوا أبعد خانة وسهام العدو بنصها',
  rock: 'صخر: مفيش حد بيعدّي',
  high_ground: 'مرتفع: الرماة هنا بيضربوا أقوى 20%',
};

/** Every board cell that terrain changes. Cells not listed are plain. Cells sorted by x then y. */
export function terrainCellEffects(
  terrain: SimTerrain,
  fordKey?: string | number,
  cfg: BattleSimConfig = BATTLE_SIM,
): TerrainCellEffect[] {
  const { cols, rows, gap } = cfg.board;
  const side = (x: number): { side: SimSideId | null; col: number | null } =>
    x < cols
      ? { side: 'attacker', col: cols - 1 - x }
      : x < cols + gap
        ? { side: null, col: null }
        : { side: 'defender', col: x - cols - gap };
  const out = new Map<string, TerrainCellEffect>();
  const put = (x: number, y: number, effect: TerrainEffectKind): void => {
    out.set(`${x},${y}`, { x, y, ...side(x), effect, text: TEXT[effect] });
  };
  const ford = fordRow(fordKey, cfg);
  const feats = cfg.terrain[terrain];
  for (const f of feats) {
    if (f.kind === 'water') put(f.x, f.y, f.y === ford && f.x === cfg.terrainRules.riverX ? 'ford' : 'water');
    else put(f.x, f.y, f.kind === 'rock' ? 'rock' : 'tree');
  }
  if (terrain === 'river' && !feats.some((f) => f.x === cfg.terrainRules.riverX && f.y === ford))
    put(cfg.terrainRules.riverX, ford, 'ford');
  // Forest: cells next to a tree (archers there see further and are covered).
  const trees = feats.filter((f) => f.kind === 'tree');
  if (trees.length > 0) {
    for (let x = 0; x < cols * 2 + gap; x++)
      for (let y = 0; y < rows; y++) {
        if (out.has(`${x},${y}`)) continue;
        if (trees.some((t) => Math.max(Math.abs(t.x - x), Math.abs(t.y - y)) <= 1)) put(x, y, 'tree_near');
      }
  }
  // Mountain: the defender's own back columns are high ground.
  if (terrain === 'mountain') {
    for (let col = cfg.terrainRules.highGroundFromCol; col < cols; col++)
      for (let y = 0; y < rows; y++) put(cols + gap + col, y, 'high_ground');
  }
  return [...out.values()].sort((a, b) => a.x - b.x || a.y - b.y);
}
