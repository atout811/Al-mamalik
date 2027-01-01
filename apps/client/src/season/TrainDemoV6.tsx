/**
 * Development only (`?trainv6=1`, optional `&sheet=upgrades`, `&skills=1`, `&load=empty|mid|full`, `&poor=1`, `&era=1`): the Combat V6 training
 * tab and the upgrade sheet against an in-memory stand-in for the server (a stubbed `fetch` for `/api/rooms/demo/…`),
 * so both can be driven in a browser with no database. Never shipped: main.tsx only reads the parameter in DEV.
 */
import { useEffect, useMemo, useState } from 'react';
import {
  V6_TRAIN,
  V6_UNITS,
  V6_UNIT_NAMES,
  pickSkill,
  picksOf,
  planUpgrade,
  realMs,
  trainCost,
  trainMs,
  type KingdomEconomyView,
  type MapViewRegion,
  type SkillId,
  type SkillPicks,
  type V6Unit,
} from '@mamalik/shared';
import { levelsState, refreshLevels, setLevelsState, subscribeLevels } from '../formation/levelsV6.ts';
import { setCombatV6 } from '../rules.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { gameNow } from './gameClock.ts';
import { seasonClock } from './seasonClock.ts';
import { trainBlocksV6, type TrainV6Ui } from './trainCardV6.ts';
import type { TrainUi } from './trainCard.ts';
import { BARRACKS_MAX } from './trainV6.ts';
import { upgradeSheetV6 } from './upgradeCardV6.ts';
import { skillSheet } from '../skills/pick.ts';

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });

function useStub(poor: boolean) {
  const [eco, setEco] = useState<KingdomEconomyView>(() => {
    const t = gameNow();
    const mk = (amount: number) => ({ amount, ratePerHour: 20, cap: 600 });
    return {
      updatedAt: t,
      stock: {
        food: mk(poor ? 30 : 420),
        wood: mk(poor ? 20 : 300),
        stone: mk(200),
        iron: mk(poor ? 10 : 260),
        gold: mk(poor ? 4 : 140),
      },
      queue: [],
      lanes: {
        main: { active: 0, queued: 0, maxActive: 2, maxQueued: 2 },
        capital: { active: 0, queued: 0, maxActive: 1, maxQueued: 1 },
      },
      upkeep: { food: 2, gold: 1 },
      training: [],
      moves: [],
    } as unknown as KingdomEconomyView;
  });
  return [eco, setEco] as const;
}

