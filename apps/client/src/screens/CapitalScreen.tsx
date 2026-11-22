import { useEffect, useMemo, useRef, useState } from 'react';
import {
  recruitHeadroom,
  ACTIVE_MILESTONE,
  buildingCells,
  capitalProductionRates,
  checkPlacement,
  currentAmount,
  defaultSpot,
  generateDeposits,
  isPlacedType,
  outsideWallsFlag,
  PLACED_BUILDINGS,
  placedSize,
  resolveSpots,
  type PlacedType,
  planBuild,
  planTraining,
  RESOURCE_IDS,
  UNIT_IDS,
  UNITS,
  shortfall,
  damageFactor,
  fortRepairQuote,
  repairQuote,
  type ResourceAmounts,
  cellKey,
  defenceEstimate,
  diffLayout,
  FORT_KINDS,
  FORTS,
  MS_PER_HOUR,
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
  type PlacingDraw,
  type PlotPlan,
  type TownData,
} from '../kingdom/CapitalGrid.tsx';
import { GarrisonSheet } from '../kingdom/GarrisonPanel.tsx';
import { MOOD_WORDS, peopleBlocks } from '../kingdom/peoplePanel.ts';
import { capitalPlots, constructionProgress, fortHealth } from '../kingdom/layout.ts';
import { capitalPreview } from '../kingdom/capitalPreview.ts';
import { atlasChrome } from '../ui/sceneArt.ts';
import type { MapMoment } from '../ui/moments.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { defenceText } from './Guidance.tsx';
import { visualDemo } from '../ui/visualDemo.ts';
import { ReplayPlayer } from '../replay/ReplayPlayer.tsx';
import type { ReplayLog } from '../replay/presentation.ts';
import {
  defaultDefence,
  PRACTICE_ATTACKS,
  runAttack,
  SAMPLE_ATTACK,
  type Attack,
  type SampleDefence,
} from '../replay/sample.ts';
import { ERROR_MESSAGES, formatDuration, formatNum } from '../format.ts';
import type { KingdomState } from '../useKingdom.ts';

type Tool = FortKind | 'erase';
export type CapitalSheet =
  { kind: 'people' | 'garrison' } | { kind: 'replay'; log: ReplayLog; before?: ReplayLog; title: string };

const BLOCKED = buildingCells();
const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد';
const costText = (cost: Partial<Record<ResourceId, number>>) =>
  Object.entries(cost)
    .map(([r, n]) => `${n} ${resName(r)}`)
    .join(' + ') || 'مجاناً';

