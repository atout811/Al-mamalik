import { useEffect, useState } from 'react';
import { errorMessage } from '../format.ts';
import { currentPushState, disablePush, enablePush, type PushState } from '../push.ts';
import type { Block } from '../ui/panel/blocks.ts';
import { PanelCanvas } from '../ui/panel/PanelCanvas.tsx';

/** Turns game notifications on or off and explains the iPhone install step. */
export function Notifications() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    currentPushState()
      .then(setState)
      .catch((err) => {
        setState('off');
        setError(errorMessage(err));
      });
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

  const status: Block[] = [];
  if (state === 'unsupported')
    status.push({ k: 'text', text: 'المتصفح ده مش بيدعم الإشعارات.', tone: 'muted' });
  if (state === 'server-off')
    status.push({ k: 'text', text: 'الإشعارات مش متفعلة على السيرفر لسه.', tone: 'muted' });
  if (state === 'needs-install')
    status.push({
      k: 'text',
      text: 'عشان توصلك الإشعارات على الآيفون: افتح الموقع في Safari، اضغط زر المشاركة، واختار «إضافة إلى الشاشة الرئيسية»، وبعدين افتح اللعبة من الأيقونة.',
    });
  if (state === 'denied')
    status.push({ k: 'text', text: 'الإشعارات متقفلة من إعدادات المتصفح. افتحها من هناك لو عايزها.' });
  if (state === 'off')
    status.push(
      { k: 'text', text: 'فعّل الإشعارات على الجهاز ده عشان تتابع وإنت برّه اللعبة.' },
      { k: 'button', label: 'فعّل الإشعارات', disabled: busy, onTap: () => void run(enablePush) },
    );
  if (state === 'on')
    status.push(
      { k: 'text', text: 'الإشعارات شغالة على الجهاز ده.', tone: 'good' },
      { k: 'button', label: 'وقّفها', color: 'red', disabled: busy, onTap: () => void run(disablePush) },
    );
  if (error) status.push({ k: 'text', text: error, tone: 'bad' });

  const blocks: Block[] = [
    { k: 'title', text: 'الإشعارات', color: 'blue' },
    {
      k: 'card',
      children: [
        {
          k: 'text',
          center: true,
          text: 'هنبعت لك إشعار بالجرنال ونتايج المعارك والعهود والقوافل، ولما البناء أو التدريب يخلص. ولو جيش اتحرك ناحية أرضك، هيتبعت لك إنذار وقت التحرك. المسير بياخد 3 ساعات على الأقل.',
        },
      ],
    },
  ];
  if (status.length > 0) blocks.push({ k: 'card', children: status });
  return <PanelCanvas model={{ blocks }} label="الإشعارات" />;
}
