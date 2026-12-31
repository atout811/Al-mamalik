import { useEffect, useMemo, useState } from 'react';
import { den, isCombatHexLog, isCombatRanksLog, type BattleReplayView } from '@mamalik/shared';
import { api } from '../api.ts';
import { AssaultGame } from '../assault/AssaultGame.tsx';
import { watching } from '../assault/useAssault.ts';
import { denResult } from '../season/denCard.ts';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from '../ui/panel/shared.ts';

const home = () => {
  location.href = '/';
};

/**
 * Public page behind a share link (`/s/:token` → `/?share=token`): no login, no private data. It opens straight
 * into the arena replay, with "open the game" in the controls and on the result card.
 */
export function SharedReplay({ token }: { token: string }) {
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    api
      .sharedReplay(token)
      .then((r) => {
        if (current) setBattle(r.battle);
      })
      .catch(() => {
        if (current) setFailed(true);
      });
    return () => {
      current = false;
    };
  }, [token]);

  const fight = useMemo(() => battle && watching(battle, null, { label: 'افتح اللعبة', go: home }), [battle]);
  if (fight) return <AssaultGame shown={{ fight }} />;
  if (battle && (isCombatRanksLog(battle.log) || isCombatHexLog(battle.log)))
    return (
      <ReplayPlayerV6
        battle={battle}
        log={battle.log}
        viewer={null}
        publicPage
        shareToken={token}
        onClose={home}
      />
    );

  const text = failed || battle ? 'اللينك ده مبقاش شغال، أو المعركة اتمسحت.' : 'بنجهّز الساحة…';
  return (
    <main className="game title-screen" dir="rtl">
      <div className="stage">
        <div className="screen page">
          <PanelCanvas
            model={
              battle && den.isDenLog(battle.log)
                ? denResult(battle, battle.log, { label: 'افتح اللعبة', go: home })
                : {
                    blocks: [
                      ...TITLE_LEAD,
                      {
                        k: 'card',
                        children: [
                          { k: 'text', text, tone: failed || battle ? 'bad' : 'ink', center: true },
                          ...(failed || battle
                            ? [{ k: 'button' as const, label: 'افتح اللعبة', onTap: home }]
                            : []),
                        ],
                      },
                    ],
                  }
            }
          />
        </div>
      </div>
    </main>
  );
}
