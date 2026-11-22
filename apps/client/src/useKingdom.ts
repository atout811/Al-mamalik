import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getPlaytestClock, type KingdomView } from './api.ts';
import { errorMessage } from './format.ts';
import { PLAYTEST_CLIENT, playtestToken } from './playtest.ts';
import { play } from './ui/sound.ts';
import { useNow } from './useNow.ts';

type Reply = { kingdom: KingdomView; serverNow: number };

export interface KingdomState {
  kingdom: KingdomView | null;
  error: string | null;
  actionError: string | null;
  busy: boolean;
  /** Server time, ticking every second. */
  now: number;
  serverNow: number;
  readNow: () => number;
  refresh: () => Promise<void>;
  run: (action: () => Promise<Reply>, confirm?: boolean) => Promise<boolean>;
}

/** Loads one kingdom and keeps it fresh. Shared by the resource bar and the kingdom screen. */
export function useKingdom(kingdomId: string | null): KingdomState {
  const [kingdom, setKingdom] = useState<KingdomView | null>(null);
  const [serverNow, setServerNow] = useState(0);
  const [offset, setOffset] = useState(0);
  const [clock, setClock] = useState<{ gameNow: number; realNow: number; rate: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const activeKingdom = useRef(kingdomId);
  activeKingdom.current = kingdomId;
  const lastReply = useRef<{ id: string; serverNow: number } | null>(null);
  const readNow = useCallback(() => {
    if (!clock) return Date.now() + offset;
    return clock.gameNow + (performance.now() - clock.realNow) * clock.rate;
  }, [clock, offset]);
  const now = useNow(readNow, playtestToken ? 250 : 1000);

  const apply = useCallback((r: Reply) => {
    const id = r.kingdom.id;
    if (id !== activeKingdom.current) return;
    if (lastReply.current?.id === id && r.serverNow < lastReply.current.serverNow) return;
    lastReply.current = { id, serverNow: r.serverNow };
    setKingdom(r.kingdom);
    setServerNow(r.serverNow);
    setOffset(r.serverNow - Date.now());
  }, []);

  const load = useCallback(async () => {
    if (!kingdomId) return;
    try {
      apply(await api.kingdom(kingdomId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [kingdomId, apply]);

  useEffect(() => {
    setKingdom(null);
    void load();
  }, [load]);

  useEffect(() => {
    if (!PLAYTEST_CLIENT || !playtestToken) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function syncClock() {
      try {
        const { gameNow, speed, paused } = await getPlaytestClock();
        if (!stopped) setClock({ gameNow, realNow: performance.now(), rate: paused ? 0 : speed });
      } catch {
        // Keep extrapolating from the last sample until the local API is reachable again.
      } finally {
        if (!stopped) timer = setTimeout(() => void syncClock(), 1000);
      }
    }
    void syncClock();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!kingdomId) return;
    // Foreign orders and completed events can arrive without a local command or timer.
    const refreshVisible = () => {
      if (!document.hidden) void load();
    };
    const id = setInterval(refreshVisible, PLAYTEST_CLIENT && playtestToken ? 3000 : 30_000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  }, [kingdomId, load]);

  // When a timer runs out, ask the server what finished (once per entry, after a short grace period).
  const settlementDue = kingdom?.settlements?.find(
    (s) => (s.status === 'walking' ? s.arrivesAt : s.doneAt) <= now,
  );
  const dueId =
    (settlementDue ? `${settlementDue.id}:${settlementDue.status}` : undefined) ??
    kingdom?.queue.find((q) => q.completesAt !== null && q.completesAt <= now)?.id ??
    kingdom?.training.find((t) => t.completesAt !== null && t.completesAt <= now)?.id ??
    (kingdom?.fort.order && kingdom.fort.order.completesAt <= now ? kingdom.fort.order.id : undefined) ??
    kingdom?.armies.find((a) => a.status === 'marching' && a.arrivesAt !== null && a.arrivesAt <= now)?.id ??
    kingdom?.incoming.find((i) => i.arrivesAt <= now)?.armyId ??
    null;
  useEffect(() => {
    if (!dueId) return;
    const t = setTimeout(() => void load(), 1200);
    return () => clearTimeout(t);
  }, [dueId, load]);

  const run = useCallback(
    async (action: () => Promise<Reply>, confirm = true) => {
      setBusy(true);
      setActionError(null);
      try {
        apply(await action());
        if (confirm) play('confirm');
        return true;
      } catch (err) {
        setActionError(errorMessage(err));
        play('error');
        await load();
        return false;
      } finally {
        setBusy(false);
      }
    },
    [apply, load],
  );

  return { kingdom, error, actionError, busy, now, serverNow, readNow, refresh: load, run };
}
