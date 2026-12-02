/**
 * A running season's home screen: the world map (Phaser), the HUD bar (five resources), the season chip, two map
 * seals (far/close zoom, back to your rooms) and the region card sheet. All of it is Phaser; React only stacks the
 * canvases and sends the build commands.
 *
 * The open card is one history step above the map, so the phone's back gesture (or Escape) closes the card
 * first; on the map itself, back keeps the rooms navigation from step 2.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ROOM,
  maxBatch,
  type BuildQueueEntryView,
  type KingdomEconomyView,
  type SeasonMapView,
  type SimCounts,
  type SimUnit,
  type TrainingEntryView,
} from '@mamalik/shared';
import { api, getPlaytestClock } from '../api.ts';
import { PLAYTEST_CLIENT } from '../playtest.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import { AtlasCanvas } from '../ui/AtlasCanvas.tsx';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import type { PanelModel } from '../ui/panel/blocks.ts';
import { hudBlock, stockSheet } from './buildUi.ts';
import { gameNow, realDelay, syncGameClock } from './gameClock.ts';
import type { BuildUi } from './buildCard.ts';
import { durationText, entryName } from './economyView.ts';
import { regionCardModel } from './regionCard.ts';
import type { TrainUi } from './trainCard.ts';
import { UNIT_PLURAL, barracksLevel, countTotal, foodWarning } from './trainView.ts';
import { SeasonMapScene } from './SeasonMapScene.ts';
import { TrainingArena } from '../arena/TrainingArena.tsx';
import { FormationEditor } from '../formation/FormationEditor.tsx';
import { COLOR_FACTION } from './siteArt.ts';

const SHEET_KEY = 'mamalikRegionCard';
const sheetIn = (state: unknown): string | null =>
  ((state as Record<string, unknown> | null)?.[SHEET_KEY] as string | undefined) ?? null;

const TOAST_MS = 2500;
type Toast = NonNullable<PanelModel['toast']>;

export function SeasonMapScreen({
  map: initialMap,
  roomId,
  roomName,
  onHome,
}: {
  map: SeasonMapView;
  roomId: string;
  roomName: string;
  onHome: () => void;
}) {
  const scene = useRef<SeasonMapScene | null>(null);
  const [map, setMap] = useState(initialMap);
  const [selected, setSelected] = useState<string | null>(null);
  const [openSlot, setOpenSlot] = useState<number | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState<SimUnit | null>(null);
  const [count, setCount] = useState(5);
  const [move, setMove] = useState<{ open: boolean; to: string | null; counts: SimCounts }>({
    open: false,
    to: null,
    counts: {},
  });
  const [toast, setToast] = useState<Toast | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // The "خلص" chip under the HUD lives TOAST_MS, like the toasts. Its timer is a ref, not an effect cleanup:
  // the reload right after a completion changes `economy`, which used to cancel the timer and leave the chip up.
  const doneTimer = useRef(0);
  useEffect(() => () => window.clearTimeout(doneTimer.current), []);
  const [now, setNow] = useState(() => gameNow());
  const [stockOpen, setStockOpen] = useState(false);
  const [arenaOpen, setArenaOpen] = useState(false);
  const [formationFor, setFormationFor] = useState<string | null>(null);
  const toastId = useRef(0);
  // One toast at a time, each about 2.5 s; the rest wait in line (never stacked, never left behind).
  const toastQueue = useRef<Toast[]>([]);
  const toastShowing = useRef(false);
  const pump = useRef<() => void>(() => undefined);
  pump.current = () => {
    if (toastShowing.current) return;
    const next = toastQueue.current.shift();
    if (!next) return;
    toastShowing.current = true;
    setToast(next);
    window.setTimeout(() => {
      setToast(null);
      toastShowing.current = false;
      pump.current();
    }, TOAST_MS);
  };
  const say = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    if (toastQueue.current.some((t) => t.text === text)) return;
    toastId.current += 1;
    toastQueue.current.push({ id: toastId.current, text, kind });
    pump.current();
  }, []);
  const showDone = useCallback(
    (text: string) => {
      setDone(text);
      say(text, 'good');
      window.clearTimeout(doneTimer.current);
      doneTimer.current = window.setTimeout(() => setDone(null), TOAST_MS);
    },
    [say],
  );

  /** Reload the map (levels, rates, queue) and re-anchor the game clock. */
  const reload = useCallback(
    () =>
      api.roomMap(roomId).then(({ map: fresh, serverNow }) => {
        syncGameClock(serverNow);
        setMap(fresh);
      }),
    [roomId],
  );

  // The playtest clock runs faster than the wall clock (and can pause): follow its speed.
  useEffect(() => {
    if (!PLAYTEST_CLIENT) return;
    const pull = () =>
      void getPlaytestClock()
        .then((c) => {
          syncGameClock(c.gameNow, { speed: c.speed, paused: c.paused });
          setNow(c.gameNow);
        })
        .catch(() => undefined);
    pull();
    const t = window.setInterval(pull, 20_000);
    return () => window.clearInterval(t);
  }, []);

  const drop = useCallback(() => {
    setSelected(null);
    setOpenSlot(null);
    setConfirmCancel(null);
    setUnit(null);
    setMove({ open: false, to: null, counts: {} });
    scene.current?.clearSelection();
  }, []);
  const close = useCallback(() => {
    // Leave the card's history step; the popstate below then drops the card.
    if (sheetIn(history.state)) history.back();
    else drop();
  }, [drop]);
  const open = useCallback(
    (id: string | null) => {
      if (id === null) {
        close();
        return;
      }
      const state = { ...(history.state as object | null), [SHEET_KEY]: id };
      if (sheetIn(history.state)) history.replaceState(state, '');
      else history.pushState(state, '');
      setOpenSlot(null);
      setConfirmCancel(null);
      setUnit(null);
      setMove({ open: false, to: null, counts: {} });
      setToast(null);
      setSelected(id);
    },
    [close],
  );
  const select = useRef(open);
  select.current = open;

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (!sheetIn(e.state)) drop();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && sheetIn(history.state)) close();
    };
    window.addEventListener('popstate', onPop);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('keydown', onKey);
    };
  }, [close, drop]);

  // Affordability changes as the stock grows: refresh the card's "short" state every few seconds while open.
  useEffect(() => {
    const t = window.setInterval(() => setNow(gameNow()), selected ? 5000 : 30_000);
    return () => window.clearInterval(t);
  }, [selected]);

  // The map shows who is building where (a pawn hammering at the site).
  const economy = map.economy;
  useEffect(() => {
    scene.current?.setEconomy(map);
  }, [map]);

  // When the next running order is due, reload the map (levels, rates, queue) and celebrate what finished.
  const queueRef = useRef<BuildQueueEntryView[]>(economy?.queue ?? []);
  useEffect(() => {
    const due = [
      ...(economy?.queue ?? []).filter((q) => q.status === 'in_progress'),
      ...(economy?.training ?? []).filter((t) => t.status === 'in_progress'),
    ].map((q) => q.completesAt ?? Infinity);
    const arrivals = (economy?.moves ?? []).map((m) => m.arrivesAt);
    const all = [...due, ...arrivals].filter((t) => Number.isFinite(t));
    if (!all.length) return;
    const next = Math.min(...all);
    const t = window.setTimeout(
      () => {
        reload().catch(() => {
          // A missed refresh only delays the timer; try again on the next tick.
          setNow(gameNow());
        });
      },
      Math.min(2_147_000_000, realDelay(next - gameNow()) + 800),
    );
    return () => window.clearTimeout(t);
  }, [economy, reload, now]);
  useEffect(() => {
    const before = queueRef.current;
    const after = economy?.queue ?? [];
    queueRef.current = after;
    const finished = before.filter(
      (q) =>
        q.status === 'in_progress' &&
        (q.completesAt ?? Infinity) <= gameNow() &&
        !after.some((a) => a.id === q.id),
    );
    if (!finished.length) return;
    for (const q of finished) scene.current?.flashDone(q.regionId, q.target, q.position);
    const q = finished[0];
    if (!q) return;
    const text = `خلص: ${entryName(q)} مستوى ${arDigits(q.targetLevel)}`;
    showDone(text);
  }, [economy, showDone]);

  // Soldiers eat all the time and starvation happens on the server: while any soldier stands, look again each minute.
  const eats = (economy?.upkeep.food ?? 0) > 0;
  useEffect(() => {
    if (!eats) return;
    const t = window.setInterval(() => void reload().catch(() => undefined), 60_000);
    return () => window.clearInterval(t);
  }, [eats, reload]);

  // A training batch that vanished from the running list because it ended: say so under the HUD.
  const trainRef = useRef<TrainingEntryView[]>(economy?.training ?? []);
  useEffect(() => {
    const before = trainRef.current;
    const after = economy?.training ?? [];
    trainRef.current = after;
    const ended = before.find(
      (t) =>
        t.status === 'in_progress' &&
        (t.completesAt ?? Infinity) <= gameNow() &&
        !after.some((a) => a.id === t.id),
    );
    if (!ended) return;
    const text = `خلص تدريب ${arDigits(ended.count)} ${UNIT_PLURAL[ended.unit]}`;
    showDone(text);
  }, [economy, showDone]);

  const run = useCallback(
    async (
      call: () => Promise<{ economy: KingdomEconomyView; serverNow: number }>,
      ok: (e: KingdomEconomyView) => string,
    ) => {
      if (busy) return;
      setBusy(true);
      try {
        const { economy: next, serverNow } = await call();
        syncGameClock(serverNow);
        setMap((m) => ({ ...m, economy: next }));
        setOpenSlot(null);
        setConfirmCancel(null);
        say(ok(next), 'good');
      } catch (err) {
        say(errorMessage(err), 'bad');
        // The server knows best: reload so the card shows what is true now.
        void reload().catch(() => undefined);
      } finally {
        setBusy(false);
      }
    },
    [busy, reload, say],
  );

  const started = (e: KingdomEconomyView, regionId: string, target: 'site' | 'slot', position: number) => {
    const q = e.queue.find((x) => x.regionId === regionId && x.target === target && x.position === position);
    if (!q) return 'اتحجز';
    return q.status === 'in_progress'
      ? `بدأ بنا ${entryName(q)}، ${durationText(q.durationMs)}`
      : `${entryName(q)} مستني في الطابور (${arDigits(q.queuePosition ?? 1)})`;
  };

  const makeScene = useCallback(
    (host: HTMLDivElement, dpr: number) =>
      new SeasonMapScene(host, dpr, initialMap, (id) => select.current(id)),
    [initialMap],
  );
  const day = Math.max(
    1,
    Math.min(ROOM.seasonDays, Math.floor((gameNow() - map.season.startsAt) / 86_400_000) + 1),
  );
  const mine = map.kingdoms.find((k) => k.id === map.myKingdomId);
  const build: (BuildUi & { now: number }) | undefined =
    economy && selected
      ? {
          economy,
          now,
          faction: COLOR_FACTION[(mine?.color ?? 0) % 12] ?? 'blue',
          openSlot,
          confirmCancel,
          busy,
          onExplain: (text) => say(text, 'bad'),
          onOpenSlot: (pos) => setOpenSlot(pos),
          onSite: (position, a) =>
            void run(
              () =>
                a.command === 'upgrade'
                  ? api.upgradeBuild(roomId, { regionId: selected, target: 'site', position })
                  : api.buildSite(roomId, { regionId: selected, position }),
              (e) => started(e, selected, 'site', position),
            ),
          onSlot: (position, a) =>
            void run(
              () =>
                a.command === 'upgrade' || !a.building
                  ? api.upgradeBuild(roomId, { regionId: selected, target: 'slot', position })
                  : api.buildSlot(roomId, { regionId: selected, position, building: a.building }),
              (e) => started(e, selected, 'slot', position),
            ),
          onCancel: (q) => {
            if (q.status === 'in_progress' && confirmCancel !== q.id) {
              setConfirmCancel(q.id);
              return;
            }
            void run(
              () => api.cancelRoomBuild(roomId, q.id),
              () =>
                q.status === 'in_progress'
                  ? `اتلغى ${entryName(q)}، رجعلك نص التكلفة`
                  : `اتلغى ${entryName(q)}، رجعلك كل اللي دفعته`,
            );
          },
        }
      : undefined;
  const region = selected ? map.regions.find((r) => r.id === selected) : undefined;
  const level = region ? barracksLevel(region) : 0;
  const batchCap = maxBatch(level) || 1;
  const train: TrainUi | undefined =
    economy && selected && build
      ? {
          economy,
          faction: build.faction,
          now,
          busy,
          unit,
          count: Math.min(count, batchCap),
          confirmCancel,
          move,
          onExplain: (text) => say(text, 'bad'),
          onFormation: () => setFormationFor(selected),
          onPick: (u) => setUnit(u),
          onCount: (n) => setCount(Math.max(1, Math.min(batchCap, n))),
          onTrain: () => {
            if (!unit) return;
            const n = Math.min(count, batchCap);
            void run(
              () => api.trainUnits(roomId, { regionId: selected, unit, count: n }),
              () => `بدأ تدريب ${arDigits(n)} ${UNIT_PLURAL[unit]}`,
            );
          },
          onCancel: (t) => {
            if (t.status === 'in_progress' && confirmCancel !== t.id) {
              setConfirmCancel(t.id);
              return;
            }
            void run(
              () => api.cancelTrain(roomId, t.id),
              () =>
                t.status === 'in_progress'
                  ? 'اتلغى التدريب، رجعلك نص التكلفة'
                  : 'اتلغى التدريب، رجعلك كل اللي دفعته',
            );
          },
          onMoveOpen: (open) => setMove({ open, to: null, counts: {} }),
          onMoveTo: (id) => setMove((m) => ({ ...m, to: id })),
          onMoveCount: (u, n) => setMove((m) => ({ ...m, counts: { ...m.counts, [u]: n } })),
          onMove: () => {
            if (!move.to) return;
            const to = move.to;
            const units = move.counts;
            void run(
              () => api.moveGarrison(roomId, { fromRegionId: selected, toRegionId: to, units }),
              () => `${arDigits(countTotal(units))} جندي ماشيين`,
            ).then(() => {
              setMove({ open: false, to: null, counts: {} });
              return reload().catch(() => undefined);
            });
          },
        }
      : undefined;
  const card = selected ? regionCardModel(map, selected, close, build, train) : null;

  return (
    <div className="world-map-wrap season-map">
      <AtlasCanvas makeScene={makeScene} sceneRef={scene} label={`خريطة ${roomName}`} pixelArt />
      {economy && (
        <PanelCanvas
          mode="float"
          className="season-hud-host"
          label="المخزون"
          model={{ blocks: [hudBlock(economy, () => setStockOpen(true))] }}
        />
      )}
      <PanelCanvas
        mode="float"
        className={`map-note-host${economy ? ' under-hud' : ''}`}
        label="الموسم"
        model={{
          ...(done ? { entrance: true } : {}),
          blocks: [
            {
              k: 'chips',
              items: [
                { label: `${roomName} · اليوم ${arDigits(day)} من ${arDigits(ROOM.seasonDays)}` },
                ...(done ? [{ label: done, on: true }] : []),
                ...(economy && foodWarning(economy, now)
                  ? [{ label: foodWarning(economy, now) ?? '', on: true }]
                  : []),
              ],
            },
          ],
        }}
      />
      <PanelCanvas
        mode="float"
        className={`map-tools-host${economy ? ' under-hud' : ''}`}
        label="أدوات الخريطة"
        mapToolSeals
        model={{
          blocks: [
            {
              k: 'tools',
              items: [
                { glyph: 'fit' as const, onTap: () => scene.current?.toggleFar() },
                { glyph: 'armies' as const, onTap: () => setArenaOpen(true) },
                { glyph: 'list' as const, onTap: onHome },
              ],
            },
          ],
        }}
      />
      {arenaOpen && <TrainingArena roomId={roomId} onClose={() => setArenaOpen(false)} />}
      {formationFor && (
        <FormationEditor
          roomId={roomId}
          regionId={formationFor}
          color={mine?.color ?? 0}
          onClose={() => setFormationFor(null)}
          onBarracks={() => {
            setFormationFor(null);
            say('الثكنة في كارت الإقليم: درّب من هنا', 'info');
          }}
        />
      )}
      {economy && stockOpen && !card && (
        <PanelCanvas mode="modal" label="المخزون" model={stockSheet(economy, () => setStockOpen(false))} />
      )}
      {card && (
        <PanelCanvas
          mode="modal"
          model={{ ...card, ...(toast ? { toast } : {}) }}
          label={card.blocks[0]?.k === 'title' ? card.blocks[0].text : 'الإقليم'}
        />
      )}
    </div>
  );
}
