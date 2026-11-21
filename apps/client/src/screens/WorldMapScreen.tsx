import { useEffect, useMemo, useRef, useState } from 'react';
import { unitTotal } from '@mamalik/shared';
import { api, type MapView } from '../api.ts';
import { errorMessage, formatDuration } from '../format.ts';
import { buildLive, routePreview, type RoutePreview } from '../map/mapLive.ts';
import { mapPreview } from '../map/mapPreview.ts';
import { prepareAtlas, type MapVisualFeed } from '../map/mapStyle.ts';
import { WorldMap, type MapOps, type WorldMapHandle } from '../map/WorldMap.tsx';
import { RegionFieldView } from '../map/RegionFieldView.tsx';
import type { KingdomState } from '../useKingdom.ts';
import { Icon } from '../ui/Icon.tsx';
import { atlasChrome, hex, pigment } from '../ui/sceneArt.ts';
import { SceneTitle, SceneTools } from '../ui/SceneTools.tsx';
import { Loading } from '../ui/Shell.tsx';
import { visualDemo } from '../ui/visualDemo.ts';
import { Command } from './Command.tsx';
import { MarchSheet } from './MarchSheet.tsx';
import { RegionCard } from './RegionCard.tsx';
import { ScoreBar } from './ScoreBar.tsx';

interface MapData {
  map: MapView;
  clockOffset: number;
  seasonId: string;
}

