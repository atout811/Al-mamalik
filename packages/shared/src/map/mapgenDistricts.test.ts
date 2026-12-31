import { describe, expect, it } from 'vitest';
import { DISTRICTS_MAP } from '../config/mapgenDistricts.ts';
import { withLandmarks } from './landmarks.ts';
import { checkDistrictsMap, districtLayout, generateDistrictsMap } from './mapgenDistricts.ts';
import { adjacencyList, isConnected } from './mapgenV2.ts';

const SIZES = Array.from({ length: 18 }, (_, k) => k + 3);

describe('generateDistrictsMap', () => {
  it.each(SIZES)('%i players: fair, joined up, nobody locked in', (players) => {
    const map = generateDistrictsMap(players, 'a');
    const districts = districtLayout(players).counts.length;
    expect(checkDistrictsMap(map)).toEqual([]);
    expect(map.regions).toHaveLength(players * DISTRICTS_MAP.perPlayer + districts + 1);
    expect(isConnected(adjacencyList(map.regions.length, map.roads))).toBe(true);
    expect(map.starts.map((s) => s.seat)).toEqual(Array.from({ length: players }, (_, k) => k));
    for (const s of map.starts)
      for (const r of s.reserved ?? []) {
        expect(map.regions[r]?.startOf).toBeNull();
        expect(Object.keys(map.regions[r]?.bandits ?? {}).length).toBeGreaterThan(0);
      }
  });

  it('is the same for the same seed; another seed seats people elsewhere', () => {
    expect(generateDistrictsMap(11, 'a')).toEqual(generateDistrictsMap(11, 'a'));
    const capitals = (seed: string) => generateDistrictsMap(11, seed).starts.map((s) => s.capital);
    expect(capitals('a')).not.toEqual(capitals('b'));
  });

  it('turns the land over in all four ways', () => {
    const flips = Array.from({ length: 24 }, (_, k) =>
      generateDistrictsMap(11, `s${k}`).districts?.flip.join(),
    );
    expect(new Set(flips).size).toBe(4);
  });

  it('gives the castle one place and every district one tower', () => {
    for (const players of [3, 6, 7, 11, 13, 20]) {
      const map = withLandmarks(generateDistrictsMap, players, 'a');
      const of = (kind: string) => map.regions.filter((r) => r.landmark === kind).map((r) => r.index);
      expect(of('castle')).toEqual([map.districts?.castle]);
      expect(of('tower').sort()).toEqual([...(map.districts?.towers ?? [])].sort());
      expect(of('tower')).toHaveLength(districtLayout(players).counts.length);
    }
  });
});
