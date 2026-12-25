/**
 * The scorpion event over a season's map: Sanad's news, his lesson, her sheet, the choice of squads and the fight. The
 * fight is led here and counted by the server, which gets the orders and nothing else.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { BEAST, BeastFight, type BattleReplayView, type BeastEventView, type V6xType } from '@mamalik/shared';
import { api, ApiRequestError } from '../api.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import { ReplayPlayerV6 } from '../replayV6/ReplayPlayerV6.tsx';
import type { ResultCardV6 } from '../replayV6/resultV6.ts';
import type { SeasonMapScene } from '../season/SeasonMapScene.ts';
import { gameNow } from '../season/gameClock.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { battleOf, FIRST, pickBlocks, resultOf } from './beastCards.ts';
import { BeastControls } from './beastControls.ts';
import { beastSheet, type BeastShown } from './beastSheet.ts';
import {
  beastNew,
  beastSeen,
  dropFight,
  keepFight,
  keptFight,
  lessonDone,
  markLessonDone,
} from './beastState.ts';
import { BeastLayer } from './beastLayer.ts';
import { BeastLessonFight } from './BeastLessonFight.tsx';
import { BeastTelling } from './BeastTelling.tsx';

export type BeastPhase = 'telling' | 'lesson' | 'sheet' | 'pick' | 'fight';
/** The phases that hide the whole map. */
export const beastCovers = (p: BeastPhase | null) => p === 'lesson' || p === 'fight';

interface Running {
  readonly id: string;
  readonly fight: BeastFight;
  readonly battle: BattleReplayView;
  readonly layer: BeastLayer;
  readonly controls: BeastControls;
  readonly card: ResultCardV6;
}

const store = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};

