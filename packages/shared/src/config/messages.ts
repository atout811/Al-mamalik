/** Private messages between two kingdoms of a season (GDD §10, "الكلام"). */
export const MESSAGES = {
  /** Longest message, in characters. */
  maxLength: 300,
  /** How many messages one request returns; older ones load on demand. */
  pageSize: 40,
  /** Messages one player may send in a minute. */
  perMinute: 20,
} as const;
