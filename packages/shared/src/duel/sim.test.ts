import { describe, expect, it } from 'vitest';
import {
  crossings,
  dt,
  halfWidths,
  highGroundY,
  radius,
  mountainCrossings,
  mountainHalfWidths,
  type Terrain,
  type Squad,
} from './model.ts';
import { simulate } from './sim.ts';

import { formation, legalDrop, positionOpponent } from './plan.ts';
describe('isolated free-placement duel', () => {
  it.each(['plain', 'river', 'forest', 'mountain'] as const)(
    'mirrors the whole encounter on %s',
    (terrain) => {
      const plan = formation();
      const normal = simulate(plan, terrain, 42);
      const mirrored = simulate(
        plan.map((s) => ({ ...s, x: 600 - s.x })),
        terrain,
        42,
      );
      expect(mirrored.winner).toBe(normal.winner);
      expect(mirrored.frames).toHaveLength(normal.frames.length);
      const reflected = normal.frames.map((f) => ({
        ...f,
        units: f.units.map((s) => ({ ...s, x: 600 - s.x })),
      }));
      expect(mirrored.frames).toEqual(reflected);
    },
  );
  it('accepts free deployment but rejects overlap, crossing the line and moving the opponent', () => {
    const plan = formation();
    const horse = plan[5];
    const enemy = plan[7];
    if (!horse || !enemy) throw new Error('Missing squads');
    expect(legalDrop(plan, horse, 303, 644)).toBe(true);
    expect(legalDrop(plan, horse, 300, 530)).toBe(false);
    expect(legalDrop(plan, horse, 300, 440)).toBe(false);
    expect(legalDrop(plan, enemy, 303, 644)).toBe(false);
  });
  it.each(['plain', 'river', 'forest', 'mountain'] as const)(
    'is reproducible and respects collisions on %s',
    (terrain) => {
      const gates = terrain === 'mountain' ? mountainCrossings : crossings;
      const widths = terrain === 'mountain' ? mountainHalfWidths : halfWidths;
      const plan = formation();
      const duel = simulate(plan, terrain, 42);
      expect(plan).toEqual(formation());
      expect(duel).toEqual(simulate(plan, terrain, 42));
      expect(duel.winner).not.toBeNull();
      let minGap = Infinity;
      let offBridge = 0;
      let actions = 0;
      for (const [tick, frame] of duel.frames.entries()) {
        expect(frame.ms).toBe(tick * dt);
        const live = frame.units.filter((s) => s.size > 0);
        for (const [i, s] of live.entries()) {
          if (s.action === 'strike' && s.target !== undefined) actions++;
          if (
            (terrain === 'river' || terrain === 'mountain') &&
            s.y > 355 - radius &&
            s.y < 445 + radius &&
            !gates.some((x, k) => Math.abs(s.x - x) <= (widths[k] ?? 0) - radius)
          )
            offBridge++;
          for (const other of live.slice(i + 1))
            minGap = Math.min(minGap, Math.hypot(s.x - other.x, s.y - other.y));
        }
      }
      expect(offBridge).toBe(0);
      expect(minGap).toBeGreaterThanOrEqual(radius * 2);
      expect(actions).toBeGreaterThan(10);
    },
  );
  it('reroutes both cavalry squads when the opening levy blocks a narrow crossing', () => {
    const { frames } = simulate(formation(), 'river', 42);
    for (const side of [0, 1]) {
      const hit = frames.find((f) =>
        f.units.some((s) => s.side === side && s.unit === 'cavalry' && s.action === 'strike'),
      );
      expect(hit?.ms).toBeLessThan(10_000);
    }
  });
  function volley(terrain: Terrain, x: number, y: number, targetY: number, target: Squad['unit'] = 'levy') {
    const plan: Squad[] = [
      { id: 0, side: y < 400 ? 1 : 0, unit: 'archer', size: 50, x, y },
      { id: 1, side: y < 400 ? 0 : 1, unit: target, size: 100, x, y: targetY },
    ];
    const hit = simulate(plan, terrain, 42).frames.find((f) => f.units[0]?.action === 'strike');
    if (!hit?.units[1]) throw new Error('No volley');
    return { ms: hit.ms, lost: 100 - hit.units[1].size };
  }
  it('forest adjacency extends archer reach and gives cover to archers while trees cover everyone', () => {
    expect(volley('forest', 270, 585, 310).ms).toBe(dt);
    expect(volley('plain', 270, 585, 310).ms).toBeGreaterThan(dt);
    expect(volley('forest', 155, 490, 280).lost).toBe(volley('plain', 155, 490, 280).lost / 2);
    expect(volley('forest', 270, 490, 305).lost).toBe(volley('plain', 270, 490, 305).lost);
    expect(volley('forest', 270, 490, 240, 'archer').lost).toBeLessThan(
      volley('plain', 270, 490, 240, 'archer').lost,
    );
  });
  it('grants the high ground modifier to a defending archer deployed in the rear', () => {
    const plan = formation();
    expect(plan[10]?.y).toBeGreaterThan(highGroundY);
    positionOpponent(plan, 'rear');
    expect(plan[10]?.y).toBeLessThanOrEqual(highGroundY);
    // Same travel distance and seeded roll, including the mirrored attack.
    const high = volley('mountain', 300, highGroundY, 490);
    const low = volley('mountain', 300, highGroundY + 1, 491);
    expect(high.ms).toBe(low.ms);
    expect(low).toEqual(volley('mountain', 300, 800 - highGroundY, 310));
    // Partial HP is rounded up in the replay, so losses are floored.
    expect(high.lost).toBeGreaterThanOrEqual(Math.floor(low.lost * 1.2));
    expect(high.lost).toBeLessThan((low.lost + 1) * 1.2);
  });
  it('keeps damage rolls independent of another lane moving and fighting', () => {
    const lane: Squad[] = [
      { id: 1, unit: 'levy', side: 0, size: 100, x: 60, y: 550 },
      { id: 2, unit: 'levy', side: 1, size: 100, x: 60, y: 250 },
    ];
    const unrelated: Squad[] = [
      { id: 3, unit: 'swordsman', side: 0, size: 20, x: 540, y: 490 },
      { id: 4, unit: 'swordsman', side: 1, size: 20, x: 540, y: 310 },
    ];
    const opening = (squads: Squad[]) =>
      simulate(squads, 'plain', 42)
        .frames.slice(0, 80)
        .map((f) => f.units.filter((u) => u.id <= 2));
    expect(opening([...unrelated, ...lane])).toEqual(opening(lane));
  });
  it('changes the first cavalry engagement when a player redeploys to another crossing', () => {
    function firstContact(x: number, y: number) {
      const plan = formation();
      const horse = plan[5];
      if (!horse) throw new Error('Missing cavalry');
      expect(legalDrop(plan, horse, x, y)).toBe(true);
      Object.assign(horse, { x, y });
      const { frames } = simulate(plan, 'river', 42);
      return frames.find((f) => f.units[5]?.action === 'strike')?.units[5]?.target;
    }
    // Small offsets behind the levy preserve the encounter with the opposing cavalry.
    for (const x of [75, 85, 95]) expect(firstContact(x, 704)).toBe(12);
    expect(firstContact(300, 640)).toBe(8);
    // The rear-right horse detours around a friendly sword blocking its bridge.
    expect(firstContact(510, 640)).toBe(12);
    expect(firstContact(440, 490)).toBe(9);
  });
});
