import { DEMO } from '../demo.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { activeDayOneStep, isHomeCamp, unitTotal, weakestNeighbour, type BuildingId } from '@mamalik/shared';
import { api, type MapView } from '../api.ts';
import { errorMessage, formatDeadline, formatDuration, formatGameTime } from '../format.ts';
import { buildLive, routePreview, type RoutePreview } from '../map/mapLive.ts';
import { mapPreview } from '../map/mapPreview.ts';
import { prepareAtlas, type MapVisualFeed } from '../map/mapStyle.ts';
import { WorldMap, type MapOps, type WorldMapHandle } from '../map/WorldMap.tsx';
import { playtestToken } from '../playtest.ts';
import type { KingdomState } from '../useKingdom.ts';
import { atlasChrome, hex, pigment } from '../ui/sceneArt.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { pickerBlocks } from '../ui/panel/picker.ts';
import { kitText } from '../ui/kit/index.ts';
import type { MapMoment } from '../ui/moments.ts';
import { visualDemo } from '../ui/visualDemo.ts';
import { MarchSheet } from './MarchSheet.tsx';
import { RegionCard } from './RegionCard.tsx';
import type { AttackDraft } from './quickAttack.ts';
import { LiveBattle } from '../replay/LiveBattle.tsx';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import { isSiegeLog } from '../replay/state.ts';
import { livePins, readSeenReports, reportPins, statusPins, writeSeenReports } from '../map/regionStatus.ts';
import { Guidance, objective } from './Guidance.tsx';
import { MovesCard } from './MovesCard.tsx';
import { readCollected, readyByRegion, readyItems, writeCollected } from '../ui/ready.ts';
import { play } from '../ui/sound.ts';
import { ENDINGS } from '../share/endings.ts';

import { SiteSheet } from './SiteSheet.tsx';

/** A fresh camera request from the return card. */
export type MapCommand = { regionId: string; n: number };
export type MapSheet =
  | { kind: 'region'; id: string; guidedType?: BuildingId }
  | { kind: 'site'; regionId: string; key: string }
  | { kind: 'march'; from: string | null; to: string | null; raid?: string; draft?: AttackDraft }
  | { kind: 'lists' | 'regions' | 'kingdoms' | 'moves' | 'guidance' }
  | { kind: 'live' | 'replay' | 'report'; battleId: string };

interface MapData {
  map: MapView;
  clockOffset: number;
  seasonId: string;
}

