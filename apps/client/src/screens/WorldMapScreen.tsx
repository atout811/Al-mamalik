import { DEMO } from '../demo.ts';
import { useEffect, useMemo, useRef, useState } from 'react';
import { unitTotal, type BuildingId } from '@mamalik/shared';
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
import { Guidance, objective } from './Guidance.tsx';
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
  const [dockSheet, setDockSheet] = useState<'regions' | 'kingdoms' | 'guidance' | null>(null);
  const handle = useRef<WorldMapHandle | null>(null);
  const clock = useRef(state.readNow);
  clock.current = state.readNow;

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
    const tapped = atlas.regions.find((r) => r.id === id);
    // Touching your own castle walks you into the capital.
    if (tapped?.detail?.isCapital && tapped.detail.ownerKingdomId === atlas.myKingdomId) {
      setSelectedId(null);
      onOpenCapital();
      return;
    }
    setSelectedId(id);
    const region = atlas.regions.find((r) => r.id === id);
    if (region?.fog.kind === 'visible' && region.detail && !region.detail.isCapital && visualDemo)
      setFieldId(id);
  };
  const myCapital = atlas.regions.find(
    (r) => r.detail?.isCapital && r.detail.ownerKingdomId === atlas.myKingdomId,
  );
  const go = (id: string) => {
    onTapRegion(id || null);
    if (id) handle.current?.flyTo(id);
  };
  const incoming = live.incoming.length;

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
                { label: '+', onTap: () => handle.current?.zoomBy(1.45) },
                { label: '−', onTap: () => handle.current?.zoomBy(1 / 1.45) },
                { label: '⤢', onTap: () => handle.current?.zoomBy(0) },
                ...(myCapital
                  ? [{ icon: iconKey(ICON.shield), onTap: () => handle.current?.flyTo(myCapital.id) }]
                  : []),
              ],
            },
          ],
        }}
      />

      {(drag || incoming > 0) && (
        <PanelCanvas
          mode="float"
          className="map-note-host panel-float-note"
          label="تنبيه"
          model={{
            blocks: [
              {
                k: 'card',
                children: drag
                  ? drag.preview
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
                    : [{ k: 'heading', text: 'اسحب الجيش على إقليم' }]
                  : [{ k: 'text', tone: 'bad', text: `⚠ ${incoming} جيش عدو جاي على أراضيك` }],
              },
            ],
          }}
        />
      )}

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

      {!selected && !dockSheet && !march && !siteSel && (
        <PanelCanvas
          mode="float"
          className="map-dock-host"
          label="الخريطة"
          model={{
            blocks: [
              ...(kingdom && !visualDemo
                ? [
                    {
                      k: 'row' as const,
                      title: objective(kingdom),
                      subtitle: 'مهامك وتحركات النهارده',
                      value: 'افتح',
                      h: 58,
                      onTap: () => setDockSheet('guidance'),
                    },
                  ]
                : []),
              {
                k: 'buttons',
                items: [
                  { label: 'أقاليم الخريطة', color: 'red', onTap: () => setDockSheet('regions') },
                  { label: 'الممالك', color: 'red', onTap: () => setDockSheet('kingdoms') },
                ],
              },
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
