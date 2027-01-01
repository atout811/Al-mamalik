/**
 * The assault over a season's map: opens a waiting battle, sends what the player does in it, watches a stored one, and
 * opens the owner's defence. The server fights every battle again; nothing here says who won.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  assault,
  unitsAtSeasonTime,
  v6BattleTerrain,
  type AssaultOpening,
  type BattleReplayView,
  type DefencePlansView,
  type DenOpening,
  type PowerId,
  ownsPower,
  type SeasonMapView,
} from '@mamalik/shared';
import { api, ApiRequestError } from '../api.ts';
import { levelsState, refreshLevels } from '../formation/levelsV6.ts';
import { v6api } from '../formation/v6api.ts';
import { stockNow } from '../season/economyView.ts';
import { gameNow } from '../season/gameClock.ts';
import { upgradeRows, v6Total } from '../season/trainV6.ts';
import { errorMessage } from '../format.ts';
import type { Order as DenOrder } from '../beast/den/den.ts';
import type { AssaultShown } from './AssaultGame.tsx';
import { CAMPS, GARRISON, type Army, type Order, type Plan } from './engine.ts';
import type { Fight } from './fight.ts';
import { dropUnsent, keepUnsent, unsent } from './left.ts';

const store = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};
/** Refused for good; anything else is tried again. */
const final = (err: unknown): boolean =>
  err instanceof ApiRequestError &&
  err.status >= 400 &&
  err.status < 500 &&
  err.status !== 401 &&
  err.status !== 429;

/** The camp's guards, as many as the army that trains on them: 45 men learn nothing from 96. */
export function asMany(army: Army): Army {
  const men = (a: Army) => Object.values(a).reduce((n, v) => n + (v ?? 0), 0);
  const share = men(army) / men(GARRISON);
  return Object.fromEntries(
    Object.entries(GARRISON).map(([kind, n]) => [kind, Math.max(1, Math.round((n ?? 0) * share))]),
  );
}

/** A stored battle to watch again; null when today's rules cannot fight it as it was. */
export function watching(
  battle: BattleReplayView,
  role: 'attacker' | 'defender' | null,
  back: { label: string; go: () => void },
): Fight | null {
  const { log } = battle;
  if (!assault.isAssaultLog(log) || !assault.canReplay(log)) return null;
  return {
    mode: 'watch',
    setup: log.setup,
    seed: log.seed,
    orders: log.orders,
    owner: role === 'defender',
    known: role === 'defender',
    title: battle.regionName ? `معركة ${battle.regionName}` : 'المعركة',
    back,
  };
}

/** One message at a time, always with everything so far. */
function latest<A extends unknown[]>(send: (...a: A) => Promise<unknown>): (...a: A) => void {
  let sending = false;
  let last: A | null = null;
  return (...a) => {
    last = a;
    if (sending) return;
    sending = true;
    void (async () => {
      while (last) {
        const next: A = last;
        last = null;
        await send(...next).catch(() => undefined);
      }
      sending = false;
    })();
  };
}

export interface AssaultUi {
  readonly shown: AssaultShown | null;
  readonly busy: boolean;
  /** `power`: the kingdom's, which goes along. */
  readonly start: (assaultId: string, power?: PowerId | null) => Promise<void>;
  /** The same army on a camp of the computer's: nothing counts. */
  readonly practise: (army: Army, power?: PowerId | null) => void;
  readonly watch: (battle: BattleReplayView, role: 'attacker' | 'defender' | null) => void;
  readonly defend: (regionId: string) => Promise<void>;
  /** The camps and their fights (seasons with `activeEconomy`). */
  readonly camps: () => void;
  readonly close: () => void;
}

