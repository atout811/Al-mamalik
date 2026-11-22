import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { api, type LiveBattleReply } from '../api.ts';
import { ReplayPlayer } from './ReplayPlayer.tsx';

/** How often the log is asked for again while the battle runs: a tick lasts 20 to 45 game seconds. */
const POLL_MS = 8000;

/**
 * Watch a battle live (M5 step 7). The server serves the log up to its game clock and nothing past it, the scene
 * follows the clock, and once the battle is over the same player carries on as the full replay.
 */
export function LiveBattle({
  battleId,
  role,
  onClose,
}: {
  battleId: string;
  role: 'attacker' | 'defender' | 'ally';
  onClose: () => void;
}) {
  const [reply, setReply] = useState<LiveBattleReply | null>(null);
  const [failed, setFailed] = useState(false);
  const offset = useRef(0);
  const done = reply?.battle.done ?? false;

  useEffect(() => {
    let alive = true;
    let timer = 0;
    const load = async () => {
      try {
        const next = await api.liveBattle(battleId);
        if (!alive) return;
        offset.current = next.serverNow - Date.now();
        setReply(next);
        if (!next.battle.done) timer = window.setTimeout(load, POLL_MS);
      } catch {
        if (alive) setFailed(true);
      }
    };
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [battleId]);

  if (failed)
    return createPortal(
      <div className="replay-overlay" role="alert" dir="rtl">
        <button type="button" onClick={onClose}>
          المعركة مش متاحة
        </button>
      </div>,
      document.body,
    );
  if (!reply) return null;
  const { battle } = reply;
  const totalMinutes = Math.round((battle.endsAt - battle.startedAt) / 60_000);
  return (
    <ReplayPlayer
      key={battleId}
      log={reply.log}
      role={role === 'ally' ? 'defender' : role}
      neutralDefender={battle.defenderName === null}
      title={`${battle.regionName} · ${battle.attackerName}`}
      onClose={onClose}
      live={{
        startedAt: battle.startedAt,
        endsAt: battle.endsAt,
        offsetMs: offset.current,
        tick: reply.tick,
        totalMinutes,
        done,
      }}
    />
  );
}
