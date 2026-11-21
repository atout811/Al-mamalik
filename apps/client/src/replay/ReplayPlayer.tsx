import { useEffect, useMemo, useRef, useState } from 'react';
import {
  attackerHints,
  defenderLessons,
  rematchLines,
  siegeReportLines,
  type Cell,
  type SiegeLog,
} from '@mamalik/shared';
import type { Placed } from '../kingdom/layout.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { setBattleMusic } from '../ui/sound.ts';
import type { ReplayLog } from './presentation.ts';
import { ReplayScene } from './ReplayScene.ts';

/** All playback controls and the battlefield are Phaser objects. */
export function ReplayPlayer({
  log,
  placed = [],
  title,
  onClose,
  onFix,
  before,
  role = 'defender',
  neutralDefender = false,
  publicPage = false,
}: {
  log: ReplayLog;
  placed?: readonly Placed[];
  title: string;
  onClose: () => void;
  /** Open the defence editor on a cell from a lesson. */
  onFix?: (focus: Cell) => void;
  before?: SiegeLog;
  role?: 'defender' | 'attacker';
  neutralDefender?: boolean;
  publicPage?: boolean;
}) {
  const scene = useRef<ReplayScene>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [tab, setTab] = useState(role);
  const close = useRef(onClose);
  close.current = onClose;
  const lines = useMemo(() => siegeReportLines(log), [log]);
  const lessons = useMemo(() => defenderLessons(log), [log]);
  const hints = useMemo(() => attackerHints(log), [log]);
  const compare = useMemo(() => (before ? rematchLines(before, log) : []), [before, log]);

  useEffect(() => {
    setBattleMusic(true);
    return () => setBattleMusic(false);
  }, []);

  const closeDetails = () => {
    setDetailsOpen(false);
    scene.current?.closeDetails();
  };
  const blocks: Block[] = [
    ...compare.map((text): Block => ({ k: 'text', text, tone: 'gold' })),
    {
      k: 'chips',
      items: [
        { label: 'دروس للمدافع', on: tab === 'defender', onTap: () => setTab('defender') },
        { label: 'نصايح للمهاجم', on: tab === 'attacker', onTap: () => setTab('attacker') },
      ],
    },
  ];
  if (tab === 'defender') {
    for (const lesson of lessons) {
      const focus = lesson.focus;
      blocks.push({ k: 'text', text: lesson.textAr });
      if (onFix && focus) blocks.push({ k: 'button', label: 'صلّحها', onTap: () => onFix(focus) });
    }
  } else {
    blocks.push(...hints.map((text): Block => ({ k: 'text', text })));
  }
  blocks.push({
    k: 'card',
    title: 'ملخّص المعركة',
    children: lines.map((text) => ({ k: 'text', text })),
  });

  return (
    <div className="replay-overlay" role={publicPage ? 'main' : 'dialog'} aria-label={title} dir="rtl">
      <AtlasCanvas
        label="ساحة المعركة"
        sceneRef={scene}
        pixelArt
        interactive
        makeScene={(host, dpr) =>
          new ReplayScene(host, dpr, log, placed, neutralDefender, {
            title,
            publicPage,
            onClose: () => close.current(),
            onDetails: () => setDetailsOpen(true),
          })
        }
      />
      {detailsOpen && (
        <PanelCanvas mode="modal" model={{ title: 'تقرير المعركة', blocks, onClose: closeDetails }} />
      )}
    </div>
  );
}
