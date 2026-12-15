import { useEffect, useState } from 'react';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { markNotesSeen, readUnseenNotes } from './patchNotes.ts';
import { patchNotesSheet } from './patchNotesSheet.ts';

/** Opens the notes this device has not seen, once per update, over whatever screen the player lands on. */
export function PatchNotesAuto() {
  const [notes, setNotes] = useState(readUnseenNotes);
  // A first visit has nothing to show, but the next update should.
  const empty = notes.length === 0;
  useEffect(() => {
    if (empty) markNotesSeen();
  }, [empty]);
  if (empty) return null;
  return <PanelCanvas mode="modal" label="إيه الجديد" model={patchNotesSheet(() => setNotes([]), notes)} />;
}
