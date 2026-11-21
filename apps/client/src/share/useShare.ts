import { useState } from 'react';
import { api, shareUrl, type SharedBattleView } from '../api.ts';
import { errorMessage } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { copyText, shareMessage } from './text.ts';

type Battle = Omit<SharedBattleView, 'log' | 'foughtAt'>;
type ShareState = { state: 'idle' | 'busy' | 'ok' | 'fail'; msg: string | null; err: string | null };
const IDLE: ShareState = { state: 'idle', msg: null, err: null };

/**
 * "Copy a WhatsApp link" for finished battles. Returns a function that gives the kit buttons for one battle:
 * make (or reuse) the link and copy a ready message, or cancel the link.
 */
export function useBattleShare(): (battleId: string, battle: Battle) => Block[] {
  const [all, setAll] = useState<Record<string, ShareState>>({});
  const set = (id: string, patch: Partial<ShareState>) =>
    setAll((a) => ({ ...a, [id]: { ...(a[id] ?? IDLE), ...patch } }));

  return (battleId, battle) => {
    const s = all[battleId] ?? IDLE;
    const done = (ok: boolean) => {
      set(battleId, { state: ok ? 'ok' : 'fail' });
      setTimeout(() => set(battleId, { state: 'idle' }), 2500);
    };
    const copy = async () => {
      set(battleId, { state: 'busy', err: null });
      try {
        const { token } = await api.shareBattle(battleId);
        const text = shareMessage(battle, shareUrl(token));
        set(battleId, { msg: text });
        done(await copyText(text));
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
    const out: Block[] = [
      {
        k: 'buttons',
        items: [
          {
            label: s.state === 'ok' ? 'اتنسخ ✓' : s.state === 'fail' ? 'انسخه بإيدك' : 'انسخ لينك للواتس',
            disabled: s.state === 'busy',
            onTap: () => void copy(),
          },
          ...(s.msg ? [{ label: 'الغي اللينك', color: 'red' as const, onTap: () => void revoke() }] : []),
        ],
      },
    ];
    if (s.msg) out.push({ k: 'text', text: s.msg, size: 14, tone: 'muted' });
    if (s.err) out.push({ k: 'text', text: s.err, tone: 'bad' });
    return out;
  };
}
