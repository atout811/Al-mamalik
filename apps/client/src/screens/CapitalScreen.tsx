import { useEffect, useMemo, useRef, useState } from 'react';
import {
  buildingCells,
  cellKey,
  diffLayout,
  FORT_KINDS,
  FORTS,
  planFortEdit,
  RESOURCES,
  STARTER_LAYOUTS,
  type FortKind,
  type Cell,
  type FortPiece,
  type SiegeLog,
  type ResourceId,
} from '@mamalik/shared';
import { api } from '../api.ts';
import { CapitalGrid, type CapitalGridHandle, type FortDraw } from '../kingdom/CapitalGrid.tsx';
import { GarrisonPanel } from '../kingdom/GarrisonPanel.tsx';
import { layoutCapital } from '../kingdom/layout.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import {
  defaultDefence,
  PRACTICE_ATTACKS,
  runAttack,
  SAMPLE_ATTACK,
  type Attack,
  type SampleDefence,
} from '../replay/sample.ts';
import { ERROR_MESSAGES, formatDuration } from '../format.ts';
import { Loading } from '../ui/Shell.tsx';
import type { KingdomState } from '../useKingdom.ts';

type Tool = FortKind | 'erase';
const BLOCKED = buildingCells();
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;
const costText = (cost: Partial<Record<ResourceId, number>>) =>
  Object.entries(cost)
    .map(([r, n]) => `${n} ${resName(r)}`)
    .join(' + ') || 'مجاناً';

