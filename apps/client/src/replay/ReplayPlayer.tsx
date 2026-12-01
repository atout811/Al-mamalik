import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  attackerHints,
  defenderLessons,
  rematchLines,
  siegeReportLines,
  type Cell,
  type SiegeLog,
} from '@mamalik/shared';
import type { Placed } from '../kingdom/townLayout.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { setBattleMusic } from '../ui/sound.ts';
import type { ReplayLog } from './presentation.ts';
import { ReplayScene, type LiveOptions } from './ReplayScene.ts';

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
  live,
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
  /** The battle is still running: `log` holds what has happened so far and is replaced as time passes. */
  live?: LiveOptions & { done: boolean };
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

  // A newer slice of a live battle (or the whole log once it is over) goes to the running scene.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (live) scene.current?.setLiveLog(log, live.tick, live.done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [log]);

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

  return createPortal(
    <div className="replay-overlay" role={publicPage ? 'main' : 'dialog'} aria-label={title} dir="rtl">
      <AtlasCanvas
        label="ساحة المعركة"
        sceneRef={scene}
        pixelArt
        maxDpr={3}
        interactive
        makeScene={(host, dpr) =>
          new ReplayScene(host, dpr, log, placed, neutralDefender, {
            title,
            publicPage,
            ...(live && !live.done ? { live } : {}),
            onClose: () => close.current(),
            onDetails: () => setDetailsOpen(true),
          })
        }
      />
      {detailsOpen && (
        <PanelCanvas mode="modal" model={{ title: 'تقرير المعركة', blocks, onClose: closeDetails }} />
      )}
    </div>,
    document.body,
  );
}
