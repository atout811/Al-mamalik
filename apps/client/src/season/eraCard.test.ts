import { describe, expect, it } from 'vitest';
import type { SeasonMapView } from '@mamalik/shared';
import { eraSoonText, markOpeningsSeen, unseenOpenings } from './eraCard.ts';
import { attackOption, marchTargets } from './marchView.ts';

const HOUR = 3_600_000;
const plan = { warAt: 100 * HOUR, secretsAt: 124 * HOUR, castleAt: 172 * HOUR };
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};

describe('era card', () => {
  it('shows each opening once, newest first, and nothing in a season without a plan', () => {
    const s = memory();
    expect(unseenOpenings(s, 'a', plan, plan.warAt - 1)).toEqual([]);
    expect(unseenOpenings(s, 'a', plan, plan.secretsAt)).toEqual(['secrets', 'war']);
    markOpeningsSeen(s, 'a', plan.secretsAt);
    expect(unseenOpenings(s, 'a', plan, plan.castleAt - 1)).toEqual([]);
    expect(unseenOpenings(s, 'a', plan, plan.castleAt)).toEqual(['castle']);
    expect(unseenOpenings(s, 'a', undefined, plan.castleAt)).toEqual([]);
  });

  it('counts down on the map only in the last 12 hours', () => {
    expect(eraSoonText(plan, plan.warAt - 13 * HOUR)).toBeNull();
    expect(eraSoonText(plan, plan.warAt - 2 * HOUR)).toContain('الحرب بتفتح بعد');
    expect(eraSoonText(plan, plan.castleAt)).toBeNull();
  });
});

describe('the first era on the map', () => {
  const region = (id: string, ownerId: string | null) => ({
    id,
    ownerId,
    name: id,
    fog: 'visible',
    garrison: { archer: 30 },
    slots: [],
    sites: [],
  });
  const map = {
    myKingdomId: 'me',
    season: { eraPlan: plan },
    regions: [region('home', 'me'), region('rival', 'you'), region('wild', null)],
    roads: [
      ['home', 'rival'],
      ['home', 'wild'],
    ],
    armies: [],
  } as unknown as SeasonMapView;

  it('offers neutral land only until the war opens', () => {
    expect(marchTargets(map, 'home', plan.warAt - 1)).toEqual(['wild']);
    expect(marchTargets(map, 'home', plan.warAt).sort()).toEqual(['rival', 'wild']);
    expect(attackOption(map, 'rival', plan.warAt - 1)).toEqual({ kind: 'era_peace', until: plan.warAt });
  });
});
