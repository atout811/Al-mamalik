import type { Block } from './blocks.ts';

export type PickOption = { id: string; label: string; sub?: string };

/** A list to choose one thing from (the in-game replacement for a `<select>`): rows plus a back button. */
export function pickerBlocks(
  options: readonly PickOption[],
  current: string,
  onPick: (id: string) => void,
  onBack: () => void,
  empty = 'مفيش اختيارات',
): Block[] {
  const out: Block[] = options.map((o) => ({
    k: 'row',
    title: o.label,
    ...(o.sub ? { subtitle: o.sub } : {}),
    ...(o.id === current ? { value: '✓' } : {}),
    onTap: () => onPick(o.id),
  }));
  if (out.length === 0) out.push({ k: 'text', text: empty, tone: 'muted', center: true });
  out.push({ k: 'button', label: 'رجوع', color: 'grey', onTap: onBack });
  return out;
}
