/**
 * Push notifications on the season map (batch 1): the menu row, the one-time prompt after the first build order,
 * the sheet with the iPhone "Add to Home Screen" steps, and the bell's "off" marker. Plain data; the Phaser
 * sheet is built from the panel kit.
 */
import type { PushState } from '../push.ts';
import type { Block, PanelModel } from '../ui/panel/blocks.ts';

export const PUSH_PROMPT_KEY = 'mamalik.push-prompted';

/** The bell shows a small "off" marker only while push can be turned on but is not (never while unknown). */
export const pushIsOff = (s: PushState | null): boolean =>
  s === 'off' || s === 'needs-install' || s === 'denied';

/** Ask once, right after the first build order, and only where asking can help. */
export const shouldPromptPush = (s: PushState | null, alreadyAsked: boolean): boolean =>
  !alreadyAsked && (s === 'off' || s === 'needs-install');

/** The menu row's second line and value for each state. */
export function pushRow(s: PushState | null): { subtitle: string; value: string } {
  switch (s) {
    case 'on':
      return { subtitle: 'شغّالة: هتتنبه لما حد يهجم عليك وقت ما بنا يخلص', value: 'شغّالة' };
    case 'needs-install':
      return { subtitle: 'على الآيفون لازم تضيف اللعبة للشاشة الرئيسية الأول', value: '‹' };
    case 'denied':
      return { subtitle: 'المتصفح مانعها: اسمح بيها من إعدادات الموقع', value: 'متوقفة' };
    case 'unsupported':
      return { subtitle: 'المتصفح ده مش بيدعم الإشعارات', value: '—' };
    case 'off':
      return { subtitle: 'متوقفة: دوس علشان تتنبه لما حد يهجم عليك', value: 'متوقفة' };
    default:
      return { subtitle: 'بنشوف حالتها…', value: '…' };
  }
}

export const INSTALL_STEPS = [
  'افتح اللعبة في Safari.',
  'دوس زرار المشاركة (المربع اللي فيه سهم لفوق) أسفل الشاشة.',
  'اختار «إضافة إلى الشاشة الرئيسية» وبعدين «إضافة».',
  'افتح اللعبة من الأيقونة الجديدة وفعّل الإشعارات من القايمة.',
] as const;

export type PushSheetUi = {
  state: PushState | null;
  busy: boolean;
  /** The prompt after the first build order, or the menu's settings page. */
  prompt: boolean;
  onEnable: () => void;
  onLater: () => void;
  onClose: () => void;
};

/** The sheet: what push does, the enable button, or the install steps / the blocked-browser hint. */
export function pushSheet(ui: PushSheetUi): PanelModel {
  const blocks: Block[] = [
    {
      k: 'text',
      text: ui.prompt
        ? 'عايز تتنبه لما حد يهجم عليك؟'
        : 'هنبعتلك تنبيه لما جيش يطلع عليك، ولما البنا والتدريب يخلصوا.',
      size: 17,
    },
  ];
  if (ui.state === 'needs-install') {
    blocks.push(
      {
        k: 'text',
        text: 'على الآيفون الإشعارات بتشتغل بعد ما تضيف اللعبة للشاشة الرئيسية:',
        size: 14,
        tone: 'muted',
      },
      ...INSTALL_STEPS.map((t, i): Block => ({ k: 'text', text: `${i + 1}. ${t}`, size: 15 })),
      { k: 'button', label: 'تمام', color: 'blue', onTap: ui.onClose },
    );
  } else if (ui.state === 'denied') {
    blocks.push(
      {
        k: 'text',
        text: 'المتصفح مانع الإشعارات للموقع ده. افتح إعدادات الموقع (القفل جنب العنوان) واسمح بيها، وارجع.',
        size: 14,
        tone: 'bad',
      },
      { k: 'button', label: 'تمام', color: 'blue', onTap: ui.onClose },
    );
  } else if (ui.state === 'unsupported') {
    blocks.push(
      { k: 'text', text: 'المتصفح ده مش بيدعم الإشعارات.', size: 14, tone: 'muted' },
      { k: 'button', label: 'تمام', color: 'blue', onTap: ui.onClose },
    );
  } else {
    blocks.push({
      k: 'buttons',
      items: [
        { label: ui.prompt ? 'مش دلوقتي' : 'إلغاء', color: 'grey', onTap: ui.onLater },
        {
          label: ui.busy ? 'ثانية…' : 'فعّل الإشعارات',
          color: 'blue',
          onTap: () => !ui.busy && ui.onEnable(),
        },
      ],
    });
  }
  return { title: 'الإشعارات', maxHeight: 0.7, onClose: ui.onClose, blocks };
}

/** The lobby's notifications card: one line, plus the enable button or the iPhone steps when they help. */
export function pushCard(state: PushState | null, busy: boolean, onEnable: () => void): Block {
  const children: Block[] = [
    { k: 'text', text: pushRow(state).subtitle, size: 14, tone: state === 'on' ? 'good' : 'muted' },
  ];
  if (state === 'off')
    children.push({
      k: 'button',
      label: busy ? 'ثانية…' : 'فعّل الإشعارات',
      color: 'blue',
      onTap: () => !busy && onEnable(),
    });
  if (state === 'needs-install')
    children.push(...INSTALL_STEPS.map((t, i): Block => ({ k: 'text', text: `${i + 1}. ${t}`, size: 14 })));
  return { k: 'card', title: 'الإشعارات', children };
}
