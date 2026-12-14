import type { SfxName } from '../ui/tsAssets.ts';

/**
 * Compare a fresh set of IDs (active warnings or inbox battle items) against what was already seen this visit.
 * The first snapshot (`prev === null`) only seeds the baseline so loading the map stays quiet.
 */
export function detectNewIds(
  prev: ReadonlySet<string> | null,
  currentIds: readonly string[],
): { next: Set<string>; added: string[] } {
  const next = new Set(currentIds);
  if (!prev) return { next, added: [] };
  const added: string[] = [];
  for (const id of next) {
    if (!prev.has(id)) added.push(id);
  }
  return { next, added };
}

/** Pick the SFX cue (if any) that accompanies a toast notification. */
export function toastSfx(kind: 'info' | 'good' | 'bad', override?: SfxName | false): SfxName | null {
  if (override === false) return null;
  if (override) return override;
  return kind === 'bad' ? 'error' : null;
}
