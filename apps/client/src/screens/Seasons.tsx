import { useCallback, useEffect, useState } from 'react';
import { JoinSeasonCommand, KINGDOM_NAME_MAX, KINGDOM_NAME_MIN } from '@mamalik/shared';
import { api, type SeasonSummary } from '../api.ts';
import { errorMessage, formatGameTime } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { ICON, iconKey } from '../ui/tsAssets.ts';
import { TITLE_LEAD } from '../ui/panel/shared.ts';

/** The seasons list as panel blocks: join with a kingdom name, or open the kingdom you already have. */
export function useSeasonsBlocks(
  onOpenKingdom: (kingdomId: string) => void,
  currentKingdomId: string | null = null,
): Block[] {
  const [seasons, setSeasons] = useState<SeasonSummary[] | null>(null);
  const [seasonAdmin, setSeasonAdmin] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<{ id: string; text: string } | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.seasons();
      setSeasons(result.seasons);
      setSeasonAdmin(result.seasonAdmin);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  async function join(season: SeasonSummary) {
    const parsed = JoinSeasonCommand.safeParse({ kingdomName: names[season.id] ?? '' });
    if (!parsed.success)
      return setJoinError({
        id: season.id,
        text: `اسم المملكة من ${KINGDOM_NAME_MIN} لـ ${KINGDOM_NAME_MAX} حرف.`,
      });
    setBusy(season.id);
    setJoinError(null);
    try {
      const { kingdomId, pending } = await api.join(season.id, parsed.data.kingdomName);
      if (pending) await refresh();
      else onOpenKingdom(kingdomId);
    } catch (err) {
      setJoinError({ id: season.id, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  async function start(season: SeasonSummary) {
    setBusy(season.id);
    setJoinError(null);
    try {
      const { result } = await api.startSeason(season.id);
      if (result === 'waiting' || result === 'postponed')
        setJoinError({ id: season.id, text: 'لسه مستنيين لاعيبة كمان.' });
      await refresh();
    } catch (err) {
      setJoinError({ id: season.id, text: errorMessage(err) });
    } finally {
      setBusy(null);
    }
  }

  if (error) return [{ k: 'card', children: [{ k: 'text', text: error, tone: 'bad' }] }];
  if (!seasons) return [{ k: 'text', text: 'بنحمّل', center: true, tone: 'cream' }];
  if (seasons.length === 0)
    return [
      { k: 'card', children: [{ k: 'text', text: 'أول ما موسم جديد يفتح، هتقدر تأسّس مملكتك من هنا.' }] },
    ];

  const out: Block[] = [{ k: 'heading', text: 'المواسم', tone: 'cream' }];
  for (const s of seasons) {
    const pending = s.status === 'pending';
    const current = s.myKingdomId !== null && s.myKingdomId === currentKingdomId;
    const children: Block[] = [
      {
        k: 'text',
        tone: 'muted',
        text: pending
          ? `مستنيين الموسم يبدأ · ${s.playerCount} لاعبين\nبيبدأ ${formatGameTime(s.startsAt)}`
          : `بيبدأ ${formatGameTime(s.startsAt)}\nبيخلص ${formatGameTime(s.endsAt)}\nاللاعيبة: ${s.playerCount}`,
      },
    ];
    if (s.myKingdomId) {
      const id = s.myKingdomId;
      if (pending)
        children.push({
          k: 'row',
          title: s.myKingdomName ?? 'مملكتك',
          subtitle: 'إنت حجزت مكانك.',
          icon: iconKey(ICON.shield),
        });
      else if (current) children.push({ k: 'text', text: 'ده الموسم اللي إنت فيه دلوقتي', tone: 'good' });
      else children.push({ k: 'button', label: 'افتح مملكتك', onTap: () => onOpenKingdom(id) });
    } else if (!s.joinOpen)
      children.push({ k: 'text', text: pending ? 'الموسم اتملى.' : 'باب الانضمام اتقفل.', tone: 'muted' });
    else {
      children.push(
        {
          k: 'input',
          id: `kingdom-${s.id}`,
          label: 'اسم مملكتك',
          value: names[s.id] ?? '',
          maxLength: KINGDOM_NAME_MAX,
          onChange: (v) => setNames((n) => ({ ...n, [s.id]: v })),
          onEnter: () => void join(s),
        },
        {
          k: 'button',
          label: busy === s.id ? 'بنأسس…' : 'أسّس مملكتك',
          disabled: busy === s.id,
          onTap: () => void join(s),
        },
      );
    }
    if (pending && seasonAdmin) {
      children.push({
        k: 'button',
        label: 'ابدأ الموسم',
        disabled: busy === s.id,
        onTap: () => void start(s),
      });
    }
    if (joinError?.id === s.id) children.push({ k: 'text', text: joinError.text, tone: 'bad' });
    out.push({ k: 'card', title: s.name, children });
  }
  return out;
}

/** Before the player has a kingdom: choose a season on the title screen. */
export function Seasons({ onOpenKingdom }: { onOpenKingdom: (kingdomId: string) => void }) {
  const list = useSeasonsBlocks(onOpenKingdom);
  return <PanelCanvas model={{ blocks: [...TITLE_LEAD, ...list] }} label="المواسم" />;
}
