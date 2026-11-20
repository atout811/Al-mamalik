import {
  isUnitId,
  UNITS,
  wavesFromMap,
  type ApproachSide,
  type AttackDraft,
  type ScoutSnapshot,
  type TargetPriority,
  type UnitCounts,
  type UnitId,
} from '@mamalik/shared';

const unitName = (id: string) => (isUnitId(id) ? UNITS[id].nameAr : id);
const SIDE_NAMES: Record<ApproachSide, string> = { N: 'شمال', E: 'شرق', S: 'جنوب', W: 'غرب' };
const PRIORITIES: readonly { id: TargetPriority; nameAr: string }[] = [
  { id: 'gate', nameAr: 'البوابة' },
  { id: 'weakest_wall', nameAr: 'أضعف سور' },
  { id: 'towers', nameAr: 'الأبراج' },
];
const RETREATS = [0, 0.25, 0.5, 0.75] as const;
const MAX_WAVE = 3;
const FILL: Record<string, string> = {
  wall_wood: '#a07a45',
  wall_stone: '#9a9a92',
  gate: '#d6ab4f',
  tower: '#c8c0ae',
  moat: '#4f86a8',
};

/** The picker's state. `waveOf` is the wave number of each unit type (all 0 = one wave). */
export interface PlannerState {
  side: ApproachSide;
  waveOf: Partial<Record<UnitId, number>>;
  priority: TargetPriority;
  retreat: number;
}
export const initialPlanner = (): PlannerState => ({ side: 'S', waveOf: {}, priority: 'gate', retreat: 0 });

/** Planner state → the draft `buildAttackPlan` turns into the plan the march command carries. */
export const draftFromPlanner = (s: PlannerState, known: boolean): AttackDraft =>
  known
    ? {
        side: s.side,
        waves: wavesFromMap(s.waveOf),
        targetPriority: s.priority,
        ...(s.retreat > 0 ? { retreatLossShare: s.retreat } : {}),
      }
    : { side: s.side, waves: [] };

const CELL = 10;
const PAD = 34;
const SIZE = 20 * CELL + PAD * 2;

/** Draw the attack: the target as last seen, side arrows, wave order, target priority, retreat share. */
export function AttackPlanner({
  snapshot,
  army,
  value,
  onChange,
}: {
  snapshot: ScoutSnapshot | null;
  army: UnitCounts;
  value: PlannerState;
  onChange: (next: PlannerState) => void;
}) {
  const ids = (Object.keys(army) as UnitId[]).filter((u) => (army[u] ?? 0) > 0);
  const set = (patch: Partial<PlannerState>) => onChange({ ...value, ...patch });
  const cycle = (u: UnitId) => {
    const next = ((value.waveOf[u] ?? 0) + 1) % MAX_WAVE;
    set({ waveOf: { ...value.waveOf, [u]: next } });
  };
  const waveCount = Math.max(1, ...ids.map((u) => (value.waveOf[u] ?? 0) + 1));
  const arrow = (side: ApproachSide, points: string) => (
    <polygon
      key={side}
      points={points}
      className={value.side === side ? 'side-arrow on' : 'side-arrow'}
      role="button"
      aria-label={`اهجم من ${SIDE_NAMES[side]}`}
      aria-pressed={value.side === side}
      onClick={() => set({ side })}
    />
  );
  const mid = SIZE / 2;
  return (
    <div className="attack-plan" dir="rtl">
      <svg className="plan-map" viewBox={`0 0 ${SIZE} ${SIZE}`} role="group" aria-label="خريطة الهجوم">
        <rect x={PAD} y={PAD} width={20 * CELL} height={20 * CELL} fill="rgb(0 0 0 / 35%)" stroke="#d6ab4f" />
        {snapshot ? (
          snapshot.pieces.map((p) => (
            <rect
              key={`${p.col}-${p.row}`}
              x={PAD + p.col * CELL}
              y={PAD + p.row * CELL}
              width={CELL}
              height={CELL}
              fill={FILL[p.kind] ?? '#888'}
            />
          ))
        ) : (
          <text x={mid} y={mid} textAnchor="middle" fill="#f2e6c8" fontSize="14">
            تخطيط مجهول
          </text>
        )}
        {arrow('N', `${mid - 14},${PAD - 6} ${mid + 14},${PAD - 6} ${mid},${PAD - 26}`)}
        {arrow('S', `${mid - 14},${SIZE - PAD + 6} ${mid + 14},${SIZE - PAD + 6} ${mid},${SIZE - PAD + 26}`)}
        {arrow('W', `${PAD - 6},${mid - 14} ${PAD - 6},${mid + 14} ${PAD - 26},${mid}`)}
        {arrow('E', `${SIZE - PAD + 6},${mid - 14} ${SIZE - PAD + 6},${mid + 14} ${SIZE - PAD + 26},${mid}`)}
      </svg>
      {snapshot ? (
        <small className="muted">آخر مرة شفناها: {new Date(snapshot.seenAt).toLocaleString('ar-EG')}</small>
      ) : (
        <small className="muted">مفيش كشف للعاصمة دي. تقدر تختار الجهة بس (الشمال فوق والشرق يمين).</small>
      )}
      <small>
        الجهة: <b>{SIDE_NAMES[value.side]}</b>
      </small>
      {snapshot && (
        <>
          <div className="wave-list">
            <small className="muted">اضغط على الوحدة لتغيير موجتها:</small>
            {Array.from({ length: waveCount + (waveCount < MAX_WAVE ? 1 : 0) }, (_, w) => w).map((w) => (
              <div className="wave-line" key={w}>
                <b>موجة {w + 1}</b>
                {ids
                  .filter((u) => (value.waveOf[u] ?? 0) === w)
                  .map((u) => (
                    <button key={u} className="chip" onClick={() => cycle(u)}>
                      {unitName(u)} {army[u]}
                    </button>
                  ))}
              </div>
            ))}
          </div>
          <div className="chunk-row" role="radiogroup" aria-label="الهدف الأول">
            {PRIORITIES.map((p) => (
              <button
                key={p.id}
                role="radio"
                aria-checked={value.priority === p.id}
                className={value.priority === p.id ? 'chip on' : 'chip'}
                onClick={() => set({ priority: p.id })}
              >
                {p.nameAr}
              </button>
            ))}
          </div>
          <div className="chunk-row" role="radiogroup" aria-label="الانسحاب">
            {RETREATS.map((r) => (
              <button
                key={r}
                role="radio"
                aria-checked={value.retreat === r}
                className={value.retreat === r ? 'chip on' : 'chip'}
                onClick={() => set({ retreat: r })}
              >
                {r === 0 ? 'قاتل للنهاية' : `انسحب عند خسارة ${Math.round(r * 100)}%`}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
