import { useState } from 'react';
import { supabase } from '../supabase.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from '../ui/panel/shared.ts';

/** Email sign-in: the email field is the one native input, laid over the scene. */
export function Login() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  async function submit() {
    if (!supabase || !email.trim()) return;
    setState('sending');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setState(error ? 'error' : 'sent');
  }

  const form: Block[] = [
    { k: 'text', text: 'اكتب إيميلك وهنبعتلك لينك تدخل بيه، من غير باسورد.' },
    {
      k: 'input',
      id: 'email',
      label: 'الإيميل',
      type: 'email',
      ltr: true,
      value: email,
      onChange: setEmail,
      onEnter: () => void submit(),
    },
    {
      k: 'button',
      label: state === 'sending' ? 'بنبعت…' : 'ابعتلي اللينك',
      disabled: state === 'sending',
      onTap: () => void submit(),
    },
  ];
  if (state === 'error') form.push({ k: 'text', text: 'ماقدرناش نبعت اللينك. جرب تاني.', tone: 'bad' });

  const blocks: Block[] = [
    ...TITLE_LEAD,
    state === 'sent'
      ? {
          k: 'card',
          title: 'بص على إيميلك',
          children: [
            { k: 'text', text: `بعتنالك لينك دخول على ${email.trim()}. افتحه من نفس الموبايل.` },
            { k: 'button', label: 'إيميل تاني؟', color: 'red', onTap: () => setState('idle') },
          ],
        }
      : { k: 'card', title: 'ادخل المملكة', children: form },
  ];
  return <PanelCanvas model={{ blocks }} label="تسجيل الدخول" />;
}
