/**
 * Late game and catch-up (GDD § الموسم وشروط الفوز و § التبعية والكامباك والتوازن). First-pass values; the
 * choices the GDD leaves open are proposals in docs/decisions.md ("Round 2 fixes, pass 2").
 */

/** GDD: a win against the #1 kingdom counts 1.5×. */
export const LEADER_BOUNTY = { multiplier: 1.5 } as const;
