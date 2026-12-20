import { useState } from 'react';
import { DISPLAY_NAME_MAX, UpdateProfileCommand } from '@mamalik/shared';
import { api } from '../api.ts';
import { errorMessage } from '../format.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from '../ui/panel/shared.ts';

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
