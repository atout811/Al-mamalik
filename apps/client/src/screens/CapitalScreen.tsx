import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  recruitHeadroom,
  ACTIVE_MILESTONE,
  buildCity,
  buildingSize,
  capitalProductionRates,
  checkSpot,
  CITY,
  currentAmount,
  describePlacement,
  enclosedCells,
  isEnclosed,
  keyOf,
  planBuild,
  planDemolish,
  planMove,
  planRoadEdit,
  planTraining,
  RESOURCE_IDS,
  UNIT_IDS,
  UNITS,
  shortfall,
  damageFactor,
  fortRepairQuote,
  repairQuote,
  suggestSpot,
  wallCells,
  type ResourceAmounts,
  type BuildingId,
  cellKey,
  BUILDINGS,
  defenceEstimate,
  diffLayout,
  FORT_KINDS,
  FORTS,
  MS_PER_HOUR,
  planFortEdit,
  rectCells,
  RESOURCES,
  STARTER_LAYOUTS,
  type FortKind,
  type Cell,
  type FortPiece,
  type ResourceId,
  type Spot,
} from '@mamalik/shared';
import { api } from '../api.ts';
import {
  CapitalGrid,
  type CapitalCell,
  type CapitalGridHandle,
  type FortDraw,
  type OverlayData,
  type PlotPlan,
  type TownActions,
  type TownData,
} from '../kingdom/CapitalGrid.tsx';
import type { CardAction, CardHud, GhostHud, HudState, ToolHud } from '../kingdom/CityHud.ts';
import {
  BLURBS,
  COACH_LINES,
  coachDone,
  coachStep,
  markCoachDone,
  trayCards,
  type TrayCard,
} from '../kingdom/cityBuilder.ts';
import { GarrisonSheet } from '../kingdom/GarrisonPanel.tsx';
import { MOOD_WORDS, peopleBlocks } from '../kingdom/peoplePanel.ts';
import { capitalPlots, constructionProgress, fortHealth } from '../kingdom/layout.ts';
import { capitalPreview } from '../kingdom/capitalPreview.ts';
import { atlasChrome } from '../ui/sceneArt.ts';
import { play } from '../ui/sound.ts';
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
  | { kind: 'people' | 'garrison' }
  | { kind: 'build'; type: BuildingId }
  | { kind: 'demolish'; type: string; refund: string }
  | { kind: 'replay'; log: ReplayLog; before?: ReplayLog; title: string };

interface Placing {
  type: string;
  col: number;
  row: number;
  /** Set while an existing building is being moved: where it stands now. */
  moveFrom?: Spot;
}

const resName = (id: string) => RESOURCES.find((r) => r.id === id)?.nameAr ?? 'مورد';
const costText = (cost: Partial<Record<ResourceId, number>>) =>
  Object.entries(cost)
    .filter(([, n]) => (n ?? 0) > 0)
    .map(([r, n]) => `${n} ${resName(r)}`)
    .join(' + ') || 'مجاناً';
const NO_CELLS: ReadonlySet<string> = new Set();

