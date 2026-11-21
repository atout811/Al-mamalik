import { formatDuration } from '../format.ts';
import type { AwayRow, AwaySummary, AwayTarget } from './away.ts';
import type { Block } from './panel/blocks.ts';
import { PanelCanvas } from './panel/PanelCanvas.tsx';

/** The "while you were away" card: one parchment sheet, one row per thing that happened, each row a doorway. */
export function ReturnCard({
  summary,
  onGo,
  onClose,
}: {
  summary: AwaySummary;
  onGo: (target: AwayTarget) => void;
  onClose: () => void;
}) {
  const row = (r: AwayRow): Block => ({
    k: 'row',
    title: r.title,
    ...(r.subtitle ? { subtitle: r.subtitle } : {}),
    value: r.tone === 'bad' ? '!' : '›',
    h: r.subtitle ? 66 : 54,
    onTap: () => {
      onClose();
      onGo(r.target);
    },
  });
  const blocks: Block[] = [
    ...(summary.awayMs > 0
      ? [
          {
            k: 'text' as const,
            size: 14,
            tone: 'muted' as const,
            text: `غبت ${formatDuration(summary.awayMs)}`,
          },
        ]
      : []),
    ...summary.rows.map(row),
    ...(summary.more > 0
      ? [
          {
            k: 'text' as const,
            size: 14,
            tone: 'muted' as const,
            text: `و${summary.more} حاجات تانية في مركز القيادة`,
          },
        ]
      : []),
    ...(summary.gains
      ? [{ k: 'text' as const, size: 15, tone: 'good' as const, text: `دخل المخزن: ${summary.gains}` }]
      : []),
    {
      k: 'buttons',
      items: [
        { label: 'تمام', onTap: onClose },
        {
          label: 'تحركاتي',
          color: 'red',
          onTap: () => {
            onClose();
            onGo({ kind: 'moves' });
          },
        },
      ],
    },
  ];
  return (
    <PanelCanvas
      mode="modal"
      label="وانت غايب"
      model={{ title: summary.awayMs > 0 ? 'وانت غايب' : 'اللي حصل', blocks, onClose }}
    />
  );
}
