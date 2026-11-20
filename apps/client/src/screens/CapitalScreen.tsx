import { lazy, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildingCells,
  BUILDINGS,
  currentAmount,
  planBuild,
  RESOURCE_IDS,
  shortfall,
  type BuildingId,
  type ResourceAmounts,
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
  type ResourceId,
} from '@mamalik/shared';
import { api } from '../api.ts';
import { DEMO } from '../demo.ts';
import {
  CapitalGrid,
  type CapitalCell,
  type CapitalGridHandle,
  type FortDraw,
} from '../kingdom/CapitalGrid.tsx';
import { GarrisonPanel } from '../kingdom/GarrisonPanel.tsx';
import { capitalPlots, constructionProgress, fortHealth, plotAt } from '../kingdom/layout.ts';
import { capitalPreview } from '../kingdom/capitalPreview.ts';
import { atlasChrome } from '../ui/sceneArt.ts';
import { SceneTitle, SceneTools } from '../ui/SceneTools.tsx';
import { visualDemo } from '../ui/visualDemo.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import type { ReplayLog } from '../replay/isoReplay.ts';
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
const KeepSlice = import.meta.env.DEV
  ? lazy(() => import('../kingdom/KeepSlice.tsx').then((m) => ({ default: m.KeepSlice })))
  : null;
const BLOCKED = buildingCells();
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;
const costText = (cost: Partial<Record<ResourceId, number>>) =>
  Object.entries(cost)
    .map(([r, n]) => `${n} ${resName(r)}`)
    .join(' + ') || 'مجاناً';

