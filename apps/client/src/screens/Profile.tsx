import { useState, type FormEvent } from 'react';
import { DISPLAY_NAME_MAX, UpdateProfileCommand } from '@mamalik/shared';
import { api } from '../api.ts';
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
    <form className="card" onSubmit={submit}>
      <h2>أهلاً بيك</h2>
      <p>الشلة هتشوفك بإيه؟</p>
      <label>
        اسمك
        <input value={name} maxLength={DISPLAY_NAME_MAX} onChange={(e) => setName(e.target.value)} required />
      </label>
      <button type="submit" disabled={busy}>
        يلا
      </button>
      {error && <p className="error">{error}</p>}
    </form>
  );
}
