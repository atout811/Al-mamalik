import { useEffect, useRef, useState } from 'react';
import { TERRAINS } from '@mamalik/shared';
import { api } from '../api.ts';
import { errorMessage, formatGameTime } from '../format.ts';
import { mapPreview } from '../map/mapPreview.ts';
import { prepareAtlas, type AtlasMap } from '../map/mapStyle.ts';
import { WorldMap, type WorldMapHandle } from '../map/WorldMap.tsx';
import { Icon } from '../ui/Icon.tsx';
import { atlasChrome, hex, pigment } from '../ui/sceneArt.ts';
import { SceneTitle, SceneTools } from '../ui/SceneTools.tsx';
import { Loading } from '../ui/Shell.tsx';
import { visualDemo } from '../ui/visualDemo.ts';

interface MapData {
  atlas: AtlasMap;
  clockOffset: number;
  seasonId: string;
}

export function WorldMapScreen({ seasonId }: { seasonId: string }) {
  const [data, setData] = useState<MapData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const handle = useRef<WorldMapHandle | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);
    setSelectedId(null);
    api
      .map(seasonId)
      .then(({ map, serverNow }) => {
        if (!active) return;
        setData({
          atlas: prepareAtlas(visualDemo ? mapPreview(map, serverNow) : map),
          clockOffset: serverNow - Date.now(),
          seasonId,
        });
      })
      .catch((err: unknown) => {
        if (active) setError(errorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [seasonId]);

  if (error) return <p className="panel error">{error}</p>;
  if (data?.seasonId !== seasonId) return <Loading text="بنفرد الخريطة…" />;

  const { atlas, clockOffset } = data;
  const players = new Map<string, string>();
  for (const { detail } of atlas.regions) {
    if (detail?.ownerKingdomId) players.set(detail.ownerKingdomId, detail.ownerName ?? '');
  }
  const selected = atlas.regions.find((r) => r.id === selectedId);
  const myCapital = atlas.regions.find(
    (r) => r.detail?.isCapital && r.detail.ownerKingdomId === atlas.myKingdomId,
  );
  const detail = selected?.detail;
  const go = (id: string) => {
    setSelectedId(id || null);
    if (id) handle.current?.flyTo(id);
  };

  return (
    <div className="world-map-wrap world-atlas" style={atlasChrome}>
      <WorldMap
        atlas={atlas}
        selectedId={selectedId}
        onSelect={setSelectedId}
        clockOffset={clockOffset}
        handle={handle}
      />
      <SceneTitle icon="map" title="أطلس الممالك" subtitle={visualDemo ? 'معرض الخريطة' : 'خريطة الموسم'} />
      <SceneTools zoomBy={(factor) => handle.current?.zoomBy(factor)} fitLabel="الخريطة كلها">
        {myCapital && (
          <button className="icon-btn" aria-label="عاصمتك" onClick={() => go(myCapital.id)}>
            <Icon name="kingdom" size={21} />
          </button>
        )}
      </SceneTools>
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
                <img src="/assets/map/tent.svg" width={18} height={18} alt="" /> قطاع طرق
              </li>
              {atlas.regions.some((r) => r.fog.kind !== 'visible') && (
                <li>◷ معلومات قديمة · ☁ إقليم مجهول</li>
              )}
              {atlas.regions.some((r) => r.conflict) && <li>◆ نزاع أو حصار</li>}
            </ul>
          </details>
          {selected && (
            <button
              className="atlas-close"
              aria-label="اقفل تفاصيل الإقليم"
              onClick={() => setSelectedId(null)}
            >
              ×
            </button>
          )}
        </div>
        {selected && (
          <section className="atlas-selection" aria-live="polite" dir="rtl">
            <strong>{detail?.name ?? 'إقليم مجهول'}</strong>
            {detail ? (
              <>
                <span>
                  {TERRAINS[detail.terrain].nameAr}
                  {detail.isCapital && ' · عاصمة'}
                  {' · '}
                  {detail.ownerKingdomId
                    ? detail.ownerKingdomId === atlas.myKingdomId
                      ? 'أرضك'
                      : `ملك ${detail.ownerName ?? ''}`
                    : detail.banditTroops > 0
                      ? `قطاع طرق · ${detail.banditTroops} مقاتل`
                      : 'أرض فاضية'}
                </span>
                {selected.fog.kind === 'last-seen' && (
                  <span>
                    آخر مشاهدة · <bdi>{formatGameTime(selected.fog.seenAt)}</bdi>
                  </span>
                )}
                {selected.conflict && (
                  <span className="atlas-warning">
                    {selected.conflict === 'siege' ? 'تحت الحصار' : 'عليه نزاع'}
                  </span>
                )}
              </>
            ) : (
              <span>محجوب بالضباب</span>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
