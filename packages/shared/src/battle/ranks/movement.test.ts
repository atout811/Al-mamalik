import { describe, expect, it } from 'vitest';
import { BATTLE_SIM_RANKS } from '../../config/battleSimRanks.ts';
import { BATTLE_PLANS, planFormation } from '../../formation/battlePlans.ts';
import { toCombatRanksSide } from '../../formation/formationRanks.ts';
import { createRng } from '../../random.ts';
import { findRoute } from './route.ts';
import { ranksSquadDepth, ranksSquadWidth, simulateCombatRanks } from './sim.ts';
import { RANKS_FLAG_ROUTING, type CombatRanksInput, type RanksCue } from './types.ts';

const cfg = BATTLE_SIM_RANKS;
/** Log positions and angles are rounded. */
const SLACK = 3;

describe('how squads move', () => {
  const cues: (RanksCue | undefined)[] = [undefined, 'contact', 'late', 'near', 'shaken'];
  const terrains = ['plain', 'forest', 'mountain', 'river'] as const;
  const armies = [
    { shieldbearer: 25, swordsman: 35, cavalry: 25, archer: 15 },
    { halberdier: 30, swordsman: 20, archer: 30, sapper: 20 },
    { shieldbearer: 20, cavalry: 40, archer: 30, hakim: 10 },
    { shieldbearer: 20, halberdier: 20, swordsman: 20, cavalry: 15, archer: 15, hakim: 10 },
  ];

  it.each([0, 1, 2, 3])('never stand in one another, leave the field, jump or shuffle, part %i', (part) => {
    const rng = createRng(`move-${part}`);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(rng.next() * list.length)] as T;
    let squads = 0;
    let shuffling = 0;
    for (let b = 0; b < 12; b++) {
      const terrain = pick(terrains);
      const side = () =>
        toCombatRanksSide(planFormation(pick(armies), terrain, pick(BATTLE_PLANS).id), {}).map((s) => ({
          ...s,
          cue: pick(cues),
          ...(rng.next() < 0.3 ? { pincer: true as const } : {}),
        }));
      const input = { attacker: side(), defender: side(), terrain, seed: `move-${part}-${b}` };
      const { log } = simulateCombatRanks(input as CombatRanksInput, cfg);
      const at = (f: (typeof log.frames)[number], i: number) => {
        const [x, y, n, rows, angle, , flags] = f.squads[i] as (typeof f.squads)[number];
        return { x, y, n, rows, angle, flags };
      };
      log.frames.forEach((f, k) => {
        const all = log.squads.map((_, i) => at(f, i));
        all.forEach((a, i) => {
          if (!a.n) return;
          const w = ranksSquadWidth(a, cfg) / 2;
          const d = ranksSquadDepth(a, cfg) / 2;
          expect(Math.min(a.x - w, a.y - d, cfg.width - a.x - w, cfg.height - a.y - d)).toBeGreaterThan(
            -SLACK,
          );
          for (const o of all.slice(i + 1)) {
            if (!o.n) continue;
            const deep = Math.min(
              w + ranksSquadWidth(o, cfg) / 2 - Math.abs(a.x - o.x),
              d + ranksSquadDepth(o, cfg) / 2 - Math.abs(a.y - o.y),
            );
            expect(deep).toBeLessThanOrEqual(SLACK);
          }
          const was = log.frames[k - 1];
          const divided = log.events.some(
            (e) => e.kind === 'split' && e.tick === f.tick && (e.actor === i || e.target === i),
          );
          if (!was || divided || !at(was, i).n) return;
          const far = Math.hypot(a.x - at(was, i).x, a.y - at(was, i).y);
          const speed = cfg.units[(log.squads[i] as (typeof log.squads)[number]).unit].speed / 10;
          expect(far).toBeLessThanOrEqual(speed * 1.6 * (f.tick - was.tick) + SLACK);
        });
      });
      // Turning back three times or more within 6.4 s, away from any fight, is a squad that cannot make up its mind.
      const beats = log.frames.filter((f) => f.tick % 8 === 0);
      log.squads.forEach((_, i) => {
        squads++;
        const spots = beats.map((f) => at(f, i));
        const lost = spots.some((_s, from) => {
          const leg = spots.slice(from, from + 9);
          if (leg.length < 9 || leg.some((s) => !s.n || s.flags & RANKS_FLAG_ROUTING)) return false;
          let turns = 0;
          let last = { x: 0, y: 0 };
          for (let c = 1; c < leg.length; c++) {
            const [p, q] = [leg[c - 1], leg[c]] as [(typeof leg)[number], (typeof leg)[number]];
            const step = { x: q.x - p.x, y: q.y - p.y };
            if (Math.hypot(step.x, step.y) < 3) continue;
            if (step.x * last.x + step.y * last.y < 0) turns++;
            last = step;
          }
          return turns >= 3;
        });
        if (lost) shuffling++;
      });
    }
    expect(squads).toBeGreaterThan(100);
    // 1.7% over 7,500 squads; one part has about 230, so chance alone moves it by 0.9%.
    expect(shuffling / squads).toBeLessThan(0.045);
  });

  it('a way round is walked in straight lines, not cell by cell', () => {
    const way = findRoute({
      from: { x: 200, y: 400 },
      bounds: { x0: 20, x1: 380, y0: 20, y1: 520 },
      width: 400,
      height: 540,
      boxes: [{ x: 200, y: 300, w: 80, d: 30 }],
      maxLength: 900,
      goal: (x, y) => (Math.abs(x - 200) < 12 && y < 200 ? 0 : Infinity),
    });
    expect(way?.length).toBeGreaterThanOrEqual(2);
    expect(way?.length).toBeLessThanOrEqual(5);
  });
});