/** Playable capital and fortification editor on the same projected grid. */
export function CapitalScreen({ state, onOpenMap }: { state: KingdomState; onOpenMap?: () => void }) {
  const { kingdom: liveKingdom, run, busy, now, actionError } = state;
  const kingdom = useMemo(
    () => (visualDemo && liveKingdom ? capitalPreview(liveKingdom) : liveKingdom),
    [liveKingdom],
  );
  const [selected, setSelected] = useState<CapitalCell | null>(null);
  const [showKeepSlice, setShowKeepSlice] = useState(false);
  const handle = useRef<CapitalGridHandle | null>(null);
  const [editing, setEditing] = useState(false);
  const [garrisonOpen, setGarrisonOpen] = useState(false);
  const [replay, setReplay] = useState<{ log: ReplayLog; before?: ReplayLog; title: string } | null>(null);
  const [attack, setAttack] = useState<Attack>(SAMPLE_ATTACK);
  const [fixFocus, setFixFocus] = useState<Cell | null>(null);
  const [tool, setTool] = useState<Tool>('wall_wood');
  const [draft, setDraft] = useState<Map<string, FortPiece>>(new Map());

  const plots = useMemo(
    () => capitalPlots(kingdom?.buildings ?? [], kingdom?.capitalRegionId ?? null, kingdom?.queue),
    [kingdom],
  );
  const built = kingdom?.fort.pieces;
  const capital = kingdom?.regions.find((region) => region.id === kingdom.capitalRegionId);
  const buildingPlans = useMemo(() => {
    const plans = new Map<string, ReturnType<typeof planBuild>>();
    if (!kingdom || !capital) return plans;
    for (const { type } of plots) {
      plans.set(
        type,
        planBuild({
          type,
          region: { ...capital, isCapital: true },
          buildings: kingdom.buildings,
          queue: kingdom.queue,
        }),
      );
    }
    return plans;
  }, [kingdom, capital, plots]);
  const resources = Object.fromEntries(
    RESOURCE_IDS.map((id) => [id, kingdom ? currentAmount(kingdom.resources[id], now) : 0]),
  ) as ResourceAmounts;
  const seasonActive = !!kingdom && now >= kingdom.season.startsAt && now < kingdom.season.endsAt;
  const upgradable = new Set(
    plots
      .filter(({ type, level }) => {
        const plan = buildingPlans.get(type);
        return level > 0 && seasonActive && plan?.ok && !shortfall(resources, plan.cost).length;
      })
      .map(({ type }) => type),
  );
  // The resource clock ticks once a second. Repaint only when affordability actually changes.
  const upgradeKey = [...upgradable].join(',');
  const visualUpgrades = useMemo(() => new Set(upgradeKey ? upgradeKey.split(',') : []), [upgradeKey]);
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
    setSelected({ col, row });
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
    const standing = new Map(built?.map((p) => [cellKey(p.col, p.row), p]));
    for (const p of kingdom.fort.order?.place ?? []) {
      pendingKeys.add(cellKey(p.col, p.row));
      out.push({ ...p, state: 'pending' });
    }
    if (editing) {
      const cur = new Map(current.map((p) => [cellKey(p.col, p.row), p.kind]));
      for (const [key, p] of draft) {
        const old = standing.get(key);
        if (cur.get(key) === p.kind && old) out.push({ ...old, state: 'built' });
        else out.push({ ...p, state: 'new' });
      }
    } else {
      for (const p of built ?? [])
        if (!pendingKeys.has(cellKey(p.col, p.row))) out.push({ ...p, state: 'built' });
    }
    return out;
  }, [kingdom, editing, draft, current, built]);

  const data = useMemo(
    () => ({
      plots,
      forts,
      editing,
      upgradable: visualUpgrades,
      guards: {
        wall: Object.values(kingdom?.garrison.wall ?? {}).reduce((sum, n) => sum + (n ?? 0), 0),
        gate: Object.values(kingdom?.garrison.gate ?? {}).reduce((sum, n) => sum + (n ?? 0), 0),
      },
    }),
    [plots, forts, editing, visualUpgrades, kingdom],
  );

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
    const log: ReplayLog = { ...runAttack(a, now, seed).log, fieldPieces: now.pieces };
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
    setFixFocus(cell);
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
  if (DEMO && KeepSlice && showKeepSlice) return <KeepSlice onClose={() => setShowKeepSlice(false)} />;
  const focus = selected && !editing ? plotAt(plots, selected.col, selected.row) : undefined;
  const selectedFort =
    selected && !editing ? forts.find((f) => f.col === selected.col && f.row === selected.row) : undefined;
  const selectedName = focus
    ? BUILDINGS[focus.type as BuildingId].nameAr
    : selectedFort
      ? FORTS[selectedFort.kind].nameAr
      : 'أرض فاضية';
  const capitalName =
    kingdom.regions.find((region) => region.id === kingdom.capitalRegionId)?.name ?? kingdom.name;
  const order = kingdom.fort.order;
  const selectedBuild = focus ? buildingPlans.get(focus.type) : undefined;
  const missing = selectedBuild?.ok ? shortfall(resources, selectedBuild.cost) : [];

  const submit = async () => {
    await run(() => api.fortify(kingdom.id, edit));
  };
  const affordable = plan.ok && !shortfall(resources, plan.cost).length;

  return (
    <div className="world-map-wrap capital-atlas" style={atlasChrome}>
      {replay && (
        <ReplayPlayer
          key={replay.title}
          log={replay.log}
          {...(replay.before ? { before: replay.before } : {})}
          placed={plots}
          title={replay.title}
          onFix={fixIt}
          onClose={() => setReplay(null)}
        />
      )}
      <CapitalGrid
        data={data}
        selected={selected}
        now={now}
        onTap={tap}
        focus={editing ? fixFocus : null}
        handle={handle}
      />
      <SceneTitle
        icon="kingdom"
        title={capitalName}
        subtitle={visualDemo ? 'معرض العاصمة' : 'عاصمة المملكة'}
      />
      <SceneTools zoomBy={(factor) => handle.current?.zoomBy(factor)} fitLabel="العاصمة كلها">
        {onOpenMap && (
          <button className="icon-btn" aria-label="ارجع للخريطة" onClick={onOpenMap}>
            🗺
          </button>
        )}
      </SceneTools>
      <div className="fort-sheet atlas-dock" dir="rtl">
        {!editing && !garrisonOpen && (
          <div className="atlas-inspect">
            <select
              aria-label="اختار مبنى في العاصمة"
              value={focus?.type ?? ''}
              onChange={(event) => {
                const plot = plots.find((p) => p.type === event.target.value);
                if (!plot) {
                  setSelected(null);
                  return;
                }
                setSelected({ col: plot.col, row: plot.row });
                handle.current?.focusPlot(plot);
              }}
            >
              <option value="">مباني العاصمة</option>
              {plots
                .filter((p) => p.level || p.order || p === focus || buildingPlans.get(p.type)?.ok)
                .map((p) => (
                  <option key={p.type} value={p.type}>
                    {BUILDINGS[p.type as BuildingId].nameAr}
                  </option>
                ))}
            </select>
            {DEMO && (
              <button className="btn small secondary" onClick={() => setShowKeepSlice(true)}>
                معاينة القلعة
              </button>
            )}
            {selected && (
              <button
                className="atlas-close"
                aria-label="اقفل تفاصيل المربع"
                onClick={() => setSelected(null)}
              >
                ×
              </button>
            )}
          </div>
        )}
        {selected && !editing && !garrisonOpen && (
          <div className="atlas-selection capital-selection" aria-live="polite">
            <strong>{selectedName}</strong>
            <span>
              {focus?.order?.status === 'in_progress'
                ? `تحت الإنشاء · ${formatDuration(Math.max(0, (focus.order.completesAt ?? now) - now))}`
                : focus?.order?.status === 'queued'
                  ? 'في طابور البناء'
                  : focus?.level
                    ? `مستوى ${focus.level}${upgradable.has(focus.type) ? ' · متاح للتطوير' : ''}`
                    : selectedFort
                      ? selectedFort.state === 'pending'
                        ? 'تحت الإنشاء'
                        : `الحالة ${Math.round(fortHealth(selectedFort.kind, selectedFort.hp) * 100)}٪`
                      : 'مكان للبناء'}
            </span>
            {focus?.order?.status === 'in_progress' && (
              <progress
                aria-label="تقدم البناء"
                max={1}
                value={constructionProgress(focus.order.startedAt, focus.order.completesAt, now)}
              />
            )}
            {!visualDemo && focus && !focus.order && selectedBuild?.ok && capital && (
              <div className="fort-row">
                <span className="fort-sum">
                  {costText(selectedBuild.cost)}
                  {missing.length > 0 ? ` · ناقص ${missing.map(resName).join('، ')}` : ''}
                </span>
                <button
                  className="btn small"
                  disabled={busy || !seasonActive || missing.length > 0}
                  onClick={() => void run(() => api.build(kingdom.id, capital.id, selectedBuild.type))}
                >
                  {focus.level ? 'طوّر' : 'ابني'}
                </button>
              </div>
            )}
          </div>
        )}
        {visualDemo ? (
          <div className="fort-row">
            <span className="fort-sum">
              {kingdom.fort.pieces.length} قطعة تحصين · {data.guards.wall + data.guards.gate} من الحامية
            </span>
          </div>
        ) : garrisonOpen && !editing ? (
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
                <span className="fort-sum">{kingdom.fort.pieces.length} قطعة تحصين</span>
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
                  setFixFocus(null);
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
        {order && !garrisonOpen && (
          <div className="atlas-selection">
            <progress
              aria-label="تقدم التحصينات"
              max={1}
              value={constructionProgress(order.startedAt, order.completesAt, now)}
            />
          </div>
        )}
        {actionError ? <p className="fort-err">{actionError}</p> : null}
      </div>
    </div>
  );
}
