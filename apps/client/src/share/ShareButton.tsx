import { useState } from 'react';
import { api, shareUrl, type SharedBattleView } from '../api.ts';
import { errorMessage } from '../format.ts';
import { copyText, shareMessage } from './text.ts';

/** Makes (or reuses) the battle's link and copies a ready WhatsApp message with it. */
export function ShareButton({
  battleId,
  battle,
}: {
  battleId: string;
  battle: Omit<SharedBattleView, 'log' | 'foughtAt'>;
}) {
  const [state, setState] = useState<'idle' | 'busy' | 'ok' | 'fail'>('idle');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const done = (s: 'ok' | 'fail') => {
    setState(s);
    setTimeout(() => setState('idle'), 2500);
  };
  const copy = async () => {
    setState('busy');
    setErr(null);
    try {
      const { token } = await api.shareBattle(battleId);
      const text = shareMessage(battle, shareUrl(token));
      setMsg(text);
      done((await copyText(text)) ? 'ok' : 'fail');
    } catch (e) {
      setErr(errorMessage(e));
      setState('idle');
    }
  };
  const revoke = async () => {
    try {
      await api.unshareBattle(battleId);
      setMsg(null);
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  return (
    <div className="share-box">
      <button className="btn small" onClick={copy} disabled={state === 'busy'}>
        {state === 'ok' ? 'اتنسخ ✓' : state === 'fail' ? 'انسخه بإيدك' : 'انسخ لينك للواتس'}
      </button>
      {msg && (
        <>
          <button className="btn small secondary" onClick={revoke}>
            الغي اللينك
          </button>
          <pre className="journal-text">{msg}</pre>
        </>
      )}
      {err && <small className="error">{err}</small>}
    </div>
  );
}