/** Playable capital and fortification editor on the same projected grid. */
export function CapitalScreen({
  state,
  onOpenMap,
  onDrawn,
  moment,
  sheet,
  setSheet,
  closeSheet,
}: {
  state: KingdomState;
  onOpenMap?: () => void;
  onDrawn?: () => void;
  moment: Extract<MapMoment, { kind: 'build' }> | null;
  sheet: CapitalSheet | null;
  setSheet: (sheet: CapitalSheet) => void;
  closeSheet: () => void;
}) {
  const { kingdom: liveKingdom, run, busy, now } = state;
  const kingdom = useMemo(
    () => (visualDemo && liveKingdom ? capitalPreview(liveKingdom) : liveKingdom),
    [liveKingdom],
  );
  const [selected, setSelected] = useState<CapitalCell | null>(null);
  const handle = useRef<CapitalGridHandle | null>(null);
  const [editing, setEditing] = useState(false);
  const garrisonOpen = sheet?.kind === 'garrison';
  const replay = sheet?.kind === 'replay' ? sheet : null;
  const [attack, setAttack] = useState<Attack>(SAMPLE_ATTACK);
  const [fixFocus, setFixFocus] = useState<Cell | null>(null);
  const [tool, setTool] = useState<Tool>('wall_wood');
  const [draft, setDraft] = useState<Map<string, FortPiece>>(new Map());
  /** A production building being placed on the capital map (M5 step 3). */
  const [placing, setPlacing] = useState<{ type: PlacedType; col: number; row: number } | null>(null);

  const siteSeed = kingdom?.id ?? '';
  const deposits = useMemo(() => generateDeposits(siteSeed), [siteSeed]);
  const plots = useMemo(
    () => capitalPlots(kingdom?.buildings ?? [], kingdom?.capitalRegionId ?? null, kingdom?.queue, siteSeed),
    [kingdom, siteSeed],
  );
  const capitalBuildings = useMemo(
    () => (kingdom?.buildings ?? []).filter((b) => b.regionId === kingdom?.capitalRegionId),
    [kingdom],
  );
  const rates = useMemo(
    () => capitalProductionRates(siteSeed, capitalBuildings),
    [siteSeed, capitalBuildings],
  );
  /** Placement context for everything except `type` itself. */
  const placementCtx = (type: PlacedType) => {
    const spots = resolveSpots(
      siteSeed,
      capitalBuildings,
      (kingdom?.queue ?? []).filter((q) => q.regionId === kingdom?.capitalRegionId),
    );
    return {
      deposits,
      others: [...spots].filter(([t]) => t !== type).map(([t, p]) => ({ type: t, ...p })),
      builtTypes: new Set(capitalBuildings.map((b) => b.type)),
    };
  };
  const built = kingdom?.fort.pieces;
  const capital = kingdom?.regions.find((region) => region.id === kingdom.capitalRegionId);
  const buildingPlans = useMemo(() => {
    const plans = new Map<string, ReturnType<typeof planBuild>>();
    if (!kingdom || !capital) return plans;
    const types = new Set([...plots.map((p) => p.type), ...Object.keys(PLACED_BUILDINGS)]);
    for (const type of types) {
      plans.set(
        type,
        planBuild({
          type,
          region: { ...capital, isCapital: true },
          buildings: kingdom.buildings,
          queue: kingdom.queue,
          timeFactor: kingdom.bonuses?.buildTimeFactor ?? 1,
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
    if (placing && !editing) {
      const lift = Math.floor((placedSize(placing.type) - 1) / 2);
      setPlacing({ ...placing, col: Math.max(0, col - lift), row: Math.max(0, row - lift) });
      return;
    }
    // A tap on a deposit whose building is not built yet starts placing it.
    if (
      !editing &&
      kingdom &&
      !plots.some((p) => col >= p.col && col < p.col + p.size && row >= p.row && row < p.row + p.size)
    ) {
      const hit = deposits.find(
        (d) => col >= d.col && col < d.col + d.w && row >= d.row && row < d.row + d.h,
      );
      const type = (Object.keys(PLACED_BUILDINGS) as PlacedType[]).find(
        (t) => PLACED_BUILDINGS[t]?.deposit === hit?.kind && !plots.some((p) => p.type === t),
      );
      if (hit && type) {
        const spot = defaultSpot(type, placementCtx(type), { col, row });
        if (spot) {
          setSelected(null);
          setPlacing({ type, ...spot });
          return;
        }
      }
    }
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

  /** Damaged capital buildings (M5 step 8): level and whether a repair is running. */
  const damageKey = JSON.stringify(
    (kingdom?.buildings ?? [])
      .filter((b) => b.regionId === kingdom?.capitalRegionId && (b.damage ?? 0) > 0)
      .map((b) => [b.type, b.damage, !!b.repairUntil && b.repairUntil > Math.floor(now / 5000) * 5000]),
  );
  const damage = useMemo(
    () =>
      Object.fromEntries(
        (JSON.parse(damageKey) as [string, number, boolean][]).map(([type, level, repairing]) => [
          type,
          { level, repairing },
        ]),
      ) as Record<string, { level: number; repairing: boolean }>,
    [damageKey],
  );
  // What each plot can do right now. Worked out from the rules in `shared`; the town only draws it.
  const plansNow: Record<string, PlotPlan> = {};
  if (kingdom && capital) {
    const headroom = recruitHeadroom(kingdom.population, kingdom.militaryPopulation);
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
        const tp = planTraining({
          unit,
          count: 5,
          buildingLevel: plot.level,
          populationHeadroom: headroom,
          costFactor: kingdom?.bonuses?.trainCostFactor ?? 1,
        });
        const tl = tp.ok ? shortfall(resources, tp.cost) : [];
        train = {
          label: `5 ${UNITS[unit].nameAr}`,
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
        repair: (() => {
          const hurt = damage[plot.type];
          if (!hurt || !kingdom) return null;
          const q = repairQuote(hurt.level, !!kingdom.bonuses?.catchUp);
          const short = shortfall(resources, q.cost);
          return {
            cost: costText(q.cost),
            time: formatDuration(q.hours * MS_PER_HOUR),
            note: !seasonActive
              ? ERROR_MESSAGES.season_closed
              : short.length > 0
                ? `ناقص ${short.map(resName).join('، ')}`
                : null,
            canAct: seasonActive && short.length === 0,
            level: hurt.level,
            busy: hurt.repairing,
          };
        })(),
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

  const outside = useMemo(
    () =>
      new Set(
        plots
          .filter(
            (p) => (p.level > 0 || p.order) && outsideWallsFlag(p.type, isPlacedType(p.type) ? p : null),
          )
          .map((p) => p.type),
      ),
    [plots],
  );
  const routes = useMemo(() => Object.fromEntries(rates.map((r) => [r.type, r.factors.route])), [rates]);
  const percents = useMemo(
    () =>
      Object.fromEntries(
        rates.map((r) => [r.type, Math.round(r.factors.percent * damageFactor(damage[r.type]?.level ?? 0))]),
      ),
    [rates, damage],
  );
  const placingDraw = useMemo<PlacingDraw | null>(() => {
    if (!placing || !kingdom) return null;
    const size = placedSize(placing.type);
    const check = checkPlacement(placing.type, placing, placementCtx(placing.type));
    const plan = buildingPlans.get(placing.type);
    const lack = plan?.ok ? shortfall(resources, plan.cost) : [];
    const n = (v: number) => Math.round(v).toLocaleString('en-US');
    const stock = PLACED_BUILDINGS[placing.type]?.stockpile === 'granary' ? 'الصومعة' : 'المخزن';
    const lines: string[] = [];
    if (check.ok) {
      const f = check.factors;
      lines.push(
        f.gap === 0 ? 'فوق الخامة: كامل' : `بعيد عن الخامة ${n(f.gap)} خانة: ${n(f.deposit * 100)}%`,
      );
      lines.push(
        f.stockpileBuilt
          ? `النقل لـ${stock}: ${n(f.haulCells)} خانة · ${n(f.haul * 100)}%`
          : `${stock} لسه ما اتبناش: ×0.85`,
      );
      if (f.water) lines.push('جنب الميّة: +15%');
      if (f.outside) lines.push('برّه السور: +10% لكن الغارة توصله');
    }
    const error = check.ok ? null : ERROR_MESSAGES[check.error];
    return {
      type: placing.type,
      col: placing.col,
      row: placing.row,
      size,
      ok: check.ok,
      percent: check.ok ? check.factors.percent : 0,
      lines,
      error,
      route: check.ok ? check.factors.route : null,
      cost: plan?.ok
        ? `${costText(plan.cost)} · ${formatDuration(plan.seconds * 1000)}${lack.length ? ` · ناقص ${lack.map(resName).join('، ')}` : ''}`
        : '',
      canAct: !!plan?.ok && seasonActive && lack.length === 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing, kingdom, deposits, capitalBuildings, buildingPlans, seasonActive, Math.floor(now / 15000)]);

  const mood = kingdom?.people.mood;
  const folk = kingdom?.population ?? 0;
  const festivalOn = !!kingdom?.people.festival;
  const peopleDraw = useMemo(
    () => (mood ? { mood, population: folk, festival: festivalOn } : null),
    [mood, folk, festivalOn],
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
      deposits,
      outside,
      routes,
      percents,
      damage,
      placing: placingDraw,
      people: peopleDraw,
    }),
    [
      plots,
      forts,
      editing,
      visualUpgrades,
      kingdom,
      stationed,
      drilling,
      plans,
      busy,
      garrisonOpen,
      deposits,
      outside,
      routes,
      percents,
      damage,
      placingDraw,
      peopleDraw,
    ],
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
    setSheet(
      rematch
        ? {
            kind: 'replay',
            log,
            before: runAttack(a, was, seed).log,
            title: `نفس الهجوم على التعديل — ${a.nameAr}`,
          }
        : { kind: 'replay', log, title: `معركة تجريبية — ${a.nameAr}` },
    );
  };
  /** "Fix it" from a lesson: close the replay and open the editor on the weak spot. */
  const fixIt = (cell: Cell) => {
    closeSheet();
    if (!editing) startEdit();
    setFixFocus(cell);
  };
  if (!kingdom) return null;
  const selectedFort =
    selected && !editing ? forts.find((f) => f.col === selected.col && f.row === selected.row) : undefined;
  const capitalName =
    kingdom.regions.find((region) => region.id === kingdom.capitalRegionId)?.name ?? kingdom.name;
  const order = kingdom.fort.order;

  const townActions = {
    onBuild: (type: string) => {
      if (capital) void run(() => api.build(kingdom.id, capital.id, type), false);
    },
    onRepair: (type: string) => {
      if (capital) void run(() => api.repair(kingdom.id, { kind: 'building', type }), false);
    },
    onPlaceConfirm: () => {
      const p = placing;
      if (!capital || !p) return;
      setPlacing(null);
      void run(() => api.build(kingdom.id, capital.id, p.type, { col: p.col, row: p.row }), false);
    },
    onPlaceCancel: () => setPlacing(null),
    onTrain: (type: string) => {
      const unit = UNIT_IDS.find(
        (u) => UNITS[u].trainedAt === type && UNITS[u].milestone <= ACTIVE_MILESTONE,
      );
      if (unit) void run(() => api.train(kingdom.id, unit, 5), false);
    },
    onGarrison: () => {
      setSelected(null);
      setSheet({ kind: 'garrison' });
    },
    onDesign: () => {
      setSelected(null);
      startEdit();
    },
    onPeople: () => {
      setSelected(null);
      setSheet({ kind: 'people' });
    },
  };

  const submit = async () => {
    await run(() => api.fortify(kingdom.id, edit), false);
  };
  const affordable = plan.ok && !shortfall(resources, plan.cost).length;

  const dock: Block[] =
    capital && !editing
      ? [
          {
            k: 'text',
            text: defenceText(
              defenceEstimate({
                terrain: capital.terrain,
                troops: Object.values(stationed).reduce((sum, n) => sum + (n ?? 0), 0),
                pieces: kingdom.fort.pieces,
              }),
            ),
          },
        ]
      : [];
  if (selectedFort && !editing)
    dock.push({
      k: 'text',
      text: `${FORTS[selectedFort.kind].nameAr} · ${
        selectedFort.state === 'pending'
          ? 'تحت الإنشاء'
          : `الحالة ${Math.round(fortHealth(selectedFort.kind, selectedFort.hp) * 100)}%`
      }`,
    });
  if (visualDemo) {
    dock.push({
      k: 'text',
      text: `${kingdom.fort.pieces.length} قطعة تحصين · ${data.guards.wall + data.guards.gate} من الحامية`,
    });
  } else if (!editing) {
    if (order) {
      dock.push(
        {
          k: 'text',
          text: `🛠️ بيتبني ${order.place.length} قطعة — باقي ${formatDuration(Math.max(0, order.completesAt - now))}`,
        },
        {
          k: 'bar',
          fill: Math.round(constructionProgress(order.startedAt, order.completesAt, now) * 50) / 50,
        },
        {
          k: 'button',
          label: 'الغي',
          color: 'red',
          disabled: busy,
          onTap: () => void run(() => api.cancelFort(kingdom.id)),
        },
      );
    } else {
      dock.push(
        { k: 'text', text: `${kingdom.fort.pieces.length} قطعة تحصين` },
        {
          k: 'buttons',
          items: [
            { label: 'صمّم الدفاع', onTap: startEdit },
            { label: 'الحامية', color: 'red', onTap: () => setSheet({ kind: 'garrison' }) },
            { label: 'معركة تجريبية', color: 'grey', onTap: () => fight(attack, false) },
          ],
        },
      );
    }
  } else {
    dock.push(
      {
        k: 'chips',
        items: [
          ...FORT_KINDS.map((k) => ({ label: FORTS[k].nameAr, on: tool === k, onTap: () => setTool(k) })),
          { label: 'امسح', on: tool === 'erase', onTap: () => setTool('erase') },
        ],
      },
      {
        k: 'chips',
        items: [
          ...STARTER_LAYOUTS.map((l) => ({
            label: l.nameAr,
            onTap: () => setDraft(new Map(l.pieces.map((p) => [cellKey(p.col, p.row), p]))),
          })),
          { label: 'فضّي الكل', onTap: () => setDraft(new Map()) },
        ],
      },
      {
        k: 'text',
        size: 14,
        tone: 'muted',
        text: 'ميدان التجربة: اختار جيش وجرّب تعديلك قبل ما تبني (مجاناً).',
      },
      {
        k: 'chips',
        items: PRACTICE_ATTACKS.map((a) => ({
          label: a.nameAr,
          on: attack.id === a.id,
          onTap: () => setAttack(a),
        })),
      },
      { k: 'text', size: 14, tone: 'muted', text: attack.blurb },
      {
        k: 'text',
        size: 15,
        text: !changed
          ? 'اضغط على المربعات عشان تحط قطعة.'
          : plan.ok
            ? `${edit.place.length} جديد، ${edit.remove.length} هدم — ${costText(plan.cost)} — ${formatDuration(plan.seconds * 1000)}`
            : ERROR_MESSAGES[plan.error],
      },
      {
        k: 'buttons',
        items: [
          {
            label: 'ابني',
            disabled: busy || !changed || !plan.ok || !affordable,
            onTap: () => void submit(),
          },
          {
            label: 'إلغاء',
            color: 'red',
            onTap: () => {
              setEditing(false);
              setFixFocus(null);
            },
          },
          { label: 'جرّب التعديل', color: 'red', onTap: () => fight(attack, true) },
        ],
      },
    );
    if (plan.ok && changed && !affordable) dock.push({ k: 'text', tone: 'bad', text: 'الموارد مش كفاية.' });
  }

  // The everyday bar: one short line and three buttons, so the map stays visible (the full dock is for editing).
  const defenceLine = capital
    ? defenceText(
        defenceEstimate({
          terrain: capital.terrain,
          troops: Object.values(stationed).reduce((sum, n) => sum + (n ?? 0), 0),
          pieces: kingdom.fort.pieces,
        }),
      )
    : '';
  /** A damaged wall, gate or tower keeps its damage until repaired (M5 step 8). */
  const fortRepair: Block[] = (() => {
    if (!selectedFort || selectedFort.state !== 'built' || selectedFort.hp === undefined) return [];
    const max = FORTS[selectedFort.kind].hp;
    if (selectedFort.hp >= max) return [];
    const q = fortRepairQuote(selectedFort.hp, max, !!kingdom.bonuses?.catchUp);
    const short = shortfall(resources, q.cost);
    const piece = kingdom.fort.pieces.find((p) => p.col === selectedFort.col && p.row === selectedFort.row);
    const repairing = !!piece?.repairUntil;
    return [
      {
        k: 'button',
        label: repairing
          ? `بيتصلّح · ${formatDuration((piece.repairUntil ?? now) - now)}`
          : `صلّح · ${costText(q.cost)} · ${formatDuration(q.hours * MS_PER_HOUR)}`,
        color: 'red',
        disabled: busy || repairing || short.length > 0 || !piece,
        onTap: () =>
          void run(
            () => api.repair(kingdom.id, { kind: 'fort', col: selectedFort.col, row: selectedFort.row }),
            false,
          ),
      },
      ...(short.length > 0
        ? [
            {
              k: 'text' as const,
              size: 13,
              tone: 'bad' as const,
              text: `ناقص ${short.map(resName).join('، ')}`,
            },
          ]
        : []),
    ];
  })();
  const compact: Block[] = [
    {
      k: 'card',
      children: [
        ...(selectedFort
          ? [
              {
                k: 'text' as const,
                size: 14,
                text: `${FORTS[selectedFort.kind].nameAr} · ${
                  selectedFort.state === 'pending'
                    ? 'تحت الإنشاء'
                    : `الحالة ${Math.round(fortHealth(selectedFort.kind, selectedFort.hp) * 100)}%`
                }`,
              },
            ]
          : [{ k: 'text' as const, size: 13, tone: 'muted' as const, text: defenceLine }]),
        ...fortRepair,
        ...(order && !visualDemo
          ? [
              {
                k: 'text' as const,
                size: 14,
                text: `🛠️ بيتبني ${order.place.length} قطعة — باقي ${formatDuration(Math.max(0, order.completesAt - now))}`,
              },
              {
                k: 'button' as const,
                label: 'الغي',
                color: 'red' as const,
                disabled: busy,
                onTap: () => void run(() => api.cancelFort(kingdom.id)),
              },
            ]
          : [
              {
                k: 'buttons' as const,
                items: [
                  { label: 'الشعب', onTap: () => setSheet({ kind: 'people' }) },
                  { label: 'الحامية', color: 'red' as const, onTap: () => setSheet({ kind: 'garrison' }) },
                  { label: 'صمّم الدفاع', color: 'red' as const, onTap: startEdit },
                ],
              },
            ]),
      ],
    },
  ];
  const peopleSheet: Block[] = peopleBlocks({
    people: kingdom.people,
    population: kingdom.population,
    populationCap: kingdom.populationCap,
    now,
    busy,
    stock: resources,
    act: {
      setTax: (tax) => void run(() => api.setPopularity(kingdom.id, { tax }), false),
      setRation: (ration) => void run(() => api.setPopularity(kingdom.id, { ration }), false),
      festival: (kind) => void run(() => api.holdFestival(kingdom.id, kind), false),
    },
  });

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
          onClose={closeSheet}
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
        moment={moment}
      />
      <PanelCanvas
        mode="float"
        className="map-note-host"
        label={capitalName}
        model={{
          blocks: [
            {
              k: 'row',
              title: capitalName,
              subtitle: `الشعب ${MOOD_WORDS[kingdom.people.mood]}`,
              value: `${formatNum(kingdom.people.popularity)}%`,
              onTap: () => setSheet({ kind: 'people' }),
            },
          ],
        }}
      />
      <PanelCanvas
        mode="float"
        className="map-tools-host"
        label="تحريك العاصمة"
        model={{
          blocks: [
            {
              k: 'tools',
              items: [
                { glyph: 'fit' as const, onTap: () => handle.current?.zoomBy(0) },
                ...(onOpenMap ? [{ glyph: 'map' as const, onTap: onOpenMap }] : []),
              ],
            },
          ],
        }}
      />
      {sheet?.kind === 'people' && !editing ? (
        <PanelCanvas
          key="people"
          mode="sheet"
          label="الشعب"
          model={{ title: 'الشعب', blocks: peopleSheet, onClose: closeSheet }}
        />
      ) : garrisonOpen && !editing && !visualDemo ? (
        <GarrisonSheet
          stationed={
            kingdom.armies.find((a) => a.status === 'stationed' && a.regionId === kingdom.capitalRegionId)
              ?.units ?? {}
          }
          pieces={kingdom.fort.pieces}
          saved={kingdom.garrison}
          busy={busy}
          onClose={closeSheet}
          onSave={(orders) =>
            void run(() =>
              api.setGarrison(kingdom.id, {
                wall: orders.wall,
                gate: orders.gate,
                rule: orders.rule,
                ...(orders.posts?.length ? { posts: [...orders.posts] } : {}),
                ...(orders.reserveAt ? { reserveAt: orders.reserveAt } : {}),
              }),
            ).then(closeSheet)
          }
        />
      ) : editing ? (
        <PanelCanvas
          key="dock"
          mode="sheet"
          label={capitalName}
          model={{ title: capitalName, blocks: dock }}
        />
      ) : (
        <PanelCanvas
          key="bar"
          mode="float"
          className="map-dock-host"
          label={capitalName}
          model={{ blocks: compact }}
        />
      )}
    </div>
  );
}
