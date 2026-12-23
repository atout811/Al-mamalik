import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BATTLE_SIM_RANKS_V13,
  BATTLE_SIM_RANKS,
  type BattleSimRanksConfig,
  type RanksRules,
} from '../../config/battleSimRanks.ts';
import type { V6xTerrain } from '../../config/battleSimHex.ts';
import { simulateCombatRanks } from './sim.ts';
import type { CombatRanksInput, CombatRanksSquadInput, RanksEventKind } from './types.ts';

const RULES = BATTLE_SIM_RANKS;
const withRules = (rules: Partial<RanksRules>): BattleSimRanksConfig => ({
  ...RULES,
  rules: { ...RULES.rules, ...rules },
});

const squad = (
  unit: CombatRanksSquadInput['unit'],
  count: number,
  x: number,
  y: number,
  extra: Partial<CombatRanksSquadInput> = {},
): CombatRanksSquadInput => ({ unit, count, rows: 3, level: 1, x, y, ...extra });

const battle = (
  attacker: CombatRanksSquadInput[],
  defender: CombatRanksSquadInput[],
  cfg: BattleSimRanksConfig = RULES,
  seed = 'rule',
  terrain: V6xTerrain = 'plain',
) => simulateCombatRanks({ attacker, defender, terrain, seed }, cfg);

const events = (out: ReturnType<typeof battle>, kind: RanksEventKind) =>
  out.log.events.filter((e) => e.kind === kind);

const army = (): CombatRanksSquadInput[] => [
  squad('cavalry', 14, 43, 380),
  squad('shieldbearer', 20, 153, 333, { rows: 4 }),
  squad('swordsman', 12, 247, 333),
  squad('cavalry', 10, 357, 380),
  squad('archer', 18, 102, 475),
  squad('halberdier', 12, 200, 410),
  squad('sapper', 8, 250, 450),
  squad('hakim', 6, 300, 475),
];

describe('ranks rules of sim_version 13', () => {
  it('keep the released battles byte for byte', () => {
    const hash = createHash('sha256');
    for (const terrain of ['plain', 'forest', 'mountain', 'river'] as const) {
      for (let i = 0; i < 3; i++) {
        const input: CombatRanksInput = { attacker: army(), defender: army(), terrain, seed: `gold-${i}` };
        hash.update(JSON.stringify(simulateCombatRanks(input, BATTLE_SIM_RANKS_V13)));
      }
    }
    expect(hash.digest('hex')).toBe('40ca14a37820f939e000837b6bab7fc485d189da9956c2aba0f91c3820c00850');
  }, 120_000);
});

