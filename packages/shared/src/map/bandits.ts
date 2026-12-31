/** Old bandit ids → the V6 role that does the same job (levy = front-line shield, healer = hakim). */
export const BANDIT_V6_ID: Readonly<Record<string, string>> = {
  levy: 'shieldbearer',
  swordsman: 'swordsman',
  spearman: 'halberdier',
  archer: 'archer',
  healer: 'hakim',
  cavalry: 'cavalry',
  // Retired unit, never a bandit: old seasons' stored garrisons and scout reports may still hold the id.
  catapult: 'sapper',
};

/**
 * Tactical Ranks neutral garrison (owner decision 2026-12-21): scales neutral regions to 35..90 soldiers
 * across 3–6 squads by region richness/stars (`poor` ~35–45, `normal` ~55–70, `rich` ~75–90).
 */
export const BANDIT_RANKS_SCALE = 1.65;
export const BANDIT_V6 = { min: 35, max: 90 } as const;

/**
 * Bandits for a Tactical Ranks season. Maps mapgen ids to active unit ids and scales to 35..90 soldiers,
 * keeping the mix (largest remainder) with at least 5 soldiers per present type whenever the target allows.
 */
export function banditsToV6(
  old: Readonly<Record<string, number | undefined>>,
  /** Exact head count instead of the scaled one (landmark guards). */
  size?: number,
): Record<string, number> {
  const merged: Record<string, number> = {};
  for (const [id, n] of Object.entries(old)) {
    const to = BANDIT_V6_ID[id];
    if (to && (n ?? 0) > 0) merged[to] = (merged[to] ?? 0) + (n ?? 0);
  }
  const ids = Object.keys(merged).sort();
  const men = ids.reduce((s, id) => s + (merged[id] ?? 0), 0);
  if (!men) return {};
  const target =
    size ?? Math.min(BANDIT_V6.max, Math.max(BANDIT_V6.min, Math.round(men * BANDIT_RANKS_SCALE)));
  const floorPerType = target >= ids.length * 5 ? 5 : 1;
  const exact = ids.map((id) => ({ id, q: ((merged[id] ?? 0) / men) * target }));
  const out: Record<string, number> = {};
  for (const e of exact) out[e.id] = Math.max(floorPerType, Math.floor(e.q));
  let diff = target - Object.values(out).reduce((a, b) => a + b, 0);
  if (diff > 0) {
    const order = [...exact].sort(
      (a, b) => b.q - Math.floor(b.q) - (a.q - Math.floor(a.q)) || a.id.localeCompare(b.id),
    );
    for (let i = 0; diff > 0 && order.length; i = (i + 1) % order.length) {
      const { id } = order[i] as { id: string; q: number };
      out[id] = (out[id] ?? 0) + 1;
      diff -= 1;
    }
  } else if (diff < 0) {
    const order = [...ids].sort((a, b) => (out[b] ?? 0) - (out[a] ?? 0) || a.localeCompare(b));
    for (let i = 0; diff < 0 && order.length; i = (i + 1) % order.length) {
      const id = order[i] as string;
      if ((out[id] ?? 0) > floorPerType) {
        out[id] = (out[id] ?? 0) - 1;
        diff += 1;
      }
    }
  }
  return out;
}
