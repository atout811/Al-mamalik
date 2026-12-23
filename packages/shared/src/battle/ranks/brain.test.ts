import { describe, expect, it } from 'vitest';
import { BATTLE_CUES } from '../../config/battleBrain.ts';
import { BATTLE_SIM_RANKS, BATTLE_SIM_RANKS_V14 } from '../../config/battleSimRanks.ts';
import { BATTLE_PLANS, planFormation } from '../../formation/battlePlans.ts';
import { toCombatRanksSide } from '../../formation/formationRanks.ts';
import { createRng } from '../../random.ts';
import { simulateCombatRanks, whyBattleRanks } from './sim.ts';
import {
  RANKS_FLAG_ROUTING,
  RANKS_FLAG_WAITING,
  type CombatRanksInput,
  type CombatRanksSquadInput,
  type RanksCue,
} from './types.ts';

const squad = (
  unit: CombatRanksSquadInput['unit'],
  count: number,
  x: number,
  y: number,
  extra: Partial<CombatRanksSquadInput> = {},
): CombatRanksSquadInput => ({ unit, count, rows: 4, level: 1, x, y, ...extra });
const wall = [squad('shieldbearer', 25, 140, 330), squad('shieldbearer', 25, 260, 330)];
const foe = [...wall, squad('archer', 30, 200, 430)];
const fight = (last: CombatRanksSquadInput, seed = 'brain', cfg = BATTLE_SIM_RANKS) => {
  const input: CombatRanksInput = { attacker: [...wall, last], defender: foe, terrain: 'plain', seed };
  return simulateCombatRanks(input, cfg);
};
const firstBlow = (out: ReturnType<typeof fight>, ids: number[]) =>
  out.log.frames.find((f) => f.shots?.some(([from]) => ids.includes(from)))?.tick ?? Infinity;

describe('squads that think', () => {
  it('axes stuck behind their own line divide and strike round it', () => {
    const out = fight(squad('swordsman', 30, 200, 400));
    const split = out.log.events.find((e) => e.kind === 'split' && e.side === 'attacker');
    expect(split).toBeDefined();
    expect(firstBlow(out, [2, split?.target as number])).toBeLessThan(150);
  });

  it('keeps every man when a squad divides, and brings it home as one', () => {
    const out = fight(squad('swordsman', 30, 200, 400));
    const side = out.result.attacker;
    expect(side.start).toBe(80);
    expect(side.remaining + side.lost).toBe(80);
    expect(side.byType.swordsman.start).toBe(30);
    const homes = side.survivors.map((s) => s.index);
    expect(new Set(homes).size).toBe(homes.length);
    for (const s of side.survivors) expect(s.hpShare).toBeLessThanOrEqual(1);
    for (const f of out.log.frames) expect(f.squads).toHaveLength(out.log.squads.length);
  });

  it('is deterministic', () => {
    const a = squad('swordsman', 30, 200, 400, { pincer: true, cue: 'contact' });
    expect(fight(a)).toEqual(fight(a));
  });

  it('a squad with a cue stands until the lines meet, then says so', () => {
    const out = fight(squad('cavalry', 30, 60, 400, { cue: 'late', order: 'left' }));
    const go = out.log.events.find((e) => e.kind === 'go');
    expect(go?.actor).toBe(2);
    const start = out.log.frames[0]?.squads[2];
    const before = out.log.frames.filter((f) => f.tick < (go?.tick as number)).at(-1)?.squads[2];
    expect(before?.slice(0, 2)).toEqual(start?.slice(0, 2));
    expect(whyBattleRanks(out.log)[0]).toContain('في الثانية');
  });

  it('a waiting squad defends itself', () => {
    const out = simulateCombatRanks(
      {
        attacker: [squad('swordsman', 30, 200, 400, { cue: 'shaken' })],
        defender: [squad('cavalry', 30, 200, 330)],
        terrain: 'plain',
        seed: 'self',
      },
      BATTLE_SIM_RANKS,
    );
    expect(firstBlow(out, [0])).toBeLessThan(200);
  });

  it('tells the player when a plan sent men to die on the way', () => {
    const out = simulateCombatRanks(
      {
        attacker: [...wall, squad('swordsman', 10, 60, 400, { order: 'left', cue: 'contact' })],
        defender: [
          squad('shieldbearer', 20, 200, 300),
          squad('archer', 50, 200, 430),
          squad('archer', 25, 330, 430),
        ],
        terrain: 'plain',
        seed: 'waste',
      },
      BATTLE_SIM_RANKS,
    );
    expect(firstBlow(out, [2])).toBe(Infinity);
    expect(whyBattleRanks(out.log)[0]).toContain('واتقتل قبل ما يوصل');
  });

  it.each(['plain', 'forest', 'river'] as const)(
    'a few bowmen with no line of their own do not run from axes for ever (%s)',
    (terrain) => {
      const side = (counts: object) => toCombatRanksSide(planFormation(counts, terrain, 'free'), {});
      for (const [attacker, defender] of [
        [{ swordsman: 12 }, { archer: 3 }],
        [{ cavalry: 60, swordsman: 40 }, { archer: 100 }],
      ] as const)
        for (let i = 0; i < 4; i++)
          expect(
            simulateCombatRanks({
              attacker: side(attacker),
              defender: side(defender),
              terrain,
              seed: `bows-${i}`,
            }).result.winner,
          ).toBe('attacker');
    },
  );

  it('the older rules know no cues and never divide', () => {
    const out = simulateCombatRanks(
      {
        attacker: [...wall, squad('swordsman', 30, 200, 400, { cue: 'contact', pincer: true })],
        defender: foe,
        terrain: 'plain',
        seed: 'older',
      },
      BATTLE_SIM_RANKS_V14,
    );
    expect(out.log.sim_version).toBe(14);
    expect(out.log.squads).toHaveLength(6);
    expect(out.log.events.some((e) => e.kind === 'go' || e.kind === 'split')).toBe(false);
  });
});

