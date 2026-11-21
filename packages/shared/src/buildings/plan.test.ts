import { describe, expect, it } from 'vitest';
import { BUILD_QUEUE_LENGTH, BUILD_SLOTS } from '../config/buildings.ts';
import { buildCost } from './levels.ts';
import { castleLevel, planBuild, shortfall, type PlanInput } from './plan.ts';

const capital = { id: 'cap', terrain: 'plains', hasIron: false, isCapital: true } as const;
const forest = { id: 'for', terrain: 'forest', hasIron: false, isCapital: false } as const;
const plains = { id: 'pla', terrain: 'plains', hasIron: false, isCapital: false } as const;
const mountain = { id: 'mou', terrain: 'mountain', hasIron: false, isCapital: false } as const;
const castle = (level: number) => ({ regionId: 'cap', type: 'castle', level });

const input = (over: Partial<PlanInput> & Pick<PlanInput, 'type' | 'region'>): PlanInput => ({
  buildings: [castle(1)],
  queue: [],
  ...over,
});

describe('planBuild', () => {
  it('plans a first-level farm on plains with cost and time', () => {
    const plan = planBuild(input({ type: 'farm', region: plains }));
    expect(plan).toMatchObject({ ok: true, targetLevel: 1, startsNow: true, cost: buildCost('farm', 1) });
  });

  it('plans an upgrade to the next level', () => {
    const buildings = [castle(2), { regionId: 'cap', type: 'houses', level: 1 }];
    expect(planBuild(input({ type: 'houses', region: capital, buildings }))).toMatchObject({
      ok: true,
      targetLevel: 2,
    });
  });

  it('rejects unknown and later-milestone buildings', () => {
    const bad = { ok: false, error: 'building_unavailable' };
    expect(planBuild(input({ type: 'dragon_nest', region: capital }))).toEqual(bad);
    expect(planBuild(input({ type: 'stable', region: capital }))).toEqual(bad);
  });

  it('enforces location', () => {
    const wrong = { ok: false, error: 'wrong_location' };
    // Production buildings may stand in the capital too (on its deposits, see capitalSite.ts).
    expect(planBuild(input({ type: 'farm', region: capital }))).toMatchObject({ ok: true });
    expect(planBuild(input({ type: 'houses', region: plains }))).toEqual(wrong);
  });

  it('requires a matching terrain for production buildings', () => {
    const none = { ok: false, error: 'no_production_here' };
    expect(planBuild(input({ type: 'woodcutter', region: plains }))).toEqual(none);
    expect(planBuild(input({ type: 'woodcutter', region: forest }))).toMatchObject({ ok: true });
    expect(planBuild(input({ type: 'mine', region: mountain }))).toEqual(none);
  });

  it('caps non-castle buildings at the castle level', () => {
    const buildings = [castle(1), { regionId: 'pla', type: 'farm', level: 1 }];
    expect(planBuild(input({ type: 'farm', region: plains, buildings }))).toEqual({
      ok: false,
      error: 'castle_level_too_low',
    });
    expect(planBuild(input({ type: 'castle', region: capital, buildings }))).toMatchObject({
      ok: true,
      targetLevel: 2,
    });
    expect(castleLevel([])).toBe(0);
  });

  it('stops at max level', () => {
    expect(planBuild(input({ type: 'castle', region: capital, buildings: [castle(10)] }))).toEqual({
      ok: false,
      error: 'max_level',
    });
  });

  it('refuses the same building twice at once', () => {
    const queue = [{ regionId: 'pla', type: 'farm', status: 'queued' as const }];
    expect(planBuild(input({ type: 'farm', region: plains, queue }))).toEqual({
      ok: false,
      error: 'already_building',
    });
  });

  it('queues when slots are busy and refuses when the queue is full', () => {
    const running = Array.from({ length: BUILD_SLOTS }, (_, i) => ({
      regionId: `r${i}`,
      type: 'x',
      status: 'in_progress' as const,
    }));
    expect(planBuild(input({ type: 'farm', region: plains, queue: running }))).toMatchObject({
      ok: true,
      startsNow: false,
    });
    const waiting = Array.from({ length: BUILD_QUEUE_LENGTH }, (_, i) => ({
      regionId: `w${i}`,
      type: 'x',
      status: 'queued' as const,
    }));
    expect(planBuild(input({ type: 'farm', region: plains, queue: [...running, ...waiting] }))).toEqual({
      ok: false,
      error: 'queue_full',
    });
  });
});

describe('shortfall', () => {
  const have = { food: 10, wood: 100, stone: 0, iron: 0, gold: 0, horses: 0 };
  it('lists missing resources', () => {
    expect(shortfall(have, { wood: 50, food: 20 })).toEqual(['food']);
    expect(shortfall(have, { wood: 100 })).toEqual([]);
  });
});
