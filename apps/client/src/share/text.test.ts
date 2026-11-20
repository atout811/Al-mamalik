import { describe, expect, it } from 'vitest';
import { shareMessage } from './text.ts';

describe('shareMessage', () => {
  it('names the fight, the outcome and ends with the link', () => {
    const m = shareMessage(
      { regionName: 'الوادي', attackerName: 'أ', defenderName: null, result: 'attacker_won', captured: true },
      'https://x/s/t',
    );
    expect(m).toContain('الوادي');
    expect(m).toContain('قطاع الطرق');
    expect(m).toContain('احتل');
    expect(m).toContain('شوف تفاصيل المعركة');
    expect(m.endsWith('https://x/s/t')).toBe(true);
  });
  it('defender holding', () => {
    expect(
      shareMessage(
        { regionName: 'ر', attackerName: 'أ', defenderName: 'ب', result: 'defender_won', captured: false },
        'l',
      ),
    ).toContain('صمد');
  });
});
