/** Allied soldiers (owner decision 2026-12-23): one ally per battle side, on top of the army's own 100. */
export const AID = {
  minTroops: 5,
  maxTroops: 30,
  /** Real time on the road, whatever the distance. */
  travelHours: 0.5,
  /** Soldiers joining an attack must leave this long before the battle, so the defender can still call an ally. */
  joinBeforeHours: 40 / 60,
  requestHours: 12,
} as const;