export function TrainDemoV6({ params }: { params: URLSearchParams }) {
  const load = params.get('load') ?? 'mid';
  const poor = params.get('poor') === '1';
  /** `&era=1`: day one, only the first era's soldiers. */
  const season =
    params.get('era') === '1'
      ? { arabianDawn: true, startsAt: Date.now() - 3_600_000, endsAt: Date.now() + 6 * 86_400_000 }
      : undefined;
  const [eco, setEco] = useStub(poor);
  const [unit, setUnit] = useState<V6Unit>('cavalry');
  const [count, setCount] = useState(5);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [upOpen, setUpOpen] = useState(params.get('sheet') === 'upgrades');
  /** `&skills=1`: Sanad's two places, and the page of one. */
  const [picks, setPicks] = useState<SkillPicks[]>([]);
  const [skillAt, setSkillAt] = useState<{ unit: V6Unit; slot: number; sure: SkillId | null } | null>(null);
  const [toast, setToast] = useState<{ id: number; text: string; kind: 'info' | 'good' | 'bad' } | null>(
    null,
  );
  const [, bump] = useState(0);
  const [ready] = useState(() => {
    setCombatV6(true);
    setLevelsState({
      levels: { shieldbearer: 2, swordsman: 1, halberdier: 3, cavalry: 2, archer: 4, sapper: 1, hakim: 2 },
      upgrade:
        params.get('running') === '0'
          ? null
          : { unit: 'sapper', toLevel: 2, completesAt: Date.now() + 25 * 60_000 },
      loaded: true,
    });
    const real = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const m = /\/api\/rooms\/demo\/(.*)$/.exec(url);
      if (!m) return real(input, init);
      if (m[1] === 'units/levels') {
        const s = levelsState();
        return json({
          levels: s.levels,
          upgrade: s.upgrade
            ? {
                unit: s.upgrade.unit,
                toLevel: s.upgrade.toLevel,
                completesAt: new Date(s.upgrade.completesAt).toISOString(),
              }
            : null,
        });
      }
      return json({ error: 'not_found' }, 404);
    };
    return true;
  });
  useEffect(() => subscribeLevels(() => bump((n) => n + 1)), []);
  useEffect(() => void refreshLevels('demo'), []);

  const garrison =
    load === 'empty'
      ? {}
      : load === 'full'
        ? { shieldbearer: 45, swordsman: 30, archer: 40, hakim: 15, cavalry: 20 }
        : { shieldbearer: 25, archer: 20, cavalry: 15 };
  const region = useMemo(
    () =>
      ({
        id: 'r1',
        isCapital: true,
        name: 'مرج التين',
        garrison,
        slots: [{ building: 'barracks', level: 2 }],
      }) as unknown as MapViewRegion,
    [load], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const say = (text: string, kind: 'info' | 'good' | 'bad' = 'info') =>
    setToast({ id: Date.now(), text, kind });
  const s = levelsState();
  const now = Date.now();

  const pay = (cost: Record<string, number | undefined>) =>
    setEco((e) => {
      const stock = { ...e.stock } as Record<string, { amount: number; ratePerHour: number; cap: number }>;
      for (const [r, n] of Object.entries(cost)) {
        const cur = stock[r];
        if (cur) stock[r] = { ...cur, amount: Math.max(0, cur.amount - (n ?? 0)) };
      }
      return { ...e, updatedAt: gameNow(), stock: stock as unknown as KingdomEconomyView['stock'] };
    });

  const train: TrainUi = {
    economy: eco,
    faction: 'blue',
    now,
    busy: false,
    unit: null,
    count,
    confirmCancel: confirm,
    onPick: () => undefined,
    onCount: () => undefined,
    onTrain: () => undefined,
    onCancel: (t) => {
      if (confirm !== t.id) return setConfirm(t.id);
      setConfirm(null);
      setEco((e) => ({ ...e, training: e.training.filter((x) => x.id !== t.id) }));
    },
    onExplain: (t) => say(t, 'bad'),
    v6: {
      ...(season ? { season } : {}),
      unit,
      count,
      levels: s.levels,
      upgrade: s.upgrade,
      onPick: setUnit,
      onCount: (n) => setCount(Math.max(1, Math.min(BARRACKS_MAX, n))),
      onTrain: (u, n) => {
        pay(trainCost(u, n, true));
        const ms = realMs(seasonClock(), trainMs(u, n, 2, true));
        setEco((e) => ({
          ...e,
          training: [
            ...e.training,
            {
              id: `t${Date.now()}`,
              regionId: 'r1',
              unit: u as never,
              count: n,
              status: e.training.some((x) => x.status === 'in_progress') ? 'queued' : 'in_progress',
              queuePosition: e.training.length ? e.training.length : null,
              startedAt: Date.now(),
              completesAt: Date.now() + ms,
              durationMs: ms,
              costPaid: trainCost(u, n, true),
            },
          ],
        }));
        say(`بدأ تدريب ${n} ${V6_UNIT_NAMES[u].pluralAr}`, 'good');
      },
      onUpgrades: () => setUpOpen(true),
    },
  };
  void V6_TRAIN;
  void V6_UNITS;
  if (!ready) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#2c3b2a' }}>
      <PanelCanvas
        mode="sheet"
        label="التدريب"
        model={{
          title: 'مرج التين · التدريب',
          maxHeight: 1,
          blocks: trainBlocksV6(region, train, train.v6 as TrainV6Ui),
          ...(toast ? { toast } : {}),
        }}
      />
      {upOpen && skillAt && (
        <PanelCanvas
          mode="modal"
          label="مهارات الشخصية"
          model={skillSheet({
            ...skillAt,
            all: picks,
            level: s.levels[skillAt.unit] ?? 1,
            busy: false,
            onSure: (sure) => setSkillAt({ ...skillAt, sure }),
            onPick: (skill) => {
              const got = pickSkill(
                picksOf(picks, skillAt.unit),
                s.levels[skillAt.unit] ?? 1,
                skillAt.slot,
                skill,
              );
              if (got.ok) setPicks([got.picks]);
              setSkillAt(null);
            },
            close: () => setSkillAt(null),
          })}
        />
      )}
      {upOpen && !skillAt && (
        <PanelCanvas
          mode="modal"
          label="تطوير الجنود"
          model={{
            ...upgradeSheetV6({
              economy: eco,
              now,
              levels: s.levels,
              upgrade: s.upgrade,
              busy: false,
              ...(params.get('skills') === '1'
                ? { skills: { all: picks, open: (unit, slot) => setSkillAt({ unit, slot, sure: null }) } }
                : {}),
              onStart: (u) => {
                const lv = s.levels[u] ?? 1;
                const plan = planUpgrade({ combatV6: true, unit: u, level: lv, running: !!s.upgrade });
                if (!plan.ok) return;
                pay(plan.cost);
                setLevelsState({
                  ...s,
                  upgrade: {
                    unit: u,
                    toLevel: plan.toLevel,
                    completesAt: Date.now() + realMs(seasonClock(), plan.durationMs),
                  },
                });
                say(`بدأ تطوير ${V6_UNIT_NAMES[u].nameAr}`, 'good');
              },
              onExplain: (t) => say(t, 'bad'),
              close: () => setUpOpen(false),
            }),
            ...(toast ? { toast } : {}),
          }}
        />
      )}
    </div>
  );
}
