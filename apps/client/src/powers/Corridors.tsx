/**
 * The corridors over a season's map: the list of the four powers, and walking one of them. The fights are led here and
 * counted by the server, which gets the orders and nothing else.
 */
import { useCallback, useRef, useState } from 'react';
import type { PowerId, SeasonMapView } from '@mamalik/shared';
import { api, ApiRequestError } from '../api.ts';
import { AssaultGame } from '../assault/AssaultGame.tsx';
import type { Order, WalkHost } from '../beast/corridor/host.ts';
import { keepArmy, lastArmy } from '../beast/corridor/army.ts';
import { arDigits } from '../digits.ts';
import { errorMessage, formatDuration } from '../format.ts';
import { gameNow } from '../season/gameClock.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { corridorsSheet } from './corridorsSheet.ts';

export type CorridorPhase = 'list' | 'walk';

const OFFLINE = 'النت قطع. افتح الدهليز تاني وهتكمّل من مكانك.';
/** Refused for good; anything else is tried again. */
const final = (err: unknown): boolean =>
  err instanceof ApiRequestError &&
  err.status >= 400 &&
  err.status < 500 &&
  err.status !== 401 &&
  err.status !== 429;

/** One corridor played against the server. Where he stands is always what the map says. */
export function serverHost(
  roomId: string,
  power: PowerId,
  map: () => SeasonMapView,
  reload: () => Promise<unknown>,
  back: () => void,
): WalkHost {
  let fightId = '';
  let sending = false;
  let last: readonly Order[] | null = null;
  return {
    power,
    stage: () => map().corridors?.find((c) => c.power === power)?.stage ?? 0,
    open: () => map().corridorNow?.open?.stage ?? null,
    opensIn: (stage) => {
      const ms = (map().corridorNow?.opensAt[stage] ?? 0) - gameNow();
      return ms > 0 ? `بعد ${arDigits(formatDuration(ms))}` : null;
    },
    tries: () => map().camps?.tries.amount ?? null,
    doors: () => map().corridorNow?.doors.filter((d) => d.power === power) ?? [],
    army: lastArmy,
    begin: async (stage, door, army) => {
      keepArmy(army);
      try {
        const it = await api.startCorridor(roomId, {
          power,
          stage,
          door,
          army: army.map((t) => ({ squad: t.squad, men: t.men })),
        });
        fightId = it.fightId;
        return it;
      } catch (err) {
        await reload().catch(() => undefined);
        return errorMessage(err);
      }
    },
    save: (orders) => {
      last = [...orders];
      if (sending) return;
      sending = true;
      // One message at a time, always with everything so far.
      void (async () => {
        while (last) {
          const now = last;
          last = null;
          await api.saveCorridor(roomId, { fightId, orders: [...now] }).catch(() => undefined);
        }
        sending = false;
      })();
    },
    done: async (orders) => {
      last = null;
      for (let i = 0; ; i++)
        try {
          const end = await api.finishCorridor(roomId, { fightId, orders: [...orders] });
          // The path he goes back to is drawn from the map.
          await reload().catch(() => undefined);
          return end;
        } catch (err) {
          if (final(err)) return errorMessage(err);
          if (i >= 3) return OFFLINE;
          await new Promise((r) => window.setTimeout(r, 1500 * (i + 1)));
        }
    },
    back,
  };
}

export function Corridors({
  roomId,
  map,
  phase,
  onPhase,
  onClose,
  reload,
  toast,
}: {
  roomId: string;
  map: SeasonMapView;
  phase: CorridorPhase | null;
  onPhase: (p: CorridorPhase) => void;
  onClose: () => void;
  reload: () => Promise<unknown>;
  toast?: PanelModel['toast'];
}) {
  const [host, setHost] = useState<WalkHost | null>(null);
  const latest = useRef(map);
  latest.current = map;
  const enter = useCallback(
    (power: PowerId) => {
      setHost(
        serverHost(
          roomId,
          power,
          () => latest.current,
          reload,
          () => {
            setHost(null);
            onPhase('list');
            void reload().catch(() => undefined);
          },
        ),
      );
      onPhase('walk');
    },
    [roomId, onPhase, reload],
  );
  if (phase === 'walk' && host) return <AssaultGame shown={{ walk: host }} />;
  if (phase === null || !map.corridors) return null;
  return (
    <PanelCanvas
      mode="modal"
      label="دهاليز القدرات"
      model={{
        ...corridorsSheet({ map, now: gameNow(), onEnter: enter, onClose }),
        ...(toast ? { toast } : {}),
      }}
    />
  );
}