export function WorldMapScreen({
  seasonId,
  state,
  onOpenCapital,
}: {
  seasonId: string;
  state: KingdomState;
  onOpenCapital: () => void;
}) {
  const { kingdom, now } = state;
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [fieldId, setFieldId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ from: string; to: string | null; preview: RoutePreview | null } | null>(
    null,
  );
  const [march, setMarch] = useState<{ from: string | null; to: string | null } | null>(null);
  const [command, setCommand] = useState(false);
  const handle = useRef<WorldMapHandle | null>(null);

  // Reload owners when something changed hands (a region count or a new fight report).
  const forts = kingdom?.buildings
    .filter((b) => b.type === 'fort')
    .map((b) => `${b.regionId}:${b.level}`)
    .join(',');
  const changeKey = `${kingdom?.regions.length ?? 0}:${kingdom?.battles.length ?? 0}:${kingdom?.vassals.length ?? 0}:${forts ?? ''}`;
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
  }, [seasonId, changeKey]);

  const map = data?.map;
  const live = useMemo(() => (map ? buildLive(kingdom, map, Date.now()) : null), [kingdom, map]);
  const atlas = useMemo(() => {
    if (!map || !live) return null;
    const feed: MapVisualFeed = visualDemo ? mapPreview(map, Date.now()) : map;
    const marches = visualDemo
      ? (feed.marches ?? [])
      : live.marches.map((m) => ({ ...m, ownerKingdomId: map.myKingdomId }));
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
      route: (from, to) => routePreview(map, from, to, stationedAt(from)?.units ?? {}, Date.now()),
      onDrag: setDrag,
      onDrop: (from, to) => {
        setDrag(null);
        setSelectedId(to);
        setMarch({ from, to });
      },
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, live, kingdom]);

  if (error && !data) return <p className="panel error">{error}</p>;
  if (!data || data.seasonId !== seasonId || !map || !atlas || !live || !ops)
    return <Loading text="بنفرد الخريطة…" />;

  const { clockOffset } = data;
  const players = new Map<string, string>();
  for (const { detail } of atlas.regions) {
    if (detail?.ownerKingdomId) players.set(detail.ownerKingdomId, detail.ownerName ?? '');
  }
  const selected = atlas.regions.find((r) => r.id === selectedId);
  const fieldRegion = map.regions.find((r) => r.id === fieldId);
  const onTapRegion = (id: string | null) => {
    setSelectedId(id);
    const region = atlas.regions.find((r) => r.id === id);
    if (region?.fog.kind === 'visible' && region.detail && !region.detail.isCapital) setFieldId(id);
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
        clockOffset={clockOffset}
        handle={handle}
        ops={ops}
        iron={iron}
      />
      <ScoreBar map={map} now={now} />
      <SceneTitle icon="map" title="أطلس الممالك" subtitle={visualDemo ? 'معرض الخريطة' : 'خريطة الموسم'} />
      <SceneTools zoomBy={(factor) => handle.current?.zoomBy(factor)} fitLabel="الخريطة كلها">
        {myCapital && (
          <button className="icon-btn" aria-label="عاصمتك" onClick={() => go(myCapital.id)}>
            <Icon name="kingdom" size={21} />
          </button>
        )}
        <button
          className="icon-btn command-btn"
          aria-label="الجيوش والبناء والتقارير"
          onClick={() => setCommand(true)}
        >
          <Icon name="sword" size={21} />
          {incoming > 0 && <i className="badge">{incoming}</i>}
        </button>
      </SceneTools>

      {drag && (
        <div className="drag-banner" role="status" dir="rtl">
          {drag.preview ? (
            <>
              <strong>
                {formatDuration(drag.preview.travelMs)} · {drag.preview.stops.length} محطة
              </strong>
              <small>{drag.preview.stops.map((s) => `${s.name} (${s.label})`).join(' ← ')}</small>
              <small className="muted">سيب إيدك على الإقليم عشان تأكد</small>
            </>
          ) : (
            <strong>اسحب الجيش على إقليم</strong>
          )}
        </div>
      )}
      {incoming > 0 && !drag && (
        <div className="map-alert" role="alert" dir="rtl">
          ⚠ {incoming} جيش عدو جاي على أراضيك
        </div>
      )}

      {march && (
        <MarchSheet
          key={`${march.from}-${march.to}`}
          state={state}
          map={map}
          from={march.from}
          to={march.to}
          onClose={() => setMarch(null)}
        />
      )}
      {command && (
        <div className="command-sheet" role="dialog" aria-label="مركز القيادة" dir="rtl">
          <button className="btn small secondary" onClick={() => setCommand(false)}>
            ارجع للخريطة
          </button>
          {kingdom && <Command state={state} kingdomId={kingdom.id} />}
        </div>
      )}

      <div className="atlas-dock atlas-map-dock">
        <div className="atlas-inspect">
          <select
            aria-label="اختار إقليم"
            value={selectedId ?? ''}
            onChange={(event) => go(event.target.value)}
          >
            <option value="">أقاليم الخريطة</option>
            {atlas.regions.map((r) => (
              <option key={r.id} value={r.id} hidden={!r.detail && r.id !== selectedId}>
                {r.detail?.name ?? 'إقليم مجهول'}
              </option>
            ))}
          </select>
          <details className="atlas-key">
            <summary>الممالك</summary>
            <ul>
              {[...players].map(([id, name]) => (
                <li key={id}>
                  <span
                    className="swatch"
                    style={{ background: hex(atlas.colours.get(id) ?? pigment.ash) }}
                  />
                  {id === atlas.myKingdomId ? `${name} (إنت)` : name}
                </li>
              ))}
              <li>
                <img src="/assets/map/tent.svg" width={18} height={18} alt="" /> قطاع طرق أو حصار
              </li>
              <li>🌾🪵🪨 اللي بينتجه الإقليم · وهج دهبي = أرض نادرة</li>
              <li>⚔ حامية · خط أخضر إمداد متصل · أحمر مقطوع</li>
              <li>اضغط مطوّل على جيش واسحبه لوجهة</li>
              {atlas.regions.some((r) => r.fog.kind !== 'visible') && (
                <li>◷ معلومات قديمة · ☁ إقليم مجهول</li>
              )}
            </ul>
          </details>
        </div>
        {selected && (
          <RegionCard
            region={selected}
            info={map.regions.find((r) => r.id === selected.id)}
            state={state}
            live={live}
            myKingdomId={map.myKingdomId}
            onSend={(from, to) => setMarch({ from, to })}
            onOpenCapital={onOpenCapital}
            onClose={() => setSelectedId(null)}
          />
        )}
      </div>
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
