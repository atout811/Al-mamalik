import { useEffect, useState } from 'react';
import { TERRAINS } from '@mamalik/shared';
import { api, type MapView } from '../api.ts';
import { errorMessage } from '../format.ts';
import { ownerColours } from '../map/mapStyle.ts';
import { WorldMap } from '../map/WorldMap.tsx';

export function WorldMapScreen({ seasonId, onBack }: { seasonId: string; onBack: () => void }) {
  const [map, setMap] = useState<MapView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    api
      .map(seasonId)
      .then((r) => setMap(r.map))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [seasonId]);

  if (error) return <p className="card error">{error}</p>;
  if (!map) return <p className="muted">بنحمّل…</p>;

  const colours = ownerColours(map.regions);
  const players = [
    ...new Map(
      map.regions.flatMap((r) => (r.ownerKingdomId ? [[r.ownerKingdomId, r.ownerName ?? ''] as const] : [])),
    ),
  ];
  const selected = map.regions.find((r) => r.id === selectedId);
  return (
    <div className="stack">
      <button className="link" onClick={onBack}>
        ← المملكة
      </button>
      <WorldMap map={map} selectedId={selectedId} onSelect={setSelectedId} />
      <ul className="legend">
        {players.map(([id, name]) => (
          <li key={id}>
            <span
              className="swatch"
              style={{ background: `#${(colours.get(id) ?? 0).toString(16).padStart(6, '0')}` }}
            />
            {id === map.myKingdomId ? `${name} (إنت)` : name}
          </li>
        ))}
        <li>
          <span className="swatch bandit">⚔</span> قطاع طرق
        </li>
      </ul>
      <div className="card">
        {selected ? (
          <>
            <h3>{selected.name}</h3>
            <p className="muted">{TERRAINS[selected.terrain].nameAr}</p>
            <p>
              {selected.ownerKingdomId
                ? selected.ownerKingdomId === map.myKingdomId
                  ? 'إقليمك'
                  : `ملك ${selected.ownerName ?? ''}`
                : `قطاع طرق ⚔ (${selected.banditTroops} مقاتل)`}
            </p>
          </>
        ) : (
          <p className="muted">اضغط على إقليم عشان تشوف تفاصيله. الإطار الأصفر هو أقاليمك.</p>
        )}
      </div>
    </div>
  );
}