/** The rules proved on the model in `specs/tla/BattleBrain.tla`, held against real battles. */
describe('real battles keep the rules of the TLA+ model', () => {
  const cues: (RanksCue | undefined)[] = [undefined, 'contact', 'late', 'near', 'shaken'];
  const terrains = ['plain', 'forest', 'mountain', 'river'] as const;
  const armies = [
    { shieldbearer: 25, swordsman: 35, cavalry: 25, archer: 15 },
    { halberdier: 30, swordsman: 20, archer: 30, sapper: 20 },
    { shieldbearer: 20, cavalry: 40, archer: 30, hakim: 10 },
  ];

  it.each([0, 1, 2, 3])('random cues and divide orders, part %i', (part) => {
    const rng = createRng(`tla-${part}`);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rng.next() * list.length)] as T;
    let [went, divided] = [0, 0];
    for (let b = 0; b < 10; b++) {
      const terrain = pick(terrains);
      const side = () => {
        const squads = planFormation(pick(armies), terrain, pick(BATTLE_PLANS).id);
        return toCombatRanksSide(squads, {}).map((s) => ({
          ...s,
          cue: pick(cues),
          ...(rng.next() < 0.3 ? { pincer: true as const } : {}),
        }));
      };
      const input = { attacker: side(), defender: side(), terrain, seed: `tla-${part}-${b}` };
      const { log, result } = simulateCombatRanks(input as CombatRanksInput, BATTLE_SIM_RANKS);
      for (const r of [result.attacker, result.defender]) expect(r.remaining + r.lost).toBe(r.start);
      log.squads.forEach((s, i) => {
        const own = log.events.filter((e) => e.actor === i);
        const go = own.filter((e) => e.kind === 'go');
        const split = own.filter((e) => e.kind === 'split');
        went += go.length;
        divided += split.length;
        expect(go.length).toBeLessThanOrEqual(s.cue && !s.born ? 1 : 0);
        expect(split.length).toBeLessThanOrEqual(s.born ? 0 : 1);
        if (s.born) expect(s.startN).toBeGreaterThanOrEqual(BATTLE_SIM_RANKS.minSquadSize);
        if (split[0] && s.cue) expect(go[0]?.tick).toBeLessThanOrEqual(split[0].tick);
        let men = Infinity;
        for (const f of log.frames) {
          if (s.born && f.tick < s.born.tick) continue;
          const [, , n, , , , flags] = f.squads[i] as (typeof f.squads)[number];
          expect(n).toBeLessThanOrEqual(men);
          men = n;
          if (!n || !(flags & RANKS_FLAG_WAITING)) continue;
          expect(flags & RANKS_FLAG_ROUTING).toBe(0);
          // One that rallies this very tick sets off on the next.
          if (!own.some((e) => e.kind === 'rally' && e.tick === f.tick))
            expect(f.tick).toBeLessThan(BATTLE_CUES.latest);
        }
      });
    }
    expect(went).toBeGreaterThan(20);
    expect(divided).toBeGreaterThan(5);
  });

  it('the result never says a squad waited or was cut down when it broke and ran', () => {
    const seen = new Set<string>();
    for (let b = 0; b < 30; b++) {
      const { log } = simulateCombatRanks(
        {
          attacker: [
            squad('shieldbearer', 8, 200, 300, { rows: 3 }),
            // The smaller squad is cut down, the bigger one breaks and runs.
            squad('halberdier', b % 2 ? 8 : 12, 200, 350, { rows: 3, cue: 'contact' }),
          ],
          defender: [
            squad('shieldbearer', 20, 200, 300, { rows: 3 }),
            squad('archer', 30, 130, 390, { rows: 3 }),
            squad('archer', 30, 270, 390, { rows: 3 }),
            squad('cavalry', 20, 60, 330, { rows: 3 }),
          ],
          terrain: 'plain',
          seed: `card-${b}`,
        },
        BATTLE_SIM_RANKS,
      );
      const line = whyBattleRanks(log)[0] ?? '';
      const kin = log.squads.filter((s) => s.id === 1 || s.born?.from === 1).map((s) => s.id);
      const ran = kin.some(
        (k) =>
          log.events.filter((e) => e.actor === k && (e.kind === 'rout' || e.kind === 'rally')).at(-1)
            ?.kind === 'rout',
      );
      const gone = kin.every((k) => log.frames.at(-1)?.squads[k]?.[2] === 0);
      if (line.includes('فضل مستني')) expect(ran || gone).toBe(false);
      if (line.includes('اتقتل')) expect(!ran && gone).toBe(true);
      if (line.includes('انهار وهرب')) expect(ran).toBe(true);
      seen.add(line.includes('انهار وهرب') ? 'ran' : line.includes('اتقتل') ? 'killed' : 'other');
    }
    expect([...seen]).toEqual(expect.arrayContaining(['ran', 'killed']));
  });
});
