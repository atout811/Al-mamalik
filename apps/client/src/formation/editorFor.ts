import { isCombatV5, isCombatV6 } from '../rules.ts';

/** Which editor a season gets, and whether an attack source belongs to it (a mismatched source renders nothing). */
export function editorFor(
  attack: object | undefined,
  v6 = isCombatV6(),
  v5 = isCombatV5(),
): 'v6' | 'v5' | 'v4' | null {
  const mode = v6 ? 'v6' : v5 ? 'v5' : 'v4';
  if (mode === 'v4') return attack && 'combat' in attack ? null : 'v4';
  return !attack || (attack as { combat?: string }).combat === mode ? mode : null;
}
