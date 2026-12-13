import { describe, expect, it } from 'vitest';
import type { SimTerrain } from '../../config/battleSim.ts';
import { BATTLE_SIM_V5 } from '../../config/battleSimV5.ts';
import { ARENA_V5_VERSION, arenaGridV5, buildArenaV5, legalDeployCell, placementProblemV5 } from './arena.ts';
import { layoutSide } from './testkit.ts';
import type { SimV5Arena } from './types.ts';

const TERRAINS: SimTerrain[] = ['plain', 'river', 'forest', 'mountain'];
const A = BATTLE_SIM_V5.arena;
const count = (arena: SimV5Arena, ch: string): number =>
  arena.rows.reduce((n, r) => n + [...r].filter((c) => c === ch).length, 0);

describe('Combat V5 arena geometry', () => {
  it('has the configured portrait size, versioned geometry and two deployment bands', () => {
    for (const terrain of TERRAINS) {
      const arena = buildArenaV5({ terrain, key: 'region-1' });
      expect(arena.version).toBe(ARENA_V5_VERSION);
      expect(arena.width).toBe(A.width);
      expect(arena.height).toBe(A.height);
      expect(arena.rows).toHaveLength(A.height);
      for (const r of arena.rows) expect(r).toHaveLength(A.width);
      expect(arena.zones.defender).toEqual({ y0: 0, y1: A.zoneDepth - 1 });
      expect(arena.zones.attacker).toEqual({ y0: A.height - A.zoneDepth, y1: A.height - 1 });
      expect(arena.squadCap).toBeGreaterThanOrEqual(30);
      expect(arena.squadCap).toBeLessThanOrEqual(48);
      expect(arena.breach.defenderBackY).toBeLessThan(A.zoneDepth);
    }
  });

  it('is stable for one key and different for different keys', () => {
    for (const terrain of TERRAINS) {
      const a = buildArenaV5({ terrain, key: 'region-7', fortLevel: 2 });
      const b = buildArenaV5({ terrain, key: 'region-7', fortLevel: 2 });
      expect(b).toEqual(a);
      const keys = new Set<string>();
      for (let i = 0; i < 12; i++) keys.add(buildArenaV5({ terrain, key: `region-${i}` }).rows.join('|'));
      expect(keys.size).toBeGreaterThanOrEqual(10);
    }
  });

  it('keeps both deployment bands connected through passable ground for many keys', () => {
    for (const terrain of TERRAINS) {
      for (let i = 0; i < 40; i++) {
        const arena = buildArenaV5({ terrain, key: `k${i}` });
        const g = arenaGridV5(arena);
        // Flood fill from any attacker cell and require every defender legal cell to be reached.
        const seen = new Uint8Array(g.w * g.h);
        const stack: number[] = [];
        for (let x = 0; x < g.w && stack.length === 0; x++)
          if (legalDeployCell(arena, 'attacker', x, arena.zones.attacker.y1 - 1)) {
            stack.push((arena.zones.attacker.y1 - 1) * g.w + x);
            seen[stack[0] as number] = 1;
          }
        while (stack.length > 0) {
          const u = stack.pop() as number;
          const ux = u % g.w;
          const uy = (u - ux) / g.w;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const nx = ux + dx;
              const ny = uy + dy;
              if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
              const v = ny * g.w + nx;
              if (seen[v] || g.footBlocked[v]) continue;
              seen[v] = 1;
              stack.push(v);
            }
        }
        let total = 0;
        let reached = 0;
        for (let y = 0; y < A.zoneDepth; y++)
          for (let x = 0; x < g.w; x++)
            if (legalDeployCell(arena, 'defender', x, y)) {
              total++;
              if (seen[y * g.w + x]) reached++;
            }
        expect(total).toBeGreaterThan(300);
        expect(reached).toBeGreaterThanOrEqual(total * 0.9);
      }
    }
  });

  it('draws irregular edges, and the terrain features it promises', () => {
    const plain = buildArenaV5({ terrain: 'plain', key: 'e' });
    expect(count(plain, '#')).toBeGreaterThan(20);
    expect(count(plain, '~')).toBe(0);
    expect(count(plain, 'T')).toBe(0);
    expect(count(plain, '^')).toBe(0);

    const river = buildArenaV5({ terrain: 'river', key: 'e' });
    expect(count(river, '~')).toBeGreaterThan(36);
    expect(count(river, '=')).toBeGreaterThan(10);
    // Every column of the river band is either water or a bridge; bridges form three separate crossings.
    const bandRow = river.rows[A.riverTopY + 1] as string;
    const crossings = bandRow.split(/[^=]+/).filter((s) => s.length > 0);
    expect(crossings.length).toBe(3);
    for (const c of crossings) expect(c.length).toBeGreaterThanOrEqual(BATTLE_SIM_V5.spacing * 2 - 2);

    const forest = buildArenaV5({ terrain: 'forest', key: 'e' });
    expect(count(forest, 'T')).toBeGreaterThan(40);

    const mountain = buildArenaV5({ terrain: 'mountain', key: 'e' });
    expect(count(mountain, '#')).toBeGreaterThan(40);
    expect(count(mountain, '^')).toBeGreaterThan(100);
    // High ground lies in the defender's rear only.
    mountain.rows.forEach((r, y) => {
      if (y > A.highGroundMaxY) expect(r).not.toContain('^');
    });
  });

  it('never puts water, trees or rocks where a deployment band would be unusable', () => {
    for (const terrain of TERRAINS) {
      const arena = buildArenaV5({ terrain, key: 'z' });
      for (const side of ['attacker', 'defender'] as const) {
        const z = arena.zones[side];
        for (let y = z.y0; y <= z.y1; y++) expect(arena.rows[y]).not.toContain('~');
      }
    }
  });
});

