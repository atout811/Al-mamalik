import { describe, expect, it } from 'vitest';
import type { UnitCounts } from '../army/march.ts';
import { TERRAIN_IDS } from '../config/terrain.ts';
import { snapshotFromLog } from './plan.ts';
import {
  fieldBattleDefence,
  fieldDeployment,
  fieldFort,
  regionField,
  type RegionFieldOrders,
} from './regionField.ts';
import { simulateBattleV2 } from './sim.ts';
import type { ApproachSide, SiegeLog } from './types.ts';

function fight(attacker: UnitCounts, defender: UnitCounts, side: ApproachSide, orders: RegionFieldOrders) {
  const def = fieldBattleDefence('forest', 0, defender, orders);
  return simulateBattleV2(
    attacker,
    { side },
    def.layout,
    def.garrison,
    { terrain: 'forest', field: def.field },
    'field-golden',
  ).log;
}

const golden = (log: SiegeLog) => [
  log.outcome,
  log.ending,
  log.endTick,
  log.attackerAfter,
  log.defenderAfter,
];

describe('region fields', () => {
  it('gives every terrain four or five distinct positions and builds a compact fort by tier', () => {
    for (const terrain of TERRAIN_IDS) {
      const positions = regionField(terrain);
      expect([4, 5]).toContain(positions.length);
      expect(new Set(positions.map(({ col, row }) => `${col},${row}`)).size).toBe(positions.length);
      expect(regionField(terrain)).toEqual(positions);
    }
    expect(regionField('river').map((p) => p.kind)).toEqual(['hill', 'bridge', 'road', 'ford', 'camp']);
    expect(fieldFort('river', 0)).toEqual([]);
    expect(fieldFort('river', 1).some((p) => p.kind === 'wall_wood')).toBe(true);
    expect(fieldFort('river', 2).some((p) => p.kind === 'moat')).toBe(true);
    expect(fieldFort('river', 3).some((p) => p.kind === 'wall_stone')).toBe(true);
  });

  it('clamps out-of-date assignments in position order and puts extra arrivals in camp', () => {
    const posts = fieldDeployment(
      'forest',
      { archer: 8, spearman: 7 },
      {
        stance: 'hold',
        placements: { south: { archer: 8 }, north: { archer: 6 } },
      },
    );
    expect(
      posts.filter((p) => Object.values(p.units).some(Number)).map(({ id, units }) => [id, units]),
    ).toEqual([
      ['north', { archer: 6 }],
      ['south', { archer: 2 }],
      ['camp', { archer: 0, spearman: 7 }],
    ]);
  });

  it('golden: moving the archers or approaching from the opposite road flips the result', () => {
    const attackers = { archer: 34 };
    const defenders = { archer: 14, spearman: 14 };
    const hill = { stance: 'hold', placements: { north: { archer: 14 } } } as const;
    const held = fight(attackers, defenders, 'N', hill);
    expect(golden(held)).toEqual(['defender_won', 'attackers_wiped', 22, {}, { archer: 3, spearman: 14 }]);
    expect(fight(attackers, defenders, 'N', hill)).toEqual(held);
    expect(
      golden(
        fight(attackers, defenders, 'N', {
          stance: 'hold',
          placements: { south: { archer: 14 } },
        }),
      ),
    ).toEqual(['attacker_won', 'defenders_wiped', 31, { archer: 25 }, {}]);
    expect(golden(fight(attackers, defenders, 'S', hill))).toEqual([
      'attacker_won',
      'defenders_wiped',
      37,
      { archer: 8 },
      {},
    ]);
    const delay = fight(attackers, defenders, 'N', { ...hill, stance: 'delay', fallbackLossPct: 10 });
    expect(golden(delay)).toEqual([
      'attacker_won',
      'defender_retreat',
      14,
      { archer: 11 },
      { archer: 10, spearman: 14 },
    ]);
    expect(delay.events).toContainEqual({ t: 14, type: 'retreat', side: 'defender', lostShare: 4 / 28 });
  });

  it('golden: forest ambush wins a fight the same defenders lose with hold', () => {
    const attackers = { archer: 15 };
    const defenders = { swordsman: 10 };
    const placements = { south: defenders };
    expect(golden(fight(attackers, defenders, 'S', { stance: 'hold', placements }))).toEqual([
      'attacker_won',
      'defenders_wiped',
      16,
      attackers,
      {},
    ]);
    const ambush = fight(attackers, defenders, 'S', { stance: 'ambush', placements });
    expect(golden(ambush)).toEqual(['defender_won', 'attackers_wiped', 21, {}, { swordsman: 6 }]);
    expect(ambush.events.find((e) => e.type === 'melee' || e.type === 'shoot')).toMatchObject({
      type: 'melee',
      squad: expect.stringMatching(/^D/),
      target: expect.stringMatching(/^A/),
    });
    expect(snapshotFromLog(ambush, 'field', 0).units).toEqual({});
  });
});
