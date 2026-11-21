import { describe, expect, it } from 'vitest';
import {
  errorMessage,
  formatAmount,
  formatCompact,
  formatDuration,
  formatGameTime,
  formatPerHour,
  formatRate,
} from './format.ts';

describe('formatDuration', () => {
  it('shows the two largest units', () => {
    expect(formatDuration(45_000)).toBe('45ث');
    expect(formatDuration(249_000)).toBe('4د 09ث');
    expect(formatDuration(7_500_000)).toBe('2س 05د');
    expect(formatDuration(-5)).toBe('0ث');
  });
});

describe('format', () => {
  it('floors amounts and adds separators', () => {
    expect(formatAmount(1234.99)).toBe('1,234');
    expect(formatAmount(0.4)).toBe('0');
  });

  it('formats rates with a sign', () => {
    expect(formatRate(30)).toBe('+30/ساعة');
    expect(formatRate(-12.34)).toBe('-12.3/ساعة');
    expect(formatRate(0)).toBe('0/ساعة');
  });

  it('shows game time in Cairo with Latin digits', () => {
    // 20:00 UTC = 22:00 Cairo in November
    const text = formatGameTime(Date.UTC(2026, 10, 29, 20, 0));
    expect(text).toContain('29');
    expect(text).toContain('10');
    expect(text).toMatch(/نوفمبر/);
  });

  it('maps API error codes to Arabic, with a fallback', () => {
    expect(errorMessage({ code: 'season_full' })).toBe('الموسم ده اتملى.');
    expect(errorMessage(new Error('boom'))).toContain('مشكلة');
  });
});

describe('formatPerHour', () => {
  it('shows a sign for gains and keeps one decimal', () => {
    expect(formatPerHour(30)).toBe('+30');
    expect(formatPerHour(-2.54)).toBe('-2.5');
    expect(formatPerHour(0)).toBe('0');
  });
});

describe('formatCompact', () => {
  it('shortens big numbers for the HUD', () => {
    expect([0, 950, 1200, 9999, 12_345, 1_450_000].map(formatCompact)).toEqual([
      '0',
      '950',
      '1.2k',
      '9.9k',
      '12k',
      '1.4M',
    ]);
  });
});
