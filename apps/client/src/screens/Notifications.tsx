import { useEffect, useState } from 'react';
import { errorMessage } from '../format.ts';
import { currentPushState, disablePush, enablePush, type PushState } from '../push.ts';

/** Turns "building finished" notifications on or off, and explains the iPhone install step. */
export function Notifications() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    currentPushState()
      .then(setState)
      .catch(() => setState('unsupported'));
  }, []);

  const run = async (action: () => Promise<PushState>) => {
    setBusy(true);
    setError(null);
    try {
      setState(await action());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (state === null || state === 'unsupported') return null;

  return (
    <section className="card">
      {state === 'needs-install' && (
        <p>
          عشان توصلك الإشعارات على الآيفون: افتح الموقع في Safari، اضغط زر المشاركة، واختار «إضافة إلى الشاشة
          الرئيسية»، وبعدين افتح اللعبة من الأيقونة.
        </p>
      )}
      {state === 'denied' && <p>الإشعارات متقفلة من إعدادات المتصفح. افتحها من هناك لو عايزها.</p>}
      {state === 'off' && (
        <>
          <p>عايز نبلغك لما البناء يخلص؟</p>
          <button disabled={busy} onClick={() => void run(enablePush)}>
            فعّل الإشعارات
          </button>
        </>
      )}
      {state === 'on' && (
        <>
          <p>الإشعارات شغالة على الجهاز ده.</p>
          <button className="link" disabled={busy} onClick={() => void run(disablePush)}>
            وقّفها
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
