import { describe, expect, it } from 'vitest';
import { MS_PER_HOUR } from '@mamalik/shared';
import { buildSummary, pointsChart } from './summary.ts';

const D = 24 * MS_PER_HOUR;

describe('summary page', () => {
  it('draws one line per kingdom and escapes names', () => {
    const svg = pointsChart(
      {
        'a<b': [
          { at: 0, points: 0 },
          { at: D, points: 10 },
        ],
        c: [
          { at: 0, points: 0 },
          { at: D, points: 5 },
        ],
      },
      0,
      21,
    );
    expect(svg.match(/<path /g)).toHaveLength(2);
    expect(svg).toContain('a&lt;b 10');
    expect(svg).not.toContain('a<b');
  });

  it('lists the table, battles with links and notes', () => {
    const html = buildSummary({
      title: 'Round X',
      startsAt: 0,
      endsAt: 21 * D,
      runMinutes: 12,
      table: [{ rank: 1, name: 'bot1', persona: 'raider', points: 40, regions: 4 }],
      series: { bot1: [{ at: 0, points: 0 }] },
      battles: [
        {
          n: 1,
          at: 2 * D,
          region: 'R',
          attacker: 'bot1',
          defender: null,
          result: 'attacker_won',
          video: 'media/b1.webm',
        },
      ],
      notes: { bot1: ['built farm'] },
      shots: [{ src: 'media/map-day1.png', caption: 'Map day 1' }],
    });
    expect(html).toContain('21-day season, played in 12 real minutes');
    expect(html).toContain('href="media/b1.webm"');
    expect(html).toContain('day 3');
    expect(html).toContain('built farm');
    expect(html).toContain('media/map-day1.png');
  });
});
