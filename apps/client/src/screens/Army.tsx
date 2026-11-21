import { useEffect, useState } from 'react';
import {
  ACTIVE_MILESTONE,
  currentAmount,
  isUnitId,
  planTraining,
  RESOURCE_IDS,
  shortfall,
  unitTotal,
  UNIT_IDS,
  UNITS,
  type ResourceAmounts,
  type UnitId,
} from '@mamalik/shared';
import { api, type KingdomView, type MapView } from '../api.ts';
import { ERROR_MESSAGES, formatDuration, formatGameTime } from '../format.ts';
import { Icon } from '../ui/Icon.tsx';
import { Panel } from '../ui/Shell.tsx';
import { ShareButton } from '../share/ShareButton.tsx';
import { ENDINGS } from '../share/endings.ts';
import { routePreview } from '../map/mapLive.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import { isSiegeLog } from '../replay/state.ts';
import type { KingdomState } from '../useKingdom.ts';

const TRAINABLE = UNIT_IDS.filter((u) => UNITS[u].milestone <= ACTIVE_MILESTONE);
const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);

function UnitList({ units }: { units: Partial<Record<string, number>> }) {
  const entries = Object.entries(units).filter(([, n]) => (n ?? 0) > 0);
  if (entries.length === 0) return <span className="muted">فاضي</span>;
  return <span>{entries.map(([id, n]) => `${n} ${unitName(id)}`).join(' · ')}</span>;
}

function BattleReports({ battles, myName }: { battles: KingdomView['battles']; myName: string }) {
  const [replaying, setReplaying] = useState<KingdomView['battles'][number] | null>(null);
  if (battles.length === 0) return null;
  return (
    <Panel title="تقارير المعارك">
      <ul className="regions">
        {battles.map((b) => {
          const mine = b.role === 'attacker' ? b.result === 'attacker_won' : b.result === 'defender_won';
          const [before, after] =
            b.role === 'attacker'
              ? [b.log.attackerBefore, b.log.attackerAfter]
              : [b.log.defenderBefore, b.log.defenderAfter];
          const [eBefore, eAfter] =
            b.role === 'attacker'
              ? [b.log.defenderBefore, b.log.defenderAfter]
              : [b.log.attackerBefore, b.log.attackerAfter];
          return (
            <li key={b.id}>
              <div className="region-head">
                <strong>
                  {mine ? 'نصر' : 'هزيمة'} في {b.regionName}
                </strong>
                <small className="muted">{formatGameTime(b.foughtAt)}</small>
              </div>
              <small>
                {b.role === 'attacker' ? 'هجمت على' : 'هاجمك'} {b.opponentName ?? 'قطاع طرق'}
                {b.captured ? (b.role === 'attacker' ? ' · احتليت الإقليم' : ' · الإقليم سقط') : ''}
              </small>
              <small>
                جيشك: <UnitList units={before} /> ← <UnitList units={after} />
              </small>
              <small>
                العدو: <UnitList units={eBefore} /> ← <UnitList units={eAfter} />
              </small>
              <small className="muted">
                {'rounds' in b.log ? `${b.log.rounds.length} جولات · ` : ''}
                {ENDINGS[b.log.ending] ?? ''}
              </small>
              {isSiegeLog(b.log) && (
                <button className="btn small secondary" onClick={() => setReplaying(b)}>
                  شوف الإعادة
                </button>
              )}
              <ShareButton
                battleId={b.id}
                battle={{
                  regionName: b.regionName,
                  attackerName: b.role === 'attacker' ? myName : (b.opponentName ?? 'قطاع الطرق'),
                  defenderName: b.role === 'attacker' ? b.opponentName : myName,
                  result: b.result,
                  captured: b.captured,
                }}
              />
            </li>
          );
        })}
      </ul>
      {replaying && isSiegeLog(replaying.log) && (
        <ReplayPlayer
          key={replaying.id}
          log={replaying.log}
          placed={[]}
          role={replaying.role}
          title={replaying.regionName}
          onClose={() => setReplaying(null)}
        />
      )}
    </Panel>
  );
}

