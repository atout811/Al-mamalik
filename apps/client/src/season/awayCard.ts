import { arDigits } from '../digits.ts';
import { formatDuration } from '../format.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';
import type { AwayRow, AwaySummary } from './awayView.ts';

/** The away card: one sheet, one row per thing that happened, each row a doorway. Closing marks them seen. */
export function awaySheet(
  s: AwaySummary,
  ui: { onGo: (r: AwayRow) => void; onClose: () => void },
): PanelModel {
  return {
    title: 'وإنت غايب',
    maxHeight: 0.8,
    onClose: ui.onClose,
    blocks: [
      { k: 'text', size: 14, tone: 'muted', text: `غبت ${arDigits(formatDuration(s.awayMs))}` },
      ...s.rows.map((r) => ({
        k: 'row' as const,
        title: r.title,
        ...(r.subtitle ? { subtitle: r.subtitle } : {}),
        value: r.tone === 'bad' ? '!' : '‹',
        h: r.subtitle ? 66 : 54,
        onTap: () => ui.onGo(r),
      })),
      { k: 'button' as const, label: 'تمام', color: 'blue' as const, onTap: ui.onClose },
    ],
  };
}
