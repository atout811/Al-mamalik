/** Numbers of the war rules (owner decision 2026-12-29, GDD §7 and §8). Only seasons with `config.warRules` use them. */
export const WAR_RULES = {
  /** Times the old training time: 100 soldiers take about 4 real hours in a level 1 barracks of a 7-day season. */
  trainFactor: 196,
  /** Training in a region with no road to its capital takes this many times longer. */
  siegeTrainFactor: 2,
  /** Share of a winning defender's fallen that return. */
  woundedReturn: 0.5,
  /** Soldiers walk in from inside until this many stand in the region. */
  refillTo: 100,
  /** What every inner region keeps for itself. */
  refillKeep: 50,
  /** Fewer than this do not set out. */
  refillMin: 5,
} as const;