export function WorldMapScreen({
  seasonId,
  state,
  onOpenCapital,
  onOpenCommand,
  onOpenPolitics,
  onMapData,
  onDrawn,
  moment,
  command,
  sheet,
  setSheet,
  closeSheet,
}: {
  seasonId: string;
  state: KingdomState;
  onOpenCapital: (type?: BuildingId) => void;
  onOpenCommand: () => void;
  onOpenPolitics: (rivalId: string) => void;
  /** The loaded map (for the HUD's score line), or null while it loads. */
  onMapData: (map: MapView | null) => void;
  /** The ground is painted and the camera is on the capital (hides the loading screen). */
  onDrawn: () => void;
  moment: MapMoment | null;
  command: MapCommand | null;
  sheet: MapSheet | null;
  setSheet: (sheet: MapSheet) => void;
  closeSheet: () => void;
}) {
  const { kingdom } = state;
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selectedId = sheet?.kind === 'region' ? sheet.id : sheet?.kind === 'march' ? sheet.to : null;
  const guidedType = sheet?.kind === 'region' ? sheet.guidedType : undefined;
  const [drag, setDrag] = useState<{ from: string; to: string | null; preview: RoutePreview | null } | null>(
    null,
  );
  const march = sheet?.kind === 'march' ? sheet : null;
  const siteSel = sheet?.kind === 'site' ? sheet : null;
  const [mapNonce, setMapNonce] = useState(0);
  const [collected, setCollected] = useState<ReadonlySet<string>>(() =>
    kingdom ? readCollected(kingdom.id) : new Set(),
  );
  const [seenReports, setSeenReports] = useState<ReadonlySet<string>>(() =>
    kingdom ? readSeenReports(kingdom.id) : new Set(),
  );
  const replayId = sheet?.kind === 'replay' ? sheet.battleId : null;
  const liveId = sheet?.kind === 'live' ? sheet.battleId : null;
  const [pendingFrom, setPendingFrom] = useState<ReadonlySet<string>>(new Set());
  const handle = useRef<WorldMapHandle | null>(null);
  const clock = useRef(state.readNow);
  clock.current = state.readNow;
  // Finished buildings that still wait to be collected (design review B3). Not recomputed every second.
  const ready = useMemo(
    () => (kingdom ? readyItems(kingdom, collected, clock.current()) : []),
    [kingdom, collected],
  );
  const pins = useMemo(() => readyByRegion(ready), [ready]);
  const kingdomId = kingdom?.id;
  useEffect(() => {
    if (!kingdomId) return;
    let active = true;
    const load = () =>
      api
        .politics(kingdomId)
        .then((v) => {
          if (!active) return;
          setPendingFrom(
            new Set(
              v.treaties
                .filter((t) => t.status === 'pending' && t.recipientId === kingdomId)
                .map((t) => t.proposerId),
            ),
          );
        })
        .catch(() => undefined);
    void load();
    const timer = setInterval(() => void load(), 120_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [kingdomId]);
  const collect = useCallback(
    (regionId: string) => {
      const items = ready.filter((i) => i.regionId === regionId);
      if (!items.length || !kingdom) return;
      handle.current?.flyTo(regionId);
      handle.current?.flyOut(regionId, [...new Set(items.flatMap((i) => i.lines))].slice(0, 4));
      play('coin');
      const next = new Set([...collected, ...items.map((i) => i.id)]);
      setCollected(next);
      writeCollected(kingdom.id, next);
    },
    [ready, collected, kingdom],
  );

  // Reload owners when something changed hands (a region count or a new fight report).
  const forts = kingdom?.buildings
    .filter((b) => b.type === 'fort')
    .map((b) => `${b.regionId}:${b.level}`)
    .join(',');
  const claims = kingdom?.settlements?.map((s) => `${s.id}:${s.status}`).join(',');
  const changeKey = `${kingdom?.regions.map((r) => r.id).join(',') ?? ''}:${kingdom?.battles[0]?.id ?? ''}:${kingdom?.vassals.length ?? 0}:${forts ?? ''}:${claims ?? ''}`;
  useEffect(() => {
    let active = true;
    const load = () =>
      api
        .map(seasonId)
        .then(({ map, serverNow }) => {
          if (!active) return;
          setError(null);
          setData({ map, clockOffset: serverNow - Date.now(), seasonId });
        })
        .catch((err: unknown) => {
          if (active) setError(errorMessage(err));
        });
    void load();
    const timer = setInterval(
      () => {
        if (!document.hidden) void load();
      },
      playtestToken ? 3000 : 30_000,
    );
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [seasonId, changeKey, mapNonce]);

  const map = data?.map;
  useEffect(() => {
    onMapData(map ?? null);
    // If the map cannot load, drop the loading screen so the error is readable.
    if (error && !map) onDrawn();
  }, [map, error, onMapData, onDrawn]);
  const live = useMemo(
    () => (map ? buildLive(kingdom, map, playtestToken ? clock.current() : Date.now()) : null),
    [kingdom, map],
  );
  const atlas = useMemo(() => {
    if (!map || !live) return null;
    const feed: MapVisualFeed = visualDemo ? mapPreview(map, Date.now()) : map;
    const marches = visualDemo
      ? (feed.marches ?? [])
      : live.marches.map((m) => ({
          ...m,
          ownerKingdomId: map.myKingdomId,
          ignoreTruce: DEMO && !visualDemo,
        }));
    return prepareAtlas({ ...feed, marches });
  }, [map, live]);
  const status = useMemo(
    () => (kingdom && map ? statusPins({ kingdom, map, pendingFrom }) : new Map()),
    [kingdom, map, pendingFrom],
  );
  const reports = useMemo(() => {
    if (!kingdom || !map) return [];
    const live = livePins(kingdom.liveBattles);
    const taken = new Set(live.map((l) => l.regionId));
    const old = reportPins(kingdom.battles, map.regions, seenReports, clock.current(), (b) =>
      isSiegeLog(b.log),
    ).filter((r) => !taken.has(r.regionId));
    return [...live, ...old];
  }, [kingdom, map, seenReports]);
  const lastCommand = useRef(command?.n ?? 0);
  useEffect(() => {
    if (!command || command.n === lastCommand.current) return;
    lastCommand.current = command.n;
    handle.current?.flyTo(command.regionId);
    handle.current?.spotlight(command.regionId);
  }, [command]);
  const iron = useMemo(() => new Map((map?.regions ?? []).map((r) => [r.id, r.hasIron])), [map]);

  const stationedAt = useCallback(
    (id: string) => kingdom?.armies.find((a) => a.status === 'stationed' && a.regionId === id) ?? null,
    [kingdom],
  );
  const ops: MapOps | null = useMemo(() => {
    if (!map || !live) return null;
    return {
      live,
      canPick: (id) => unitTotal(stationedAt(id)?.units ?? {}) > 0,
      route: (from, to) =>
        routePreview(
          map,
          from,
          to,
          stationedAt(from)?.units ?? {},
          playtestToken ? clock.current() : Date.now(),
        ),
      onDrag: setDrag,
      onSite: (regionId, key) => setSheet({ kind: 'site', regionId, key }),
      onArmy: (army) =>
        'marching' in army ? onOpenCommand() : setSheet({ kind: 'march', from: army.regionId, to: null }),
      onCollect: collect,
      onReport: (id) => {
        const report = reports.find((r) => r.regionId === id);
        if (!report) return;
        if (report.live) {
          setSheet({ kind: 'live', battleId: report.battleId });
        } else if (kingdom) {
          const next = new Set([...seenReports, report.battleId]);
          setSeenReports(next);
          writeSeenReports(kingdom.id, next);
          setSheet({ kind: report.replay ? 'replay' : 'report', battleId: report.battleId });
        }
      },
      onDrop: (from, to) => {
        setDrag(null);
        setSheet({ kind: 'march', from, to });
      },
    };
  }, [map, live, kingdom, stationedAt, setSheet, onOpenCommand, collect, reports, seenReports]);

  if (error && !data)
    return (
      <PanelCanvas model={{ blocks: [{ k: 'card', children: [{ k: 'text', text: error, tone: 'bad' }] }] }} />
    );
  // The painted loading screen (App) covers the wait.
  if (!data || data.seasonId !== seasonId || !map || !atlas || !live || !ops) return null;

  const { clockOffset } = data;
  const players = new Map<string, string>();
  for (const { detail } of atlas.regions) {
    if (detail?.ownerKingdomId) players.set(detail.ownerKingdomId, detail.ownerName ?? '');
  }
  const selected = atlas.regions.find((r) => r.id === selectedId);
  const step = kingdom ? activeDayOneStep(kingdom.quests, kingdom.queue) : null;
  const visibleRegions = map.regions.filter((r) =>
    atlas.regions.some((a) => a.id === r.id && a.fog.kind === 'visible'),
  );
  const camp =
    kingdom && step === 'land'
      ? (weakestNeighbour(kingdom.regions, visibleRegions.filter(isHomeCamp), map.edges) ??
        weakestNeighbour(kingdom.regions, visibleRegions, map.edges))
      : null;
  const campMarch = kingdom?.armies.some((a) => a.status === 'marching' && a.targetRegionId === camp?.id);
  const onTapRegion = (id: string | null) => {
    if (id) {
      setSheet({ kind: 'region', id });
      handle.current?.lift(id);
    } else closeSheet();
  };
  const go = (id: string) => {
    onTapRegion(id || null);
    if (id) {
      handle.current?.flyTo(id);
      handle.current?.spotlight(id);
    }
  };
  const incoming = live.incoming.length;
  const soonest = [...live.incoming].sort((x, y) => x.arrivesAt - y.arrivesAt)[0];

  return (
    <div className="world-map-wrap world-atlas" style={atlasChrome}>
      <WorldMap
        atlas={atlas}
        selectedId={selectedId}
        questTarget={campMarch ? null : (camp?.id ?? null)}
        onSelect={onTapRegion}
        readNow={playtestToken ? state.readNow : () => Date.now() + clockOffset}
        handle={handle}
        ops={ops}
        iron={iron}
        onDrawn={onDrawn}
        moment={moment}
        pins={pins}
        status={status}
        reports={reports}
      />
      <PanelCanvas
        mode="float"
        className="map-tools-host"
        label="تحريك الخريطة"
        mapToolSeals
        model={{
          blocks: [
            {
              k: 'tools',
              items: [
                // Two seals only: fit the map, open the lists. Pinch zooms; the capital is a tab.
                { glyph: 'fit' as const, onTap: () => handle.current?.zoomBy(0) },
                { glyph: 'list' as const, onTap: () => setSheet({ kind: 'lists' }) },
              ],
            },
          ],
        }}
      />

      {drag && (
        <PanelCanvas
          mode="float"
          className="map-note-host panel-float-note"
          label="تنبيه"
          model={{
            blocks: [
              {
                k: 'card',
                children: drag.preview
                  ? [
                      {
                        k: 'heading',
                        text: `${formatDuration(drag.preview.travelMs)} · ${drag.preview.stops.length} محطة`,
                      },
                      {
                        k: 'text',
                        size: 14,
                        text: drag.preview.stops.map((s) => `${s.name} (${s.label})`).join(' ← '),
                      },
                      { k: 'text', size: 14, tone: 'muted', text: 'سيب إيدك على الإقليم عشان تأكد' },
                    ]
                  : [{ k: 'heading', text: 'اسحب الجيش على إقليم' }],
              },
            ],
          }}
        />
      )}
      {!drag && soonest && (
        // The incoming-attack strip stays on the map until the army lands (design review C2). Tap: fly to the target.
        <PanelCanvas
          mode="float"
          className="map-note-host"
          label="جيش عدو جاي"
          model={{
            blocks: [
              {
                k: 'row',
                title: `⚠ ${incoming} جيش عدو جاي`,
                subtitle: `${map.regions.find((r) => r.id === soonest.targetRegionId)?.name ?? 'أراضيك'} · يوصل ${formatDeadline(soonest.arrivesAt, state.now)}`,
                value: '›',
                h: 66,
                onTap: () => go(soonest.targetRegionId),
              },
            ],
          }}
        />
      )}

      {liveId && (
        <LiveBattle
          battleId={liveId}
          role={kingdom?.liveBattles.find((b) => b.id === liveId)?.role ?? 'defender'}
          onClose={closeSheet}
        />
      )}
      {replayId &&
        (() => {
          const battle = kingdom?.battles.find((b) => b.id === replayId);
          return battle && isSiegeLog(battle.log) ? (
            <ReplayPlayer
              key={battle.id}
              log={battle.log}
              neutralDefender={battle.role === 'attacker' && battle.opponentName === null}
              role={battle.role}
              title={battle.regionName}
              onClose={closeSheet}
            />
          ) : null;
        })()}
      {sheet?.kind === 'report' &&
        (() => {
          const battle = kingdom?.battles.find((b) => b.id === sheet.battleId);
          if (!battle) return null;
          const won = (battle.role === 'attacker') === (battle.result === 'attacker_won');
          const before = battle.role === 'attacker' ? battle.log.attackerBefore : battle.log.defenderBefore;
          const after = battle.role === 'attacker' ? battle.log.attackerAfter : battle.log.defenderAfter;
          const enemyBefore =
            battle.role === 'attacker' ? battle.log.defenderBefore : battle.log.attackerBefore;
          const enemyAfter = battle.role === 'attacker' ? battle.log.defenderAfter : battle.log.attackerAfter;
          return (
            <PanelCanvas
              mode="modal"
              label="تقرير المعركة"
              model={{
                title: 'تقرير المعركة',
                onClose: closeSheet,
                blocks: [
                  {
                    k: 'heading',
                    text: `${won ? 'نصر' : 'هزيمة'} في ${battle.regionName}`,
                    tone: won ? 'good' : 'bad',
                  },
                  { k: 'text', text: formatGameTime(battle.foughtAt), tone: 'muted' },
                  {
                    k: 'text',
                    text: `${battle.role === 'attacker' ? 'هجمت على' : 'هاجمك'} ${battle.opponentName ?? 'قطاع طرق'}`,
                  },
                  {
                    k: 'text',
                    text: `جيشك: ${unitTotal(before)} ← ${unitTotal(after)} · العدو: ${unitTotal(enemyBefore)} ← ${unitTotal(enemyAfter)}`,
                  },
                  { k: 'text', text: ENDINGS[battle.log.ending] ?? '' },
                ],
              }}
            />
          );
        })()}
      {siteSel &&
        (() => {
          const region = map.regions.find((r) => r.id === siteSel.regionId);
          const site = region?.sites?.find((x) => x.key === siteSel.key);
          if (!region || !site) return null;
          return (
            <SiteSheet
              key={`${region.id}:${site.key}`}
              state={state}
              map={map}
              region={region}
              site={site}
              onChanged={() => setMapNonce((n) => n + 1)}
              onRaid={(regionId, siteKey) =>
                setSheet({ kind: 'march', from: null, to: regionId, raid: siteKey })
              }
              onClose={closeSheet}
            />
          );
        })()}

      {march && (
        <MarchSheet
          key={`${march.from}-${march.to}-${march.raid ?? ''}`}
          raid={march.raid ?? null}
          state={state}
          map={map}
          from={march.from}
          to={march.to}
          draft={march.draft}
          onClose={closeSheet}
        />
      )}

      {!sheet && kingdom && !visualDemo && (
        <PanelCanvas
          mode="float"
          className="map-dock-host"
          label="الخريطة"
          model={{
            blocks: [
              {
                k: 'row',
                title: objective(step),
                value: pins.length ? `${ready.length} جاهز` : 'افتح',
                h: step === 'land' ? 64 : 44,
                ...(step === 'land' ? { wrapTitle: true } : {}),
                onTap: () => setSheet({ kind: step ? 'guidance' : 'moves' }),
              },
            ],
          }}
        />
      )}
      {sheet?.kind === 'moves' && (
        <MovesCard
          state={state}
          map={{
            ...map,
            regions: map.regions.filter((r) =>
              atlas.regions.some((a) => a.id === r.id && a.fog.kind === 'visible'),
            ),
          }}
          ready={ready}
          onBuild={(id, type) => {
            setSheet({ kind: 'region', id, guidedType: type });
            handle.current?.flyTo(id);
            handle.current?.spotlight(id);
          }}
          onRegion={(id) => go(id)}
          onCollect={(id) => {
            handle.current?.flyTo(id);
            handle.current?.spotlight(id);
            closeSheet();
            collect(id);
          }}
          onQuests={() => setSheet({ kind: 'guidance' })}
          onClose={closeSheet}
        />
      )}
      {sheet?.kind === 'lists' && (
        <PanelCanvas
          mode="modal"
          label="القوائم"
          model={{
            title: 'القوائم',
            onClose: closeSheet,
            blocks: [
              {
                k: 'row',
                title: 'أقاليم الخريطة',
                value: '›',
                h: 58,
                onTap: () => setSheet({ kind: 'regions' }),
              },
              { k: 'row', title: 'الممالك', value: '›', h: 58, onTap: () => setSheet({ kind: 'kingdoms' }) },
              {
                k: 'row',
                title: 'مهام البداية',
                value: '›',
                h: 58,
                onTap: () => setSheet({ kind: 'guidance' }),
              },
            ],
          }}
        />
      )}
      {sheet?.kind === 'guidance' && (
        <Guidance
          state={state}
          map={{ ...map, regions: visibleRegions }}
          camp={camp}
          onBuild={(id, type) => {
            if (id === kingdom?.capitalRegionId) {
              onOpenCapital(type);
              return;
            }
            setSheet({ kind: 'region', id, guidedType: type });
            handle.current?.flyTo(id);
            handle.current?.spotlight(id);
          }}
          onRegion={go}
          onCamp={(id) => {
            closeSheet();
            handle.current?.flyTo(id);
          }}
          onClose={closeSheet}
        />
      )}
      {sheet?.kind === 'regions' && (
        <PanelCanvas
          mode="modal"
          label="أقاليم الخريطة"
          model={{
            title: 'أقاليم الخريطة',
            onClose: closeSheet,
            blocks: pickerBlocks(
              atlas.regions
                .filter((r) => r.detail)
                .map((r) => ({
                  id: r.id,
                  label: r.detail?.name ?? 'إقليم مجهول',
                  ...(r.detail?.ownerName ? { sub: r.detail.ownerName } : {}),
                })),
              selectedId ?? '',
              go,
              closeSheet,
            ),
          }}
        />
      )}
      {sheet?.kind === 'kingdoms' && (
        <PanelCanvas
          mode="modal"
          label="الممالك"
          model={{
            title: 'الممالك',
            onClose: closeSheet,
            blocks: legendBlocks(
              [...players].map(([id, name]) => ({
                name: id === atlas.myKingdomId ? `${name} (إنت)` : name,
                colour: hex(atlas.colours.get(id) ?? pigment.ash),
              })),
              atlas.regions.some((r) => r.fog.kind !== 'visible'),
            ),
          }}
        />
      )}
      {sheet?.kind === 'region' && selected && (
        <RegionCard
          key={`${selected.id}:${guidedType ?? ''}`}
          guidedType={guidedType}
          region={selected}
          info={map.regions.find((r) => r.id === selected.id)}
          state={state}
          live={live}
          myKingdomId={map.myKingdomId}
          map={map}
          onSend={(from, to, draft) => setSheet({ kind: 'march', from, to, ...(draft ? { draft } : {}) })}
          onOpenCapital={() => onOpenCapital()}
          onOpenPolitics={onOpenPolitics}
          onOpenSite={(key) => setSheet({ kind: 'site', regionId: selected.id, key })}
          onSettled={() => {
            closeSheet();
            setMapNonce((nonce) => nonce + 1);
          }}
          onClose={closeSheet}
        />
      )}
    </div>
  );
}

/** The kingdoms key: a colour dot per player, then what the map marks mean. */
function legendBlocks(kingdoms: { name: string; colour: string }[], hasFog: boolean): Block[] {
  const out: Block[] = kingdoms.map((k): Block => ({
    k: 'custom',
    h: 30,
    sig: `${k.name}|${k.colour}`,
    draw: ({ scene, parent, w }) => {
      const dot = scene.add.circle(w - 12, 15, 9, Number.parseInt(k.colour.replace('#', ''), 16));
      dot.setStrokeStyle(2, 0x2b2118);
      parent.add(dot);
      parent.add(kitText(scene, w - 34, 15, k.name, { size: 18, bold: true, width: w - 44 }));
    },
  }));
  out.push(
    { k: 'text', size: 15, text: '⛺ قطاع طرق أو حصار' },
    { k: 'text', size: 15, text: '🌾🪵🪨 اللي بينتجه الإقليم · وهج دهبي = أرض نادرة' },
    { k: 'text', size: 15, text: '⚔ حامية · خط أخضر إمداد متصل · أحمر مقطوع' },
    { k: 'text', size: 15, text: 'اضغط مطوّل على جيش واسحبه لوجهة' },
  );
  if (hasFog) out.push({ k: 'text', size: 15, text: '◷ معلومات قديمة · ☁ إقليم مجهول' });
  return out;
}
