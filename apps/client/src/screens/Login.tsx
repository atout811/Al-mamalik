import { useState, type FormEvent } from 'react';
import { supabase } from '../supabase.ts';

export function Login() {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!supabase) return;
    setState('sending');
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    setState(error ? 'error' : 'sent');
  }

  if (state === 'sent') {
    return (
      <section className="panel">
        <h2>بص على إيميلك</h2>
        <p>
          بعتنالك لينك دخول على <bdi dir="ltr">{email}</bdi>. افتحه من نفس الموبايل.
        </p>
        <button className="btn secondary small" onClick={() => setState('idle')}>
          إيميل تاني؟
        </button>
      </section>
    );
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2>ادخل المملكة</h2>
      <p>اكتب إيميلك وهنبعتلك لينك تدخل بيه، من غير باسورد.</p>
      <label>
        الإيميل
        <input
          type="email"
          dir="ltr"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <button className="btn" type="submit" disabled={state === 'sending'}>
        {state === 'sending' ? 'بنبعت…' : 'ابعتلي اللينك'}
      </button>
      {state === 'error' && <p className="error">ماقدرناش نبعت اللينك. جرب تاني.</p>}
    </form>
  );
}
