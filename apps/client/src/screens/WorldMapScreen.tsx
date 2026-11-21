import { DEMO } from '../demo.ts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SITE_DEFS, unitTotal, type BuildingId } from '@mamalik/shared';
import { api, type MapView } from '../api.ts';
import { errorMessage, formatDuration } from '../format.ts';
import { buildLive, routePreview, type RoutePreview } from '../map/mapLive.ts';
import { mapPreview } from '../map/mapPreview.ts';
import { prepareAtlas, type MapVisualFeed } from '../map/mapStyle.ts';
import { WorldMap, type MapOps, type WorldMapHandle } from '../map/WorldMap.tsx';
import { RegionFieldView } from '../map/RegionFieldView.tsx';
import { playtestToken } from '../playtest.ts';
import type { KingdomState } from '../useKingdom.ts';
import { atlasChrome, hex, pigment } from '../ui/sceneArt.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { pickerBlocks } from '../ui/panel/picker.ts';
import { kitText } from '../ui/kit/index.ts';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import type { MapMoment } from '../ui/moments.ts';
import { visualDemo } from '../ui/visualDemo.ts';
import { MarchSheet } from './MarchSheet.tsx';
import { RegionCard } from './RegionCard.tsx';
import { LiveBattle } from '../replay/LiveBattle.tsx';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import { isSiegeLog } from '../replay/state.ts';
import { livePins, readSeenReports, reportPins, statusPins, writeSeenReports } from '../map/regionStatus.ts';
import { Guidance, objective } from './Guidance.tsx';
import { MovesCard } from './MovesCard.tsx';
import { readCollected, readyByRegion, readyItems, writeCollected } from '../ui/ready.ts';
import { play } from '../ui/sound.ts';

/** Something the shell asks the map to do (a return-card row, a quest step). `n` makes each ask new. */
export type MapAsk = { kind: 'focus'; regionId: string } | { kind: 'moves' };
export type MapCommand = MapAsk & { n: number };
import { SiteSheet } from './SiteSheet.tsx';

interface MapData {
  map: MapView;
  clockOffset: number;
  seasonId: string;
}

