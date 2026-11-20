import { BUILDINGS, currentAmount, RESOURCE_IDS, RESOURCES, type BuildingId } from '@mamalik/shared';
import { api } from '../api.ts';
import { formatDuration, formatGameTime, formatPerHour } from '../format.ts';
import { buildingIcon, Icon } from '../ui/Icon.tsx';
import { Loading, Panel } from '../ui/Shell.tsx';
import { Army } from './Army.tsx';
import type { KingdomState } from '../useKingdom.ts';

const buildingName = (type: string) => BUILDINGS[type as BuildingId]?.nameAr ?? type;

export function Command({ state, kingdomId }: { state: KingdomState; kingdomId: string }) {
  const { kingdom, error, actionError, busy, now, run } = state;
  if (error && !kingdom) return <p className="panel error">{error}</p>;
  if (!kingdom) return <Loading />;

  const notStarted = now < kingdom.season.startsAt;
  const have = {} as Record<(typeof RESOURCE_IDS)[number], number>;
  for (const id of RESOURCE_IDS) have[id] = currentAmount(kingdom.resources[id], now);
  const day = Math.max(1, Math.floor((now - kingdom.season.startsAt) / 86_400_000) + 1);

  return (
    <div className="stack">
      <Panel className="banner-panel">
        <h2 className="kingdom-name">{kingdom.name}</h2>
        <p className="muted">
          {kingdom.season.name}
          {!notStarted && ` · اليوم ${day}`}
        </p>
        <p className="rates-title">صافي الموارد في الساعة</p>
        <ul className="rates">
          {RESOURCES.map((r) => (
            <li key={r.id}>
              <Icon name={r.id} size={16} label={r.nameAr} />
              {formatPerHour(kingdom.resources[r.id].ratePerHour)}
            </li>
          ))}
        </ul>
      </Panel>

      {notStarted && (
        <p className="panel notice">
          الموسم بيبدأ {formatGameTime(kingdom.season.startsAt)}. الإنتاج هيشتغل ساعتها.
        </p>
      )}

      <Panel title="البنّايين">
        {kingdom.queue.length === 0 ? (
          <p className="muted center">مفيش بناء شغال دلوقتي. اختار حاجة تبنيها من أراضيك تحت.</p>
        ) : (
          <ul className="queue">
            {kingdom.queue.map((q) => {
              const running = q.status === 'in_progress' && q.completesAt !== null && q.startedAt !== null;
              const progress = running
                ? Math.min(
                    1,
                    (now - (q.startedAt ?? now)) / Math.max(1, (q.completesAt ?? now) - (q.startedAt ?? now)),
                  )
                : 0;
              return (
                <li key={q.id} className={running ? 'running' : 'waiting'}>
                  <span className="medal">
                    <Icon name={buildingIcon(q.type)} size={30} />
                  </span>
                  <span className="queue-body">
                    <strong>
                      {buildingName(q.type)} <small>← مستوى {q.targetLevel}</small>
                    </strong>
                    <span className="bar">
                      <i style={{ inlineSize: `${progress * 100}%` }} />
                    </span>
                    <small className="muted">
                      {running
                        ? `باقي ${formatDuration((q.completesAt ?? now) - now)}`
                        : `مستني دوره (${q.position ?? '؟'})`}
                    </small>
                  </span>
                  <button
                    className="btn small danger"
                    aria-label="إلغاء"
                    disabled={busy}
                    onClick={() => void run(() => api.cancelBuild(kingdomId, q.id))}
                  >
                    ✕
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {actionError && <p className="error">{actionError}</p>}
      </Panel>

      <Army state={state} kingdomId={kingdomId} />
    </div>
  );
}
