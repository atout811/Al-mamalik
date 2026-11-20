import { useState, type FormEvent, type ReactNode } from 'react';
import { DISPLAY_NAME_MAX, UpdateProfileCommand } from '@mamalik/shared';
import { api, type Me } from '../api.ts';
import { supabase } from '../supabase.ts';
import { Panel, SoundToggle } from '../ui/Shell.tsx';
import { errorMessage } from '../format.ts';

export function Profile({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const parsed = UpdateProfileCommand.safeParse({ displayName: name });
    if (!parsed.success) return setError('اكتب اسم.');
    setBusy(true);
    try {
      await api.saveProfile(parsed.data.displayName);
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>أهلاً بيك</h2>
      <p>الشلة هتشوفك بإيه؟</p>
      <label>
        اسمك
        <input value={name} maxLength={DISPLAY_NAME_MAX} onChange={(e) => setName(e.target.value)} required />
      </label>
      <button className="btn" type="submit" disabled={busy}>
        يلا
      </button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

/** The profile tab: who you are, your seasons, sound, and signing out. */
export function Account({ me, seasons }: { me: Me; seasons: ReactNode }) {
  return (
    <div className="stack">
      <Panel title="حسابي">
        <p className="center">
          <strong className="player-name">{me.player?.displayName}</strong>
          {me.email && (
            <>
              <br />
              <bdi className="muted" dir="ltr">
                {me.email}
              </bdi>
            </>
          )}
        </p>
        <div className="row">
          <span>الصوت</span>
          <SoundToggle />
        </div>
        <button className="btn secondary" onClick={() => void supabase?.auth.signOut()}>
          خروج
        </button>
      </Panel>
      {seasons}
    </div>
  );
}