export function WorldMapScreen({
  seasonId,
  state,
  onOpenCapital,
  onOpenPolitics,
  onMapData,
  onDrawn,
  moment,
  command,
}: {
  seasonId: string;
  state: KingdomState;
  onOpenCapital: () => void;
  onOpenPolitics: (rivalId: string) => void;
  /** The loaded map (for the HUD's score line), or null while it loads. */
  onMapData: (map: MapView | null) => void;
  /** The ground is painted and the camera is on the capital (hides the loading screen). */
  onDrawn: () => void;
  moment: MapMoment | null;
  command: MapCommand | null;
}) {
  const { kingdom } = state;
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [guidedType, setGuidedType] = useState<BuildingId>();
  const [fieldId, setFieldId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: string; to: string | null; preview: RoutePreview | null } | null>(
    null,
  );
  const [march, setMarch] = useState<{ from: string | null; to: string | null; raid?: string } | null>(null);
  const [siteSel, setSiteSel] = useState<{ regionId: string; key: string } | null>(null);
  const [mapNonce, setMapNonce] = useState(0);
  const [dockSheet, setDockSheet] = useState<'lists' | 'regions' | 'kingdoms' | 'moves' | 'guidance' | null>(
    null,
  );
  const [collected, setCollected] = useState<ReadonlySet<string>>(() =>
    kingdom ? readCollected(kingdom.id) : new Set(),
  );
  const [seenReports, setSeenReports] = useState<ReadonlySet<string>>(() =>
    kingdom ? readSeenReports(kingdom.id) : new Set(),
  );
  const [replayId, setReplayId] = useState<string | null>(null);
  const [liveId, setLiveId] = useState<string | null>(null);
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
  const changeKey = `${kingdom?.regions.map((r) => r.id).join(',') ?? ''}:${kingdom?.battles[0]?.id ?? ''}:${kingdom?.vassals.length ?? 0}:${forts ?? ''}`;
  useEffect(() => {
    let active = true;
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
    return () => {
      active = false;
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
    if (command.kind === 'moves') {
      setDockSheet('moves');
      return;
    }
    setSelectedId(null);
    handle.current?.flyTo(command.regionId);
    handle.current?.spotlight(command.regionId);
  }, [command]);
  const iron = useMemo(() => new Map((map?.regions ?? []).map((r) => [r.id, r.hasIron])), [map]);

  const stationedAt = (id: string) =>
    kingdom?.armies.find((a) => a.status === 'stationed' && a.regionId === id) ?? null;
  const ops: MapOps | null = useMemo(() => {
    if (!map || !live) return null;
    return {
      live,
      canPick: (id) => !!stationedAt(id) && unitTotal(stationedAt(id)?.units ?? {}) > 0,
      route: (from, to) =>
        routePreview(
          map,
          from,
          to,
          stationedAt(from)?.units ?? {},
          playtestToken ? clock.current() : Date.now(),
        ),
      onDrag: setDrag,
      onSite: (regionId, key) => {
        setSelectedId(null);
        setSiteSel({ regionId, key });
      },
      onDrop: (from, to) => {
        setDrag(null);
        setSelectedId(to);
        setMarch({ from, to });
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, live, kingdom]);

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
  const fieldRegion = map.regions.find((r) => r.id === fieldId);
  const onTapRegion = (id: string | null) => {
    setGuidedType(undefined);
    // A crate over the region: the first touch collects it.
    if (id && pins.some((pin) => pin.regionId === id)) {
      collect(id);
      return;
    }
    // A fight banner over the region: the tap opens the replay (or just clears the banner when there is none).
    const report = reports.find((r) => r.regionId === id);
    if (report?.live) {
      setSelectedId(null);
      setLiveId(report.battleId);
      return;
    }
    if (report && kingdom) {
      const next = new Set([...seenReports, report.battleId]);
      setSeenReports(next);
      writeSeenReports(kingdom.id, next);
      if (report.replay) {
        setSelectedId(null);
        setReplayId(report.battleId);
        return;
      }
    }
    const tapped = atlas.regions.find((r) => r.id === id);
    // Touching your own castle walks you into the capital.
    if (tapped?.detail?.isCapital && tapped.detail.ownerKingdomId === atlas.myKingdomId) {
      setSelectedId(null);
      onOpenCapital();
      return;
    }
    setSelectedId(id);
    if (id) handle.current?.lift(id);
    const region = atlas.regions.find((r) => r.id === id);
    if (region?.fog.kind === 'visible' && region.detail && !region.detail.isCapital && visualDemo)
      setFieldId(id);
  };
  const myCapital = atlas.regions.find(
    (r) => r.detail?.isCapital && r.detail.ownerKingdomId === atlas.myKingdomId,
  );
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
        model={{
          blocks: [
            {
              k: 'tools',
              items: [
                // Pinch and double-tap zoom; no +/- buttons (design review A5).
                { label: '⤢', onTap: () => handle.current?.zoomBy(0) },
                ...(myCapital
                  ? [{ icon: iconKey(ICON.shield), onTap: () => handle.current?.flyTo(myCapital.id) }]
                  : []),
                { label: '☰', onTap: () => setDockSheet('lists') },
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
                subtitle: `${map.regions.find((r) => r.id === soonest.targetRegionId)?.name ?? 'أراضيك'} · بعد ${formatDuration(Math.max(0, soonest.arrivesAt - state.now))}`,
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
          onClose={() => setLiveId(null)}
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
              onClose={() => setReplayId(null)}
            />
          ) : null;
        })()}
      {siteSel &&
        !march &&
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
              onRaid={(regionId, siteKey) => {
                setSiteSel(null);
                setSelectedId(regionId);
                setMarch({ from: null, to: regionId, raid: siteKey });
              }}
              onClose={() => setSiteSel(null)}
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
          onClose={() => setMarch(null)}
        />
      )}

      {!selected && !dockSheet && !march && !siteSel && kingdom && !visualDemo && (
        <PanelCanvas
          mode="float"
          className="map-dock-host"
          label="الخريطة"
          model={{
            blocks: [
              {
                k: 'row',
                title: objective(kingdom),
                value: pins.length ? `${ready.length} جاهز` : 'افتح',
                h: 44,
                onTap: () => setDockSheet('moves'),
              },
            ],
          }}
        />
      )}
      {dockSheet === 'moves' && (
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
            setGuidedType(type);
            setSelectedId(id);
            handle.current?.flyTo(id);
            handle.current?.spotlight(id);
          }}
          onRegion={(id) => go(id)}
          onCollect={(id) => {
            handle.current?.flyTo(id);
            handle.current?.spotlight(id);
            setDockSheet(null);
            collect(id);
          }}
          onQuests={() => setDockSheet('guidance')}
          onClose={() => setDockSheet(null)}
        />
      )}
      {dockSheet === 'lists' && (
        <PanelCanvas
          mode="modal"
          label="القوائم"
          model={{
            title: 'القوائم',
            onClose: () => setDockSheet(null),
            blocks: [
              { k: 'row', title: 'أقاليم الخريطة', value: '›', h: 58, onTap: () => setDockSheet('regions') },
              { k: 'row', title: 'الممالك', value: '›', h: 58, onTap: () => setDockSheet('kingdoms') },
            ],
          }}
        />
      )}
      {dockSheet === 'guidance' && (
        <Guidance
          state={state}
          map={{
            ...map,
            regions: map.regions.filter((r) =>
              atlas.regions.some((a) => a.id === r.id && a.fog.kind === 'visible'),
            ),
          }}
          onBuild={(id, type) => {
            setDockSheet(null);
            setGuidedType(type);
            setSelectedId(id);
            handle.current?.flyTo(id);
            handle.current?.spotlight(id);
          }}
          onRegion={(id) => {
            setDockSheet(null);
            go(id);
          }}
          onMarch={(to) => {
            setDockSheet(null);
            setMarch({ from: null, to });
            handle.current?.flyTo(to);
          }}
          onClose={() => setDockSheet(null)}
        />
      )}
      {dockSheet === 'regions' && (
        <PanelCanvas
          mode="modal"
          label="أقاليم الخريطة"
          model={{
            title: 'أقاليم الخريطة',
            onClose: () => setDockSheet(null),
            blocks: pickerBlocks(
              atlas.regions
                .filter((r) => r.detail)
                .map((r) => ({
                  id: r.id,
                  label: r.detail?.name ?? 'إقليم مجهول',
                  ...(r.detail?.ownerName ? { sub: r.detail.ownerName } : {}),
                })),
              selectedId ?? '',
              (id) => {
                setDockSheet(null);
                go(id);
              },
              () => setDockSheet(null),
            ),
          }}
        />
      )}
      {dockSheet === 'kingdoms' && (
        <PanelCanvas
          mode="modal"
          label="الممالك"
          model={{
            title: 'الممالك',
            onClose: () => setDockSheet(null),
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
      {selected && (
        <RegionCard
          key={`${selected.id}:${guidedType ?? ''}`}
          guidedType={guidedType}
          region={selected}
          info={map.regions.find((r) => r.id === selected.id)}
          state={state}
          live={live}
          myKingdomId={map.myKingdomId}
          map={map}
          onSend={(from, to) => setMarch({ from, to })}
          onOpenCapital={onOpenCapital}
          onOpenPolitics={(rivalId) => {
            setSelectedId(null);
            onOpenPolitics(rivalId);
          }}
          onOpenField={() => setFieldId(selected.id)}
          extraMore={(map.regions.find((r) => r.id === selected.id)?.sites ?? []).map((site) => ({
            id: `site:${site.key}`,
            label: SITE_DEFS[site.kind].nameAr,
            sub: `${site.workers} عامل`,
            onTap: () => {
              setSelectedId(null);
              setSiteSel({ regionId: selected.id, key: site.key });
            },
          }))}
          onClose={() => {
            setSelectedId(null);
            setGuidedType(undefined);
          }}
        />
      )}
      {fieldRegion && (
        <RegionFieldView
          key={fieldRegion.id}
          region={fieldRegion}
          state={state}
          onClose={() => setFieldId(null)}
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