/** Playable capital: build mode, move, roads, drawn walls and the defence designer on the same grid. */
export function CapitalScreen({
  state,
  onOpenMap,
  onDrawn,
  moment,
  sheet,
  setSheet,
  closeSheet,
  active = true,
}: {
  state: KingdomState;
  onOpenMap?: () => void;
  onDrawn?: () => void;
  moment: Extract<MapMoment, { kind: 'build' }> | null;
  sheet: CapitalSheet | null;
  setSheet: (sheet: CapitalSheet) => void;
  closeSheet: () => void;
  /** False while another screen is in front (the scene stays in memory but stops drawing). */
  active?: boolean;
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
  // ---- build mode (M6 batch B)
  const [trayOpen, setTrayOpen] = useState(false);
  const [placing, setPlacing] = useState<Placing | null>(null);
  const [drawing, setDrawing] = useState<{ kind: 'road' | 'wall'; erase: boolean } | null>(null);
  const [roadAdd, setRoadAdd] = useState<Map<string, Spot>>(new Map());
  const [roadCut, setRoadCut] = useState<Set<string>>(new Set());
  const [wallAdd, setWallAdd] = useState<Map<string, FortPiece>>(new Map());
  const [wallCut, setWallCut] = useState<Set<string>>(new Set());
  const [defenceOpen, setDefenceOpen] = useState(false);
  /** The order the player just confirmed, shown at once while the server call runs. */
  const [pending, setPending] = useState<{
    type: string;
    col: number;
    row: number;
    startedAt: number;
    completesAt: number;
  } | null>(null);
  const [moved, setMoved] = useState<{ type: string; col: number; row: number } | null>(null);
  const [coachOn, setCoachOn] = useState(() => !coachDone());

  const siteSeed = kingdom?.id ?? '';
  const capital = kingdom?.regions.find((region) => region.id === kingdom.capitalRegionId);
  const capitalId = kingdom?.capitalRegionId ?? null;
  const serverQueue = kingdom?.queue;
  // The pending order drops out as soon as the server's own queue (or the finished building) shows it.
  const serverHas =
    !!pending &&
    (serverQueue?.some((q) => q.regionId === capitalId && q.type === pending.type) ||
      kingdom?.buildings.some((b) => b.regionId === capitalId && b.type === pending.type && b.level > 0));
  useEffect(() => {
    if (serverHas) setPending(null);
  }, [serverHas]);
  const movedDone =
    !!moved &&
    !!kingdom?.buildings.some(
      (b) => b.regionId === capitalId && b.type === moved.type && b.col === moved.col && b.row === moved.row,
    );
  useEffect(() => {
    if (movedDone) setMoved(null);
  }, [movedDone]);

  const queue = useMemo(() => {
    const base = serverQueue ?? [];
    if (!pending || !capitalId || serverHas) return base;
    return [
      ...base,
      {
        id: 'pending',
        regionId: capitalId,
        type: pending.type,
        targetLevel: 1,
        status: 'in_progress' as const,
        position: null,
        startedAt: pending.startedAt,
        completesAt: pending.completesAt,
        col: pending.col,
        row: pending.row,
      },
    ];
  }, [serverQueue, pending, capitalId, serverHas]);
  const buildings = useMemo(
    () =>
      (kingdom?.buildings ?? []).map((b) =>
        moved && !movedDone && b.regionId === capitalId && b.type === moved.type
          ? { ...b, col: moved.col, row: moved.row }
          : b,
      ),
    [kingdom, moved, movedDone, capitalId],
  );
  const plots = useMemo(
    () => capitalPlots(buildings, capitalId, queue, siteSeed),
    [buildings, capitalId, queue, siteSeed],
  );
  const capitalBuildings = useMemo(
    () => buildings.filter((b) => b.regionId === capitalId),
    [buildings, capitalId],
  );
  const built = kingdom?.fort.pieces;
  const roads = kingdom?.roads;
  const city = useMemo(() => ({ roads: roads ?? [], walls: built ?? [] }), [roads, built]);
  const layout = useMemo(
    () =>
      buildCity(
        siteSeed,
        capitalBuildings,
        queue.filter((q) => q.regionId === capitalId),
        city,
      ),
    [siteSeed, capitalBuildings, queue, capitalId, city],
  );
  const deposits = layout.deposits;
  const rates = useMemo(
    () => capitalProductionRates(siteSeed, capitalBuildings, city),
    [siteSeed, capitalBuildings, city],
  );
  const buildingPlans = useMemo(() => {
    const plans = new Map<string, ReturnType<typeof planBuild>>();
    if (!kingdom || !capital) return plans;
    const types = new Set(plots.map((p) => p.type));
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
  /** Resources tick every second; things that only change when what you can afford changes use this. */
  const tick = Math.floor(now / 5000);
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
  /** Ground a wall may not use: every building (where it stands now) and every road. */
  const blockedCells = useMemo(() => {
    const out = new Set<string>(layout.roads);
    for (const r of layout.rects.values()) for (const k of rectCells(r)) out.add(k);
    return out;
  }, [layout]);

  const startEdit = () => {
    setDraft(new Map(current.map((p) => [cellKey(p.col, p.row), p])));
    setEditing(true);
    setTrayOpen(false);
    setDefenceOpen(false);
  };
  // Leave the editor if a batch started somewhere else.
  const ordering = kingdom?.fort.order != null;
  useEffect(() => {
    if (ordering) setEditing(false);
  }, [ordering]);

  const edit = useMemo(() => diffLayout(current, [...draft.values()]), [current, draft]);
  const plan = useMemo(
    () => planFortEdit({ current, edit, castleLevel, blocked: blockedCells }),
    [current, edit, castleLevel, blockedCells],
  );
  const changed = edit.place.length + edit.remove.length > 0;

  const tap = (col: number, row: number) => {
    if (!editing) {
      // Taps pick a building (or a wall piece); bare ground is handled by the scene and only closes cards.
      const plot = plots.find(
        (p) => col >= p.col && col < p.col + p.size && row >= p.row && row < p.row + p.size,
      );
      const fort = kingdom?.fort.pieces.some((p) => p.col === col && p.row === row);
      setSelected(plot && (plot.level > 0 || plot.order) ? { col, row } : fort ? { col, row } : null);
      return;
    }
    setSelected({ col, row });
    const key = cellKey(col, row);
    if (blockedCells.has(key)) return;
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
      .map((b) => [b.type, b.damage, !!b.repairUntil && b.repairUntil > tick * 5000]),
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

  /** Buildings (built or ordered) that stand outside the drawn walls. */
  const outside = useMemo(
    () =>
      new Set(
        plots
          .filter(
            (p) =>
              (p.level > 0 || p.order) &&
              !isEnclosed(layout.rects.get(p.type) ?? (p as never), layout.enclosed),
          )
          .map((p) => p.type),
      ),
    [plots, layout],
  );
  const routes = useMemo(() => Object.fromEntries(rates.map((r) => [r.type, r.factors.route])), [rates]);
  const percents = useMemo(
    () =>
      Object.fromEntries(
        rates.map((r) => [r.type, Math.round(r.factors.percent * damageFactor(damage[r.type]?.level ?? 0))]),
      ),
    [rates, damage],
  );

  const mood = kingdom?.people.mood;
  const folk = kingdom?.population ?? 0;
  const festivalOn = !!kingdom?.people.festival;
  const peopleDraw = useMemo(
    () => (mood ? { mood, population: folk, festival: festivalOn } : null),
    [mood, folk, festivalOn],
  );
  const garrisonCounts = useMemo(
    () => ({
      wall: Object.values(kingdom?.garrison.wall ?? {}).reduce((sum, n) => sum + (n ?? 0), 0),
      gate: Object.values(kingdom?.garrison.gate ?? {}).reduce((sum, n) => sum + (n ?? 0), 0),
    }),
    [kingdom],
  );

  // ------------------------------------------------------------------ the ghost
  const placingReport = useMemo(
    () => (placing ? describePlacement(placing.type, placing, layout) : null),
    [placing, layout],
  );
  /** Cells inside at least one legal footprint of the ghost's building: they glow green, the rest red. */
  const legal = useMemo(() => {
    if (!placing) return null;
    const size = buildingSize(placing.type) ?? 1;
    const out = new Set<string>();
    for (let row = 0; row + size <= 20; row++) {
      for (let col = 0; col + size <= 20; col++) {
        if (!checkSpot(placing.type, { col, row }, layout).ok) continue;
        for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) out.add(keyOf(col + c, row + r));
      }
    }
    return out;
    // the legal ground only depends on which building is placed and on the city, not on where the ghost is
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing?.type, layout]);

  const placingPlan = placing ? buildingPlans.get(placing.type) : undefined;
  const newPlan = useMemo(() => {
    if (!placing || placing.moveFrom || !kingdom || !capital) return null;
    return planBuild({
      type: placing.type,
      region: { ...capital, isCapital: true },
      buildings: kingdom.buildings,
      queue: kingdom.queue,
      timeFactor: kingdom.bonuses?.buildTimeFactor ?? 1,
    });
  }, [placing, kingdom, capital]);
  void placingPlan;

  const ghostHud = useMemo<GhostHud | null>(() => {
    if (!placing || !placingReport) return null;
    const name = BUILDINGS[placing.type as 'castle']?.nameAr ?? placing.type;
    const moving = !!placing.moveFrom;
    const cost: Partial<Record<ResourceId, number>> = moving
      ? CITY.move.cost
      : newPlan?.ok
        ? newPlan.cost
        : {};
    const lack = shortfall(resources, cost);
    const time = !moving && newPlan?.ok ? ` · ${formatDuration(newPlan.seconds * 1000)}` : '';
    const planError = !moving && newPlan && !newPlan.ok ? ERROR_MESSAGES[newPlan.error] : null;
    return {
      title: moving ? `نقل ${name}` : name,
      ok: placingReport.ok,
      percent: placingReport.percent,
      chips: placingReport.chips,
      error: placingReport.error ? ERROR_MESSAGES[placingReport.error] : planError,
      line: `${moving ? 'تكلفة النقل: ' : ''}${costText(cost)}${time}${lack.length ? ` · ناقص ${lack.map(resName).join('، ')}` : ''}`,
      canAct: placingReport.ok && !planError && seasonActive && lack.length === 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placing, placingReport, newPlan, seasonActive, tick]);

  // ------------------------------------------------------------------ road and wall tools
  const draftRoads = useMemo(() => {
    const out = new Map<string, Spot>();
    for (const r of kingdom?.roads ?? []) out.set(keyOf(r.col, r.row), r);
    for (const k of roadCut) out.delete(k);
    for (const [k, c] of roadAdd) out.set(k, c);
    return [...out.values()];
  }, [kingdom, roadAdd, roadCut]);
  const roadPlan = useMemo(
    () =>
      drawing?.kind === 'road'
        ? planRoadEdit({
            layout,
            current: kingdom?.roads ?? [],
            add: [...roadAdd.values()],
            remove: [...roadCut].map((k) => {
              const [col, row] = k.split(',').map(Number) as [number, number];
              return { col, row };
            }),
          })
        : null,
    [drawing, layout, kingdom, roadAdd, roadCut],
  );
  const roadGain = useMemo(() => {
    if (drawing?.kind !== 'road') return '';
    const after = capitalProductionRates(siteSeed, capitalBuildings, {
      roads: draftRoads,
      walls: city.walls,
    });
    const lines: string[] = [];
    for (const a of after) {
      const was = rates.find((r) => r.type === a.type)?.factors.percent;
      if (was !== undefined && a.factors.percent !== was)
        lines.push(`${BUILDINGS[a.type].nameAr} ${was}% ← ${a.factors.percent}%`);
    }
    return lines.length
      ? lines.slice(0, 3).join(' · ')
      : 'وصّل طريق من مبنى لمخزنه (المخزن للخشب والحجر والحديد، الصومعة للأكل) وإنتاجه يزيد.';
  }, [drawing, siteSeed, capitalBuildings, draftRoads, city.walls, rates]);

  const wallEdit = useMemo(
    () => ({
      place: [...wallAdd.values()],
      remove: [...wallCut].map((k) => {
        const [col, row] = k.split(',').map(Number) as [number, number];
        return { col, row };
      }),
    }),
    [wallAdd, wallCut],
  );
  const wallPlan = useMemo(
    () =>
      drawing?.kind === 'wall' && (wallEdit.place.length || wallEdit.remove.length)
        ? planFortEdit({ current, edit: wallEdit, castleLevel, blocked: blockedCells })
        : null,
    [drawing, wallEdit, current, castleLevel, blockedCells],
  );
  /** The area the walls would enclose once the drawn pieces stand (the preview of "inside"). */
  const wallPreview = useMemo(() => {
    if (drawing?.kind !== 'wall') return null;
    const pieces = new Map(current.map((p) => [keyOf(p.col, p.row), p]));
    for (const k of wallCut) pieces.delete(k);
    for (const [k, p] of wallAdd) pieces.set(k, p);
    return enclosedCells(wallCells([...pieces.values()]));
  }, [drawing, current, wallAdd, wallCut]);
  const wallInfo = useMemo(() => {
    if (drawing?.kind !== 'wall' || !wallPreview) return '';
    const inside = [...layout.rects]
      .filter(([type]) => layout.builtTypes.has(type) || queue.some((q) => q.type === type))
      .filter(([, r]) => isEnclosed(r, wallPreview))
      .map(([type]) => BUILDINGS[type as 'castle']?.nameAr ?? type);
    if (wallPreview.size === 0)
      return 'ارسم سور مقفول من كل ناحية. الركن الواحد يكفي، بس الفتحة بتوسّع كل حاجة.';
    return inside.length
      ? `هيبقى جوه السور: ${inside.slice(0, 4).join('، ')}${inside.length > 4 ? '…' : ''}`
      : 'السور مقفول بس مفيش مباني جواه.';
  }, [drawing, wallPreview, layout, queue]);

  const strokeCells = useCallback(
    (cells: Spot[]) => {
      if (!drawing) return;
      if (drawing.kind === 'road') {
        const have = new Set((kingdom?.roads ?? []).map((r) => keyOf(r.col, r.row)));
        setRoadAdd((prev) => {
          const next = new Map(prev);
          for (const c of cells) {
            const k = keyOf(c.col, c.row);
            if (drawing.erase) next.delete(k);
            else if (!have.has(k) && planRoadEdit({ layout, current: [], add: [c], remove: [] }).ok)
              next.set(k, c);
          }
          return next;
        });
        setRoadCut((prev) => {
          const next = new Set(prev);
          for (const c of cells) {
            const k = keyOf(c.col, c.row);
            if (drawing.erase && have.has(k)) next.add(k);
            else if (!drawing.erase) next.delete(k);
          }
          return next;
        });
        return;
      }
      const have = new Map(current.map((p) => [keyOf(p.col, p.row), p]));
      setWallAdd((prev) => {
        const next = new Map(prev);
        for (const c of cells) {
          const k = keyOf(c.col, c.row);
          if (drawing.erase) next.delete(k);
          else if (!have.has(k) && !blockedCells.has(k))
            next.set(k, { kind: 'wall_wood', col: c.col, row: c.row });
        }
        return next;
      });
      setWallCut((prev) => {
        const next = new Set(prev);
        for (const c of cells) {
          const k = keyOf(c.col, c.row);
          if (
            drawing.erase &&
            have.has(k) &&
            ['wall_wood', 'wall_stone', 'gate', 'tower'].includes(have.get(k)?.kind ?? '')
          )
            next.add(k);
          else if (!drawing.erase) next.delete(k);
        }
        return next;
      });
    },
    [drawing, kingdom, layout, current, blockedCells],
  );

  const toolHud = useMemo<ToolHud | null>(() => {
    if (!drawing) return null;
    if (drawing.kind === 'road') {
      const tiles = roadPlan?.ok ? roadPlan.added.length : roadAdd.size;
      const stone = (CITY.roads.costPerTile.stone ?? 0) * tiles;
      const cutting = roadCut.size;
      const lack = roadPlan?.ok ? shortfall(resources, roadPlan.cost) : [];
      return {
        title: drawing.erase ? 'امسح طريق: اسحب على الخانات' : 'ارسم طريق: اسحب بإصبعك على الأرض',
        erase: drawing.erase,
        info: roadGain,
        line:
          !tiles && !cutting
            ? 'لسه ما رسمتش حاجة'
            : `${tiles} خانة · ${stone} حجر${cutting ? ` · مسح ${cutting}` : ''}${lack.length ? ` · ناقص ${lack.map(resName).join('، ')}` : ''}`,
        canAct: !!roadPlan?.ok && seasonActive && lack.length === 0,
      };
    }
    const lack = wallPlan?.ok ? shortfall(resources, wallPlan.cost) : [];
    return {
      title: drawing.erase ? 'امسح سور: اسحب على القطع' : 'ارسم سور: اسحب بإصبعك على الأرض',
      erase: drawing.erase,
      info: wallInfo,
      line: wallPlan?.ok
        ? `${wallEdit.place.length} قطعة · ${costText(wallPlan.cost)} · ${formatDuration(wallPlan.seconds * 1000)}${lack.length ? ` · ناقص ${lack.map(resName).join('، ')}` : ''}`
        : wallPlan && !wallPlan.ok
          ? ERROR_MESSAGES[wallPlan.error]
          : 'لسه ما رسمتش حاجة',
      canAct: !!wallPlan?.ok && seasonActive && lack.length === 0 && !kingdom?.fort.order,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    drawing,
    roadPlan,
    roadAdd,
    roadCut,
    roadGain,
    wallPlan,
    wallEdit,
    wallInfo,
    seasonActive,
    kingdom,
    tick,
  ]);

  // ------------------------------------------------------------------ the tray
  const cards = useMemo<readonly TrayCard[]>(() => {
    if (!kingdom || !capital) return [];
    return trayCards({
      capital: { id: capital.id, terrain: capital.terrain, hasIron: capital.hasIron },
      buildings: kingdom.buildings,
      queue: kingdom.queue,
      resources,
      seasonActive,
      timeFactor: kingdom.bonuses?.buildTimeFactor ?? 1,
      wallsAllowed: castleLevel >= 1,
    });
    // resources tick every second; the cards only need to change when what you can afford changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kingdom, capital, seasonActive, castleLevel, tick]);

  const resetTools = () => {
    setDrawing(null);
    setRoadAdd(new Map());
    setRoadCut(new Set());
    setWallAdd(new Map());
    setWallCut(new Set());
  };

  const startPlacing = (type: string, moveFrom?: Spot) => {
    const spot = moveFrom ?? suggestSpot(type, layout);
    if (!spot) {
      handle.current?.toast('مفيش مكان فاضي للمبنى ده', 'bad');
      return false;
    }
    setPlacing({ type, col: spot.col, row: spot.row, ...(moveFrom ? { moveFrom } : {}) });
    setTrayOpen(false);
    setSelected(null);
    return true;
  };

  useEffect(() => {
    if (sheet?.kind !== 'build' || !capital || !active) return;
    startPlacing(sheet.type);
    closeSheet();
    // A guidance shortcut is a single request. Camera and stock updates do not restart a placement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, capital?.id, active]);

  // ------------------------------------------------------------------ actions
  const confirmPlacing = () => {
    const p = placing;
    if (!p || !kingdom || !capital || !ghostHud) return;
    if (!ghostHud.canAct) {
      handle.current?.toast(
        ghostHud.error ?? (ghostHud.line.includes('ناقص') ? 'الموارد مش كفاية' : 'مينفعش هنا'),
        'bad',
      );
      play('error');
      return;
    }
    const name = BUILDINGS[p.type as 'castle']?.nameAr ?? p.type;
    if (p.moveFrom) {
      // The building jumps to its new spot at once; the server call follows.
      setMoved({ type: p.type, col: p.col, row: p.row });
      setPlacing(null);
      play('buildStart');
      handle.current?.toast(`اتنقل ${name}`);
      void run(() => api.moveBuilding(kingdom.id, p.type, { col: p.col, row: p.row }), false).then((ok) => {
        if (ok) return;
        setMoved(null);
        setPlacing(p);
      });
      return;
    }
    const seconds = newPlan?.ok ? newPlan.seconds : 60;
    setPending({ type: p.type, col: p.col, row: p.row, startedAt: now, completesAt: now + seconds * 1000 });
    setPlacing(null);
    markCoachDone();
    setCoachOn(false);
    play('buildStart');
    handle.current?.toast(`بدأ بناء ${name} · ${formatDuration(seconds * 1000)}`);
    void run(() => api.build(kingdom.id, capital.id, p.type, { col: p.col, row: p.row }), false).then(
      (ok) => {
        if (ok) return;
        // Refused: the ghost comes back so the player can try another spot.
        setPending(null);
        setPlacing(p);
      },
    );
  };

  const confirmTool = () => {
    if (!drawing || !kingdom || !toolHud?.canAct) {
      if (drawing && toolHud) handle.current?.toast(toolHud.line, 'bad');
      return;
    }
    play('buildStart');
    if (drawing.kind === 'road') {
      const add = [...roadAdd.values()];
      const remove = [...roadCut].map((k) => {
        const [col, row] = k.split(',').map(Number) as [number, number];
        return { col, row };
      });
      handle.current?.toast(add.length ? `اتفرد طريق · ${add.length} خانة` : 'اتمسح الطريق');
      void run(() => api.setRoads(kingdom.id, { add, remove }), false).then(() => resetTools());
      return;
    }
    handle.current?.toast(`بدأ بناء السور · ${wallPlan?.ok ? formatDuration(wallPlan.seconds * 1000) : ''}`);
    void run(() => api.fortify(kingdom.id, wallEdit), false).then(() => resetTools());
  };

  const upgradeOrRepair = (type: string) => {
    if (!capital || !kingdom) return;
    play('buildStart');
    void run(() => api.build(kingdom.id, capital.id, type), false);
  };

  const submit = async () => {
    if (!kingdom) return;
    await run(() => api.fortify(kingdom.id, edit), false);
  };
  const affordable = plan.ok && !shortfall(resources, plan.cost).length;

  // The building card for the selected plot.
  const selectedPlot =
    selected && !editing
      ? plots.find(
          (p) =>
            selected.col >= p.col &&
            selected.col < p.col + p.size &&
            selected.row >= p.row &&
            selected.row < p.row + p.size &&
            (p.level > 0 || p.order),
        )
      : undefined;
  const cardHud = useMemo<CardHud | null>(() => {
    if (!selectedPlot || !kingdom || !capital) return null;
    const type = selectedPlot.type;
    const def = BUILDINGS[type as 'castle'];
    const pl = plans[type];
    const rect = layout.rects.get(type);
    const report = rect && selectedPlot.level > 0 ? describePlacement(type, rect, layout) : null;
    const chips = report ? [...report.chips] : [];
    const pct = percents[type];
    if (pct !== undefined && selectedPlot.level > 0)
      chips.unshift({ id: 'deposit', tone: pct >= 100 ? 'good' : 'info', textAr: `إنتاج ${pct}%` });
    const busyNow = selectedPlot.order?.status === 'in_progress' || selectedPlot.order?.status === 'queued';
    const hurt = pl?.repair;
    const actions: CardAction[] = [];
    if (!busyNow && !hurt && pl) {
      actions.push({
        label: selectedPlot.level ? 'ارفع المستوى' : 'ابني',
        sub: pl.note ?? `${pl.cost} · ${pl.time}`,
        on: pl.canAct && !busy,
        primary: true,
        run: () => upgradeOrRepair(type),
      });
    }
    if (hurt && !hurt.busy) {
      actions.push({
        label: 'صلّح',
        sub: hurt.note ?? `${hurt.cost} · ${hurt.time}`,
        on: hurt.canAct && !busy,
        primary: true,
        run: () => void run(() => api.repair(kingdom.id, { kind: 'building', type }), false),
      });
    }
    const movable =
      !(CITY.move.fixed as readonly string[]).includes(type) && selectedPlot.level > 0 && !busyNow;
    if (movable && rect) {
      actions.push({
        label: 'انقل',
        sub: costText(CITY.move.cost),
        on: seasonActive && !busy,
        run: () => startPlacing(type, { col: rect.col, row: rect.row }),
      });
    }
    if (pl?.train) {
      const train = pl.train;
      actions.push({
        label: `درّب ${train.label}`,
        sub: train.note ?? train.cost,
        on: train.canAct && !busy,
        run: () => {
          const unit = UNIT_IDS.find(
            (u) => UNITS[u].trainedAt === type && UNITS[u].milestone <= ACTIVE_MILESTONE,
          );
          if (unit) void run(() => api.train(kingdom.id, unit, 5), false);
        },
      });
    }
    if (selectedPlot.level > 0 && type !== 'castle') {
      const doingWork = busyNow || !!hurt?.busy || kingdom.training.some((t) => t.buildingType === type);
      const demolition = planDemolish({
        type,
        buildings: kingdom.buildings.filter((b) => b.regionId === capital.id),
        busyTypes: new Set(doingWork ? [type] : []),
      });
      actions.push({
        label: 'اهدم',
        ...(demolition.ok ? {} : { sub: ERROR_MESSAGES[demolition.error] }),
        on: demolition.ok && seasonActive && !busy,
        run: () => {
          if (demolition.ok && seasonActive && !busy)
            setSheet({ kind: 'demolish', type, refund: costText(demolition.refund) });
        },
      });
    }
    return {
      title: `${def.nameAr}${selectedPlot.level ? ` · مستوى ${selectedPlot.level}` : ''}`,
      blurb: BLURBS[type as 'castle'] ?? '',
      chips,
      note: busyNow
        ? `بيتبني دلوقتي · باقي ${formatDuration(Math.max(0, (selectedPlot.order?.completesAt ?? now) - now))}`
        : hurt?.busy
          ? 'بيتصلّح دلوقتي…'
          : hurt
            ? `${hurt.level >= 2 ? 'محروق' : 'متضرر'}: صلّحه عشان يرجع للإنتاج الكامل`
            : null,
      actions,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPlot, kingdom, capital, plans, layout, percents, busy, seasonActive, tick]);

  // ------------------------------------------------------------------ coach marks
  const hasFarm =
    !!kingdom?.buildings.some((b) => b.type === 'farm') ||
    !!queue.some((q) => q.type === 'farm') ||
    !!pending;
  const coach = coachStep({
    active: coachOn && !hasFarm && seasonActive && !editing && !drawing,
    trayOpen,
    ghost: placing
      ? { type: placing.type, onDeposit: !!placingReport?.ok && placingReport.factors?.gap === 0 }
      : null,
  });

  const quiet =
    garrisonOpen ||
    !!replay ||
    sheet?.kind === 'people' ||
    sheet?.kind === 'demolish' ||
    defenceOpen ||
    editing;
  const hud = useMemo<HudState>(
    () => ({
      dock: !quiet && !placing && !drawing && !trayOpen && !cardHud,
      trayOpen: trayOpen && !placing && !drawing && !quiet,
      cards,
      ghost: !quiet ? ghostHud : null,
      card: !quiet && !trayOpen ? cardHud : null,
      tool: !quiet ? toolHud : null,
      coach: coach
        ? {
            line: COACH_LINES[coach],
            at:
              coach === 'build'
                ? 'dock'
                : coach === 'pick'
                  ? 'card0'
                  : coach === 'place'
                    ? 'ghost'
                    : 'confirm',
          }
        : null,
      ghostAt: null,
    }),
    [quiet, placing, drawing, trayOpen, cardHud, cards, ghostHud, toolHud, coach],
  );
  const overlay = useMemo<OverlayData>(
    () => ({
      ghost:
        placing && placingReport
          ? {
              type: placing.type,
              col: placing.col,
              row: placing.row,
              size: buildingSize(placing.type) ?? 1,
              ok: placingReport.ok,
              percent: placingReport.percent,
              route: placingReport.factors?.route ?? null,
            }
          : null,
      legal,
      tool: drawing?.kind ?? null,
      draft: drawing
        ? drawing.kind === 'road'
          ? { add: new Set(roadAdd.keys()), remove: roadCut }
          : { add: new Set(wallAdd.keys()), remove: wallCut }
        : null,
      hud,
    }),
    [placing, placingReport, legal, drawing, roadAdd, roadCut, wallAdd, wallCut, hud],
  );

  const data = useMemo<TownData>(
    () => ({
      plots,
      forts,
      editing,
      upgradable: visualUpgrades,
      guards: garrisonCounts,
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
      roads: drawing?.kind === 'road' ? draftRoads : (kingdom?.roads ?? []),
      enclosed: wallPreview ?? layout.enclosed ?? NO_CELLS,
      showPlots: trayOpen || !!placing,
      movingType: placing?.moveFrom ? placing.type : null,
      people: peopleDraw,
    }),
    [
      plots,
      forts,
      editing,
      visualUpgrades,
      garrisonCounts,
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
      drawing,
      draftRoads,
      kingdom,
      wallPreview,
      layout,
      trayOpen,
      placing,
      peopleDraw,
    ],
  );

  const townActions: TownActions = {
    openTray: () => {
      setTrayOpen(true);
      setSelected(null);
      play('open');
    },
    closeTray: () => setTrayOpen(false),
    pickCard: (card) => {
      if (card.why) {
        handle.current?.toast(card.why, 'bad');
        play('error');
        return;
      }
      if (card.kind === 'road' || card.kind === 'wall') {
        setTrayOpen(false);
        setDrawing({ kind: card.kind, erase: false });
        return;
      }
      play('tap');
      startPlacing(card.id);
    },
    confirm: () => (drawing ? confirmTool() : confirmPlacing()),
    cancel: () => {
      if (drawing) resetTools();
      setPlacing(null);
      play('back');
    },
    defence: () => {
      setSelected(null);
      setDefenceOpen(true);
    },
    people: () => {
      setSelected(null);
      setSheet({ kind: 'people' });
    },
    closeCard: () => setSelected(null),
    toggleErase: () => setDrawing((d) => (d ? { ...d, erase: !d.erase } : d)),
    skipCoach: () => {
      markCoachDone();
      setCoachOn(false);
    },
    onGhostMove: (col, row) =>
      setPlacing((p) =>
        p ? { ...p, col: Math.max(-1, Math.min(20, col)), row: Math.max(-1, Math.min(20, row)) } : p,
      ),
    onToolStroke: strokeCells,
    onMoveStart: (type) => {
      const rect = layout.rects.get(type);
      const mv = planMove({
        type,
        to: { col: -1, row: -1 },
        layout,
        busyTypes: new Set(queue.map((q) => q.type)),
      });
      if (
        !rect ||
        (!mv.ok && (mv.error === 'move_fixed' || mv.error === 'not_built' || mv.error === 'move_busy'))
      ) {
        if (!mv.ok) handle.current?.toast(ERROR_MESSAGES[mv.error], 'bad');
        return false;
      }
      return startPlacing(type, { col: rect.col, row: rect.row });
    },
  };

  useEffect(() => {
    handle.current?.setActive(active);
  }, [active]);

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

  const dock: Block[] = [];
  if (editing) {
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

  // Defence: the line, a running batch, and the three existing defence screens.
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
  const orderBlocks: Block[] =
    order && !visualDemo
      ? [
          {
            k: 'text' as const,
            size: 14,
            text: `🛠️ بيتبني ${order.place.length} قطعة — باقي ${formatDuration(Math.max(0, order.completesAt - now))}`,
          },
          {
            k: 'bar' as const,
            fill: Math.round(constructionProgress(order.startedAt, order.completesAt, now) * 50) / 50,
          },
          {
            k: 'button' as const,
            label: 'الغي',
            color: 'red' as const,
            disabled: busy,
            onTap: () => void run(() => api.cancelFort(kingdom.id)),
          },
        ]
      : [];
  const fortLine = selectedFort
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
    : [];
  const defenceSheet: Block[] = [
    { k: 'text', size: 14, tone: 'muted', text: defenceLine },
    ...fortLine,
    ...fortRepair,
    ...orderBlocks,
    {
      k: 'buttons',
      items: [
        {
          label: 'الحامية',
          color: 'red',
          onTap: () => {
            setDefenceOpen(false);
            setSheet({ kind: 'garrison' });
          },
        },
        { label: 'صمّم الدفاع', color: 'red', onTap: startEdit },
        {
          label: 'معركة تجريبية',
          color: 'grey',
          onTap: () => {
            setDefenceOpen(false);
            fight(attack, false);
          },
        },
      ],
    },
  ];
  // A tapped wall piece or a running wall batch still gets its small card outside the defence sheet.
  const compact: Block[] =
    selectedFort || (order && !visualDemo)
      ? [{ k: 'card', children: [...fortLine, ...fortRepair, ...orderBlocks] }]
      : [];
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
        overlay={overlay}
        actions={townActions}
        onClear={() => {
          setSelected(null);
        }}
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
      {sheet?.kind === 'demolish' ? (
        <PanelCanvas
          mode="modal"
          model={{
            title: 'متأكد؟ هترجعلك نص التكلفة',
            blocks: [
              { k: 'text', text: `هيرجعلك ${sheet.refund}` },
              {
                k: 'buttons',
                items: [
                  {
                    label: 'اهدم',
                    color: 'red',
                    disabled: busy,
                    onTap: () =>
                      void run(() => api.demolishBuilding(kingdom.id, sheet.type), false).then((ok) => {
                        if (ok) {
                          setSelected(null);
                          closeSheet();
                          handle.current?.toast('المبنى اتهد ورجعلك نص التكلفة');
                        }
                      }),
                  },
                  { label: 'ارجع', color: 'grey', onTap: closeSheet },
                ],
              },
            ],
            onClose: closeSheet,
          }}
        />
      ) : sheet?.kind === 'people' && !editing ? (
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
      ) : defenceOpen ? (
        <PanelCanvas
          key="defence"
          mode="sheet"
          label="الدفاع"
          model={{ title: 'الدفاع', blocks: defenceSheet, onClose: () => setDefenceOpen(false) }}
        />
      ) : compact.length > 0 ? (
        <PanelCanvas
          key="bar"
          mode="float"
          className="map-dock-host"
          label={capitalName}
          model={{ blocks: compact }}
        />
      ) : null}
    </div>
  );
}
