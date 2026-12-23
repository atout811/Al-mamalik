import { describe, expect, it } from 'vitest';
import type { ScoutReport } from '@mamalik/shared';
import { arDigits } from '../digits.ts';
import { boardReport, latestReport, reportAge } from './scoutText.ts';

const HOUR = 3_600_000;
const report: ScoutReport = {
  approxTotal: 80,
  majority: null,
  mix: { many: ['archer'], some: [], few: ['cavalry', 'hakim'] },
  fortLevel: 0,
  scoutedAt: 0,
  nextScoutAt: 6 * HOUR,
};

describe('the scout in words', () => {
  it('leaves out a word with nobody in it', () => {
    expect(boardReport(report, 2 * HOUR)).toEqual([
      arDigits('الكشّاف من ساعتين: حوالي 80 جندي، من غير حصن'),
      'كتير: وتر',
      'قليل: برق، بلسم',
    ]);
  });
  it('tells its age, and the newer report wins', () => {
    expect(reportAge(report, HOUR / 2)).toBe('من أقل من ساعة');
    expect(reportAge(report, 5 * HOUR)).toBe(arDigits('من 5 ساعات'));
    expect(reportAge(report, 26 * HOUR)).toBe(arDigits('من 26 ساعة'));
    const newer = { ...report, scoutedAt: HOUR };
    expect(latestReport(report, newer)).toBe(newer);
    expect(latestReport(undefined, report)).toBe(report);
    expect(latestReport()).toBeUndefined();
  });
});
