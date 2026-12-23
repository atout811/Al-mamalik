/**
 * Push notifications on the season map (batch 1): the menu row, the one-time prompt after the first build order,
 * the sheet with the iPhone "Add to Home Screen" steps, and the bell's "off" marker. Plain data; the Phaser
 * sheet is built from the panel kit.
 */
import type { PushLevel } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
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
      return { subtitle: 'اختار إيه اللي يوصلك', value: 'شغّالة' };
    case 'needs-install':
      return { subtitle: 'ضيف اللعبة للشاشة الرئيسية', value: '‹' };
    case 'denied':
      return { subtitle: 'اسمح بيها من إعدادات الموقع', value: 'متوقفة' };
    case 'unsupported':
      return { subtitle: 'المتصفح ده مش بيدعمها', value: '—' };
    case 'server-off':
      return { subtitle: 'مش متفعلة على السيرفر لسه', value: '—' };
    case 'off':
      return { subtitle: 'دوس عشان تتنبه لو حد هجم', value: 'متوقفة' };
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
  /** What this player gets; null while it loads. */
  level: PushLevel | null;
  onEnable: () => void;
  /** Picks what to get; from "off" it also turns this device on. */
  onLevel: (level: PushLevel) => void;
  onDisable: () => void;
  onLater: () => void;
  onClose: () => void;
};

/** The sheet: what push does, the enable button, or the install steps / the blocked-browser hint. */
export function pushSheet(ui: PushSheetUi): PanelModel {
  const blocks: Block[] = [
    {
      k: 'text',
      text: ui.prompt ? 'عايز تتنبه لما حد يهجم عليك؟' : 'إيه اللي يوصلك وانت بره اللعبة؟',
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
      ...INSTALL_STEPS.map((t, i): Block => ({ k: 'text', text: `${arDigits(i + 1)}. ${t}`, size: 15 })),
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
  } else if (ui.state === 'server-off') {
    blocks.push(
      { k: 'text', text: 'الإشعارات مش متفعلة على السيرفر لسه.', size: 14, tone: 'muted' },
      { k: 'button', label: 'تمام', color: 'blue', onTap: ui.onClose },
    );
  } else if (ui.state === 'unsupported') {
    blocks.push(
      { k: 'text', text: 'المتصفح ده مش بيدعم الإشعارات.', size: 14, tone: 'muted' },
      { k: 'button', label: 'تمام', color: 'blue', onTap: ui.onClose },
    );
  } else if (!ui.prompt) {
    blocks.push(...levelRows(ui), {
      k: 'text',
      text: 'من 2 لـ 9 الصبح مش هيوصلك غير الهجوم عليك. الباقي بيستنى للصبح.'.replace(/\d/g, arDigits),
      size: 14,
      tone: 'muted',
    });
  } else {
    blocks.push({
      k: 'buttons',
      items: [
        { label: 'مش دلوقتي', color: 'grey', onTap: ui.onLater },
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

/** The three choices; the current one is marked. "Off" is for this device, the other two for the player. */
function levelRows(ui: PushSheetUi): Block[] {
  const on = ui.state === 'on';
  const row = (title: string, subtitle: string, chosen: boolean, pick: () => void): Block => ({
    k: 'row',
    title,
    subtitle,
    value: chosen ? '✓' : '',
    h: 64,
    onTap: () => {
      if (!ui.busy && !chosen) pick();
    },
  });
  return [
    row('المهم بس', 'الهجوم والحلفاء، والباقي متجمّع', on && ui.level === 'important', () =>
      ui.onLevel('important'),
    ),
    row('كل حاجة', 'ومعاهم كل بنا وتدريب ورجوع جيش', on && ui.level === 'all', () => ui.onLevel('all')),
    row('مقفولة', 'مفيش إشعارات على الجهاز ده', !on, ui.onDisable),
  ];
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
    children.push(
      ...INSTALL_STEPS.map((t, i): Block => ({ k: 'text', text: `${arDigits(i + 1)}. ${t}`, size: 14 })),
    );
  return { k: 'card', title: 'الإشعارات', children };
}
