import { useState } from 'react';
import { api, shareUrl, type KingdomView, type SharedBattleView } from '../api.ts';
import { errorMessage } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { copyText, shareMessage } from './text.ts';

type Battle = Omit<SharedBattleView, 'log' | 'foughtAt'>;
type ShareState = { state: 'idle' | 'busy' | 'ok' | 'fail'; msg: string | null; err: string | null };
const IDLE: ShareState = { state: 'idle', msg: null, err: null };

export function battleShareInfo(kingdomName: string, battle: KingdomView['battles'][number]): Battle {
  const attacker = battle.role === 'attacker';
  return {
    regionName: battle.regionName,
    attackerName: attacker ? kingdomName : (battle.opponentName ?? 'قطاع الطرق'),
    defenderName: attacker ? battle.opponentName : kingdomName,
    result: battle.result,
    captured: battle.captured,
  };
}

/**
 * "Copy a WhatsApp link" for finished battles. Returns a function that gives the kit buttons for one battle:
 * make (or reuse) the link and copy a ready message, or cancel the link.
 */
export function useBattleShare(compact = false): (battleId: string, battle: Battle) => Block[] {
  const [all, setAll] = useState<Record<string, ShareState>>({});
  const set = (id: string, patch: Partial<ShareState>) =>
    setAll((a) => ({ ...a, [id]: { ...(a[id] ?? IDLE), ...patch } }));

  return (battleId, battle) => {
    const s = all[battleId] ?? IDLE;
    const done = (ok: boolean) => {
      set(battleId, { state: ok ? 'ok' : 'fail' });
      if (ok) setTimeout(() => set(battleId, { state: 'idle' }), 2500);
    };
    const copy = async () => {
      set(battleId, { state: 'busy', err: null });
      try {
        const message =
          s.state === 'fail' && s.msg
            ? s.msg
            : api.shareBattle(battleId).then(({ token }) => shareMessage(battle, shareUrl(token)));
        const copying = copyText(message);
        const text = await message;
        set(battleId, { msg: text });
        done(await copying);
      } catch (e) {
        set(battleId, { err: errorMessage(e), state: 'idle' });
      }
    };
    const revoke = async () => {
      try {
        await api.unshareBattle(battleId);
        set(battleId, { msg: null });
      } catch (e) {
        set(battleId, { err: errorMessage(e) });
      }
    };
    const copyButton = {
      label:
        s.state === 'ok'
          ? 'اتنسخ ✓'
          : s.state === 'fail'
            ? 'انسخ تاني'
            : compact
              ? 'شارك مع الجروب'
              : 'انسخ لينك للواتس',
      disabled: s.state === 'busy',
      onTap: () => void copy(),
    };
    const out: Block[] = compact
      ? [{ k: 'chips', items: [copyButton] }]
      : [
          {
            k: 'buttons',
            items: [
              copyButton,
              ...(s.msg ? [{ label: 'الغي اللينك', color: 'red' as const, onTap: () => void revoke() }] : []),
            ],
          },
        ];
    if (s.msg && (!compact || s.state === 'fail'))
      out.push({ k: 'text', text: s.msg, size: 14, tone: 'muted' });
    if (s.err) out.push({ k: 'text', text: s.err, tone: 'bad' });
    return out;
  };
}