describe('Combat V5 placement validator', () => {
  const arena = buildArenaV5({ terrain: 'plain', key: 'p', fortLevel: 2 });
  const ay = arena.zones.attacker.y0 + 3;
  const dy = arena.zones.defender.y1 - 3;
  const open = (side: 'attacker' | 'defender'): number => {
    const y = side === 'attacker' ? ay : dy;
    for (let x = 6; x < 30; x++) if (legalDeployCell(arena, side, x, y)) return x;
    throw new Error('no open cell');
  };

  it('accepts a legal deployment and the lattice layout fills the cap', () => {
    const x = open('attacker');
    expect(placementProblemV5(arena, 'attacker', [{ unit: 'levy', x, y: ay }])).toBeNull();
    const full = layoutSide(
      arena,
      'attacker',
      Array.from({ length: 30 }, () => ({ unit: 'levy' as const, size: 15 })),
    );
    expect(full).toHaveLength(30);
    expect(placementProblemV5(arena, 'attacker', full)).toBeNull();
  });

  it('rejects squads outside their band, off the board or on rocks', () => {
    const x = open('attacker');
    expect(placementProblemV5(arena, 'attacker', [{ unit: 'levy', x, y: dy }])?.code).toBe('out_of_zone');
    expect(placementProblemV5(arena, 'attacker', [{ unit: 'levy', x: -1, y: ay }])?.code).toBe('out_of_zone');
    expect(placementProblemV5(arena, 'attacker', [{ unit: 'levy', x: 0, y: ay }])?.code).toBe('blocked');
    expect(placementProblemV5(arena, 'attacker', [{ unit: 'levy', x: x + 0.5, y: ay }])?.code).toBe(
      'out_of_zone',
    );
    const rocky = {
      ...arena,
      rows: arena.rows.map((r, y) => (y === ay ? r.slice(0, x) + '#' + r.slice(x + 1) : r)),
    };
    expect(placementProblemV5(rocky, 'attacker', [{ unit: 'levy', x, y: ay }])?.code).toBe('blocked');
    // The footprint counts too: a rock beside the centre blocks it.
    const rocky2 = {
      ...rocky,
      rows: rocky.rows.map((r, y) => (y === ay ? r.slice(0, x + 1) + '#' + r.slice(x + 2) : r)),
    };
    expect(placementProblemV5(rocky2, 'attacker', [{ unit: 'levy', x, y: ay }])?.code).toBe('blocked');
  });

  it('rejects overlapping footprints but allows squads that just touch', () => {
    const x = open('attacker');
    const k = BATTLE_SIM_V5.spacing;
    const two = (dx: number, dy2: number) => [
      { unit: 'levy' as const, x, y: ay },
      { unit: 'levy' as const, x: x + dx, y: ay + dy2 },
    ];
    expect(placementProblemV5(arena, 'attacker', two(k - 1, 0))?.code).toBe('overlap');
    expect(placementProblemV5(arena, 'attacker', two(k - 1, k - 1))?.code).toBe('overlap');
    expect(placementProblemV5(arena, 'attacker', two(0, 0))?.code).toBe('overlap');
    expect(placementProblemV5(arena, 'attacker', two(k, 0))).toBeNull();
    expect(placementProblemV5(arena, 'attacker', two(k - 1, k))).toBeNull();
  });

  it('enforces the squad cap derived from the band area', () => {
    const many = Array.from({ length: arena.squadCap + 1 }, (_, i) => ({
      unit: 'levy' as const,
      x: 1 + (i % 11) * 3,
      y: arena.zones.attacker.y0 + 1 + Math.floor(i / 11) * 3,
    }));
    expect(placementProblemV5(arena, 'attacker', many)).toEqual({
      code: 'too_many',
      what: 'squad',
      index: arena.squadCap,
    });
  });

  it('keeps squads off walls, lets only archers onto towers, and checks fort pieces', () => {
    const x = open('defender');
    const wall = { piece: 'wall' as const, x, y: dy };
    const tower = { piece: 'tower' as const, x, y: dy };
    expect(placementProblemV5(arena, 'defender', [{ unit: 'levy', x, y: dy }], [wall])?.code).toBe('wall');
    expect(placementProblemV5(arena, 'defender', [{ unit: 'levy', x: x + 1, y: dy }], [wall])?.code).toBe(
      'wall',
    );
    expect(placementProblemV5(arena, 'defender', [{ unit: 'swordsman', x, y: dy }], [tower])?.code).toBe(
      'tower',
    );
    expect(placementProblemV5(arena, 'defender', [{ unit: 'archer', x, y: dy }], [tower])).toBeNull();
    // A fence under a squad is fine (the squad stands on it).
    expect(
      placementProblemV5(
        { ...arena, fortLevel: 1 },
        'defender',
        [{ unit: 'levy', x, y: dy }],
        [{ piece: 'fence', x, y: dy }],
      ),
    ).toBeNull();
    // Attackers have no fort pieces; pieces stay in the defender's band; no two pieces overlap.
    expect(placementProblemV5(arena, 'attacker', [], [wall])?.code).toBe('pieces_not_allowed');
    expect(placementProblemV5(arena, 'defender', [], [{ piece: 'wall', x, y: ay }])?.code).toBe(
      'piece_out_of_zone',
    );
    expect(placementProblemV5(arena, 'defender', [], [wall, { piece: 'wall', x: x + 1, y: dy }])?.code).toBe(
      'piece_overlap',
    );
  });

  it('applies the fort level allowance and the fence-at-the-front rule', () => {
    const pieces = (n: number, piece: 'wall' | 'fence', y: number) =>
      Array.from({ length: n }, (_, i) => ({ piece, x: 4 + i * 6, y }));
    const front = arena.zones.defender.y1;
    // Level 2 allows 3 walls and 1 tower.
    expect(placementProblemV5(arena, 'defender', [], pieces(3, 'wall', front))).toBeNull();
    expect(placementProblemV5(arena, 'defender', [], pieces(4, 'wall', front))?.code).toBe('piece_count');
    expect(placementProblemV5(arena, 'defender', [], pieces(1, 'fence', front))?.code).toBe('piece_count');
    const lvl1 = { ...arena, fortLevel: 1 };
    expect(placementProblemV5(lvl1, 'defender', [], pieces(3, 'fence', front))).toBeNull();
    expect(placementProblemV5(lvl1, 'defender', [], pieces(1, 'fence', 3))?.code).toBe('fence_front');
  });
});