describe('ranks rules', () => {
  it('runs out of arrows once per squad and then fights with knives', () => {
    const atk = [squad('archer', 20, 200, 340, { order: 'hold' })];
    const def = [squad('shieldbearer', 40, 200, 340, { rows: 4, order: 'hold' })];
    const out = battle(atk, def, withRules({ quiver: { archer: 3 } }));
    const dry = events(out, 'noammo');
    expect(dry).toHaveLength(1);
    expect(dry[0]).toMatchObject({ actor: 0, side: 'attacker' });
    // Knives only reach a neighbour: the squad closes in instead of holding.
    const startY = out.log.squads[0]?.y ?? 0;
    expect(out.log.frames.at(-1)?.squads[0]?.[1]).toBeLessThan(startY - 20);
    expect(events(battle(atk, def, withRules({ quiver: {} })), 'noammo')).toHaveLength(0);
  });

  it('lets every archer rank shoot', () => {
    const atk = [squad('archer', 40, 200, 360, { rows: 10, order: 'hold' })];
    const def = [squad('swordsman', 30, 200, 340, { order: 'hold' })];
    const all = battle(atk, def, withRules({ holdSally: 0, quiver: {} }));
    const some = battle(atk, def, withRules({ shootRanks: 3.5, holdSally: 0, quiver: {} }));
    const left = (out: typeof all) => out.log.frames.find((f) => f.tick >= 16)?.squads[1]?.[2] ?? 0;
    expect(left(all)).toBeLessThan(left(some));
  });

  it('weakens arrows with distance and against a target locked with friends', () => {
    const atk = [squad('archer', 20, 200, 350, { order: 'hold' })];
    const def = [squad('swordsman', 40, 200, 360, { order: 'hold' })];
    const base = { aimed: { ...RULES.rules.aimed, mult: 1 }, quiver: { archer: 4 } };
    const damage = (cfg: BattleSimRanksConfig) => battle(atk, def, cfg).result.totalDamage.attacker;
    const flat = withRules({ ...base, rangeFalloff: { startShare: 1, minMult: 1 } });
    expect(damage(withRules(base))).toBeLessThan(damage(flat));

    const melee = [
      squad('shieldbearer', 30, 200, 300, { rows: 4, order: 'attack' }),
      squad('archer', 20, 200, 420, { order: 'hold' }),
    ];
    const foe = [squad('shieldbearer', 30, 200, 300, { rows: 4, order: 'attack' })];
    const free = battle(melee, foe, withRules({ meleeLockMult: 1 }));
    const locked = battle(melee, foe, withRules({ meleeLockMult: 0.2 }));
    expect(locked.result.defender.hpShare).toBeGreaterThan(free.result.defender.hpShare);
  });

  it('raises a shield wall against arrows, but not against oil', () => {
    const wall = [
      squad('shieldbearer', 30, 200, 330, { order: 'hold' }),
      squad('archer', 20, 200, 400, { order: 'hold' }),
    ];
    const bows = [squad('archer', 30, 200, 330, { order: 'hold' })];
    const out = battle(bows, wall);
    expect(events(out, 'shieldwall')[0]).toMatchObject({ actor: 1, side: 'defender' });
    const none = battle(bows, wall, withRules({ shieldWall: { ...RULES.rules.shieldWall, standTicks: 0 } }));
    expect(events(none, 'shieldwall')).toHaveLength(0);
    expect(out.result.totalDamage.attacker).toBeLessThan(none.result.totalDamage.attacker);

    const oil = [squad('sapper', 30, 200, 330, { order: 'hold' })];
    expect(events(battle(oil, wall), 'shieldwall')).toHaveLength(0);
  });

  it('breaks the wall with a charging axe, and only with a charge', () => {
    const wall = [squad('shieldbearer', 30, 200, 330, { order: 'hold' })];
    const charge = battle([squad('swordsman', 30, 200, 420, { order: 'attack' })], wall);
    expect(events(charge, 'breach')[0]).toMatchObject({ actor: 0, target: 1, side: 'attacker' });
    const noRule = battle(
      [squad('swordsman', 30, 200, 420, { order: 'attack' })],
      wall,
      withRules({ breachTicks: 0 }),
    );
    expect(events(noRule, 'breach')).toHaveLength(0);
    // The broken brace costs the shields more men on that very strike.
    const tick = events(charge, 'breach')[0]?.tick;
    const left = (out: typeof charge) => out.log.frames.find((f) => f.tick === tick)?.squads[1]?.[2] ?? 0;
    expect(left(charge)).toBeLessThan(left(noRule));
    // Starting toe to toe there is no run-up, so no breach.
    const standing = battle(
      [squad('swordsman', 30, 200, 282, { order: 'hold' })],
      [squad('shieldbearer', 30, 200, 282, { order: 'hold' })],
    );
    expect(events(standing, 'breach')).toHaveLength(0);
  });

  it('looses aimed volleys only at exposed targets, on a cooldown', () => {
    const bows = [squad('archer', 20, 200, 330, { order: 'hold' })];
    const open = battle(bows, [squad('swordsman', 40, 200, 330, { order: 'hold' })]);
    const aimed = events(open, 'aimed');
    expect(aimed.length).toBeGreaterThan(0);
    for (let i = 1; i < aimed.length; i++) {
      expect((aimed[i]?.tick ?? 0) - (aimed[i - 1]?.tick ?? 0)).toBeGreaterThanOrEqual(
        RULES.rules.aimed.cooldownTicks,
      );
    }
    const walled = battle(
      bows,
      [squad('shieldbearer', 40, 200, 330, { order: 'hold' })],
      withRules({ aimed: { ...RULES.rules.aimed, firstTick: 24 } }),
    );
    expect(events(walled, 'shieldwall').length).toBeGreaterThan(0);
    expect(events(walled, 'aimed')).toHaveLength(0);
  });

  it('sets spears against a charge they can face', () => {
    const horse = [squad('cavalry', 30, 200, 420, { order: 'attack' })];
    const spears = [squad('halberdier', 30, 200, 360)];
    const out = battle(horse, spears);
    expect(events(out, 'brace').length).toBeGreaterThan(0);
    // Counter: a squad of axes is not spears and never braces.
    expect(events(battle(horse, [squad('swordsman', 30, 200, 360)]), 'brace')).toHaveLength(0);
  });

  it('tires both sides so a standoff still ends', () => {
    const still = [squad('shieldbearer', 30, 200, 480, { order: 'hold' })];
    const out = battle(still, still);
    expect(out.result.reason).toBe('wiped');
    expect(out.result.durationMs).toBeLessThan(RULES.maxTicks * RULES.tickMs);
    expect(
      battle(still, still, withRules({ fatigue: { startTick: 0, moraleStep: 0, lossWeight: 0 } })).result
        .reason,
    ).toBe('timeout');
  });

  it('scales damage by matchup, ground and the melee scale', () => {
    const atk = [squad('swordsman', 30, 200, 282, { order: 'attack' })];
    const def = [squad('halberdier', 30, 200, 282, { order: 'attack' })];
    const damage = (rules: Partial<RanksRules>, terrain: V6xTerrain = 'plain') =>
      battle(atk, def, withRules(rules), 'scale', terrain).result.totalDamage.attacker;
    const base = damage({ matchup: {}, terrainDamage: {}, meleeScale: 1 });
    expect(
      damage({ matchup: { swordsman: { halberdier: 2 } }, terrainDamage: {}, meleeScale: 1 }),
    ).toBeGreaterThan(base);
    expect(damage({ matchup: {}, terrainDamage: {}, meleeScale: 2 })).toBeGreaterThan(base);
    const forest = { matchup: {}, meleeScale: 1, terrainMorale: {} };
    expect(damage({ ...forest, terrainDamage: { forest: { swordsman: 2 } } }, 'forest')).toBeGreaterThan(
      damage({ ...forest, terrainDamage: {} }, 'forest'),
    );
  });

  it('lets set spears strike horse riding past them to the backline', () => {
    const horse = [squad('cavalry', 20, 140, 420, { order: 'attack' })];
    const line = [
      squad('halberdier', 30, 185, 360, { order: 'hold' }),
      squad('archer', 20, 140, 480, { order: 'hold' }),
    ];
    const zoned = battle(horse, line, withRules({ zone: { halberdier: { radius: 80, mult: 2 } } }));
    const free = battle(horse, line, withRules({ zone: {} }));
    expect(events(zoned, 'brace').length).toBeGreaterThan(0);
    expect(zoned.result.defender.hpShare).toBeGreaterThan(free.result.defender.hpShare);
  });

  it('costs overrun shooters their remaining volleys', () => {
    const horse = [squad('cavalry', 20, 200, 420, { order: 'attack' })];
    const bows = [squad('archer', 40, 200, 360, { rows: 5, order: 'hold' })];
    const out = battle(horse, bows);
    expect(events(out, 'noammo')[0]).toMatchObject({ side: 'defender' });
    const kept = battle(horse, bows, withRules({ cavalryOverrun: false, quiver: {} }));
    expect(events(kept, 'noammo')).toHaveLength(0);
  });

  it('bursts the fire pots of sappers that cavalry charges into, once', () => {
    const horse = [squad('cavalry', 20, 200, 300)];
    const fire = [squad('sapper', 20, 200, 480)];
    const out = battle(horse, fire);
    expect(events(out, 'potburst')).toHaveLength(1);
    expect(events(out, 'potburst')[0]).toMatchObject({ side: 'attacker' });
    const without = battle(horse, fire, withRules({ potBurst: { share: 0, morale: 0 } }));
    expect(events(without, 'potburst')).toHaveLength(0);
  });

  it('breaks an exact health tie with the seed, not in favour of a side', () => {
    const still = [squad('shieldbearer', 30, 200, 480, { order: 'hold' })];
    const winners = new Set(
      Array.from({ length: 12 }, (_, i) => battle(still, still, RULES, `tie-${i}`).result.winner),
    );
    expect(winners.size).toBe(2);
  }, 120_000);

  it('lets a holding squad step out to an enemy that comes close', () => {
    const atk = [squad('swordsman', 20, 200, 282, { order: 'hold' })];
    const def = [squad('swordsman', 20, 200, 325, { order: 'hold' })];
    const startY = (out: ReturnType<typeof battle>) => out.log.squads[0]?.y ?? 0;
    const endY = (out: ReturnType<typeof battle>) => out.log.frames.at(-1)?.squads[0]?.[1] ?? 0;
    const still = battle(atk, def, withRules({ holdSally: 0 }));
    expect(endY(still)).toBe(startY(still));
    const sally = battle(atk, def, withRules({ holdSally: 90 }));
    expect(endY(sally)).toBeLessThan(startY(sally));
  });

  it('keeps raiding cavalry from stopping to fight the line', () => {
    const horse = [squad('cavalry', 20, 100, 420)];
    const line = [
      squad('swordsman', 15, 200, 300, { order: 'hold' }),
      squad('archer', 40, 200, 480, { order: 'hold', rows: 4 }),
    ];
    const onTheLine = (cavalryRaid: RanksRules['cavalryRaid']) =>
      battle(horse, line, withRules({ cavalryRaid, holdSally: 0 }))
        .log.frames.flatMap((f) => f.shots ?? [])
        .filter(([from, to]) => from === 0 && to === 1).length;
    expect(onTheLine('unpinned')).toBeLessThan(onTheLine('off'));
  });

  it('lets a guard fight at the line until horse threatens its ward', () => {
    const own = [
      squad('archer', 20, 200, 450, { order: 'hold' }),
      squad('halberdier', 20, 200, 390, { order: { protect: 0 } }),
    ];
    const foe = [squad('cavalry', 10, 200, 510, { order: 'hold' }), squad('swordsman', 30, 200, 330)];
    const at = (guardAlert: number) =>
      battle(own, foe, withRules({ guardAlert, holdSally: 0 })).log.frames.find((f) => f.tick >= 40)
        ?.squads[1];
    expect(at(10)).not.toEqual(at(0));
  });

  it('is deterministic with a compact log on every terrain', () => {
    for (const terrain of ['plain', 'forest', 'mountain', 'river'] as const) {
      const a = battle(army(), army(), RULES, 'det', terrain);
      expect(battle(army(), army(), RULES, 'det', terrain)).toEqual(a);
      expect(JSON.stringify(a.log).length).toBeLessThan(50_000);
    }
  });

  it('keeps mirror fights even without the defender edge', async () => {
    const cfg = { ...RULES, defenderEdge: 1 };
    let attacker = 0;
    const n = 120;
    for (let i = 0; i < n; i++) {
      const terrain = (['plain', 'forest', 'mountain', 'river'] as const)[i % 4] ?? 'plain';
      if (battle(army(), army(), cfg, `sym-${i}`, terrain).result.winner === 'attacker') attacker += 1;
      // Lets vitest's worker messages through.
      await new Promise<void>((done) => setTimeout(done, 0));
    }
    expect(attacker / n).toBeGreaterThanOrEqual(0.4);
    expect(attacker / n).toBeLessThanOrEqual(0.6);
  }, 120_000);

  it('leaves the live config on the live rules', () => {
    expect(BATTLE_SIM_RANKS_V13.rules.quiver).toEqual({});
    expect(BATTLE_SIM_RANKS_V13.rules.fatigue.startTick).toBe(0);
  });
});
