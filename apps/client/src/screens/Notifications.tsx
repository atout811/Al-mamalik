import { useEffect, useState } from 'react';
import { errorMessage } from '../format.ts';
import { currentPushState, disablePush, enablePush, type PushState } from '../push.ts';
import { Icon } from '../ui/Icon.tsx';
import { Panel } from '../ui/Shell.tsx';

/** Turns game notifications on or off and explains the iPhone install step. */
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

  const intro = (
    <Panel title="الإشعارات">
      <p className="center">
        <Icon name="bell" size={56} />
        <br />
        هنبعت لك إشعار بالجرنال ونتايج المعارك ولما البناء أو التدريب يخلص. ولو جيش اتحرك ناحية أرضك، هيتبعت
        لك إنذار وقت التحرك. المسير بياخد 3 ساعات على الأقل.
      </p>
    </Panel>
  );
  if (state === null) return intro;
  if (state === 'unsupported')
    return (
      <div className="stack">
        {intro}
        <p className="panel muted">المتصفح ده مش بيدعم الإشعارات.</p>
      </div>
    );

  return (
    <div className="stack">
      {intro}
      <section className="panel">
        {state === 'needs-install' && (
          <p>
            عشان توصلك الإشعارات على الآيفون: افتح الموقع في Safari، اضغط زر المشاركة، واختار «إضافة إلى
            الشاشة الرئيسية»، وبعدين افتح اللعبة من الأيقونة.
          </p>
        )}
        {state === 'denied' && <p>الإشعارات متقفلة من إعدادات المتصفح. افتحها من هناك لو عايزها.</p>}
        {state === 'off' && (
          <>
            <p>فعّل الإشعارات على الجهاز ده عشان تتابع وإنت برّه اللعبة.</p>
            <button className="btn" disabled={busy} onClick={() => void run(enablePush)}>
              فعّل الإشعارات
            </button>
          </>
        )}
        {state === 'on' && (
          <>
            <p>الإشعارات شغالة على الجهاز ده.</p>
            <button className="btn secondary small" disabled={busy} onClick={() => void run(disablePush)}>
              وقّفها
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    </div>
  );
}
