import { describe, expect, it } from 'vitest';
import { pushIsOff, pushRow, pushSheet, shouldPromptPush } from './pushView.ts';

describe('push view', () => {
  it('marks the bell only while push is off but possible', () => {
    expect(pushIsOff('off')).toBe(true);
    expect(pushIsOff('needs-install')).toBe(true);
    expect(pushIsOff('on')).toBe(false);
    expect(pushIsOff(null)).toBe(false);
    expect(pushIsOff('unsupported')).toBe(false);
    expect(pushIsOff('server-off')).toBe(false);
    expect(shouldPromptPush('server-off', false)).toBe(false);
    expect(pushRow('server-off').subtitle).toContain('السيرفر');
  });
  it('asks once, only where asking can help', () => {
    expect(shouldPromptPush('off', false)).toBe(true);
    expect(shouldPromptPush('off', true)).toBe(false);
    expect(shouldPromptPush('on', false)).toBe(false);
    expect(shouldPromptPush('denied', false)).toBe(false);
  });
  it('describes each state', () => {
    expect(pushRow('on').value).toBe('شغّالة');
    expect(pushRow('needs-install').subtitle).toContain('الرئيسية');
  });
  it('keeps each subtitle to one line of the More row at 360 px (no overlap with the title)', () => {
    for (const s of ['on', 'needs-install', 'denied', 'unsupported', 'server-off', 'off', null] as const)
      expect(pushRow(s).subtitle.length).toBeLessThanOrEqual(28);
  });
  it('shows the install steps on iPhone and an enable button otherwise', () => {
    const noop = () => undefined;
    const ui = {
      busy: false,
      prompt: true,
      level: null,
      onEnable: noop,
      onLevel: noop,
      onDisable: noop,
      onLater: noop,
      onClose: noop,
    };
    const ios = pushSheet({ ...ui, state: 'needs-install' });
    expect(ios.blocks.filter((b) => b.k === 'text' && /^[١-٩]\./.test(b.text))).toHaveLength(4);
    const off = pushSheet({ ...ui, state: 'off' });
    expect(off.blocks.some((b) => b.k === 'buttons')).toBe(true);
    const marked = (state: 'on' | 'off', level: 'important' | 'all') =>
      pushSheet({ ...ui, prompt: false, state, level }).blocks.flatMap((b) =>
        b.k === 'row' && b.value ? [b.title] : [],
      );
    expect(marked('on', 'important')).toEqual(['المهم بس']);
    expect(marked('on', 'all')).toEqual(['كل حاجة']);
    expect(marked('off', 'important')).toEqual(['مقفولة']);
  });
});