function Training({
  state,
  kingdom,
  kingdomId,
}: {
  state: KingdomState;
  kingdom: KingdomView;
  kingdomId: string;
}) {
  const { busy, now, run } = state;
  const [unit, setUnit] = useState<UnitId>('spearman');
  const [count, setCount] = useState(10);

  const def = UNITS[unit];
  const level =
    kingdom.buildings.find((b) => b.regionId === kingdom.capitalRegionId && b.type === def.trainedAt)
      ?.level ?? 0;
  const plan = planTraining({
    unit,
    count,
    buildingLevel: level,
    populationHeadroom: kingdom.populationCap - kingdom.population - kingdom.militaryPopulation,
  });
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const missing = plan.ok ? shortfall(have as ResourceAmounts, plan.cost) : [];
  const reason = !plan.ok
    ? ERROR_MESSAGES[plan.error]
    : missing.length > 0
      ? ERROR_MESSAGES.not_enough_resources
      : null;

  return (
    <Panel title="التدريب">
      <div className="army-form">
        <select value={unit} onChange={(e) => setUnit(e.target.value as UnitId)} aria-label="الوحدة">
          {TRAINABLE.map((u) => (
            <option key={u} value={u}>
              {UNITS[u].nameAr}
            </option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          max={500}
          value={count}
          aria-label="العدد"
          onChange={(e) => setCount(Math.floor(Number(e.target.value)))}
        />
        <button
          className="btn small"
          disabled={busy || reason !== null}
          onClick={() => void run(() => api.train(kingdomId, unit, count))}
        >
          درّب
        </button>
      </div>
      {plan.ok && (
        <small className="muted">
          ⏳ {formatDuration(plan.seconds * 1000)} ·{' '}
          {Object.entries(plan.cost)
            .map(([r, n]) => `${n} ${r}`)
            .join(' ، ')}
        </small>
      )}
      {reason && <small className="error">{reason}</small>}
      {kingdom.training.length > 0 && (
        <ul className="queue">
          {kingdom.training.map((t) => {
            const running = t.status === 'in_progress' && t.completesAt !== null;
            return (
              <li key={t.id} className={running ? 'running' : 'waiting'}>
                <span className="medal">
                  <Icon name="sword" size={30} />
                </span>
                <span className="queue-body">
                  <strong>
                    {t.count} {unitName(t.unit)}
                  </strong>
                  <small className="muted">
                    {running
                      ? `باقي ${formatDuration((t.completesAt ?? now) - now)}`
                      : `مستني دوره (${t.position ?? '؟'})`}
                  </small>
                </span>
                <button
                  className="btn small danger"
                  aria-label="إلغاء"
                  disabled={busy}
                  onClick={() => void run(() => api.cancelTraining(kingdomId, t.id))}
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function MarchForm({
  state,
  kingdom,
  kingdomId,
  army,
  map,
}: {
  state: KingdomState;
  kingdom: KingdomView;
  kingdomId: string;
  army: KingdomView['armies'][number];
  map: MapView | null;
}) {
  const { busy, now, run } = state;
  const [target, setTarget] = useState('');
  const [send, setSend] = useState<Record<string, number>>({});

  const chosen = Object.fromEntries(Object.entries(send).filter(([, n]) => n > 0));
  const route = map && target && army.regionId ? routePreview(map, army.regionId, target, chosen, now) : null;
  const eta = route?.arrivesAt ?? null;
  const targets = (map?.regions ?? []).filter((r) => r.id !== army.regionId);
  const targetRegion = targets.find((r) => r.id === (route?.blockedAt ?? target));
  const enemy = targetRegion?.ownerKingdomId && targetRegion.ownerKingdomId !== kingdom.id;

  return (
    <details>
      <summary className="btn secondary small">ابعت جيش</summary>
      <div className="stack">
        {Object.entries(army.units).map(([id, n]) => (
          <label key={id} className="army-form">
            {unitName(id)} (عندك {n})
            <input
              type="number"
              min={0}
              max={n}
              value={send[id] ?? 0}
              onChange={(e) => setSend({ ...send, [id]: Math.max(0, Math.floor(Number(e.target.value))) })}
            />
          </label>
        ))}
        <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label="الوجهة">
          <option value="">اختار الوجهة…</option>
          {targets.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} {r.ownerName ? `(${r.ownerName})` : r.banditTroops > 0 ? '(قطاع طرق)' : ''}
            </option>
          ))}
        </select>
        {eta !== null && (
          <small className="muted">
            هيوصل {formatGameTime(eta)} (بعد {formatDuration(eta - now)})
          </small>
        )}
        {route?.blockedAt && <small className="error">الجيش هيقف ويحارب عند حصن {targetRegion?.name}.</small>}
        {enemy ? (
          <small className="error">
            لو الأرض فضلت مع صاحبها، هتحاربه عند الوصول. هيتبعت له إنذار لما جيشك يتحرك.
          </small>
        ) : targetRegion?.ownerKingdomId === null ? (
          <small className="muted">
            {targetRegion.banditTroops > 0
              ? `أرض محايدة عليها ${targetRegion.banditTroops} من قطاع الطرق.`
              : 'أرض محايدة مفيهاش حامية دلوقتي.'}
          </small>
        ) : null}
        <button
          className="btn small"
          disabled={busy || !target || unitTotal(chosen) === 0}
          onClick={() => {
            if (army.regionId) void run(() => api.march(kingdomId, army.regionId as string, target, chosen));
          }}
        >
          يلا
        </button>
      </div>
    </details>
  );
}

export function Army({ state, kingdomId }: { state: KingdomState; kingdomId: string }) {
  const { kingdom, now } = state;
  const [map, setMap] = useState<MapView | null>(null);
  const seasonId = kingdom?.season.id;
  useEffect(() => {
    if (!seasonId) return;
    api
      .map(seasonId)
      .then((r) => setMap(r.map))
      .catch(() => setMap(null));
  }, [seasonId]);
  if (!kingdom) return null;

  const regionName = (id: string | null) =>
    kingdom.regions.find((r) => r.id === id)?.name ?? map?.regions.find((r) => r.id === id)?.name ?? '؟';
  const stationed = kingdom.armies.filter((a) => a.status === 'stationed');
  const marching = kingdom.armies.filter((a) => a.status === 'marching');

  return (
    <>
      {kingdom.incoming.length > 0 && (
        <Panel title="إنذار!" className="banner-panel">
          <ul className="queue">
            {kingdom.incoming.map((i) => (
              <li key={i.armyId}>
                <span className="queue-body">
                  <strong>
                    جيش من {i.fromKingdomName} جاي على {regionName(i.targetRegionId)}
                  </strong>
                  <small className="muted">
                    يوصل {formatGameTime(i.arrivesAt)} (بعد {formatDuration(i.arrivesAt - now)}) · الحجم مجهول
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <BattleReports battles={kingdom.battles} myName={kingdom.name} />
      <Training state={state} kingdom={kingdom} kingdomId={kingdomId} />
      <Panel title="الجيوش">
        {stationed.length === 0 && marching.length === 0 && (
          <p className="muted center">مفيش جيوش لسه. درّب جنود من فوق.</p>
        )}
        <ul className="regions">
          {stationed.map((a) => (
            <li key={a.id}>
              <div className="region-head">
                <strong>{regionName(a.regionId)}</strong>
                <UnitList units={a.units} />
              </div>
              <MarchForm state={state} kingdom={kingdom} kingdomId={kingdomId} army={a} map={map} />
            </li>
          ))}
          {marching.map((a) => (
            <li key={a.id}>
              <div className="region-head">
                <strong>ماشي لـ {regionName(a.targetRegionId)}</strong>
                <UnitList units={a.units} />
              </div>
              <small className="muted">
                يوصل {formatGameTime(a.arrivesAt ?? now)} (بعد {formatDuration((a.arrivesAt ?? now) - now)})
              </small>
            </li>
          ))}
        </ul>
        {state.actionError && <p className="error">{state.actionError}</p>}
      </Panel>
    </>
  );
}
