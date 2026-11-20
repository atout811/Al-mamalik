import { useEffect, useRef, useState } from 'react';
import { TERRAINS } from '@mamalik/shared';
import { api, type MapView } from '../api.ts';
import { errorMessage } from '../format.ts';
import { hex, ownerColours } from '../map/mapStyle.ts';
import { WorldMap, type WorldMapHandle } from '../map/WorldMap.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Loading, Panel } from '../ui/Shell.tsx';

export function WorldMapScreen({ seasonId }: { seasonId: string }) {
  const [map, setMap] = useState<MapView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const handle = useRef<WorldMapHandle | null>(null);

  useEffect(() => {
    api
      .map(seasonId)
      .then((r) => setMap(r.map))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [seasonId]);

  if (error) return <p className="panel error">{error}</p>;
  if (!map) return <Loading text="بنفرد الخريطة…" />;

  const colours = ownerColours(map.regions);
  const players = [
    ...new Map(
      map.regions.flatMap((r) => (r.ownerKingdomId ? [[r.ownerKingdomId, r.ownerName ?? ''] as const] : [])),
    ),
  ];
  const selected = map.regions.find((r) => r.id === selectedId);
  const myCapital = map.regions.find((r) => r.isCapital && r.ownerKingdomId === map.myKingdomId);

  return (
    <div className="world-map-wrap">
      <WorldMap map={map} selectedId={selectedId} onSelect={setSelectedId} handle={handle} />

      <details className="map-legend">
        <summary className="btn secondary small">الممالك ({players.length})</summary>
        <ul>
          {players.map(([id, name]) => (
            <li key={id}>
              <span className="swatch" style={{ background: hex(colours.get(id) ?? 0) }} />
              {id === map.myKingdomId ? `${name} (إنت)` : name}
            </li>
          ))}
          <li>
            <img src="/assets/map/tent.svg" width={16} height={16} alt="" /> قطاع طرق
          </li>
        </ul>
      </details>

      <div className="map-tools">
        <button className="icon-btn" aria-label="تكبير" onClick={() => handle.current?.zoomBy(1.6)}>
          +
        </button>
        <button className="icon-btn" aria-label="تصغير" onClick={() => handle.current?.zoomBy(1 / 1.6)}>
          −
        </button>
        <button className="icon-btn" aria-label="الخريطة كلها" onClick={() => handle.current?.zoomBy(0)}>
          <Icon name="map" size={22} />
        </button>
        {myCapital && (
          <button
            className="icon-btn"
            aria-label="عاصمتك"
            onClick={() => {
              setSelectedId(myCapital.id);
              handle.current?.flyTo(myCapital.id);
            }}
          >
            <Icon name="kingdom" size={22} />
          </button>
        )}
      </div>

      {selected && (
        <div className="map-info" key={selected.id}>
          <Panel title={selected.name}>
            <p className="muted">
              {TERRAINS[selected.terrain].nameAr}
              {selected.isCapital && ' · عاصمة'}
            </p>
            <p className="owner">
              {selected.ownerKingdomId ? (
                <>
                  <span
                    className="swatch"
                    style={{
                      display: 'inline-block',
                      marginInlineEnd: 6,
                      background: hex(colours.get(selected.ownerKingdomId) ?? 0),
                    }}
                  />
                  {selected.ownerKingdomId === map.myKingdomId ? 'أرضك' : `ملك ${selected.ownerName ?? ''}`}
                </>
              ) : selected.banditTroops > 0 ? (
                `قطاع طرق ماسكينها · ${selected.banditTroops} مقاتل`
              ) : (
                'أرض فاضية'
              )}
            </p>
          </Panel>
        </div>
      )}
    </div>
  );
}
