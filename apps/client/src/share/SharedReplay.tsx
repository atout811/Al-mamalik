import { useEffect, useState, type ReactNode } from 'react';
import { UNITS, isUnitId, type BattleLog } from '@mamalik/shared';
import { api, type SharedBattleView } from '../api.ts';
import { errorMessage, formatGameTime } from '../format.ts';
import { isSiegeLog } from '../replay/state.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from '../ui/panel/shared.ts';
import { ENDINGS } from './endings.ts';

const units = (u: Record<string, number | undefined>) => {
  const parts = Object.entries(u)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([id, n]) => `${n} ${isUnitId(id) ? UNITS[id].nameAr : id}`);
  return parts.length ? parts.join(' · ') : 'فاضي';
};

const home = () => {
  location.href = '/';
};

/** Public page behind a share link: no login, no private data, the replay (v2) or the text report (M1 log). */
export function SharedReplay({ token }: { token: string }) {
  const [battle, setBattle] = useState<SharedBattleView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    api
      .shared(token)
      .then((r) => {
        if (current) setBattle(r.battle);
      })
      .catch((e: unknown) => {
        if (current) setError(errorMessage(e));
      });
    return () => {
      current = false;
    };
  }, [token]);

  const frame = (children: ReactNode) => (
    <main className="game title-screen" dir="rtl">
      <div className="stage">
        <div className="screen page">{children}</div>
      </div>
    </main>
  );
  if (error)
    return frame(
      <PanelCanvas
        model={{
          blocks: [
            ...TITLE_LEAD,
            {
              k: 'card',
              children: [
                { k: 'text', text: error, tone: 'bad' },
                { k: 'button', label: 'ادخل الممالك', onTap: home },
              ],
            },
          ],
        }}
      />,
    );
  if (!battle)
    return frame(
      <PanelCanvas
        model={{
          blocks: [...TITLE_LEAD, { k: 'text', text: 'بنحمّل المعركة…', center: true, tone: 'cream' }],
        }}
      />,
    );

  const title = `معركة ${battle.regionName}: ${battle.attackerName} ضد ${battle.defenderName ?? 'قطاع الطرق'}`;
  if (isSiegeLog(battle.log))
    return (
      <ReplayPlayer
        log={battle.log}
        title={title}
        neutralDefender={battle.defenderName === null}
        publicPage
        onClose={home}
      />
    );

  // M1 logs have no space to replay: show the text report instead.
  const log = battle.log as BattleLog;
  return frame(
    <PanelCanvas
      model={{
        blocks: [
          { k: 'title', text: 'تقرير معركة', color: 'red' },
          {
            k: 'card',
            title,
            children: [
              {
                k: 'text',
                text: `${battle.result === 'attacker_won' ? 'انتصر المهاجم' : 'صمد المدافع'}${battle.captured ? ' · الإقليم اتاخد' : ''} · ${formatGameTime(battle.foughtAt)}`,
              },
              { k: 'text', text: `المهاجم: ${units(log.attackerBefore)} ← ${units(log.attackerAfter)}` },
              { k: 'text', text: `المدافع: ${units(log.defenderBefore)} ← ${units(log.defenderAfter)}` },
              { k: 'text', tone: 'muted', text: `${log.rounds.length} جولات · ${ENDINGS[log.ending] ?? ''}` },
              { k: 'button', label: 'ادخل الممالك', onTap: home },
            ],
          },
        ],
      }}
    />,
  );
}
