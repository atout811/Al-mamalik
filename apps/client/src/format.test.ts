import { describe, expect, it } from 'vitest';
import { errorMessage, formatDeadline, formatDuration, formatGameTime } from './format.ts';

describe('formatDuration', () => {
  it('shows the two largest units', () => {
    expect(formatDuration(45_000)).toBe('45 ثانية');
    expect(formatDuration(249_000)).toBe('4 دقايق و9 ثواني');
    expect(formatDuration(7_500_000)).toBe('ساعتين و5 دقايق');
    expect(formatDuration(7_200_000)).toBe('ساعتين');
    expect(formatDuration(10_800_000)).toBe('3 ساعات');
    expect(formatDuration(1_800_000)).toBe('نص ساعة');
    expect(formatDuration(900_000)).toBe('ربع ساعة');
    expect(formatDuration(5_400_000)).toBe('ساعة ونص');
    expect(formatDuration(120_000)).toBe('دقيقتين');
    expect(formatDuration(43_200_000)).toBe('12 ساعة');
    expect(formatDuration(7_260_000)).toBe('ساعتين ودقيقة');
    expect(formatDuration(-5)).toBe('0 ثانية');
  });
});

describe('format', () => {
  it('shows game time in Cairo with Latin digits', () => {
    // 20:00 UTC = 22:00 Cairo in November
    const text = formatGameTime(Date.UTC(2026, 10, 29, 20, 0));
    expect(text).toContain('29');
    expect(text).toContain('10 بالليل');
    expect(text).toMatch(/نوفمبر/);
  });

  it('uses spoken clock words for longer waits and keeps short waits relative', () => {
    const now = Date.UTC(2026, 10, 29, 11, 0);
    expect(formatDeadline(now + 30_000, now)).toBe('خلال أقل من دقيقة');
    expect(formatDeadline(now + 7_200_000, now)).toBe('بعد ساعتين');
    expect(formatDeadline(now + 10_800_000, now)).toContain('4 العصر');
  });

  it('maps API error codes to Arabic, with a fallback', () => {
    expect(errorMessage({ code: 'season_closed' })).toBe('الموسم ده خلص.');
    expect(errorMessage(new Error('boom'))).toContain('مشكلة');
    expect(errorMessage({ code: 'bad_request', details: { need: ['units.spearman'] } })).toBe(
      errorMessage({ code: 'bad_request' }),
    );
    expect(errorMessage({ code: 'order_finished', details: { have: 'completed' } })).toContain('المتاح خلص');
    expect(errorMessage({ code: 'beast_wait' })).toBe('محاولاتك خلصت. بيجيلك محاولة كل ساعة.');
  });
});
