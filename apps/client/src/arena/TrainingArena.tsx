/**
 * Training arena (GDD §8 "ساحة التدريب"): pick a dummy army and a ground, watch your formation fight it.
 * The player's side is the formation passed in (the formation editor's "جرّب"), else the standard sample army.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  isSimV5Log,
  DUMMY_ARMIES,
  DUMMY_IDS,
  SIM_TERRAINS,
  type BattleReplayView,
  type DummyId,
  type SimSquadInput,
  type SimTerrain,
} from '@mamalik/shared';
import { api, type BattleListItem } from '../api.ts';
import { arDigits } from '../digits.ts';
import { errorMessage } from '../format.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { play } from '../ui/sound.ts';
import { ArenaPlayer } from './ArenaPlayer.tsx';
import { losses } from './timeline.ts';
import { asLegacy } from './v5Adapter.ts';

export const TERRAIN_AR: Record<SimTerrain, string> = {
  plain: 'سهل',
  forest: 'غابة',
  river: 'نهر',
  mountain: 'جبل',
};

type Toast = NonNullable<PanelModel['toast']>;

const pastCache = new Map<string, BattleListItem[]>();

function samePast(a: readonly BattleListItem[] | null, b: readonly BattleListItem[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i]?.id !== b[i]?.id || a[i]?.won !== b[i]?.won) return false;
  }
  return true;
}

export function TrainingArena({
  roomId,
  onClose,
  squads,
  armyName,
  originalSquads,
  initialTerrain = 'plain',
}: {
  roomId: string;
  onClose: () => void;
  /** My formation to try; omitted = the sample army. */
  squads?: SimSquadInput[];
  armyName?: string;
  originalSquads?: SimSquadInput[];
  initialTerrain?: SimTerrain;
}) {
  const [terrain, setTerrain] = useState<SimTerrain>(initialTerrain);
  const [busy, setBusy] = useState<DummyId | null>(null);
  const [battle, setBattle] = useState<BattleReplayView | null>(null);
  const [comparison, setComparison] = useState<{
    original: BattleReplayView;
    revised: BattleReplayView;
  } | null>(null);
  const [compare, setCompare] = useState(false);
  const [past, setPast] = useState<BattleListItem[] | null>(() => pastCache.get(roomId) ?? null);
  const [toast, setToast] = useState<Toast | null>(null);
  const mounted = useRef(true);
  const activeRoom = useRef(roomId);
  activeRoom.current = roomId;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    setPast(pastCache.get(roomId) ?? null);
  }, [roomId]);

  const loadPast = useCallback(() => {
    const targetRoom = roomId;
    api
      .roomBattles(targetRoom)
      .then(({ battles }) => {
        const next = battles.filter((b) => b.kind === 'training').slice(0, 5);
        pastCache.set(targetRoom, next);
        if (mounted.current && activeRoom.current === targetRoom) {
          setPast((prev) => (samePast(prev, next) ? prev : next));
        }
      })
      .catch(() => {
        if (mounted.current && activeRoom.current === targetRoom) {
          setPast((prev) => (prev && prev.length === 0 ? prev : []));
        }
      });
  }, [roomId]);
  useEffect(loadPast, [loadPast]);

  const fail = useCallback(
    (err: unknown) => setToast({ id: Date.now(), text: errorMessage(err), kind: 'bad' }),
    [],
  );

  const run = useCallback(
    (dummy: DummyId, ground: SimTerrain = terrain, single = false) => {
      if (busy) return;
      play('march');
      setBusy(dummy);
      const request =
        !single && compare && squads && originalSquads
          ? api
              .compareTraining(roomId, { dummy, terrain: ground, original: originalSquads, revised: squads })
              .then((result) => {
                pastCache.delete(roomId);
                loadPast();
                setComparison(result);
              })
          : api
              .training(roomId, { dummy, terrain: ground, ...(squads ? { squads } : {}) })
              .then(({ battle: b }) => {
                pastCache.delete(roomId);
                loadPast();
                setBattle(b);
              });
      request.catch(fail).finally(() => {
        if (mounted.current) setBusy(null);
      });
    },
    [busy, compare, squads, originalSquads, roomId, terrain, fail, loadPast],
  );
  const open = useCallback(
    (id: string) => {
      api
        .replay(id)
        .then(({ battle: b }) => setBattle(b))
        .catch(fail);
    },
    [fail],
  );

  const comparisonModel = useMemo<PanelModel | null>(() => {
    if (!comparison) return null;
    const summary = (b: BattleReplayView) =>
      `${b.winner === 'attacker' ? 'انتصار' : 'هزيمة'} · خسائر ${arDigits(losses(asLegacy(b.log), 'attacker').lost)}`;
    return {
      title: 'مقارنة التدريب',
      blocks: [
        { k: 'text', liveKey: 'cmp-note', text: 'نفس الخصم والأرض وظروف التجربة.', size: 14 },
        {
          k: 'row',
          liveKey: 'cmp-orig',
          title: 'التشكيلة المحفوظة',
          subtitle: summary(comparison.original),
          value: 'إعادة ‹',
          h: 64,
          onTap: () => setBattle(comparison.original),
        },
        {
          k: 'row',
          liveKey: 'cmp-rev',
          title: 'التشكيلة المعدّلة',
          subtitle: summary(comparison.revised),
          value: 'إعادة ‹',
          h: 64,
          onTap: () => setBattle(comparison.revised),
        },
        {
          k: 'button',
          liveKey: 'cmp-again',
          label: 'جرّب تاني',
          onTap: () => {
            setComparison(null);
            loadPast();
          },
        },
      ],
      onClose,
      ...(toast ? { toast } : {}),
    };
  }, [comparison, loadPast, onClose, toast]);

  const model = useMemo<PanelModel>(() => {
    const blocks: Block[] = [
      {
        k: 'text',
        liveKey: 'intro',
        text: 'جرّب جيشك قدام جيش وهمي. مفيش خساير بجد، والمعركة بتتحسب زي الحقيقية بالظبط.',
        size: 15,
      },
      ...(squads?.length && originalSquads?.length
        ? [
            {
              k: 'chips' as const,
              liveKey: 'compare',
              items: [
                { label: 'جرّب المعدّلة', on: !compare, onTap: () => setCompare(false) },
                { label: 'قارن بالمحفوظة', on: compare, onTap: () => setCompare(true) },
              ],
            },
          ]
        : []),
      { k: 'heading', liveKey: 'terrain-h', text: 'الأرض' },
      {
        k: 'chips',
        liveKey: 'terrain',
        items: SIM_TERRAINS.map((t) => ({
          label: TERRAIN_AR[t],
          on: t === terrain,
          onTap: () => setTerrain(t),
        })),
      },
      { k: 'heading', liveKey: 'dummy-h', text: 'اختار الخصم' },
      ...DUMMY_IDS.map((id): Block => ({
        k: 'row',
        liveKey: `dummy:${id}`,
        title: busy === id ? 'بنجهّز الساحة…' : DUMMY_ARMIES[id].nameAr,
        subtitle: DUMMY_ARMIES[id].hintAr,
        value: `${arDigits(DUMMY_ARMIES[id].side.squads.reduce((n, s) => n + s.size, 0))} عسكري`,
        h: 64,
        onTap: () => run(id),
      })),
      {
        k: 'text',
        liveKey: 'army-note',
        text: squads
          ? `جيشك هنا هو ${armyName ?? 'تشكيلتك'}.`
          : 'جيشك هنا هو الجيش النموذجي. افتح تشكيلة أي إقليم وجرّبها من هناك.',
        size: 14,
        tone: 'muted',
      },
    ];
    if (past?.length) {
      blocks.push({ k: 'heading', liveKey: 'past-h', text: 'آخر تدريباتك' });
      past.forEach((b, i) =>
        blocks.push({
          k: 'row',
          liveKey: `past:${i}`,
          title: b.won ? 'كسبت' : 'خسرت',
          subtitle: 'اتفرج تاني',
          value: b.won ? '✓' : '✗',
          onTap: () => open(b.id),
        }),
      );
    } else {
      blocks.push({
        k: 'text',
        liveKey: 'past-status',
        text: past ? 'لسه ماتدربتش. اختار خصم من فوق.' : 'بنجيب آخر تدريباتك…',
        size: 14,
        tone: 'muted',
      });
    }
    return {
      title: 'ساحة التدريب',
      maxHeight: 0.92,
      blocks,
      onClose,
      ...(toast ? { toast } : {}),
    };
  }, [squads, originalSquads, compare, terrain, busy, armyName, past, onClose, toast, run, open]);

  if (battle) {
    const dummy = battle.effect.dummy;
    return (
      <ArenaPlayer
        battle={battle}
        viewer="attacker"
        {...(dummy
          ? {
              // Same dummy, same ground, the formation being tried: the why card's "جرّب تاني".
              onRetry: () =>
                run(dummy, isSimV5Log(battle.log) ? battle.log.arena.terrain : battle.log.terrain, true),
            }
          : {})}
        onClose={() => {
          setBattle(null);
          loadPast();
        }}
        onAgain={() => {
          setBattle(null);
          loadPast();
        }}
      />
    );
  }

  if (comparisonModel) {
    return <PanelCanvas mode="modal" label="مقارنة التدريب" model={comparisonModel} />;
  }

  return <PanelCanvas mode="modal" label="ساحة التدريب" model={model} />;
}
