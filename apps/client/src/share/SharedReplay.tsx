import { useEffect, useState } from 'react';
import { UNITS, isUnitId, type BattleLog } from '@mamalik/shared';
import { api, type SharedBattleView } from '../api.ts';
import { errorMessage, formatGameTime } from '../format.ts';
import { isSiegeLog } from '../replay/state.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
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
    api
      .shared(token)
      .then((r) => setBattle(r.battle))
      .catch((e: unknown) => setError(errorMessage(e)));
  }, [token]);

  if (error)
    return (
      <main className="game title-screen" dir="rtl">
        <div className="screen title-body">
          <p className="error">{error}</p>
          <button className="btn" onClick={home}>
            ادخل الممالك
          </button>
        </div>
      </main>
    );
  if (!battle)
    return (
      <main className="game title-screen" dir="rtl">
        <p className="muted">بنحمّل المعركة…</p>
      </main>
    );

  const title = `معركة ${battle.regionName}: ${battle.attackerName} ضد ${battle.defenderName ?? 'قطاع الطرق'}`;
  if (isSiegeLog(battle.log))
    return <ReplayPlayer log={battle.log} placed={[]} title={title} onClose={home} />;

  // M1 logs have no space to replay: show the text report instead.
  const log = battle.log as BattleLog;
  return (
    <main className="game" dir="rtl">
      <div className="screen">
        <section className="panel">
          <h2>{title}</h2>
          <p>
            {battle.result === 'attacker_won' ? 'انتصر المهاجم' : 'صمد المدافع'}
            {battle.captured ? ' · الإقليم اتاخد' : ''} · <small>{formatGameTime(battle.foughtAt)}</small>
          </p>
          <p>
            المهاجم: {units(log.attackerBefore)} ← {units(log.attackerAfter)}
          </p>
          <p>
            المدافع: {units(log.defenderBefore)} ← {units(log.defenderAfter)}
          </p>
          <p className="muted">
            {log.rounds.length} جولات · {ENDINGS[log.ending] ?? ''}
          </p>
          <button className="btn" onClick={home}>
            ادخل الممالك
          </button>
        </section>
      </div>
    </main>
  );
}