export function BeastEvent({
  roomId,
  view,
  phase,
  onPhase,
  onSeen,
  onClose,
  scene,
  me,
  nameOf,
  say,
  reload,
  toast,
}: {
  roomId: string;
  view: BeastEventView | undefined;
  phase: BeastPhase | null;
  onPhase: (p: BeastPhase) => void;
  /** Sanad has told it (or was skipped). */
  onSeen: () => void;
  onClose: () => void;
  scene: RefObject<SeasonMapScene | null>;
  me: string | null;
  nameOf: (kingdomId: string) => string;
  say: (text: string, kind?: 'good' | 'bad' | 'info') => void;
  reload: () => Promise<unknown>;
  toast?: PanelModel['toast'];
}) {
  const [units, setUnits] = useState<readonly V6xType[]>(FIRST);
  const [running, setRunning] = useState<Running | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(gameNow());
  const sending = useRef<Promise<void> | null>(null);

  /** Sends the kept fight. Without a connection it stays, and goes with the next try. */
  const send = useCallback((): Promise<void> => {
    if (sending.current) return sending.current;
    const kept = keptFight(store(), roomId);
    if (!kept) return Promise.resolve();
    const go = async () => {
      try {
        const end = await api.beastFinish(roomId, { fightId: kept.fightId, orders: kept.orders });
        dropFight(store());
        say(
          end.slain ? 'أم العقارب وقعت!' : `نزّلت ${arDigits(end.damage)} من دمها`,
          end.damage > 0 ? 'good' : 'info',
        );
      } catch (err) {
        // Refused for good: she is gone, or the season is. Anything else is tried again.
        const final =
          err instanceof ApiRequestError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 401 &&
          err.status !== 429;
        if (final) dropFight(store());
        say(final ? errorMessage(err) : 'النت قطع. معركتك محفوظة وهتتبعت لوحدها.', 'bad');
      } finally {
        await reload().catch(() => undefined);
        sending.current = null;
      }
    };
    sending.current = go();
    return sending.current;
  }, [roomId, reload, say]);

  // A fight left behind (closed game, no connection) goes as soon as the map is back, and again while it waits.
  useEffect(() => {
    if (running) return;
    void send();
    const t = window.setInterval(() => void send(), 20_000);
    return () => window.clearInterval(t);
  }, [running, send]);

  useEffect(() => {
    if (!running) return;
    // Once it is over it is on its way to the server, and there is nothing more to keep.
    const keep = () => {
      if (!running.fight.done) keepFight(store(), roomId, running.id, running.fight.orders);
    };
    keep();
    const t = window.setInterval(keep, 2000);
    window.addEventListener('pagehide', keep);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('pagehide', keep);
    };
  }, [roomId, running]);

  // The others are fighting her too: her health and the clock move while the sheet is open.
  const watching = phase === 'sheet';
  useEffect(() => {
    if (!watching) return;
    setNow(gameNow());
    const tick = window.setInterval(() => setNow(gameNow()), 1000);
    const pull = window.setInterval(() => void reload().catch(() => undefined), 15_000);
    return () => [tick, pull].forEach((t) => window.clearInterval(t));
  }, [watching, reload]);

  const ended = view?.stage === 'slain' || view?.stage === 'survived';
  useEffect(() => {
    // The end was read here, so it does not have to interrupt; and an event that is over closes behind it.
    if (phase === 'sheet' && ended && beastNew(beastSeen(store()), view)) onSeen();
    if (phase !== null && phase !== 'fight' && !view) onClose();
    if ((phase === 'telling' || phase === 'pick') && ended) onPhase('sheet');
  });

  if (phase === 'fight' && running)
    return (
      <ReplayPlayerV6
        battle={running.battle}
        log={running.fight.log}
        viewer="attacker"
        guest={running.layer}
        live={running.controls}
        card={running.card}
        onClose={() => {
          // Left early: what was ordered so far is fought to the end by the server.
          if (!running.fight.done) keepFight(store(), roomId, running.id, running.fight.orders);
          setRunning(null);
          onPhase('sheet');
        }}
      />
    );
  if (phase === null || !view) return null;

  if (phase === 'telling')
    return (
      <BeastTelling
        key={view.stage}
        scene={scene}
        tale={
          view.stage === 'omen'
            ? { of: 'storm' }
            : {
                of: 'here',
                players: view.players,
                health: view.health,
                hours: Math.round((view.closesAt - gameNow()) / 3_600_000),
                lesson: !lessonDone(store()),
              }
        }
        onDone={() => {
          onSeen();
          if (view.stage === 'omen') onClose();
          else onPhase(lessonDone(store()) ? 'sheet' : 'lesson');
        }}
      />
    );
  if (phase === 'lesson')
    return (
      <BeastLessonFight
        onDone={() => {
          markLessonDone(store());
          onPhase('sheet');
        }}
      />
    );
  if (view.stage === 'omen') return null;
  const shown: BeastShown = view;

  const start = async () => {
    if (busy) return;
    setBusy(true);
    try {
      // The last one first, or this one would take its place.
      await send();
      if (keptFight(store(), roomId)) return;
      const { fightId, seed, health } = await api.beastStart(roomId, { units: [...units] });
      const fight = new BeastFight({ units, seed, health });
      let ended = false;
      const result = () => {
        if (fight.done && !ended) {
          ended = true;
          keepFight(store(), roomId, fightId, fight.orders);
          void send();
        }
        return resultOf(health, fight.log, true);
      };
      setRunning({
        id: fightId,
        fight,
        battle: battleOf(fight.log),
        layer: new BeastLayer(fight.log, { now: health, full: shown.health }),
        controls: new BeastControls(fight, result),
        card: resultOf(health, fight.log, true),
      });
      onPhase('fight');
    } catch (err) {
      say(errorMessage(err), 'bad');
      await reload().catch(() => undefined);
      onPhase('sheet');
    } finally {
      setBusy(false);
    }
  };
  const full = units.length === BEAST.squads;
  const model: PanelModel =
    phase === 'pick'
      ? {
          title: 'أم العقارب',
          maxHeight: 0.96,
          onClose: () => onPhase('sheet'),
          blocks: pickBlocks(units, setUnits),
          bottomBar: [
            {
              k: 'button',
              label: full ? 'ادخل المعركة' : `فاضل ${arDigits(BEAST.squads - units.length)}`,
              disabled: !full || busy,
              w: 290,
              onTap: () => void start(),
            },
          ],
        }
      : beastSheet({
          view: shown,
          now,
          me,
          nameOf,
          onFight: () => onPhase('pick'),
          onLesson: () => onPhase('lesson'),
          onClose,
        });
  return <PanelCanvas mode="modal" label="أم العقارب" model={{ ...model, ...(toast ? { toast } : {}) }} />;
}