export function useAssault(o: {
  roomId: string;
  map: SeasonMapView;
  say: (text: string, kind?: 'good' | 'bad' | 'info') => void;
  reload: () => Promise<unknown>;
  opened: () => void;
  /** `tried`: it was only training, so what was open before it comes back. */
  closed: (tried: boolean) => void;
  /** The corridors of the powers, opened from the camps' page. */
  corridors: () => void;
}): AssaultUi {
  const [shown, setShown] = useState<AssaultShown | null>(null);
  const [busy, setBusy] = useState(false);
  const onScreen = useRef<AssaultShown | null>(null);
  const now = useRef(o);
  now.current = o;
  const { roomId } = o;
  /** What waits to be saved in the editor, sent a moment after the last touch and when it closes. */
  const pending = useRef(new Map<string | null, Plan | null>());
  const timer = useRef(0);

  const open = useCallback((what: AssaultShown) => {
    onScreen.current = what;
    setShown(what);
    now.current.opened();
  }, []);
  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const all = [...pending.current];
    pending.current.clear();
    for (const [regionId, plan] of all)
      try {
        await api.saveDefence(roomId, { regionId, plan });
      } catch (err) {
        // A newer change of the same plan goes in its place.
        if (!final(err) && !pending.current.has(regionId)) pending.current.set(regionId, plan);
        now.current.say(final(err) ? errorMessage(err) : 'الدفاع لسه ماتحفظش: النت قاطع', 'bad');
      }
  }, [roomId]);
  // The phone was locked or the game left a moment after the last piece was placed.
  useEffect(() => {
    const away = () => document.visibilityState === 'hidden' && void flush();
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, [flush]);
  const close = useCallback(() => {
    const last = onScreen.current;
    onScreen.current = null;
    setShown(null);
    now.current.closed(!!last && 'fight' in last && last.fight.mode === 'try');
    void flush();
    void now.current.reload().catch(() => undefined);
  }, [flush]);

  const finish = useCallback(
    async (assaultId: string, orders: readonly unknown[]): Promise<string> => {
      keepUnsent(store(), { roomId, assaultId, orders: [...orders] });
      for (let i = 0; ; i++)
        try {
          await api.finishAssault(roomId, { assaultId, orders: [...orders] });
          dropUnsent(store());
          return 'النتيجة وصلت';
        } catch (err) {
          if (final(err)) {
            dropUnsent(store());
            return errorMessage(err);
          }
          if (i >= 3) return 'النت قاطع. معركتك محفوظة وهتتبعت لوحدها';
          await new Promise((r) => window.setTimeout(r, 1500 * (i + 1)));
        }
    },
    [roomId],
  );

  // A battle left behind goes as soon as the map is back.
  useEffect(() => {
    const u = unsent(store(), roomId);
    if (!u) return;
    void finish(u.assaultId, u.orders).then(() => now.current.reload().catch(() => undefined));
  }, [roomId, finish]);

  const start = useCallback(
    async (assaultId: string, power: PowerId | null = null) => {
      setBusy(true);
      try {
        const it: AssaultOpening | DenOpening = await api.startAssault(roomId, {
          assaultId,
          ...(power ? { power } : {}),
        });
        // One message at a time, always with everything so far.
        let sending = false;
        let last: readonly (Order | DenOrder)[] | null = null;
        const save = (orders: readonly (Order | DenOrder)[]) => {
          last = [...orders];
          if (sending) return;
          sending = true;
          void (async () => {
            while (last) {
              const now = last;
              last = null;
              await api.saveAssault(roomId, { assaultId, orders: [...now] }).catch(() => undefined);
            }
            sending = false;
          })();
        };
        const both = {
          title: it.regionName,
          closesAt: it.closesAt,
          save,
          done: (orders: readonly (Order | DenOrder)[]) => {
            last = null;
            return finish(assaultId, orders);
          },
          back: { label: 'ارجع للخريطة', go: close },
        };
        if ('den' in it) {
          const { setup, seed, orders } = it;
          open({ den: { ...both, setup, seed, orders, title: `وكر ${it.regionName}` } });
          return;
        }
        const { setup, seed, orders } = it;
        open({ fight: { ...both, mode: 'play', setup, seed, orders, owner: false, known: false } });
      } catch (err) {
        now.current.say(errorMessage(err), 'bad');
        void now.current.reload().catch(() => undefined);
      } finally {
        setBusy(false);
      }
    },
    [roomId, open, close, finish],
  );

  const practise = useCallback(
    (army: Army, power: PowerId | null = null) =>
      open({
        fight: {
          mode: 'try',
          setup: {
            plan: CAMPS.both,
            terrain: 'plain',
            attack: { army: assault.pick(army), ...(power ? { power } : {}) },
            defence: { army: asMany(assault.pick(army)) },
          },
          seed: Math.floor(Math.random() * 1e9),
          orders: [],
          owner: false,
          known: false,
          title: 'تدريب',
          back: { label: 'ارجع للخريطة', go: close },
        },
      }),
    [open, close],
  );

  const watch = useCallback(
    (battle: BattleReplayView, role: 'attacker' | 'defender' | null) => {
      const fight = watching(battle, role, { label: 'ارجع للخريطة', go: close });
      if (fight) open({ fight });
      else now.current.say('المعركة دي اتلعبت بقواعد أقدم، فمش هينفع تتعاد', 'info');
    },
    [open, close],
  );

  const defend = useCallback(
    async (regionId: string) => {
      const region = now.current.map.regions.find((r) => r.id === regionId);
      if (!region) return;
      setBusy(true);
      try {
        const plans: DefencePlansView = await api.defence(roomId);
        const fort = (region.slots ?? []).reduce(
          (n, s) => (s.building === 'fort' ? Math.max(n, s.level) : n),
          0,
        );
        open({
          defence: {
            region: {
              name: region.name ?? 'الأرض دي',
              terrain: v6BattleTerrain(region.terrain ?? undefined),
              fort,
              garrison: assault.pick((region.garrison ?? {}) as Army),
            },
            kingdom: plans.kingdom,
            own: plans.regions[regionId] ?? null,
            powers: (now.current.map.corridors ?? []).filter(ownsPower).map((c) => c.power),
            save: (scope, plan) => {
              pending.current.set(scope === 'region' ? regionId : null, plan);
              window.clearTimeout(timer.current);
              timer.current = window.setTimeout(() => void flush(), 1200);
            },
            close,
          },
        });
      } catch (err) {
        now.current.say(errorMessage(err), 'bad');
      } finally {
        setBusy(false);
      }
    },
    [roomId, open, close, flush],
  );

  const camps = useCallback(async () => {
    if (!levelsState().loaded) await refreshLevels(roomId).catch(() => undefined);
    const save = latest((fightId: string, orders: readonly DenOrder[]) =>
      api.saveCamp(roomId, { fightId, orders: [...orders] }),
    );
    open({
      camps: {
        view: () => now.current.map.camps,
        chests: () => now.current.map.chests ?? [],
        expedition: () => now.current.map.expedition,
        lands: () => {
          const { map } = now.current;
          return map.regions
            .filter((r) => r.ownerId === map.myKingdomId)
            .map((r) => ({ id: r.id, name: r.name ?? '', soldiers: v6Total(r.garrison) }))
            .filter((r) => r.soldiers > 0)
            .sort((a, b) => b.soldiers - a.soldiers);
        },
        send: async (regionId, road) => void (await api.sendExpedition(roomId, { regionId, road })),
        upgrades: () => {
          const { economy, season } = now.current.map;
          const at = gameNow();
          const have = { food: 0, wood: 0, stone: 0, iron: 0, gold: 0 };
          if (economy) for (const s of stockNow(economy, at)) have[s.id] = s.amount;
          const { levels, upgrade, loaded } = levelsState();
          const units = unitsAtSeasonTime(season, at);
          const rows = loaded ? upgradeRows(levels, upgrade, have, at) : [];
          return { rows: rows.filter((r) => units.includes(r.unit)), have };
        },
        upgrade: async (unit) => {
          try {
            await v6api.upgrade(roomId, unit);
          } finally {
            await refreshLevels(roomId).catch(() => undefined);
          }
        },
        problem: errorMessage,
        start: (slot, goal, army) =>
          api.startCamp(roomId, { slot, goal, army: army.map(({ squad, men }) => ({ squad, men })) }),
        save,
        finish: async (fightId, orders) => {
          for (let i = 0; ; i++)
            try {
              return await api.finishCamp(roomId, { fightId, orders: [...orders] });
            } catch (err) {
              if (final(err) || i >= 3) throw err;
              await new Promise((r) => window.setTimeout(r, 1500 * (i + 1)));
            }
        },
        openChest: async (id) => void (await api.openChest(roomId, id)),
        refresh: async () => {
          const was = now.current.map;
          await Promise.all([now.current.reload(), refreshLevels(roomId).catch(() => undefined)]);
          // The new map is here only after the next render.
          for (let i = 0; i < 20 && now.current.map === was; i++)
            await new Promise((r) => window.setTimeout(r, 30));
        },
        close,
        ...(now.current.map.corridors
          ? {
              corridors: () => {
                // First, so they take the page's place under the back button.
                now.current.corridors();
                close();
              },
            }
          : {}),
      },
    });
  }, [roomId, open, close]);

  return { shown, busy, start, practise, watch, defend, camps, close };
}