/** Capital seen from above, with the fortification editor (M2 step 2). */
export function CapitalScreen({ state }: { state: KingdomState }) {
  const { kingdom, run, busy, now, actionError } = state;
  const handle = useRef<CapitalGridHandle | null>(null);
  const [editing, setEditing] = useState(false);
  const [garrisonOpen, setGarrisonOpen] = useState(false);
  const [replay, setReplay] = useState<{ log: SiegeLog; before?: SiegeLog; title: string } | null>(null);
  const [attack, setAttack] = useState<Attack>(SAMPLE_ATTACK);
  const [focus, setFocus] = useState<Cell | null>(null);
  const [tool, setTool] = useState<Tool>('wall_wood');
  const [draft, setDraft] = useState<Map<string, FortPiece>>(new Map());

  const placed = useMemo(
    () => (kingdom ? layoutCapital(kingdom.buildings, kingdom.capitalRegionId) : []),
    [kingdom],
  );
  const built = kingdom?.fort.pieces;
  const current = useMemo<FortPiece[]>(
    () => (built ?? []).map((p) => ({ kind: p.kind, col: p.col, row: p.row })),
    [built],
  );
  const castleLevel = useMemo(
    () =>
      kingdom?.buildings.find((b) => b.type === 'castle' && b.regionId === kingdom.capitalRegionId)?.level ??
      0,
    [kingdom],
  );

  const startEdit = () => {
    setDraft(new Map(current.map((p) => [cellKey(p.col, p.row), p])));
    setEditing(true);
  };
  // Leave the editor if a batch started somewhere else.
  const ordering = kingdom?.fort.order != null;
  useEffect(() => {
    if (ordering) setEditing(false);
  }, [ordering]);

  const edit = useMemo(() => diffLayout(current, [...draft.values()]), [current, draft]);
  const plan = useMemo(() => planFortEdit({ current, edit, castleLevel }), [current, edit, castleLevel]);
  const changed = edit.place.length + edit.remove.length > 0;

  const tap = (col: number, row: number) => {
    if (!editing) return;
    const key = cellKey(col, row);
    if (BLOCKED.has(key)) return;
    setDraft((d) => {
      const n = new Map(d);
      if (tool === 'erase') n.delete(key);
      else n.set(key, { kind: tool, col, row });
      return n;
    });
  };

  const forts = useMemo<FortDraw[]>(() => {
    if (!kingdom) return [];
    const out: FortDraw[] = [];
    const pendingKeys = new Set<string>();
    for (const p of kingdom.fort.order?.place ?? []) {
      pendingKeys.add(cellKey(p.col, p.row));
      out.push({ ...p, state: 'pending' });
    }
    if (editing) {
      const cur = new Map(current.map((p) => [cellKey(p.col, p.row), p.kind]));
      for (const [key, p] of draft) {
        out.push({ ...p, state: cur.get(key) === p.kind ? 'built' : 'new' });
      }
    } else {
      for (const p of current)
        if (!pendingKeys.has(cellKey(p.col, p.row))) out.push({ ...p, state: 'built' });
    }
    return out;
  }, [kingdom, editing, draft, current]);

  /** The garrison as saved (or the sample one) on top of the given pieces. */
  const defenceWith = (pieces: readonly FortPiece[]): SampleDefence | null => {
    if (!kingdom) return null;
    const base = defaultDefence();
    const g = kingdom.garrison;
    const hasOrders = [g.wall, g.gate, g.reserve].some((u) => Object.values(u).some((n) => (n ?? 0) > 0));
    const orders = hasOrders ? { wall: g.wall, gate: g.gate, reserve: g.reserve, rule: g.rule } : base;
    return { ...orders, pieces: pieces.length > 0 ? pieces : base.pieces };
  };
  const seed = `sample-${kingdom?.id ?? ''}`;
  /** Practice arena: the attack against the built layout (or, in the editor, the draft). Free, never saved. */
  const fight = (a: Attack, rematch: boolean) => {
    const was = defenceWith(current);
    const now = defenceWith(rematch ? [...draft.values()] : current);
    if (!was || !now) return;
    const log = runAttack(a, now, seed).log;
    setReplay(
      rematch
        ? { log, before: runAttack(a, was, seed).log, title: `نفس الهجوم على التعديل — ${a.nameAr}` }
        : { log, title: `معركة تجريبية — ${a.nameAr}` },
    );
  };
  /** "Fix it" from a lesson: close the replay and open the editor on the weak spot. */
  const fixIt = (cell: Cell) => {
    setReplay(null);
    if (!editing) startEdit();
    setFocus(cell);
  };
  const attackChips = (
    <div className="fort-tools" role="radiogroup" aria-label="الجيش المهاجم">
      {PRACTICE_ATTACKS.map((a) => (
        <button
          key={a.id}
          role="radio"
          aria-checked={attack.id === a.id}
          className={attack.id === a.id ? 'chip on' : 'chip'}
          onClick={() => setAttack(a)}
        >
          {a.nameAr}
        </button>
      ))}
    </div>
  );

  if (!kingdom) return <Loading />;
  const order = kingdom.fort.order;

  const submit = async () => {
    await run(() => api.fortify(kingdom.id, edit));
  };
  const have = (r: string) => {
    const s = kingdom.resources[r as ResourceId];
    return s ? Math.min(s.cap, s.amount + (s.ratePerHour * Math.max(0, now - s.updatedAt)) / 3_600_000) : 0;
  };
  const affordable = plan.ok && Object.entries(plan.cost).every(([r, n]) => have(r) >= (n ?? 0));

  return (
    <div className="world-map-wrap">
      {replay && (
        <ReplayPlayer
          key={replay.title}
          log={replay.log}
          {...(replay.before ? { before: replay.before } : {})}
          placed={placed}
          title={replay.title}
          onFix={fixIt}
          onClose={() => setReplay(null)}
        />
      )}
      <CapitalGrid placed={placed} forts={forts} onTap={tap} focus={editing ? focus : null} handle={handle} />
      <div className="map-tools">
        <button className="icon-btn" aria-label="تكبير" onClick={() => handle.current?.zoomBy(1.4)}>
          +
        </button>
        <button className="icon-btn" aria-label="تصغير" onClick={() => handle.current?.zoomBy(1 / 1.4)}>
          −
        </button>
        <button className="icon-btn" aria-label="العاصمة كلها" onClick={() => handle.current?.zoomBy(0)}>
          ⤢
        </button>
      </div>
      <div className="fort-sheet" dir="rtl">
        {garrisonOpen && !editing ? (
          <GarrisonPanel
            stationed={
              kingdom.armies.find((a) => a.status === 'stationed' && a.regionId === kingdom.capitalRegionId)
                ?.units ?? {}
            }
            pieces={kingdom.fort.pieces}
            saved={kingdom.garrison}
            busy={busy}
            onClose={() => setGarrisonOpen(false)}
            onSave={(orders) =>
              void run(() => api.setGarrison(kingdom.id, orders)).then(() => setGarrisonOpen(false))
            }
          />
        ) : !editing ? (
          <div className="fort-row">
            {order ? (
              <>
                <span className="fort-sum">
                  🛠️ بيتبني {order.place.length} قطعة — باقي{' '}
                  <strong>{formatDuration(Math.max(0, order.completesAt - now))}</strong>
                </span>
                <button
                  className="btn small danger"
                  disabled={busy}
                  onClick={() => void run(() => api.cancelFort(kingdom.id))}
                >
                  الغي
                </button>
              </>
            ) : (
              <>
                <span className="fort-sum">🏰 تحصينات: {kingdom.fort.pieces.length} قطعة</span>
                <button className="btn small secondary" onClick={() => fight(attack, false)}>
                  معركة تجريبية
                </button>
                <button className="btn small secondary" onClick={() => setGarrisonOpen(true)}>
                  الحامية
                </button>
                <button className="btn small" onClick={startEdit}>
                  صمّم الدفاع
                </button>
              </>
            )}
          </div>
        ) : (
          <>
            <div className="fort-tools" role="radiogroup" aria-label="القطعة">
              {FORT_KINDS.map((k) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={tool === k}
                  className={tool === k ? 'chip on' : 'chip'}
                  onClick={() => setTool(k)}
                >
                  {FORTS[k].nameAr}
                </button>
              ))}
              <button
                role="radio"
                aria-checked={tool === 'erase'}
                className={tool === 'erase' ? 'chip on' : 'chip'}
                onClick={() => setTool('erase')}
              >
                امسح
              </button>
            </div>
            <div className="fort-tools">
              {STARTER_LAYOUTS.map((l) => (
                <button
                  key={l.id}
                  className="chip"
                  title={l.descriptionAr}
                  onClick={() => setDraft(new Map(l.pieces.map((p) => [cellKey(p.col, p.row), p])))}
                >
                  {l.nameAr}
                </button>
              ))}
              <button className="chip" onClick={() => setDraft(new Map())}>
                فضّي الكل
              </button>
            </div>
            <p className="practice-note">ميدان التجربة: اختار جيش وجرّب تعديلك قبل ما تبني (مجاناً).</p>
            {attackChips}
            <div className="fort-row">
              <span className="fort-sum">
                {!changed
                  ? 'اضغط على المربعات عشان تحط قطعة.'
                  : plan.ok
                    ? `${edit.place.length} جديد، ${edit.remove.length} هدم — ${costText(plan.cost)} — ${formatDuration(plan.seconds * 1000)}`
                    : ERROR_MESSAGES[plan.error]}
              </span>
              <button className="btn small secondary" onClick={() => fight(attack, true)}>
                جرّب التعديل
              </button>
              <button
                className="btn small secondary"
                onClick={() => {
                  setEditing(false);
                  setFocus(null);
                }}
              >
                إلغاء
              </button>
              <button
                className="btn small"
                disabled={busy || !changed || !plan.ok || !affordable}
                onClick={() => void submit()}
              >
                ابني
              </button>
            </div>
            {plan.ok && changed && !affordable ? <p className="fort-err">الموارد مش كفاية.</p> : null}
          </>
        )}
        {actionError ? <p className="fort-err">{actionError}</p> : null}
      </div>
    </div>
  );
}
