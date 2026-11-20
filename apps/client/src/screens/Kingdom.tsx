import { useEffect, useState } from 'react';
import { BUILDINGS, currentAmount, RESOURCES, TERRAINS, type BuildingId } from '@mamalik/shared';
import { api, type KingdomView } from '../api.ts';
import { errorMessage, formatAmount, formatGameTime, formatRate } from '../format.ts';
import { useNow } from '../useNow.ts';

export function Kingdom({ kingdomId, onBack }: { kingdomId: string; onBack: () => void }) {
  const [kingdom, setKingdom] = useState<KingdomView | null>(null);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(offset);

  useEffect(() => {
    api
      .kingdom(kingdomId)
      .then((r) => {
        setKingdom(r.kingdom);
        setOffset(r.serverNow - Date.now());
      })
      .catch((err: unknown) => setError(errorMessage(err)));
  }, [kingdomId]);

  if (error) return <p className="error">{error}</p>;
  if (!kingdom) return <p className="muted">بنحمّل…</p>;

  const notStarted = now < kingdom.season.startsAt;

  return (
    <div className="stack">
      <button className="link" onClick={onBack}>
        ← المواسم
      </button>
      <header>
        <h2>{kingdom.name}</h2>
        <p className="muted">{kingdom.season.name}</p>
      </header>

      {notStarted && (
        <p className="card notice">
          الموسم بيبدأ {formatGameTime(kingdom.season.startsAt)}. الإنتاج هيشتغل ساعتها.
        </p>
      )}

      <section className="card">
        <h3>المخزن</h3>
        <ul className="resources">
          {RESOURCES.map((r) => {
            const state = kingdom.resources[r.id];
            const amount = currentAmount(state, now);
            return (
              <li key={r.id}>
                <span className="res-name">{r.nameAr}</span>
                <span className="res-amount">
                  {formatAmount(amount)}
                  <small> / {formatAmount(state.cap)}</small>
                </span>
                <span className="res-rate">{formatRate(state.ratePerHour)}</span>
              </li>
            );
          })}
        </ul>
        <p className="muted">
          السكان: {kingdom.population} من {kingdom.populationCap}
        </p>
      </section>

      <section className="card">
        <h3>أراضيك</h3>
        <ul className="regions">
          {kingdom.regions.map((region) => {
            const buildings = kingdom.buildings.filter((b) => b.regionId === region.id);
            return (
              <li key={region.id}>
                <strong>
                  {region.name}
                  {region.id === kingdom.capitalRegionId && <span className="tag">العاصمة</span>}
                </strong>
                <span className="muted">
                  {TERRAINS[region.terrain].nameAr}
                  {region.hasIron && ' · فيها حديد'}
                </span>
                {buildings.length > 0 && (
                  <span>
                    {buildings
                      .map((b) => `${BUILDINGS[b.type as BuildingId]?.nameAr ?? b.type} (مستوى ${b.level})`)
                      .join('، ')}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
