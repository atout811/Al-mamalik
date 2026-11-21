import { describe, expect, it } from 'vitest';
import type { Completion } from '@mamalik/shared';
import { momentCue, newFeedback } from './moments.ts';

type Snapshot = Parameters<typeof newFeedback>[0];
const empty: Snapshot = {
  results: [],
  queue: [],
  training: [],
  armies: [],
  incoming: [],
  sieges: [],
  fort: { pieces: [], order: null },
};
const march: Snapshot['armies'][number] = {
  id: 'army',
  status: 'marching',
  regionId: null,
  targetRegionId: 'camp',
  departsAt: 100,
  arrivesAt: 200,
  path: ['capital', 'camp'],
  units: { spearman: 10 },
};
const battle: Extract<Completion, { kind: 'battle' }> = {
  kind: 'battle',
  id: 'battle:report',
  at: 200,
  line: 'احتليت الإقليم · إقليم جديد',
  regionId: 'camp',
  battleId: 'report',
  won: true,
  tookRegion: true,
};
const name = (id: string) => id;

describe('live feedback', () => {
  it('animates a whole army moving with the same ID as the stationed army', () => {
    const home: Snapshot['armies'][number] = {
      ...march,
      status: 'stationed',
      regionId: 'capital',
      targetRegionId: null,
      departsAt: null,
      arrivesAt: null,
      path: null,
    };
    const result = newFeedback({ ...empty, armies: [home] }, { ...empty, armies: [march] }, 100, name);
    expect(result.moments).toMatchObject([{ kind: 'march', armyId: home.id, regionId: 'capital' }]);
  });

  it('anchors a new column at its source and keeps unchanged snapshots silent', () => {
    const underway = { ...empty, armies: [march] };
    expect(newFeedback(empty, underway, 100, name)).toEqual({
      starts: [],
      moments: [
        {
          kind: 'march',
          id: `march:army:${march.departsAt}`,
          armyId: 'army',
          at: 100,
          regionId: 'capital',
          nextRegionId: 'camp',
          line: '10 جندي اتحركوا ناحية camp',
        },
      ],
    });
    expect(newFeedback(underway, underway, 205, name)).toEqual({ starts: [], moments: [] });
  });

  it('pairs a confirmed battle arrival with the original result line and capture metadata', () => {
    const result = { ...empty, results: [battle] };
    const feedback = newFeedback({ ...empty, armies: [march] }, result, 200, name);
    expect(feedback.moments).toEqual([{ ...battle, arrival: true }]);
    expect(momentCue(battle)).toBe('win');
    expect(momentCue({ ...battle, won: false, tookRegion: false })).toBe('lose');
    expect(newFeedback(result, result, 250, name).moments).toEqual([]);
  });

  it('only signals a friendly arrival when the march resolves and troops are stationed', () => {
    const underway = { ...empty, armies: [march] };
    const stationed = {
      ...empty,
      armies: [
        {
          ...march,
          status: 'stationed' as const,
          regionId: 'camp',
          targetRegionId: null,
          path: null,
          departsAt: null,
          arrivesAt: null,
        },
      ],
    };
    expect(newFeedback(underway, stationed, 190, name).moments).toEqual([]);
    expect(newFeedback(underway, empty, 200, name).moments).toEqual([]);
    expect(newFeedback(underway, stationed, 200, name).moments).toEqual([
      { kind: 'arrival', id: `arrival:army:${march.arrivesAt}`, at: 200, line: 'جيشك وصل لـ camp' },
    ]);
  });
});
