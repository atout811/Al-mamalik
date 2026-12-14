import { useEffect, useState } from 'react';
import { supabase } from '../supabase.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';
import { TITLE_LEAD } from '../ui/panel/shared.ts';

type LoginState = 'idle' | 'sending' | 'sent' | 'emailError' | 'redirecting' | 'googleError';

/** The email field is the one native input, laid over the scene. */
export function Login() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<LoginState>('idle');
  const busy = state === 'sending' || state === 'redirecting';

  useEffect(() => {
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) setState((current) => (current === 'redirecting' ? 'idle' : current));
    };
    window.addEventListener('pageshow', resume);
    return () => window.removeEventListener('pageshow', resume);
  }, []);

  async function submit() {
    if (!supabase || busy || !email.trim()) return;
    setState('sending');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setState(error ? 'emailError' : 'sent');
  }

  async function signInWithGoogle() {
    if (!supabase || busy) return;
    setState('redirecting');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' } },
    });
    if (error) setState('googleError');
  }

  const form: Block[] = [
    {
      k: 'button',
      label: state === 'redirecting' ? 'بنفتح Google…' : 'ادخل بـ Google',
      disabled: busy,
      onTap: () => void signInWithGoogle(),
    },
    { k: 'text', text: 'أو اكتب إيميلك وهنبعتلك لينك دخول.' },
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
      disabled: busy,
      onTap: () => void submit(),
    },
  ];
  if (state === 'emailError') form.push({ k: 'text', text: 'ماقدرناش نبعت اللينك. جرب تاني.', tone: 'bad' });
  if (state === 'googleError') {
    form.push({ k: 'text', text: 'ماقدرناش نفتح تسجيل الدخول بـ Google. جرب تاني.', tone: 'bad' });
  }

  const blocks: Block[] = [
    ...TITLE_LEAD,
    state === 'sent'
      ? {
          k: 'card',
          title: 'بص على إيميلك',
          children: [
            { k: 'text', text: `بعتنالك لينك دخول على ${email.trim()}. افتحه من نفس الموبايل.` },
            { k: 'button', label: 'إيميل تاني؟', color: 'blue', onTap: () => setState('idle') },
          ],
        }
      : { k: 'card', title: 'ادخل المملكة', children: form },
  ];
  return <PanelCanvas model={{ blocks }} label="تسجيل الدخول" />;
}
