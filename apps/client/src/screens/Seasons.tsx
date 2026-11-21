import { useEffect, useState } from 'react';
import { JoinSeasonCommand, KINGDOM_NAME_MAX, KINGDOM_NAME_MIN } from '@mamalik/shared';
import { api, type SeasonSummary } from '../api.ts';
import { errorMessage, formatGameTime } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from '../ui/panel/shared.ts';

/** The seasons list as panel blocks: join with a kingdom name, or open the kingdom you already have. */
export function useSeasonsBlocks(
  onOpenKingdom: (kingdomId: string) => void,
  currentKingdomId: string | null = null,
): Block[] {
  const [seasons, setSeasons] = useState<SeasonSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<{ id: string; text: string } | null>(null);

  useEffect(() => {
    api
      .seasons()
      .then((r) => setSeasons(r.seasons))
      .catch((err: unknown) => setError(errorMessage(err)));
  }, []);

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
      const { kingdomId } = await api.join(season.id, parsed.data.kingdomName);
      onOpenKingdom(kingdomId);
    } catch (err) {
      setJoinError({ id: season.id, text: errorMessage(err) });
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
    const full = s.playerCount >= s.maxPlayers;
    const current = s.myKingdomId !== null && s.myKingdomId === currentKingdomId;
    const children: Block[] = [
      {
        k: 'text',
        tone: 'muted',
        text: `بيبدأ ${formatGameTime(s.startsAt)}\nبيخلص ${formatGameTime(s.endsAt)}\nاللاعيبة: ${s.playerCount} من ${s.maxPlayers}`,
      },
    ];
    if (s.myKingdomId) {
      const id = s.myKingdomId;
      if (current) children.push({ k: 'text', text: 'ده الموسم اللي إنت فيه دلوقتي', tone: 'good' });
      else children.push({ k: 'button', label: 'افتح مملكتك', onTap: () => onOpenKingdom(id) });
    } else if (full) children.push({ k: 'text', text: 'الموسم اتملى.', tone: 'muted' });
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
      if (joinError?.id === s.id) children.push({ k: 'text', text: joinError.text, tone: 'bad' });
    }
    out.push({ k: 'card', title: s.name, children });
  }
  return out;
}

/** Before the player has a kingdom: choose a season on the title screen. */
export function Seasons({ onOpenKingdom }: { onOpenKingdom: (kingdomId: string) => void }) {
  const list = useSeasonsBlocks(onOpenKingdom);
  return <PanelCanvas model={{ blocks: [...TITLE_LEAD, ...list] }} label="المواسم" />;
}
