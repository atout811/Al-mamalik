/**
 * A monster's visit over a season's map: Sanad's news, its sheet and the fight. The fight is led here and counted by
 * the server, which gets the orders and nothing else.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { BEAST_FOES, type BeastEventView, type scorpion } from '@mamalik/shared';
import { api, ApiRequestError } from '../api.ts';
import { AssaultGame } from '../assault/AssaultGame.tsx';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import type { SeasonMapScene } from '../season/SeasonMapScene.ts';
import { gameNow } from '../season/gameClock.ts';
import type { PanelModel } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { beastSheet } from './beastSheet.ts';
import {
  beastNew,
  beastSeen,
  dropFight,
  goesOn,
  keepArmy,
  keepFight,
  keptFight,
  lastArmy,
} from './beastState.ts';
import { BeastTelling, thousands } from './BeastTelling.tsx';
import type { HuntFight } from './hunt.ts';
import { KINDS } from './kinds.ts';

export type BeastPhase = 'telling' | 'sheet' | 'fight';
/** The phases that hide the whole map. */
export const beastCovers = (p: BeastPhase | null) => p === 'fight';

const store = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};
const OFFLINE = 'النت قطع. معركتك محفوظة وهتتبعت لوحدها.';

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
  const [hunt, setHunt] = useState<HuntFight | null>(null);
  const [now, setNow] = useState(gameNow());
  const sending = useRef<Promise<string | null> | null>(null);
  const latest = useRef(view);
  latest.current = view;

  /** Sends the kept fight and tells what came of it. Without a connection it stays, and goes with the next try. */
  const send = useCallback((): Promise<string | null> => {
    if (sending.current) return sending.current;
    const kept = keptFight(store(), roomId);
    if (!kept || goesOn(kept, latest.current, gameNow())) return Promise.resolve(null);
    const go = async () => {
      try {
        const end = await api.beastFinish(roomId, { fightId: kept.fightId, orders: [...kept.orders] });
        dropFight(store());
        const { current: v } = latest;
        const words = KINDS[v && v.stage !== 'omen' ? v.kind : 'scorpion'];
        return end.slain ? words.slain : words.left(arDigits(end.damage), thousands(end.left));
      } catch (err) {
        // Refused for good: she is gone, or the season is. Anything else is tried again.
        const final =
          err instanceof ApiRequestError &&
          err.status >= 400 &&
          err.status < 500 &&
          err.status !== 401 &&
          err.status !== 429;
        if (final) dropFight(store());
        return final ? errorMessage(err) : OFFLINE;
      } finally {
        await reload().catch(() => undefined);
        sending.current = null;
      }
    };
    sending.current = go();
    return sending.current;
  }, [roomId, reload]);

  // A fight left behind (closed game, no connection) goes as soon as the map is back, and again while it waits.
  const fighting = phase === 'fight';
  useEffect(() => {
    if (fighting) return;
    let told = false;
    const go = async () => {
      const text = await send();
      // Once is enough to hear that the connection is gone.
      if (text && !(text === OFFLINE && told)) say(text, text === OFFLINE ? 'bad' : 'info');
      told ||= text === OFFLINE;
    };
    void go();
    const t = window.setInterval(() => void go(), 20_000);
    return () => window.clearInterval(t);
  }, [fighting, send, say]);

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
    if (phase === 'telling' && ended) onPhase('sheet');
  });

  if (phase === 'fight' && hunt) return <AssaultGame shown={{ hunt }} />;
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
                of: view.kind,
                players: view.players,
                health: view.health,
                hours: Math.round((view.closesAt - gameNow()) / 3_600_000),
              }
        }
        onDone={() => {
          onSeen();
          if (view.stage === 'omen') onClose();
          else onPhase('sheet');
        }}
      />
    );
  if (view.stage === 'omen') return null;

  const kept = keptFight(store(), roomId);
  const left = kept && goesOn(kept, view, now) ? kept : null;
  const enter = () => {
    const keep = (orders: readonly scorpion.Order[], over: boolean) => {
      const mine = keptFight(store(), roomId);
      if (mine) keepFight(store(), { ...mine, orders, over });
    };
    setHunt({
      kind: view.kind,
      coats: view.coats,
      army: lastArmy(store()),
      ...(left ? { begun: left } : {}),
      begin: async (army) => {
        keepArmy(store(), army);
        try {
          // The last one first, or this one would take its place.
          await send();
          if (keptFight(store(), roomId)) return 'معركتك اللي فاتت لسه ما وصلتش. استنى النت يرجع.';
          const { fightId, seed, health } = await api.beastStart(roomId, { army: [...army] });
          const begun = { seed, army, health, orders: [] };
          keepFight(store(), {
            ...begun,
            roomId,
            fightId,
            at: gameNow(),
            version: BEAST_FOES[view.kind].version,
            over: false,
          });
          return begun;
        } catch (err) {
          void reload().catch(() => undefined);
          return errorMessage(err);
        }
      },
      save: (orders) => keep(orders, false),
      done: async (orders) => {
        keep(orders, true);
        return (await send()) ?? OFFLINE;
      },
      back: () => {
        setHunt(null);
        onPhase('sheet');
      },
    });
    onPhase('fight');
  };
  const model = beastSheet({
    view,
    now,
    me,
    nameOf,
    left: !!left,
    busy: !!kept && !left,
    onFight: enter,
    onClose,
  });
  return (
    <PanelCanvas
      mode="modal"
      label={KINDS[view.kind].name}
      model={{ ...model, ...(toast ? { toast } : {}) }}
    />
  );
}
