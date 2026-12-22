import { describe, expect, it } from 'vitest';
import { LANDMARKS } from '../config/landmarks.ts';
import {
  castleOpensAt,
  heldLongEnough,
  landmarkLabel,
  landmarkPoints,
  marketCut,
  seasonHasLandmarks,
} from '../season/landmarks.ts';
import { banditsToV6 } from './bandits.ts';
import { withLandmarks } from './landmarks.ts';
import { checkKingdomsMap, generateKingdomsMap } from './mapgenKingdoms.ts';
import { adjacencyList, checkSeasonMap, generateSeasonMap, hops } from './mapgenV2.ts';

const HOUR = 3_600_000;

describe('landmark places', () => {
  it.each([3, 4, 5, 6, 7, 8])(
    '%i players: every seat has the same roads to the castle and towers',
    (players) => {
      for (let s = 0; s < 8; s++) {
        const map = withLandmarks(generateSeasonMap, players, `fair-${s}`);
        expect(checkSeasonMap(map)).toEqual([]);
        const castles = map.regions.filter((r) => r.landmark === 'castle');
        const castle = castles[0]?.index ?? -1;
        const towers = map.regions.filter((r) => r.landmark === 'tower');
        expect(castles).toHaveLength(1);
        expect(towers).toHaveLength(LANDMARKS.towersByPlayers[players] ?? 0);
        expect([...castles, ...towers].every((r) => r.startOf === null)).toBe(true);
        const adj = adjacencyList(map.regions.length, map.roads);
        const roads = (seat: number, to: number) => {
          const start = map.starts[seat];
          if (!start) throw new Error('no seat');
          const d = hops(adj, to);
          return Math.min(...[start.capital, ...start.extras].map((r) => d[r] ?? Infinity));
        };
        const seats = map.starts.map((x) => x.seat);
        expect(new Set(seats.map((x) => roads(x, castle))).size).toBe(1);
        const profile = (x: number) =>
          towers
            .map((t) => roads(x, t.index))
            .sort((a, b) => a - b)
            .join();
        expect(new Set(seats.map(profile)).size).toBe(1);
      }
    },
  );

  it.each([3, 4, 6, 8, 12])('%i players: the kingdoms map has the same fair spots', (players) => {
    const map = withLandmarks(generateKingdomsMap, players, 'fair');
    expect(checkKingdomsMap(map)).toEqual([]);
    expect(map.regions.at(-1)?.landmark).toBe('castle');
    const towers = map.regions.filter((r) => r.landmark === 'tower');
    expect(towers).toHaveLength(LANDMARKS.towersByPlayers[players] ?? 0);
    // Every tower stands in the ring round the middle, two roads from exactly two capitals.
    const adj = adjacencyList(map.regions.length, map.roads);
    for (const t of towers) {
      const d = hops(adj, t.index);
      expect(map.starts.filter((s) => d[s.capital] === 2)).toHaveLength(2);
    }
  });

  it('is deterministic and leaves the plain map alone', () => {
    const a = withLandmarks(generateSeasonMap, 6, 'same');
    expect(withLandmarks(generateSeasonMap, 6, 'same')).toEqual(a);
    expect(generateSeasonMap(6, 'same').regions.some((r) => r.landmark)).toBe(false);
  });
});

describe('landmark rules', () => {
  it('pays the best landmark in full, the second at half and no third', () => {
    expect(landmarkPoints([])).toBe(0);
    expect(landmarkLabel('tower', 'الواحة')).toBe('برج الواحة');
    expect(landmarkLabel('tower', 'برج العنبر')).toBe('برج العنبر');
    expect(landmarkPoints(['tower'])).toBe(8);
    expect(landmarkPoints(['tower', 'castle'])).toBe(16);
    expect(landmarkPoints(['tower', 'castle', 'tower'])).toBe(16);
    expect(landmarkPoints(['castle'], true)).toBe(24);
  });

  it('needs three held hours before the reading', () => {
    const clock = { speed: 3, truce: true, paced: true as const };
    expect(heldLongEnough(null, 10 * HOUR, clock)).toBe(false);
    expect(heldLongEnough(7 * HOUR + 1, 10 * HOUR, clock)).toBe(false);
    expect(heldLongEnough(7 * HOUR, 10 * HOUR, clock)).toBe(true);
  });

  it('opens the castle with the second era', () => {
    expect(castleOpensAt({ startsAt: 0, endsAt: 7 * 24 * HOUR })).toBe(48 * HOUR);
  });

  it('caps the market cut per day', () => {
    expect(marketCut(105, 0)).toBe(10);
    expect(marketCut(500, 80)).toBe(20);
    expect(marketCut(500, 100)).toBe(0);
  });

  it('guards landmarks with an exact head count', () => {
    const count = (n: number) =>
      Object.values(banditsToV6({ levy: 16, swordsman: 10, archer: 8 }, n)).reduce((a, b) => a + b, 0);
    expect(count(90)).toBe(90);
    expect(count(80)).toBe(80);
  });

  it('is off unless the season says so', () => {
    expect(seasonHasLandmarks({ landmarks: true })).toBe(true);
    expect(seasonHasLandmarks({})).toBe(false);
    expect(seasonHasLandmarks(null)).toBe(false);
  });
});
