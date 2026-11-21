import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ACTIVE_MILESTONE,
  buildingCells,
  currentAmount,
  planBuild,
  planTraining,
  RESOURCE_IDS,
  UNIT_IDS,
  UNITS,
  shortfall,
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
import {
  CapitalGrid,
  type CapitalCell,
  type CapitalGridHandle,
  type FortDraw,
  type PlotPlan,
  type TownData,
} from '../kingdom/CapitalGrid.tsx';
import { GarrisonPanel } from '../kingdom/GarrisonPanel.tsx';
import { capitalPlots, constructionProgress, fortHealth } from '../kingdom/layout.ts';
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
const BLOCKED = buildingCells();
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? id;
const costText = (cost: Partial<Record<ResourceId, number>>) =>
  Object.entries(cost)
    .map(([r, n]) => `${n} ${resName(r)}`)
    .join(' + ') || 'مجاناً';

/** Playable capital and fortification editor on the same projected grid. */
export function CapitalScreen({
  state,
  onOpenMap,
  onDrawn,
}: {
  state: KingdomState;
  onOpenMap?: () => void;
  onDrawn?: () => void;
}) {
  const { kingdom: liveKingdom, run, busy, now, actionError } = state;
  const kingdom = useMemo(
    () => (visualDemo && liveKingdom ? capitalPreview(liveKingdom) : liveKingdom),
    [liveKingdom],
  );
  const [selected, setSelected] = useState<CapitalCell | null>(null);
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

  // What each plot can do right now. Worked out from the rules in `shared`; the town only draws it.
  const plansNow: Record<string, PlotPlan> = {};
  if (kingdom && capital) {
    const headroom = kingdom.populationCap - kingdom.population - kingdom.militaryPopulation;
    for (const plot of plots) {
      const plan = buildingPlans.get(plot.type);
      if (!plan) continue;
      const lack = plan.ok ? shortfall(resources, plan.cost) : [];
      const note = !plan.ok
        ? ERROR_MESSAGES[plan.error]
        : !seasonActive
          ? ERROR_MESSAGES.season_closed
          : lack.length > 0
            ? `ناقص ${lack.map(resName).join('، ')}`
            : null;
      const unit = UNIT_IDS.find(
        (u) => UNITS[u].trainedAt === plot.type && UNITS[u].milestone <= ACTIVE_MILESTONE,
      );
      let train: PlotPlan['train'] = null;
      if (unit && plot.level > 0) {
        const tp = planTraining({ unit, count: 5, buildingLevel: plot.level, populationHeadroom: headroom });
        const tl = tp.ok ? shortfall(resources, tp.cost) : [];
        train = {
          label: `٥ ${UNITS[unit].nameAr}`,
          cost: tp.ok ? costText(tp.cost) : '',
          note: !tp.ok
            ? ERROR_MESSAGES[tp.error]
            : !seasonActive
              ? ERROR_MESSAGES.season_closed
              : tl.length > 0
                ? `ناقص ${tl.map(resName).join('، ')}`
                : null,
          canAct: tp.ok && seasonActive && tl.length === 0,
        };
      }
      plansNow[plot.type] = {
        verb: plot.level ? 'upgrade' : 'build',
        cost: plan.ok ? costText(plan.cost) : '',
        time: plan.ok ? formatDuration(plan.seconds * 1000) : '',
        note,
        canAct: plan.ok && seasonActive && lack.length === 0,
        train,
      };
    }
  }
  // Resources tick once a second: repaint the town only when something it shows actually changes.
  const plansKey = JSON.stringify(plansNow);
  const plans = useMemo(() => JSON.parse(plansKey) as Record<string, PlotPlan>, [plansKey]);
  const stationed = useMemo(() => {
    const out: Record<string, number> = {};
    for (const a of kingdom?.armies ?? []) {
      if (a.status !== 'stationed' || a.regionId !== kingdom?.capitalRegionId) continue;
      for (const [id, n] of Object.entries(a.units)) out[id] = (out[id] ?? 0) + (n ?? 0);
    }
    return out;
  }, [kingdom]);
  const drilling = useMemo(
    () => (kingdom?.training ?? []).filter((t) => t.status === 'in_progress').map((t) => t.buildingType),
    [kingdom],
  );

  const data = useMemo<TownData>(
    () => ({
      plots,
      forts,
      editing,
      upgradable: visualUpgrades,
      guards: {
        wall: Object.values(kingdom?.garrison.wall ?? {}).reduce((sum, n) => sum + (n ?? 0), 0),
        gate: Object.values(kingdom?.garrison.gate ?? {}).reduce((sum, n) => sum + (n ?? 0), 0),
      },
      stationed,
      drilling,
      plans,
      busy,
      quiet: garrisonOpen,
    }),
    [plots, forts, editing, visualUpgrades, kingdom, stationed, drilling, plans, busy, garrisonOpen],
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
  const selectedFort =
    selected && !editing ? forts.find((f) => f.col === selected.col && f.row === selected.row) : undefined;
  const capitalName =
    kingdom.regions.find((region) => region.id === kingdom.capitalRegionId)?.name ?? kingdom.name;
  const order = kingdom.fort.order;

  const townActions = {
    onBuild: (type: string) => {
      if (capital) void run(() => api.build(kingdom.id, capital.id, type));
    },
    onTrain: (type: string) => {
      const unit = UNIT_IDS.find(
        (u) => UNITS[u].trainedAt === type && UNITS[u].milestone <= ACTIVE_MILESTONE,
      );
      if (unit) void run(() => api.train(kingdom.id, unit, 5));
    },
    onGarrison: () => {
      setSelected(null);
      setGarrisonOpen(true);
    },
    onDesign: () => {
      setSelected(null);
      startEdit();
    },
  };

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
        actions={townActions}
        onClear={() => setSelected(null)}
        {...(onDrawn ? { onDrawn } : {})}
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
        {selectedFort && !editing && !garrisonOpen && (
          <div className="atlas-selection capital-selection" aria-live="polite">
            <strong>{FORTS[selectedFort.kind].nameAr}</strong>
            <span>
              {selectedFort.state === 'pending'
                ? 'تحت الإنشاء'
                : `الحالة ${Math.round(fortHealth(selectedFort.kind, selectedFort.hp) * 100)}٪`}
            </span>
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
