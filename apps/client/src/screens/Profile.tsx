import { useState } from 'react';
import { DISPLAY_NAME_MAX, UpdateProfileCommand } from '@mamalik/shared';
import { api, type Me } from '../api.ts';
import { supabase } from '../supabase.ts';
import { errorMessage } from '../format.ts';
import { setAudioPreference } from '../ui/sound.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD, useAudioPreferences } from '../ui/panel/shared.ts';
import { useSeasonsBlocks } from './Seasons.tsx';

/** First visit: pick the name the group will see. */
export function Profile({ onSaved }: { onSaved: () => void }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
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

  const form: Block[] = [
    { k: 'text', text: 'الشلة هتشوفك بإيه؟' },
    {
      k: 'input',
      id: 'name',
      label: 'اسمك',
      value: name,
      maxLength: DISPLAY_NAME_MAX,
      onChange: setName,
      onEnter: () => void submit(),
    },
    { k: 'button', label: 'يلا', disabled: busy, onTap: () => void submit() },
  ];
  if (error) form.push({ k: 'text', text: error, tone: 'bad' });
  return (
    <PanelCanvas
      model={{ blocks: [...TITLE_LEAD, { k: 'card', title: 'أهلاً بيك', children: form }] }}
      label="أهلاً بيك"
    />
  );
}

/** The account page: who you are, sound, signing out, then your seasons. */
export function Account({
  me,
  onOpenKingdom,
  currentKingdomId,
}: {
  me: Me;
  onOpenKingdom: (kingdomId: string) => void;
  currentKingdomId: string | null;
}) {
  const { muted, music } = useAudioPreferences();
  const seasons = useSeasonsBlocks(onOpenKingdom, currentKingdomId);
  const who: Block[] = [{ k: 'heading', text: me.player?.displayName ?? '' }];
  if (me.email) who.push({ k: 'text', text: me.email, tone: 'muted' });
  who.push(
    {
      k: 'row',
      title: 'الصوت',
      value: muted ? 'مكتوم' : 'شغال',
      onTap: () => setAudioPreference('muted', !muted),
    },
    {
      k: 'row',
      title: 'الموسيقى',
      value: music ? 'شغالة' : 'مقفولة',
      onTap: () => setAudioPreference('music', !music),
    },
    { k: 'button', label: 'خروج', color: 'red', onTap: () => void supabase?.auth.signOut() },
  );
  const blocks: Block[] = [
    { k: 'title', text: 'حسابي', color: 'purple' },
    { k: 'card', children: who },
    ...seasons,
  ];
  return <PanelCanvas model={{ blocks }} label="حسابي" />;
}
