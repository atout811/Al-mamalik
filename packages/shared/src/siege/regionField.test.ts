import { describe, expect, it } from 'vitest';
import type { UnitCounts } from '../army/march.ts';
import { REGION_DEFENCE } from '../config/regionField.ts';
import { TERRAIN_IDS, type TerrainId } from '../config/terrain.ts';
import { MS_PER_HOUR } from '../resources/currentAmount.ts';
import { snapshotFromLog } from './plan.ts';
import {
  fieldBattleDefence,
  fieldDeployment,
  fieldFort,
  fieldStanceAt,
  regionField,
  validateRegionFieldOrders,
  type RegionFieldOrders,
} from './regionField.ts';
import { simulateBattleV2 } from './sim.ts';
import type { ApproachSide, SiegeLog } from './types.ts';

function fight(
  attacker: UnitCounts,
  defender: UnitCounts,
  side: ApproachSide,
  orders: RegionFieldOrders,
  terrain: TerrainId = 'forest',
  revealed = false,
) {
  const def = fieldBattleDefence(terrain, 0, defender, orders, revealed);
  return simulateBattleV2(
    attacker,
    { side },
    def.layout,
    def.garrison,
    { terrain, field: def.field },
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

  it('auto places archers on the hill, spearmen at the bridge or pass and swordsmen at the forest edge', () => {
    const units = { archer: 8, spearman: 7, swordsman: 4, catapult: 1 };
    const placed = (terrain: TerrainId) =>
      fieldDeployment(terrain, units, 'auto')
        .filter((p) => Object.keys(p.units).length)
        .map(({ id, units }) => [id, units]);
    expect(placed('forest')).toEqual([
      ['north', { archer: 8 }],
      ['south', { swordsman: 4 }],
      ['camp', { spearman: 7, catapult: 1 }],
    ]);
    expect(placed('river')).toEqual([
      ['north', { archer: 8 }],
      ['south', { spearman: 7 }],
      ['camp', { swordsman: 4, catapult: 1 }],
    ]);
    expect(placed('mountain')).toEqual([
      ['north', { spearman: 7, swordsman: 4 }],
      ['west', { archer: 8 }],
      ['camp', { catapult: 1 }],
    ]);
  });

  it('limits ambush to forest and mountain and switches to delay at 24 hours', () => {
    for (const terrain of TERRAIN_IDS)
      expect(validateRegionFieldOrders(terrain, { stance: 'ambush' })).toBe(
        terrain === 'forest' || terrain === 'mountain' ? null : 'field_bad_stance',
      );
    const inactiveAt = REGION_DEFENCE.inactiveHours * MS_PER_HOUR;
    expect(fieldStanceAt('mountain', { stance: 'ambush' }, 0, inactiveAt - 1)).toBe('ambush');
    expect(fieldStanceAt('mountain', { stance: 'ambush' }, 0, inactiveAt)).toBe('delay');
    expect(fieldStanceAt('forest', null, 0, 0)).toBe('hold');
  });

  it('golden: the north approach meets the archers automatically placed on the hill', () => {
    const attackers = { archer: 24 };
    const defenders = { archer: 14, spearman: 14 };
    const hold = { stance: 'hold' } as const;
    const held = fight(attackers, defenders, 'N', hold);
    expect(golden(held)).toEqual([
      'defender_won',
      'retreat',
      28,
      { archer: 11 },
      { archer: 3, spearman: 14 },
    ]);
    expect(fight(attackers, defenders, 'N', hold)).toEqual(held);
    const stronger = { archer: 50 };
    const south = fight(stronger, defenders, 'S', hold);
    expect(south.ending).not.toBe('defender_retreat');
    const delay = fight(stronger, defenders, 'S', { stance: 'delay' });
    expect(delay.ending).toBe('defender_retreat');
    const retreat = delay.events.find((e) => e.type === 'retreat' && e.side === 'defender');
    expect(retreat?.type === 'retreat' && retreat.lostShare).toBeGreaterThanOrEqual(0.4);
    expect(Object.values(delay.defenderAfter).some(Number)).toBe(true);
    expect(fieldBattleDefence('forest', 0, defenders, { stance: 'delay' }).field.fallbackLossPct).toBe(40);
  });

  it('an unscouted ambush strikes first on both eligible terrains', () => {
    const attackers = { archer: 12 };
    const defenders = { swordsman: 10 };
    for (const terrain of ['forest', 'mountain'] as const) {
      const ambush = fight(attackers, defenders, 'S', { stance: 'ambush' }, terrain);
      expect(ambush.events.find((e) => e.type === 'melee' || e.type === 'shoot')).toMatchObject({
        type: 'melee',
        squad: expect.stringMatching(/^D/),
        target: expect.stringMatching(/^A/),
      });
      expect(snapshotFromLog(ambush, 'field', 0).units).toEqual({});
      const scouted = fight(attackers, defenders, 'S', { stance: 'ambush' }, terrain, true);
      expect(scouted.events.find((e) => e.type === 'melee' || e.type === 'shoot')).toMatchObject({
        type: 'shoot',
        squad: expect.stringMatching(/^A/),
        target: expect.stringMatching(/^D/),
      });
    }
  });
});
