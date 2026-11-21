/**
 * Readable army names (design review C1). A player's own name is kept on this device (no server field yet);
 * without one the army is called after the region it left from: "جيش سهل الرمان".
 */
const KEY = 'mamalik.armyNames';
const MAX = 24;

function read(): Record<string, string> {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

/** The name the player gave this army, or null. */
export const customArmyName = (id: string): string | null => read()[id] ?? null;

/** Save a name; an empty one clears it back to the default. */
export function renameArmy(id: string, name: string): void {
  const clean = name.trim().slice(0, MAX);
  const others = Object.entries(read()).filter(([key]) => key !== id);
  const all = Object.fromEntries(clean ? [...others, [id, clean]] : others);
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // Private windows can refuse storage: the default name still works.
  }
}

/** "جيش <home region>", or the player's own name. */
export function armyName(
  army: { id: string; regionId: string | null; path: string[] | null },
  regionName: (id: string | null) => string,
): string {
  const custom = customArmyName(army.id);
  if (custom) return custom;
  const home = army.path?.[0] ?? army.regionId;
  return `جيش ${regionName(home)}`;
}
