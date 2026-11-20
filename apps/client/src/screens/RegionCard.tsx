import { useState } from 'react';
import { BUILDINGS, productionPerHour, TERRAINS, type BuildingId } from '@mamalik/shared';
import type { MapRegion } from '../api.ts';
import { formatGameTime, formatPerHour } from '../format.ts';
import {
  banditEstimate,
  producedResource,
  regionPoints,
  resourceName,
  type LiveLayer,
} from '../map/mapLive.ts';
import type { AtlasRegion } from '../map/mapStyle.ts';
import { buildingIcon, Icon } from '../ui/Icon.tsx';
import type { KingdomState } from '../useKingdom.ts';
import { BuildMenu } from './BuildMenu.tsx';

/** The card that opens when a region is tapped. Mine: build and send troops. Neutral and enemy: what to expect. */
export function RegionCard({
  region,
  info,
  state,
  live,
  myKingdomId,
  onSend,
  onOpenCapital,
  onClose,
}: {
  region: AtlasRegion;
  info: MapRegion | undefined;
  state: KingdomState;
  live: LiveLayer;
  myKingdomId: string;
  onSend: (from: string | null, to: string | null) => void;
  onOpenCapital: () => void;
  onClose: () => void;
}) {
  const [building, setBuilding] = useState(false);
  const d = region.detail;
  const kingdom = state.kingdom;
  const close = (
    <button className="card-close" aria-label="اقفل تفاصيل الإقليم" onClick={onClose}>
      ×
    </button>
  );
  if (!d || !info) {
    return (
      <section className="region-card" dir="rtl">
        {close}
        <strong>إقليم مجهول</strong>
        <span>محجوب بالضباب. ابعت كشّاف أو جيش يقرّب منه.</span>
      </section>
    );
  }
  const mine = d.ownerKingdomId === myKingdomId;
  const land = { terrain: d.terrain, hasIron: info.hasIron };
  const produces = producedResource(land);
  const points = regionPoints({ ...land, isCapital: d.isCapital });
  const view = kingdom?.regions.find((r) => r.id === region.id);
  const here = kingdom?.buildings.filter((b) => b.regionId === region.id) ?? [];
  const troops = live.garrison.get(region.id) ?? 0;
  const fort = here.find((b) => b.type === 'fort')?.level ?? 0;
  const supplied = live.supplied.has(region.id);
  const headline = `${TERRAINS[d.terrain].nameAr}${d.isCapital ? ' · عاصمة' : ''}${info.hasIron ? ' · فيها حديد' : ''}`;
  const hasArmyElsewhere = (kingdom?.armies ?? []).some((a) => a.status === 'stationed' && a.regionId);

  return (
    <section className="region-card" dir="rtl" aria-live="polite">
      {close}
      <strong>{d.name}</strong>
      <span className="muted">{headline}</span>

      {produces && (
        <span>
          <Icon name={produces} size={16} label={resourceName(produces)} /> بتنتج {resourceName(produces)}
          {points > 0 && ` · بـ ${points} نقطة آخر الموسم`}
        </span>
      )}

      {mine ? (
        <>
          <ul className="chips">
            {here.map((b) => {
              const out = productionPerHour(b.type as BuildingId, b.level, land);
              return (
                <li key={b.type}>
                  <Icon name={buildingIcon(b.type)} size={18} />
                  {BUILDINGS[b.type as BuildingId]?.nameAr ?? b.type} <b>{b.level}</b>
                  {out && <small> · {formatPerHour(out.ratePerHour)}</small>}
                </li>
              );
            })}
          </ul>
          <span>
            الحامية: <b>{troops}</b> جندي · الحصن: {fort > 0 ? `مستوى ${fort}` : 'لسه ما اتبناش'}
          </span>
          <span className={supplied ? 'ok' : 'error'}>
            {supplied ? 'خط الإمداد متصل بالعاصمة' : 'خط الإمداد مقطوع عن العاصمة'}
          </span>
          {live.sieged.has(region.id) && <span className="atlas-warning">تحت الحصار</span>}
          <div className="card-actions">
            {d.isCapital && (
              <button className="btn small" onClick={onOpenCapital}>
                ادخل العاصمة
              </button>
            )}
            {view && (
              <button className="btn small secondary" onClick={() => setBuilding(!building)}>
                ابني أو طوّر
              </button>
            )}
            <button
              className="btn small secondary"
              disabled={troops === 0}
              onClick={() => onSend(region.id, null)}
            >
              ابعت جيش
            </button>
            <button className="btn small secondary" disabled title="الكشّافة في مرحلة لاحقة">
              كشّاف
            </button>
          </div>
          {troops > 0 && <small className="muted">أو اضغط مطوّل على الإقليم واسحب لأي وجهة.</small>}
          {building && view && (
            <div className="card-build">
              <BuildMenu state={state} region={view} />
            </div>
          )}
        </>
      ) : d.ownerKingdomId ? (
        <>
          <span>
            ملك <b>{d.ownerName}</b>
            {d.isCapital && ' · عاصمته'}
          </span>
          {region.fog.kind === 'last-seen' ? (
            <span>
              آخر مشاهدة · <bdi>{formatGameTime(region.fog.seenAt)}</bdi>
            </span>
          ) : (
            <span className="muted">حجم الحامية مجهول لحد ما تكشفه.</span>
          )}
          {live.sieged.has(region.id) && <span className="atlas-warning">محاصَر</span>}
          <div className="card-actions">
            <button
              className="btn small danger"
              disabled={!hasArmyElsewhere}
              onClick={() => onSend(null, region.id)}
            >
              هاجم
            </button>
          </div>
        </>
      ) : (
        <>
          <span>
            {d.banditTroops > 0
              ? `قطاع طرق · حوالي ${banditEstimate(d.banditTroops)} مقاتل`
              : 'أرض فاضية من غير حامية'}
          </span>
          <div className="card-actions">
            <button
              className="btn small"
              disabled={!hasArmyElsewhere}
              onClick={() => onSend(null, region.id)}
            >
              ابعت جيش
            </button>
          </div>
        </>
      )}
    </section>
  );
}
