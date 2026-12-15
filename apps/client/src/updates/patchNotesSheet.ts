import { arDigits } from '../digits.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { PATCH_NOTES, type PatchNote } from './patchNotes.ts';

export function noteDate(date: string): string {
  return arDigits(
    new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(
      new Date(`${date}T00:00:00Z`),
    ),
  );
}

/** The "what's new" sheet: one card per update, newest first. */
export function patchNotesSheet(onClose: () => void, notes: readonly PatchNote[] = PATCH_NOTES): PanelModel {
  return {
    title: 'إيه الجديد',
    maxHeight: 0.8,
    onClose,
    blocks: [
      ...notes.map((n): Block => ({
        k: 'card',
        title: n.title,
        children: [
          { k: 'text', text: noteDate(n.date), size: 13, tone: 'muted' },
          ...n.items.map((t): Block => ({ k: 'text', text: `• ${arDigits(t)}`, size: 15 })),
        ],
      })),
      { k: 'button', label: 'تمام', onTap: onClose },
    ],
  };
}

/** The menu row that opens the sheet (season menu and rooms home). */
export function patchNotesRow(onTap: () => void, h?: number): Block {
  return {
    k: 'row',
    title: 'إيه الجديد',
    subtitle: 'آخر تحديثات اللعبة',
    value: '‹',
    ...(h ? { h } : {}),
    onTap,
  };
}
